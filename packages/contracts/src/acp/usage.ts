export type HarnessUsageStatus =
  | "ok"
  | "partial"
  | "api_key"
  | "unauthenticated"
  | "not_installed"
  | "unsupported"
  | "rate_limited"
  | "error";

export type UsageWindowKind = "5h" | "weekly" | "monthly" | "model" | "credits";
export type UsageDisplayMode = "used" | "remaining";
export type ExtraAllowanceTone = "neutral" | "warning" | "error";

export interface UsageWindow {
  id: string;
  label: string;
  kind: UsageWindowKind;
  usedPercent: number;
  displayMode: UsageDisplayMode;
  resetsAt: string | null;
  valueText?: string;
}

export interface UsagePool {
  id: string;
  label?: string;
  subtitle?: string;
  windows: UsageWindow[];
}

export interface ExtraAllowance {
  label: string;
  value: string;
  detail: string;
  tone?: ExtraAllowanceTone;
}

export interface LocalUsageModelEntry {
  model: string;
  tokens?: number;
  costUsd?: number;
}

export interface LocalUsageSummary {
  periodLabel: string;
  sessions?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  topModels: LocalUsageModelEntry[];
}

export interface HarnessUsageSnapshot {
  harnessId: string;
  label: string;
  shortLabel: string;
  status: HarnessUsageStatus;
  planLabel: string | null;
  sourceLabel: string | null;
  fetchedAt: string | null;
  isStale: boolean;
  retryAfterSeconds: number | null;
  statusMessage: string | null;
  guidance: string | null;
  pools: UsagePool[];
  extra: ExtraAllowance | null;
  localStats: LocalUsageSummary | null;
}

export const SNAPSHOT_LIMITS = {
  maxPools: 8,
  maxWindowsPerPool: 16,
  maxTopModels: 5,
  maxIdChars: 64,
  maxLabelChars: 120,
  maxSubtitleChars: 120,
  maxValueTextChars: 64,
  maxExtraLabelChars: 80,
  maxExtraValueChars: 80,
  maxExtraDetailChars: 200,
  maxPeriodChars: 64,
  maxStatusMessageChars: 240,
  maxGuidanceChars: 300,
  maxSnapshotJsonBytes: 64 * 1024,
} as const;
