import type { AgentSpec } from "../agents.js";
import { runUsageCommand, type UsageCommandRunner } from "./exec.js";
import { collectAgyUsage } from "./providers/agy.js";
import { collectClaudeUsage, normalizeClaudeRateLimits } from "./providers/claude.js";
import { collectOpencodeUsage } from "./providers/opencode.js";
import { scrubSecrets } from "./scrub.js";
import type { HarnessUsageStore } from "./store.js";
import { defaultShortLabel, sanitizeSnapshot, type HarnessUsageSnapshot } from "./types.js";

export type KnownHarnessBrand = "claude" | "agy" | "opencode";

export function resolveKnownHarnessBrand(spec: Pick<AgentSpec, "id" | "command" | "label">): KnownHarnessBrand | null {
  const id = spec.id.toLowerCase();
  const cmd = spec.command.toLowerCase();
  if (id === "claude" || id.startsWith("claude-") || cmd.includes("claude")) return "claude";
  if (id === "agy" || id === "antigravity" || id.startsWith("agy-") || cmd.endsWith("/agy") || cmd === "agy") return "agy";
  if (id === "opencode" || id.startsWith("opencode-") || cmd.includes("opencode")) return "opencode";
  return null;
}

export interface HarnessUsageServiceOptions {
  agents: AgentSpec[] | ReadonlyMap<string, AgentSpec>;
  store: HarnessUsageStore;
  runCommand?: UsageCommandRunner;
  isAgentAvailable?: (spec: AgentSpec) => boolean | Promise<boolean>;
  timeoutMs?: number;
  cacheTtlMs?: number;
  cooldownMs?: number;
  nowMs?: () => number;
  log?: (message: string, details: Record<string, unknown>) => void;
}

interface CacheEntry {
  snapshot: HarnessUsageSnapshot;
  checkedAtMs: number;
  manualRefreshedAtMs: number;
  retryAfterUntilMs: number;
}

const CLAUDE_MANUAL_MIN_COOLDOWN_MS = 60_000;

export class HarnessUsageService {
  private readonly agentById: ReadonlyMap<string, AgentSpec>;
  private readonly runCommand: UsageCommandRunner;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly cooldownMs: number;
  private readonly nowMs: () => number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<HarnessUsageSnapshot>>();
  private readonly abortControllers = new Set<AbortController>();
  private isClosed = false;

  constructor(private readonly options: HarnessUsageServiceOptions) {
    this.agentById =
      options.agents instanceof Map ? options.agents : new Map((options.agents as AgentSpec[]).map((a) => [a.id, a]));
    this.runCommand = options.runCommand ?? runUsageCommand;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.cacheTtlMs = options.cacheTtlMs ?? 60_000;
    this.cooldownMs = options.cooldownMs ?? 15_000;
    this.nowMs = options.nowMs ?? (() => Date.now());

    // Hydrate persisted snapshots immediately on startup as stale (Clarification Q4)
    for (const [id, record] of options.store.listAll()) {
      const retryAfterUntilMs = record.retryAfterUntil ? Date.parse(record.retryAfterUntil) : 0;
      this.cache.set(id, {
        snapshot: record.snapshot,
        checkedAtMs: 0,
        manualRefreshedAtMs: 0,
        retryAfterUntilMs: Number.isFinite(retryAfterUntilMs) ? retryAfterUntilMs : 0,
      });
    }
  }

  private nowIso = (): string => new Date(this.nowMs()).toISOString();

  async listUsage(opts: { refresh?: boolean } = {}): Promise<HarnessUsageSnapshot[]> {
    const enabledAgents = [...this.agentById.values()].filter((spec) => spec.enabled !== false);
    return Promise.all(enabledAgents.map((spec) => this.getUsage(spec.id, opts)));
  }

  async getUsage(agentId: string, opts: { refresh?: boolean } = {}): Promise<HarnessUsageSnapshot> {
    const spec = this.agentById.get(agentId);
    if (!spec) {
      throw new Error(`Unknown agent ${agentId}`);
    }

    const brand = resolveKnownHarnessBrand(spec);
    const existing = this.cache.get(agentId);
    const now = this.nowMs();

    // Unsupported custom harness
    if (!brand) {
      return this.unsupportedSnapshot(spec);
    }

    // Active rate-limit backoff: never spawn upstream until retryAfterUntilMs passes
    if (existing && existing.retryAfterUntilMs > now) {
      const remainingSec = Math.max(1, Math.ceil((existing.retryAfterUntilMs - now) / 1000));
      return sanitizeSnapshot({
        ...existing.snapshot,
        status: "rate_limited",
        isStale: true,
        retryAfterSeconds: remainingSec,
        statusMessage: existing.snapshot.statusMessage ?? "Usage lookup is temporarily rate-limited.",
        guidance: `Retry in ${remainingSec}s.`,
      });
    }

    const isRefresh = opts.refresh === true;
    const effectiveCooldown =
      brand === "claude" ? Math.max(this.cooldownMs, CLAUDE_MANUAL_MIN_COOLDOWN_MS) : this.cooldownMs;

    // Default reads never spawn upstream CLIs: serve cached/hydrated data or a blank unfetched snapshot.
    if (!isRefresh) {
      if (existing) {
        const isFresh = existing.checkedAtMs > 0 && now - existing.checkedAtMs < this.cacheTtlMs;
        return {
          ...existing.snapshot,
          isStale: !isFresh,
        };
      }
      return this.unfetchedSnapshot(spec);
    }

    if (isRefresh && existing && existing.manualRefreshedAtMs > 0 && now - existing.manualRefreshedAtMs < effectiveCooldown) {
      return {
        ...existing.snapshot,
        isStale: existing.checkedAtMs === 0 || now - existing.checkedAtMs >= this.cacheTtlMs,
      };
    }

    // Coalesce concurrent requests for the same harness
    const active = this.inFlight.get(agentId);
    if (active) return active;

    const task = this.collectAndStore(spec, brand, existing?.snapshot ?? null, isRefresh).finally(() => {
      if (this.inFlight.get(agentId) === task) {
        this.inFlight.delete(agentId);
      }
    });
    this.inFlight.set(agentId, task);
    return task;
  }

  /**
   * Ingest live session telemetry (e.g. Claude Code `rate_limits` from `usage_update` or prompt `_meta`).
   * Updates in-memory cache and SQLite store immediately and returns the normalized snapshot if applicable.
   */
  recordPassiveTelemetry(agentId: string, payload: unknown): HarnessUsageSnapshot | null {
    const spec = this.agentById.get(agentId);
    if (!spec) return null;
    const brand = resolveKnownHarnessBrand(spec);
    if (brand !== "claude") return null;

    const existing = this.cache.get(agentId)?.snapshot;
    const normalized = normalizeClaudeRateLimits(spec, payload, {
      planLabel: existing?.planLabel ?? null,
      now: this.nowIso,
    });
    if (!normalized) return null;

    const now = this.nowMs();
    this.cache.set(agentId, {
      snapshot: normalized,
      checkedAtMs: now,
      manualRefreshedAtMs: this.cache.get(agentId)?.manualRefreshedAtMs ?? 0,
      retryAfterUntilMs: 0,
    });
    this.persistSafe(normalized, null);
    this.options.log?.("recorded passive harness usage telemetry", {
      harnessId: agentId,
      status: normalized.status,
      poolCount: normalized.pools.length,
    });
    return normalized;
  }

  close(): void {
    this.isClosed = true;
    for (const controller of this.abortControllers) {
      controller.abort();
    }
    this.abortControllers.clear();
  }

  private async collectAndStore(
    spec: AgentSpec,
    brand: KnownHarnessBrand,
    previous: HarnessUsageSnapshot | null,
    isManualRefresh: boolean,
  ): Promise<HarnessUsageSnapshot> {
    if (this.isClosed) {
      return previous ? { ...previous, isStale: true } : this.unsupportedSnapshot(spec);
    }

    if (this.options.isAgentAvailable) {
      const available = await this.options.isAgentAvailable(spec);
      if (!available) {
        const unavailable = this.notInstalledSnapshot(spec);
        this.cache.set(spec.id, {
          snapshot: unavailable,
          checkedAtMs: this.nowMs(),
          manualRefreshedAtMs: isManualRefresh ? this.nowMs() : 0,
          retryAfterUntilMs: 0,
        });
        return unavailable;
      }
    }

    const controller = new AbortController();
    this.abortControllers.add(controller);
    const startedMs = this.nowMs();

    let fresh: HarnessUsageSnapshot;
    try {
      const input = {
        spec,
        runCommand: this.runCommand,
        timeoutMs: this.timeoutMs,
        now: this.nowIso,
        signal: controller.signal,
      };
      if (brand === "agy") {
        fresh = await collectAgyUsage(input);
      } else if (brand === "claude") {
        fresh = await collectClaudeUsage(input, previous);
      } else {
        fresh = await collectOpencodeUsage(input);
      }
    } catch (error) {
      fresh = sanitizeSnapshot({
        harnessId: spec.id,
        label: spec.label,
        shortLabel: defaultShortLabel(spec.id, spec.label),
        status: "error",
        planLabel: previous?.planLabel ?? null,
        sourceLabel: previous?.sourceLabel ?? null,
        fetchedAt: previous?.fetchedAt ?? null,
        isStale: true,
        retryAfterSeconds: null,
        statusMessage: scrubSecrets(error instanceof Error ? error.message : String(error)),
        guidance: "Click Refresh to retry.",
        pools: previous?.pools ?? [],
        extra: previous?.extra ?? null,
        localStats: previous?.localStats ?? null,
      });
    } finally {
      this.abortControllers.delete(controller);
    }

    const completedMs = this.nowMs();
    const isTransientFailure = fresh.status === "error" || fresh.status === "rate_limited";
    let retryAfterUntilMs = 0;

    if (fresh.status === "rate_limited") {
      const waitSec = fresh.retryAfterSeconds ?? 60;
      retryAfterUntilMs = completedMs + waitSec * 1000;
    }

    // Stale-while-error preservation: keep prior pools/extra/localStats if a refresh failed or hit rate limit
    const merged: HarnessUsageSnapshot =
      isTransientFailure && previous && (previous.pools.length > 0 || previous.localStats || previous.extra)
        ? sanitizeSnapshot({
            ...previous,
            status: fresh.status,
            isStale: true,
            retryAfterSeconds: fresh.retryAfterSeconds,
            statusMessage: fresh.statusMessage,
            guidance: fresh.guidance,
          })
        : fresh;

    const prevManual = this.cache.get(spec.id)?.manualRefreshedAtMs ?? 0;
    this.cache.set(spec.id, {
      snapshot: merged,
      checkedAtMs: isTransientFailure ? this.cache.get(spec.id)?.checkedAtMs ?? 0 : completedMs,
      manualRefreshedAtMs: isManualRefresh ? completedMs : prevManual,
      retryAfterUntilMs,
    });

    if (merged.status !== "not_installed") {
      this.persistSafe(merged, retryAfterUntilMs > 0 ? new Date(retryAfterUntilMs).toISOString() : null);
    }

    this.options.log?.("collected harness usage", {
      harnessId: spec.id,
      status: merged.status,
      isManualRefresh,
      durationMs: Math.max(0, completedMs - startedMs),
    });

    return merged;
  }

  private persistSafe(snapshot: HarnessUsageSnapshot, retryAfterUntil: string | null): void {
    try {
      this.options.store.upsert(snapshot, { retryAfterUntil });
    } catch (error) {
      this.options.log?.("failed to persist harness usage snapshot", {
        harnessId: snapshot.harnessId,
        reason: scrubSecrets(error instanceof Error ? error.message : String(error)),
      });
    }
  }

  private unfetchedSnapshot(spec: AgentSpec): HarnessUsageSnapshot {
    return sanitizeSnapshot({
      harnessId: spec.id,
      label: spec.label,
      shortLabel: defaultShortLabel(spec.id, spec.label),
      status: "partial",
      planLabel: null,
      sourceLabel: null,
      fetchedAt: null,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: null,
      guidance: null,
      pools: [],
      extra: null,
      localStats: null,
    });
  }

  private notInstalledSnapshot(spec: AgentSpec): HarnessUsageSnapshot {
    return sanitizeSnapshot({
      harnessId: spec.id,
      label: spec.label,
      shortLabel: defaultShortLabel(spec.id, spec.label),
      status: "not_installed",
      planLabel: null,
      sourceLabel: null,
      fetchedAt: null,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: `${spec.label} CLI (${spec.command}) is not installed.`,
      guidance: spec.installHint ?? `Install ${spec.command} and ensure it is on PATH.`,
      pools: [],
      extra: null,
      localStats: null,
    });
  }

  private unsupportedSnapshot(spec: AgentSpec): HarnessUsageSnapshot {
    return sanitizeSnapshot({
      harnessId: spec.id,
      label: spec.label,
      shortLabel: defaultShortLabel(spec.id, spec.label),
      status: "unsupported",
      planLabel: null,
      sourceLabel: null,
      fetchedAt: null,
      isStale: false,
      retryAfterSeconds: null,
      statusMessage: `Automated usage reporting is not supported for ${spec.label} yet.`,
      guidance: "Check quota directly in this harness's CLI or provider dashboard.",
      pools: [],
      extra: null,
      localStats: null,
    });
  }
}
