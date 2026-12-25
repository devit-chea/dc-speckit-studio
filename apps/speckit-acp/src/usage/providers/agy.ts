import type { AgentSpec } from "../../agents.js";
import type { UsageCommandRunner } from "../exec.js";
import { scrubSecrets } from "../scrub.js";
import {
  clampPercent,
  defaultShortLabel,
  normalizeIsoTimestamp,
  sanitizeSnapshot,
  type ExtraAllowance,
  type HarnessUsageSnapshot,
  type UsagePool,
  type UsageWindow,
} from "../types.js";

export interface CollectorInput {
  spec: AgentSpec;
  runCommand: UsageCommandRunner;
  timeoutMs: number;
  now: () => string;
  signal?: AbortSignal;
}

interface RawBucket {
  bucketId?: unknown;
  bucket_id?: unknown;
  id?: unknown;
  displayName?: unknown;
  display_name?: unknown;
  name?: unknown;
  window?: unknown;
  remainingFraction?: unknown;
  remaining_fraction?: unknown;
  remainingPercent?: unknown;
  remaining_percent?: unknown;
  usedPercent?: unknown;
  used_percent?: unknown;
  resetTime?: unknown;
  reset_time?: unknown;
  resetsAt?: unknown;
  resets_at?: unknown;
}

interface RawGroup {
  name?: unknown;
  id?: unknown;
  displayName?: unknown;
  description?: unknown;
  subtitle?: unknown;
  buckets?: unknown;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseWindowKind(bucketId: string, windowRaw: string | null): UsageWindow["kind"] {
  const hint = `${bucketId} ${windowRaw ?? ""}`.toLowerCase();
  if (hint.includes("5h") || hint.includes("hour")) return "5h";
  if (hint.includes("week") || hint.includes("7d")) return "weekly";
  if (hint.includes("month")) return "monthly";
  return "model";
}

const EPOCH_ZERO_SENTINEL_MS = 86_400_000;

function normalizeAgyResetTime(raw: unknown): string | null {
  const iso = normalizeIsoTimestamp(raw);
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || ms <= EPOCH_ZERO_SENTINEL_MS) return null;
  return iso;
}

function parseUsedPercent(bucket: RawBucket): number | null {
  const remainingFraction = bucket.remaining_fraction ?? bucket.remainingFraction;
  if (typeof remainingFraction === "number" && Number.isFinite(remainingFraction)) {
    const frac = Math.max(0, Math.min(1, remainingFraction));
    return clampPercent(100 - frac * 100);
  }
  const remainingPercent = bucket.remaining_percent ?? bucket.remainingPercent;
  if (typeof remainingPercent === "number" && Number.isFinite(remainingPercent)) {
    return clampPercent(100 - remainingPercent);
  }
  const usedPercent = bucket.used_percent ?? bucket.usedPercent;
  if (typeof usedPercent === "number" && Number.isFinite(usedPercent)) {
    return clampPercent(usedPercent);
  }
  return null;
}

function normalizePoolIdAndLabel(group: RawGroup, index: number): { id: string; label: string } {
  const rawName = (asString(group.name) ?? asString(group.id) ?? asString(group.displayName) ?? "").toLowerCase();
  const displayName = asString(group.displayName) ?? asString(group.name);
  if (rawName.includes("gemini")) {
    return { id: "agy-gemini", label: displayName ?? "Gemini Models" };
  }
  if (rawName.includes("partner") || rawName.includes("3p") || rawName.includes("claude") || rawName.includes("gpt")) {
    return { id: "agy-partner", label: displayName ?? "Partner Models" };
  }
  return { id: `agy-${rawName || index}`, label: displayName ?? `Pool ${index + 1}` };
}

function normalizePoolSubtitle(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.replace(/^Models within this group:\s*/i, "").trim();
  return cleaned || undefined;
}

function windowSortRank(kind: UsageWindow["kind"]): number {
  switch (kind) {
    case "5h":
      return 0;
    case "weekly":
      return 1;
    case "monthly":
      return 2;
    case "model":
      return 3;
    case "credits":
      return 4;
  }
}

function extractPools(root: Record<string, unknown>): UsagePool[] {
  const commandData = asRecord(asRecord(root.command)?.data);
  const response = asRecord(root.response);
  const rawGroups = Array.isArray(commandData?.groups)
    ? commandData.groups
    : Array.isArray(response?.groups)
      ? response.groups
      : Array.isArray(root.groups)
        ? root.groups
        : [];
  const pools: UsagePool[] = [];

  for (let i = 0; i < rawGroups.length; i += 1) {
    const group = asRecord(rawGroups[i]) as RawGroup | null;
    if (!group) continue;
    const rawBuckets = Array.isArray(group.buckets) ? group.buckets : [];
    const windows: UsageWindow[] = [];

    for (let j = 0; j < rawBuckets.length; j += 1) {
      const bucket = asRecord(rawBuckets[j]) as RawBucket | null;
      if (!bucket) continue;
      const usedPercent = parseUsedPercent(bucket);
      if (usedPercent === null) continue;
      const bucketId =
        asString(bucket.bucketId) ?? asString(bucket.bucket_id) ?? asString(bucket.id) ?? `bucket-${i}-${j}`;
      const winRaw = asString(bucket.window);
      const kind = parseWindowKind(bucketId, winRaw);
      const label =
        asString(bucket.displayName) ??
        asString(bucket.display_name) ??
        asString(bucket.name) ??
        (kind === "5h" ? "5-hour rolling pool" : kind === "weekly" ? "Weekly cap (7-day)" : bucketId);

      windows.push({
        id: bucketId,
        label,
        kind,
        usedPercent,
        displayMode: "remaining",
        resetsAt: normalizeAgyResetTime(bucket.reset_time ?? bucket.resetTime ?? bucket.resets_at ?? bucket.resetsAt),
      });
    }

    if (windows.length === 0) continue;
    windows.sort((a, b) => windowSortRank(a.kind) - windowSortRank(b.kind));
    const { id, label } = normalizePoolIdAndLabel(group, i);
    const subtitle = normalizePoolSubtitle(asString(group.description) ?? asString(group.subtitle));
    pools.push({ id, label, ...(subtitle ? { subtitle } : {}), windows });
  }

  return pools;
}

function parseCreditsBalance(root: Record<string, unknown>): number | null {
  const creditsObj = asRecord(root.credits) ?? asRecord(root.aiCredits);
  const candidate =
    root.creditsBalance ??
    root.aiCreditsBalance ??
    creditsObj?.balance ??
    creditsObj?.remaining ??
    root.availableCredits;
  if (typeof candidate === "number" && Number.isFinite(candidate) && candidate >= 0) {
    return candidate;
  }
  return null;
}

function isPrepaidWalletEmpty(root: Record<string, unknown>, rawText: string): boolean {
  if (root.prepaidWalletEmpty === true) return true;
  const wallet = asRecord(root.prepaidWallet) ?? asRecord(root.wallet);
  if (wallet?.empty === true || wallet?.insufficient === true) return true;
  return /prepaid balance is insufficient|organization prepaid wallet is empty/i.test(rawText);
}

function buildAgyExtra(root: Record<string, unknown>, pools: UsagePool[], rawText: string): ExtraAllowance | null {
  if (isPrepaidWalletEmpty(root, rawText)) {
    return {
      label: "Organization prepaid wallet",
      value: "Empty",
      detail: "Your organization's prepaid balance is insufficient. Contact your administrator to add funds.",
      tone: "error",
    };
  }

  const balance = parseCreditsBalance(root);
  if (balance === null) return null;

  if (balance > 0) {
    return {
      label: "Google AI Credits",
      value: `${Math.round(balance).toLocaleString("en-US")} credits`,
      detail: "Available for overages past baseline cap (/credits)",
      tone: "neutral",
    };
  }

  // Clarification Q1: hide 0 credits while normal quota remains; show warning only when a baseline pool is exhausted.
  const isBaselineExhausted = pools.some((p) => p.windows.some((w) => w.usedPercent >= 100));
  if (!isBaselineExhausted) return null;

  return {
    label: "Google AI Credits",
    value: "0 credits",
    detail: "Baseline quota exhausted and AI credits balance is too low to continue.",
    tone: "warning",
  };
}

function baseAgySnapshot(spec: AgentSpec, overrides: Partial<HarnessUsageSnapshot>): HarnessUsageSnapshot {
  return sanitizeSnapshot({
    harnessId: spec.id,
    label: spec.label,
    shortLabel: defaultShortLabel(spec.id, spec.label),
    status: "ok",
    planLabel: null,
    sourceLabel: "agy usage",
    fetchedAt: null,
    isStale: false,
    retryAfterSeconds: null,
    statusMessage: null,
    guidance: null,
    pools: [],
    extra: null,
    localStats: null,
    ...overrides,
  });
}

function parseRetryAfterSeconds(text: string): number | null {
  const match = /retry[- ]after[:\s]+(\d+)/i.exec(text) ?? /in\s+(\d+)\s*s(?:ec(?:ond)?s?)?/i.exec(text);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function tryParseJsonObject(stdout: string): Record<string, unknown> | null {
  const trimmed = stdout.trim();
  if (!trimmed) return null;
  try {
    return asRecord(JSON.parse(trimmed));
  } catch {
    // Handle CLIs that emit preamble log lines before the final JSON line
    const lines = trimmed.split(/\r?\n/);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i]?.trim();
      if (line?.startsWith("{") && line.endsWith("}")) {
        try {
          const parsed = asRecord(JSON.parse(line));
          if (parsed) return parsed;
        } catch {
          // keep scanning
        }
      }
    }
    return null;
  }
}

const RATE_LIMIT_PATTERN =
  /\b(?:http\s*429|status(?:\s*code)?\s*[:=]?\s*429|error\s*429|rate[_ -]?limit(?:ed)?|too many requests|resource_exhausted)\b/i;

export async function collectAgyUsage({ spec, runCommand, timeoutMs, now, signal }: CollectorInput): Promise<HarnessUsageSnapshot> {
  const res = await runCommand({
    command: spec.command,
    args: ["usage", "--json"],
    timeoutMs,
    signal,
  });

  if (res.notFound) {
    return baseAgySnapshot(spec, {
      status: "not_installed",
      statusMessage: `${spec.label} CLI (${spec.command}) is not installed.`,
      guidance: spec.installHint ?? `Install ${spec.command} and ensure it is on PATH.`,
    });
  }

  if (res.timedOut) {
    return baseAgySnapshot(spec, {
      status: "error",
      statusMessage: `${spec.label} usage check timed out.`,
      guidance: "Click Refresh to retry.",
    });
  }

  const combined = `${res.stdout}\n${res.stderr}`;
  if (res.exitCode === 2) {
    return baseAgySnapshot(spec, {
      status: "api_key",
      planLabel: "API Key",
      fetchedAt: now(),
      statusMessage: "Subscription quota does not apply when using GEMINI_API_KEY.",
      guidance: "View API usage and billing in Google AI Studio.",
    });
  }

  // Parse JSON first so a successful response is never misclassified by stderr noise or digits like "429" in floats/timestamps.
  const root = tryParseJsonObject(res.stdout);
  const rootStatus = asString(root?.status)?.toUpperCase();
  if (root && res.exitCode === 0 && rootStatus !== "ERROR" && rootStatus !== "FAILED") {
    const commandData = asRecord(asRecord(root.command)?.data);
    const pools = extractPools(root);
    const extra = buildAgyExtra(commandData ?? root, pools, combined);
    const planLabel =
      asString(commandData?.planName) ??
      asString(commandData?.plan) ??
      asString(root.planName) ??
      asString(root.plan) ??
      asString(root.tier);
    const fetchedAt = now();

    if (pools.length > 0 || extra) {
      return baseAgySnapshot(spec, {
        status: "ok",
        planLabel,
        fetchedAt,
        pools,
        extra,
      });
    }

    if (/GEMINI_API_KEY|AI Studio|raw API key/i.test(combined)) {
      return baseAgySnapshot(spec, {
        status: "api_key",
        planLabel: "API Key",
        fetchedAt,
        statusMessage: "Subscription quota does not apply when using GEMINI_API_KEY.",
        guidance: "View API usage and billing in Google AI Studio.",
      });
    }

    return baseAgySnapshot(spec, {
      status: "partial",
      planLabel,
      fetchedAt,
      statusMessage: "No quota pools reported yet.",
      guidance: "Run a turn or check `agy usage` in your terminal.",
    });
  }

  if (/GEMINI_API_KEY|AI Studio|raw API key/i.test(combined)) {
    return baseAgySnapshot(spec, {
      status: "api_key",
      planLabel: "API Key",
      fetchedAt: now(),
      statusMessage: "Subscription quota does not apply when using GEMINI_API_KEY.",
      guidance: "View API usage and billing in Google AI Studio.",
    });
  }

  if (RATE_LIMIT_PATTERN.test(combined)) {
    return baseAgySnapshot(spec, {
      status: "rate_limited",
      retryAfterSeconds: parseRetryAfterSeconds(combined) ?? 60,
      statusMessage: "Usage lookup was rate-limited by Google Antigravity.",
      guidance: "Wait briefly before refreshing again.",
    });
  }

  if (/not logged in|sign in|authentication required|login required|unauthenticated/i.test(combined)) {
    return baseAgySnapshot(spec, {
      status: "unauthenticated",
      statusMessage: `${spec.label} is not signed in.`,
      guidance: `Run \`${spec.command}\` in a terminal to sign in with your Google account.`,
    });
  }

  if (res.exitCode !== 0 && !res.stdout.trim()) {
    const reason = scrubSecrets(res.stderr.trim() || res.errorMessage || `Exited with status ${res.exitCode}`);
    return baseAgySnapshot(spec, {
      status: "error",
      statusMessage: reason,
      guidance: "Click Refresh to retry.",
    });
  }

  return baseAgySnapshot(spec, {
    status: "error",
    statusMessage: "Could not parse agy usage JSON output.",
    guidance: "Upgrade agy CLI or click Refresh to retry.",
  });
}
