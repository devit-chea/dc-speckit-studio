import {
  SNAPSHOT_LIMITS,
  type ExtraAllowance,
  type ExtraAllowanceTone,
  type HarnessUsageSnapshot,
  type HarnessUsageStatus,
  type LocalUsageModelEntry,
  type LocalUsageSummary,
  type UsageDisplayMode,
  type UsagePool,
  type UsageWindow,
  type UsageWindowKind,
} from "@speckit-studio/contracts/acp";

export {
  SNAPSHOT_LIMITS,
  type ExtraAllowance,
  type ExtraAllowanceTone,
  type HarnessUsageSnapshot,
  type HarnessUsageStatus,
  type LocalUsageModelEntry,
  type LocalUsageSummary,
  type UsageDisplayMode,
  type UsagePool,
  type UsageWindow,
  type UsageWindowKind,
};

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function truncateText(value: string, maxChars: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxChars - 1))}…`;
}

export function normalizeIsoTimestamp(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    // Handle Unix epoch seconds vs milliseconds
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function nonNegInt(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value);
}

export function nonNegNumber(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  return value;
}

export function defaultShortLabel(harnessId: string, label: string): string {
  const id = harnessId.toLowerCase();
  if (id === "claude") return "Claude";
  if (id === "agy" || id === "antigravity") return "Antigravity";
  if (id === "opencode") return "opencode";
  return truncateText(label || harnessId, 24);
}

/** Validate and clamp a candidate snapshot so untrusted or persisted payloads never exceed bounds. */
export function sanitizeSnapshot(snapshot: HarnessUsageSnapshot): HarnessUsageSnapshot {
  const pools: UsagePool[] = snapshot.pools.slice(0, SNAPSHOT_LIMITS.maxPools).map((pool, poolIdx) => {
    const windows: UsageWindow[] = pool.windows
      .slice(0, SNAPSHOT_LIMITS.maxWindowsPerPool)
      .map((w, winIdx) => ({
        id: truncateText(w.id || `win-${poolIdx}-${winIdx}`, SNAPSHOT_LIMITS.maxIdChars),
        label: truncateText(w.label || "Usage", SNAPSHOT_LIMITS.maxLabelChars),
        kind: w.kind,
        usedPercent: clampPercent(w.usedPercent),
        displayMode: w.displayMode,
        resetsAt: normalizeIsoTimestamp(w.resetsAt),
        ...(w.valueText ? { valueText: truncateText(w.valueText, SNAPSHOT_LIMITS.maxValueTextChars) } : {}),
      }));
    return {
      id: truncateText(pool.id || `pool-${poolIdx}`, SNAPSHOT_LIMITS.maxIdChars),
      ...(pool.label ? { label: truncateText(pool.label, SNAPSHOT_LIMITS.maxExtraLabelChars) } : {}),
      ...(pool.subtitle ? { subtitle: truncateText(pool.subtitle, SNAPSHOT_LIMITS.maxSubtitleChars) } : {}),
      windows,
    };
  });

  const extra: ExtraAllowance | null = snapshot.extra
    ? {
        label: truncateText(snapshot.extra.label, SNAPSHOT_LIMITS.maxExtraLabelChars),
        value: truncateText(snapshot.extra.value, SNAPSHOT_LIMITS.maxExtraValueChars),
        detail: truncateText(snapshot.extra.detail, SNAPSHOT_LIMITS.maxExtraDetailChars),
        ...(snapshot.extra.tone ? { tone: snapshot.extra.tone } : {}),
      }
    : null;

  const localStats: LocalUsageSummary | null = snapshot.localStats
    ? {
        periodLabel: truncateText(snapshot.localStats.periodLabel, SNAPSHOT_LIMITS.maxPeriodChars),
        ...(nonNegInt(snapshot.localStats.sessions) !== undefined
          ? { sessions: nonNegInt(snapshot.localStats.sessions) }
          : {}),
        ...(nonNegInt(snapshot.localStats.inputTokens) !== undefined
          ? { inputTokens: nonNegInt(snapshot.localStats.inputTokens) }
          : {}),
        ...(nonNegInt(snapshot.localStats.outputTokens) !== undefined
          ? { outputTokens: nonNegInt(snapshot.localStats.outputTokens) }
          : {}),
        ...(nonNegInt(snapshot.localStats.totalTokens) !== undefined
          ? { totalTokens: nonNegInt(snapshot.localStats.totalTokens) }
          : {}),
        ...(nonNegNumber(snapshot.localStats.estimatedCostUsd) !== undefined
          ? { estimatedCostUsd: nonNegNumber(snapshot.localStats.estimatedCostUsd) }
          : {}),
        topModels: snapshot.localStats.topModels.slice(0, SNAPSHOT_LIMITS.maxTopModels).map((m) => ({
          model: truncateText(m.model, SNAPSHOT_LIMITS.maxLabelChars),
          ...(nonNegInt(m.tokens) !== undefined ? { tokens: nonNegInt(m.tokens) } : {}),
          ...(nonNegNumber(m.costUsd) !== undefined ? { costUsd: nonNegNumber(m.costUsd) } : {}),
        })),
      }
    : null;

  const normalizedId = snapshot.harnessId.toLowerCase();
  const shortLabel =
    (normalizedId === "agy" || normalizedId === "antigravity") && snapshot.shortLabel.toLowerCase() === "agy"
      ? "Antigravity"
      : snapshot.shortLabel;

  return {
    harnessId: truncateText(snapshot.harnessId, 40),
    label: truncateText(snapshot.label, SNAPSHOT_LIMITS.maxLabelChars),
    shortLabel: truncateText(shortLabel, 40),
    status: snapshot.status,
    planLabel: snapshot.planLabel ? truncateText(snapshot.planLabel, SNAPSHOT_LIMITS.maxExtraLabelChars) : null,
    sourceLabel: snapshot.sourceLabel ? truncateText(snapshot.sourceLabel, SNAPSHOT_LIMITS.maxExtraLabelChars) : null,
    fetchedAt: normalizeIsoTimestamp(snapshot.fetchedAt),
    isStale: Boolean(snapshot.isStale),
    retryAfterSeconds: nonNegInt(snapshot.retryAfterSeconds) ?? null,
    statusMessage: snapshot.statusMessage
      ? truncateText(snapshot.statusMessage, SNAPSHOT_LIMITS.maxStatusMessageChars)
      : null,
    guidance: snapshot.guidance ? truncateText(snapshot.guidance, SNAPSHOT_LIMITS.maxGuidanceChars) : null,
    pools,
    extra,
    localStats,
  };
}
