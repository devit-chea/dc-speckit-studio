import {
  getSubtypeMeta,
  type ArchitectureElementRecord,
  type CommunicationMode,
  type SdAccentKey,
  type SdIconKey,
} from "@speckit-studio/client/browser";

export type { SdAccentKey };

export type SdConnectorLabelMode = "compact" | "protocol" | "full" | "hover" | "none";

export const SD_ACCENT_VAR: Record<SdAccentKey, string> = {
  blue: "var(--color-data-categorical-blue)",
  teal: "var(--color-data-categorical-teal)",
  green: "var(--color-data-categorical-green)",
  purple: "var(--color-data-categorical-purple)",
  orange: "var(--color-data-categorical-orange)",
  cyan: "var(--color-data-categorical-cyan)",
  pink: "var(--color-data-categorical-pink)",
  slate: "var(--color-text-secondary)",
};

/** Semantic accent key per C4 kind/subtype (shared by cards, catalog rail, and connectors). */
export function resolveElementAccentKey(el: ArchitectureElementRecord): SdAccentKey {
  const meta = getSubtypeMeta(el.subtype);
  if (meta && el.subtype !== "default" && el.subtype !== "other") {
    return meta.accentKey;
  }
  if (el.kind === "actor") return "cyan";
  if (el.kind === "external_system") return "slate";
  if (el.kind === "system") return "blue";
  if (el.kind === "component") return "teal";
  return "blue";
}

/** Astryx semantic categorical accent color per C4 kind/subtype (zero hardcoded hex). */
export function resolveElementAccent(el: ArchitectureElementRecord): string {
  return SD_ACCENT_VAR[resolveElementAccentKey(el)];
}

/** Resolves human-readable element stereotype / kind label for card headers. */
export function resolveElementKindLabel(el: ArchitectureElementRecord): string {
  if (el.customStereotype?.trim()) return el.customStereotype.trim();
  if (el.subtype && el.subtype !== "default") {
    const meta = getSubtypeMeta(el.subtype);
    return meta?.label ?? el.subtype.replace(/_/g, " ");
  }
  return el.kind.replace(/_/g, " ");
}

/** Resolves Lucide registry icon key for an architecture element. */
export function resolveElementIconKey(el: ArchitectureElementRecord): SdIconKey | undefined {
  const meta = getSubtypeMeta(el.subtype);
  if (meta && el.subtype !== "default" && el.subtype !== "other") {
    return meta.iconKey;
  }
  if (el.kind === "actor") return "user";
  if (el.kind === "external_system") return "globe";
  if (el.kind === "system") return "layers";
  if (el.kind === "component") return "cpu";
  return meta?.iconKey;
}

export const SD_EDGE_DASH_LOOP_PERIOD = 16;

/**
 * Dash patterns whose cycle sums (dash + gap) evenly divide SD_EDGE_DASH_LOOP_PERIOD (16px)
 * so animated dash offsets loop infinitely without any jump/jerk.
 */
export const SD_EDGE_DASH_PATTERNS: Record<Exclude<CommunicationMode, "sync">, string> = {
  async: "10 6",
  batch: "3 5",
  streaming: "12 4",
  bidirectional: "6 2",
  pubsub: "8 8",
  offline_sync: "4 4",
  local_ipc: "2 2",
};

/** Numeric Canvas 2D line dash arrays matching SD_EDGE_DASH_PATTERNS. */
export const SD_EDGE_DASH_ARRAYS: Record<Exclude<CommunicationMode, "sync">, readonly number[]> = {
  async: [10, 6],
  batch: [3, 5],
  streaming: [12, 4],
  bidirectional: [6, 2],
  pubsub: [8, 8],
  offline_sync: [4, 4],
  local_ipc: [2, 2],
};

export function shouldShowSdEdgeLabelPill(params: {
  labelMode: SdConnectorLabelMode;
  hasLabelContent: boolean;
  isFocusedEdge: boolean;
  isActive: boolean;
  isDimmed: boolean;
  hasBadges: boolean;
  crossesTrustBoundary: boolean;
}): boolean {
  if (params.labelMode === "none" || !params.hasLabelContent) {
    return false;
  }
  return (
    params.isFocusedEdge ||
    (params.labelMode !== "hover" && !params.isDimmed) ||
    (params.labelMode === "hover" && params.isActive) ||
    params.hasBadges ||
    params.crossesTrustBoundary
  );
}
