import type { ConfigChoice, SessionConfigOption, StopReason } from "./types";

/** Metadata captured per assistant response for `ChatMessageMetadata`. */
export interface AgentResponseMeta {
  /** Human-readable model label used for this response (from ACP `configOptions` or chunk `_meta`). */
  model?: string;
  /** Elapsed time from `turn_started` to `turn_ended` in milliseconds (live turns only). */
  durationMs?: number;
  /** How the turn ended (used to show error status when a turn failed after partial output). */
  stopReason?: StopReason;
}

function findModelSelectOption(
  configOptions: readonly SessionConfigOption[],
): Extract<SessionConfigOption, { type: "select" }> | null {
  const byCategory = configOptions.find(
    (option): option is Extract<SessionConfigOption, { type: "select" }> =>
      option.type === "select" && option.category === "model",
  );
  if (byCategory) return byCategory;
  return (
    configOptions.find(
      (option): option is Extract<SessionConfigOption, { type: "select" }> =>
        option.type === "select" && option.id.toLowerCase() === "model",
    ) ?? null
  );
}

function findChoiceByValue(
  option: Extract<SessionConfigOption, { type: "select" }>,
  value: string,
): ConfigChoice | null {
  for (const entry of option.options) {
    if ("group" in entry) {
      const match = entry.options.find((choice) => choice.value === value);
      if (match) return match;
    } else if (entry.value === value) {
      return entry;
    }
  }
  return null;
}

/**
 * Resolves the human-readable label of the currently selected model from ACP `configOptions`.
 * Falls back to the raw `currentValue` when the harness does not list a matching option label.
 */
export function resolveActiveModelLabel(configOptions: readonly SessionConfigOption[]): string | null {
  const modelOption = findModelSelectOption(configOptions);
  if (!modelOption) return null;
  const choice = findChoiceByValue(modelOption, modelOption.currentValue);
  const label = (choice?.name || choice?.value || modelOption.currentValue).trim();
  return label.length > 0 ? label : null;
}

/**
 * Reads an explicit per-message model hint from ACP `_meta`, resolving raw model IDs
 * against the session's model choices when possible so the label stays human-readable.
 */
export function extractModelFromMeta(
  meta: Record<string, unknown> | null | undefined,
  configOptions: readonly SessionConfigOption[] = [],
): string | null {
  if (!meta || typeof meta !== "object") return null;
  const candidates = [meta.modelName, meta.model, meta.modelId];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const modelOption = findModelSelectOption(configOptions);
    if (modelOption) {
      const choice = findChoiceByValue(modelOption, trimmed);
      if (choice?.name.trim()) return choice.name.trim();
    }
    return trimmed;
  }
  return null;
}

/** Elapsed milliseconds between two ISO timestamps; returns `undefined` unless strictly positive. */
export function computeDurationMs(startedAt: string | null | undefined, endedAt: string | null | undefined): number | undefined {
  if (!startedAt || !endedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return undefined;
  const delta = end - start;
  return delta > 0 ? delta : undefined;
}

/** Compact duration label for a finished agent response (`<1s`, `4.2s`, `18s`, `1m 12s`). */
export function formatResponseDuration(durationMs: number | undefined): string | null {
  if (durationMs === undefined || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  if (durationMs < 1_000) return "<1s";
  if (durationMs < 9_950) {
    return `${(durationMs / 1_000).toFixed(1).replace(/\.0$/, "")}s`;
  }
  const totalSeconds = Math.round(durationMs / 1_000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
}

/** Single-line summary combining model used and response duration for `ChatMessageMetadata`. */
export function formatResponseMetadataSummary(meta: Pick<AgentResponseMeta, "model" | "durationMs">): string | null {
  const parts: string[] = [];
  const model = meta.model?.trim();
  if (model) parts.push(model);
  const duration = formatResponseDuration(meta.durationMs);
  if (duration) parts.push(duration);
  return parts.length > 0 ? parts.join(" · ") : null;
}
