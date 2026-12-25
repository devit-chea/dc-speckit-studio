import type {
  AnchorSide,
  DiagramThemeTokens,
  Point2D,
} from "@speckit-studio/canvas-graph";
import type {
  DiagramDensityMode,
  DomainColorToken,
  ErdColumn,
  RelationshipCardinality,
} from "@speckit-studio/client/browser";

export type EdgeRoutingStyle = "bezier" | "step";
export type CrowFootMarkerKind = "one" | "zero-one" | "many" | "zero-many";

export const DOMAIN_TOKEN_ACCENT: Record<DomainColorToken, string> = {
  blue: "var(--color-data-categorical-blue)",
  teal: "var(--color-data-categorical-teal)",
  green: "var(--color-data-categorical-green)",
  amber: "var(--color-data-categorical-orange)",
  purple: "var(--color-data-categorical-purple)",
  pink: "var(--color-data-categorical-pink)",
  coral: "var(--color-data-categorical-red)",
  slate: "var(--color-text-secondary)",
};

export function resolveErdAccentColor(token: DomainColorToken, theme: DiagramThemeTokens): string {
  switch (token) {
    case "blue":
      return theme.accents.blue;
    case "teal":
      return theme.accents.teal;
    case "green":
      return theme.accents.green;
    case "amber":
      return theme.accents.orange;
    case "purple":
      return theme.accents.purple;
    case "pink":
      return theme.accents.pink;
    case "coral":
      return theme.danger;
    case "slate":
    default:
      return theme.accents.slate;
  }
}

export function resolveEffectiveDensity(mode: DiagramDensityMode, zoom: number): "full" | "keys" | "header" {
  if (mode !== "auto") return mode;
  if (zoom < 0.45) return "header";
  if (zoom < 0.75) return "keys";
  return "full";
}

export function resolveEffectiveErdDensity(
  mode: DiagramDensityMode,
  zoomBand: "header" | "keys" | "full",
): "full" | "keys" | "header" {
  return mode !== "auto" ? mode : zoomBand;
}

export function formatErdColumnType(col: ErdColumn): string {
  if (col.precision !== null) {
    return col.scale !== null
      ? `${col.dataType}(${col.precision},${col.scale})`
      : `${col.dataType}(${col.precision})`;
  }
  if (col.length !== null) {
    return `${col.dataType}(${col.length})`;
  }
  return col.dataType;
}

/**
 * Crow's Foot endpoint marker kinds oriented for Parent (source) -> Child (target) edges:
 * - `source` sits on the Parent table edge ("one" side)
 * - `target` sits on the Child table edge ("many" side)
 */
export function resolveCrowFootMarkers(cardinality: RelationshipCardinality): {
  readonly source: CrowFootMarkerKind;
  readonly target: CrowFootMarkerKind;
} {
  switch (cardinality) {
    case "1:1":
      return { source: "one", target: "one" };
    case "0..1:N":
      return { source: "zero-one", target: "zero-many" };
    case "M:N":
      return { source: "many", target: "many" };
    case "1:N":
    default:
      return { source: "one", target: "many" };
  }
}

const PARALLEL_LABEL_ROW_GAP = 32;

/**
 * Computes non-overlapping label coordinates for single and parallel edges so stacked
 * relationship badges always keep clean vertical breathing room.
 */
export function computeCrowFootLabelPosition(params: {
  labelX: number;
  labelY: number;
  sourceSide: AnchorSide;
  parallelOffset: number;
  parallelIndex: number;
  parallelCount: number;
}): Point2D {
  const { labelX, labelY, sourceSide, parallelOffset, parallelIndex, parallelCount } = params;
  if (parallelCount <= 1) {
    return { x: labelX, y: labelY };
  }
  const slot = parallelIndex - (parallelCount - 1) / 2;
  const isVertical = sourceSide === "top" || sourceSide === "bottom";
  if (isVertical) {
    return { x: labelX, y: labelY + slot * PARALLEL_LABEL_ROW_GAP };
  }
  const desiredYShift = slot * PARALLEL_LABEL_ROW_GAP;
  return { x: labelX, y: labelY + (desiredYShift - parallelOffset) };
}

/**
 * Formats compact relationship badge copy for the canvas: shows column names rather than
 * repeating both table names, while falling back to the constraint name when columns are absent.
 */
export function resolveCrowFootBadgeText(params: {
  label: string;
  columnPairLabel: string;
  sourceColumnName?: string;
  targetColumnName?: string;
  cardinality: RelationshipCardinality;
  onDelete: string;
}): {
  primary: string;
  target: string | null;
  tooltip: string;
} {
  const full = params.columnPairLabel || params.label;
  const onDeleteSuffix = params.onDelete && params.onDelete !== "NO ACTION" ? ` · ON DELETE ${params.onDelete}` : "";
  const tooltip = `${full} · ${params.cardinality}${onDeleteSuffix}`;

  if (params.sourceColumnName) {
    const target =
      params.targetColumnName && params.targetColumnName !== params.sourceColumnName
        ? params.targetColumnName
        : null;
    return { primary: params.sourceColumnName, target, tooltip };
  }
  return { primary: params.label || params.columnPairLabel, target: null, tooltip };
}

function sideNormal(side: AnchorSide): { dx: number; dy: number } {
  switch (side) {
    case "left":
      return { dx: -1, dy: 0 };
    case "right":
      return { dx: 1, dy: 0 };
    case "top":
      return { dx: 0, dy: -1 };
    case "bottom":
      return { dx: 0, dy: 1 };
  }
}

/**
 * Pure C1-smooth cubic Bezier fallback with perpendicular landing stubs so Crow's Foot
 * markers sit dead-level against table borders (zero third-party flow library dependency).
 */
export function buildCrowFootBezierPath(params: {
  sourceX: number;
  sourceY: number;
  sourceSide: AnchorSide;
  targetX: number;
  targetY: number;
  targetSide: AnchorSide;
}): { path: string; labelX: number; labelY: number; points: Point2D[] } {
  const { sourceX, sourceY, sourceSide, targetX, targetY, targetSide } = params;
  const dist = Math.hypot(targetX - sourceX, targetY - sourceY);
  const stub = dist >= 64 ? 22 : dist > 20 ? Math.round(Math.max(8, (dist - 16) / 2.5)) : 0;
  const srcN = sideNormal(sourceSide);
  const tgtN = sideNormal(targetSide);

  const sx1 = sourceX + srcN.dx * stub;
  const sy1 = sourceY + srcN.dy * stub;
  const tx1 = targetX + tgtN.dx * stub;
  const ty1 = targetY + tgtN.dy * stub;

  const ctrl = Math.max(24, Math.hypot(tx1 - sx1, ty1 - sy1) * 0.35);
  const c1x = sx1 + srcN.dx * ctrl;
  const c1y = sy1 + srcN.dy * ctrl;
  const c2x = tx1 + tgtN.dx * ctrl;
  const c2y = ty1 + tgtN.dy * ctrl;

  // Evaluate cubic Bezier midpoint at t = 0.5 for label anchor
  const labelX = 0.125 * sx1 + 0.375 * c1x + 0.375 * c2x + 0.125 * tx1;
  const labelY = 0.125 * sy1 + 0.375 * c1y + 0.375 * c2y + 0.125 * ty1;

  const path =
    stub > 0
      ? `M ${sourceX},${sourceY} L ${sx1},${sy1} C ${c1x},${c1y} ${c2x},${c2y} ${tx1},${ty1} L ${targetX},${targetY}`
      : `M ${sourceX},${sourceY} C ${c1x},${c1y} ${c2x},${c2y} ${targetX},${targetY}`;

  const points: Point2D[] =
    stub > 0
      ? [
          { x: sourceX, y: sourceY },
          { x: sx1, y: sy1 },
          { x: labelX, y: labelY },
          { x: tx1, y: ty1 },
          { x: targetX, y: targetY },
        ]
      : [
          { x: sourceX, y: sourceY },
          { x: labelX, y: labelY },
          { x: targetX, y: targetY },
        ];

  return { path, labelX, labelY, points };
}
