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
  type UsageWindow,
} from "../types.js";
import type { CollectorInput } from "./agy.js";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function extractPercent(win: Record<string, unknown>): number | null {
  const raw = win.used_percentage ?? win.usedPercentage ?? win.utilization;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  // Some schemas report 0..1 utilization; treat strictly fractional values <= 1 (when field is utilization) as ratio
  if (win.used_percentage === undefined && win.usedPercentage === undefined && raw > 0 && raw <= 1) {
    return clampPercent(raw * 100);
  }
  return clampPercent(raw);
}

function baseClaudeSnapshot(spec: AgentSpec, overrides: Partial<HarnessUsageSnapshot>): HarnessUsageSnapshot {
  return sanitizeSnapshot({
    harnessId: spec.id,
    label: spec.label,
    shortLabel: defaultShortLabel(spec.id, spec.label),
    status: "partial",
    planLabel: null,
    sourceLabel: "/usage",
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

function parseWindow(
  raw: unknown,
  id: string,
  label: string,
  kind: UsageWindow["kind"],
): UsageWindow | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const usedPercent = extractPercent(obj);
  if (usedPercent === null) return null;
  return {
    id,
    label,
    kind,
    usedPercent,
    displayMode: "used",
    resetsAt: normalizeIsoTimestamp(obj.resets_at ?? obj.resetsAt),
  };
}

function parseExtraUsage(raw: unknown): ExtraAllowance | null {
  const obj = asRecord(raw);
  if (!obj || obj.is_enabled === false || obj.isEnabled === false) return null;
  const usedCents = typeof obj.used_cents === "number" ? obj.used_cents : typeof obj.usedCents === "number" ? obj.usedCents : null;
  const limitCents =
    typeof obj.monthly_limit_cents === "number"
      ? obj.monthly_limit_cents
      : typeof obj.monthlyLimitCents === "number"
        ? obj.monthlyLimitCents
        : null;
  if (usedCents === null && limitCents === null) return null;
  const value =
    usedCents !== null && limitCents !== null
      ? `${formatCents(usedCents)} / ${formatCents(limitCents)}`
      : usedCents !== null
        ? formatCents(usedCents)
        : `Cap ${formatCents(limitCents!)}`;
  const resetsAt = normalizeIsoTimestamp(obj.resets_at ?? obj.resetsAt);
  const detail = resetsAt
    ? `Monthly overflow cap (/usage-credits) · resets ${new Date(resetsAt).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`
    : "Monthly overflow cap (/usage-credits)";
  const spendLimitReached =
    obj.spend_limit_reached === true || (usedCents !== null && limitCents !== null && limitCents > 0 && usedCents >= limitCents);

  return {
    label: "Usage credits",
    value,
    detail,
    tone: spendLimitReached ? "error" : "neutral",
  };
}

/**
 * Normalize native Claude Code `rate_limits` / `oauth/usage` shapes emitted during live ACP turns.
 * Returns null if no quota windows are present in the payload.
 */
export function normalizeClaudeRateLimits(
  spec: AgentSpec,
  rawPayload: unknown,
  options: { planLabel?: string | null; now?: () => string } = {},
): HarnessUsageSnapshot | null {
  const root = asRecord(rawPayload);
  if (!root) return null;
  const limits = asRecord(root.rate_limits) ?? asRecord(root.rateLimits) ?? root;

  const windows: UsageWindow[] = [];
  const fiveHour = parseWindow(limits.five_hour ?? limits.fiveHour, "claude-5h", "Current session (5h)", "5h");
  if (fiveHour) windows.push(fiveHour);

  const sevenDay = parseWindow(limits.seven_day ?? limits.sevenDay, "claude-weekly-all", "Current week (all models)", "weekly");
  if (sevenDay) windows.push(sevenDay);

  const sonnet = parseWindow(
    limits.weekly_sonnet ?? limits.seven_day_sonnet ?? limits.sevenDaySonnet,
    "claude-weekly-sonnet",
    "Current week (Sonnet only)",
    "model",
  );
  if (sonnet) windows.push(sonnet);

  const opus = parseWindow(
    limits.weekly_opus ?? limits.seven_day_opus ?? limits.sevenDayOpus,
    "claude-weekly-opus",
    "Current week (Opus only)",
    "model",
  );
  if (opus) windows.push(opus);

  const extra = parseExtraUsage(limits.extra_usage ?? limits.usage_credits ?? limits.extraUsage ?? root.extra_usage);

  if (windows.length === 0 && !extra) return null;

  const fetchedAt = (options.now ?? (() => new Date().toISOString()))();
  return baseClaudeSnapshot(spec, {
    status: "ok",
    planLabel: options.planLabel ?? asString(root.subscriptionType) ?? asString(root.planLabel),
    fetchedAt,
    pools: windows.length > 0 ? [{ id: "claude-shared", windows }] : [],
    extra,
  });
}

function formatSubscriptionTier(raw: string | null): string | null {
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === "pro") return "Pro";
  if (lower === "max") return "Max";
  if (lower === "team") return "Team";
  if (lower === "enterprise") return "Enterprise";
  return raw;
}

/**
 * Passive-first Claude Code status check using `claude auth status --json`.
 * Never reads raw OAuth credentials or polls `/api/oauth/usage` in the background.
 */
export async function collectClaudeUsage(
  { spec, runCommand, timeoutMs, now, signal }: CollectorInput,
  existing?: HarnessUsageSnapshot | null,
): Promise<HarnessUsageSnapshot> {
  const res = await runCommand({
    command: "claude",
    args: ["auth", "status", "--json"],
    timeoutMs,
    signal,
  });

  if (res.notFound) {
    return baseClaudeSnapshot(spec, {
      status: "not_installed",
      statusMessage: "Claude Code CLI (`claude`) is not installed.",
      guidance: spec.installHint ?? "Install Claude Code and run `claude auth login`.",
    });
  }

  if (res.timedOut) {
    return baseClaudeSnapshot(spec, {
      status: "error",
      statusMessage: "Claude Code auth status check timed out.",
      guidance: "Click Refresh to retry.",
    });
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = asRecord(JSON.parse(res.stdout));
  } catch {
    const start = res.stdout.indexOf("{");
    const end = res.stdout.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        parsed = asRecord(JSON.parse(res.stdout.slice(start, end + 1)));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed) {
    if (res.exitCode !== 0) {
      return baseClaudeSnapshot(spec, {
        status: "error",
        statusMessage: scrubSecrets(res.stderr.trim() || res.errorMessage || `claude exited with ${res.exitCode}`),
        guidance: "Click Refresh to retry.",
      });
    }
    return baseClaudeSnapshot(spec, {
      status: "error",
      statusMessage: "Could not read Claude Code authentication status.",
      guidance: "Run `claude auth status` in a terminal to verify.",
    });
  }

  const loggedIn = parsed.loggedIn === true;
  const authMethod = asString(parsed.authMethod)?.toLowerCase() ?? "";
  const apiProvider = asString(parsed.apiProvider)?.toLowerCase() ?? "";

  if (!loggedIn && !process.env.ANTHROPIC_API_KEY) {
    return baseClaudeSnapshot(spec, {
      status: "unauthenticated",
      statusMessage: "Claude Code is not signed in.",
      guidance: "Run `claude auth login` in your terminal to connect your Claude account.",
    });
  }

  if (authMethod === "apikey" || apiProvider === "bedrock" || apiProvider === "vertex" || apiProvider === "foundry") {
    return baseClaudeSnapshot(spec, {
      status: "api_key",
      planLabel: apiProvider && apiProvider !== "firstparty" ? apiProvider : "API Key",
      fetchedAt: now(),
      statusMessage: "Subscription quota windows do not apply in API-key or cloud-provider mode.",
      guidance: "View API spend and rate limits in the Anthropic Console.",
    });
  }

  const planLabel = formatSubscriptionTier(asString(parsed.subscriptionType)) ?? existing?.planLabel ?? null;

  // If we already captured live rate_limits from a Claude Code turn, refresh the plan label and timestamp.
  if (existing && existing.pools.length > 0) {
    return sanitizeSnapshot({
      ...existing,
      status: "ok",
      planLabel,
      fetchedAt: now(),
      isStale: false,
      statusMessage: null,
      guidance: null,
    });
  }

  return baseClaudeSnapshot(spec, {
    status: "partial",
    planLabel,
    fetchedAt: now(),
    statusMessage: "Awaiting live session telemetry.",
    guidance: "Quota windows update automatically after your first Claude Code turn.",
  });
}
