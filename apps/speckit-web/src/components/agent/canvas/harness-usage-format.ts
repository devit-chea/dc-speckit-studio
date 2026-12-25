import type {
  HarnessUsageSnapshot,
  HarnessUsageStatus,
  SessionSummary,
  UsageWindow,
} from "../../../acp/types";

export interface UsageBarMetrics {
  value: number;
  variant: "accent" | "success" | "warning" | "error";
}

export interface UsageStatusMeta {
  label: string;
  bannerStatus: "info" | "warning" | "error";
  badgeVariant: "info" | "warning" | "error" | "neutral";
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Formats the right-hand quota readout: explicit valueText, "% left", or "% used". */
export function formatUsageWindowValue(window: UsageWindow): string {
  if (window.valueText) return window.valueText;
  const used = clampPercent(window.usedPercent);
  if (window.displayMode === "remaining") {
    return `${clampPercent(100 - used)}% left`;
  }
  return `${used}% used`;
}

/** Maps a UsageWindow to Astryx ProgressBar value and semantic severity variant. */
export function getUsageBarMetrics(window: UsageWindow): UsageBarMetrics {
  const used = clampPercent(window.usedPercent);
  if (window.displayMode === "remaining") {
    const remaining = clampPercent(100 - used);
    if (remaining <= 10) return { value: remaining, variant: "error" };
    if (remaining <= 30) return { value: remaining, variant: "warning" };
    return { value: remaining, variant: "success" };
  }
  if (used >= 90) return { value: used, variant: "error" };
  if (used >= 75) return { value: used, variant: "warning" };
  return { value: used, variant: "accent" };
}

/** Formats an ISO reset timestamp as a concise countdown ("in 2h 44m" or "in 3d 3h"). */
export function formatResetCountdown(resetsAt: string | null, nowMs: number = Date.now()): string | null {
  if (!resetsAt) return null;
  const targetMs = Date.parse(resetsAt);
  if (!Number.isFinite(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return "now";

  const totalMinutes = Math.max(1, Math.round(diffMs / 60_000));
  if (totalMinutes < 60) return `in ${totalMinutes}m`;

  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `in ${totalHours}h ${remMinutes}m` : `in ${totalHours}h`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `in ${days}d ${remHours}h` : `in ${days}d`;
}

/** Formats an ISO reset timestamp as a compact localized clock/date string. */
export function formatResetClock(resetsAt: string | null, nowMs: number = Date.now()): string | null {
  if (!resetsAt) return null;
  const date = new Date(resetsAt);
  if (Number.isNaN(date.getTime())) return null;

  const now = new Date(nowMs);
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeText = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (isSameDay) return `Today ${timeText}`;

  const diffDays = (date.getTime() - nowMs) / 86_400_000;
  if (diffDays > 0 && diffDays < 7) {
    const dayText = date.toLocaleDateString([], { weekday: "short" });
    return `${dayText} ${timeText}`;
  }

  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** Formats snapshot freshness age relative to now ("Just now", "12m ago", "3h ago"). */
export function formatRelativeUpdated(fetchedAt: string | null, nowMs: number = Date.now()): string {
  if (!fetchedAt) return "Never fetched";
  const fetchedMs = Date.parse(fetchedAt);
  if (!Number.isFinite(fetchedMs)) return "Never fetched";
  const diffSec = Math.max(0, Math.floor((nowMs - fetchedMs) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

/** Returns true when a snapshot has any weekly window at or above 100% consumption. */
export function hasWeeklyCapReached(snapshot: HarnessUsageSnapshot): boolean {
  return snapshot.pools.some((pool) =>
    pool.windows.some((window) => window.kind === "weekly" && window.usedPercent >= 100),
  );
}

const PREFERRED_HARNESS_ORDER: Record<string, number> = {
  agy: 0,
  antigravity: 0,
  claude: 1,
  opencode: 2,
};

/** Orders built-in harnesses consistently (Antigravity, Claude, opencode) while preserving custom harness order. */
export function orderUsageSnapshots(snapshots: HarnessUsageSnapshot[]): HarnessUsageSnapshot[] {
  return [...snapshots].sort((a, b) => {
    const rankA = PREFERRED_HARNESS_ORDER[a.harnessId.toLowerCase()] ?? Number.MAX_SAFE_INTEGER;
    const rankB = PREFERRED_HARNESS_ORDER[b.harnessId.toLowerCase()] ?? Number.MAX_SAFE_INTEGER;
    return rankA - rankB;
  });
}

/** Normalizes legacy short labels (e.g. cached "agy") to the user-facing tab label. */
export function formatHarnessShortLabel(
  snapshot: Pick<HarnessUsageSnapshot, "harnessId" | "shortLabel">,
): string {
  const id = snapshot.harnessId.toLowerCase();
  if ((id === "agy" || id === "antigravity") && snapshot.shortLabel.toLowerCase() === "agy") {
    return "Antigravity";
  }
  return snapshot.shortLabel;
}

/** Resolves the initial harness selection from the active session, preferring Antigravity fallback. */
export function resolveDefaultHarnessId(
  session: SessionSummary | null,
  harnesses: HarnessUsageSnapshot[],
): string {
  const activeId = session?.agentId?.toLowerCase();
  if (activeId) {
    const matched = harnesses.find((item) => item.harnessId.toLowerCase() === activeId);
    if (matched) return matched.harnessId;
  }
  const antigravity = harnesses.find((item) => {
    const id = item.harnessId.toLowerCase();
    return id === "agy" || id === "antigravity";
  });
  if (antigravity) return antigravity.harnessId;
  return harnesses[0]?.harnessId ?? "agy";
}

/** Compact human-readable token formatter for local usage tables. */
export function formatTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return "0";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(tokens));
}

export function formatUsd(amount: number): string {
  if (!Number.isFinite(amount) || amount < 0) return "$0.00";
  return `$${amount.toFixed(2)}`;
}

/** Maps non-ok statuses to accessible text labels and semantic Astryx tones. */
export function getUsageStatusMeta(status: HarnessUsageStatus): UsageStatusMeta | null {
  switch (status) {
    case "ok":
      return null;
    case "partial":
      return { label: "Awaiting turn data", bannerStatus: "info", badgeVariant: "info" };
    case "api_key":
      return { label: "API key mode", bannerStatus: "info", badgeVariant: "info" };
    case "unauthenticated":
      return { label: "Sign in required", bannerStatus: "warning", badgeVariant: "warning" };
    case "not_installed":
      return { label: "Not installed", bannerStatus: "info", badgeVariant: "neutral" };
    case "unsupported":
      return { label: "Unsupported", bannerStatus: "info", badgeVariant: "neutral" };
    case "rate_limited":
      return { label: "Rate limited", bannerStatus: "warning", badgeVariant: "warning" };
    case "error":
      return { label: "Error", bannerStatus: "error", badgeVariant: "error" };
  }
}
