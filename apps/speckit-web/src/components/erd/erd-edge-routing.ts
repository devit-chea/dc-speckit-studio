import { AnchorPosition, type AnchorSide } from "@speckit-studio/canvas-graph";
import { pickSdFacingHandles, pickSdSmartHandles, type SdHandleBox } from "../system-design/sd-canvas-state";
import {
  findCollinearEdgeOverlaps,
  findEdgeCardIntersections,
  routeAllSdEdges,
  routeFastDragEdge,
  type BatchEdgeRouteInput,
  type NodeBox,
  type Point2D,
  type RoutedEdgePath,
} from "../system-design/sd-edge-routing";
import { estimateTableNodeHeight } from "./erd-layout";

export type { BatchEdgeRouteInput, NodeBox, Point2D, RoutedEdgePath };
export { findCollinearEdgeOverlaps, findEdgeCardIntersections };

export interface ErdNodeGeometrySnapshot {
  key: string;
  boxById: Map<string, NodeBox>;
  obstacles: NodeBox[];
}

export interface ErdRoutedEdgeEntry {
  handles: { sourceHandle: string; targetHandle: string };
  routed: RoutedEdgePath;
}

const DEFAULT_TABLE_WIDTH = 272;
const DEFAULT_NOTE_WIDTH = 220;
const DEFAULT_NOTE_HEIGHT = 100;

export interface ErdGeometryNodeInput {
  readonly id: string;
  readonly type: "erdTable" | "erdNote" | "erdDomain" | string;
  readonly x: number;
  readonly y: number;
  readonly width?: number;
  readonly height?: number;
  readonly table?: Parameters<typeof estimateTableNodeHeight>[0];
  readonly densityMode?: "auto" | "full" | "keys" | "header";
}

export function handleIdToPosition(handleId: string): AnchorSide {
  if (handleId.endsWith("left")) return AnchorPosition.Left;
  if (handleId.endsWith("right")) return AnchorPosition.Right;
  if (handleId.endsWith("top")) return AnchorPosition.Top;
  return AnchorPosition.Bottom;
}

/**
 * Resolves a table or sticky-note geometry entry into a solid routing obstacle
 * box (excluding background `erdDomain` containers so tables inside domains can
 * route freely across domain interiors).
 */
export function resolveErdObstacleBox(node: ErdGeometryNodeInput): NodeBox | null {
  if (node.type !== "erdTable" && node.type !== "erdNote") return null;

  let width = node.width;
  let height = node.height;

  if (!width || width <= 0 || !height || height <= 0) {
    if (node.type === "erdNote") {
      width = DEFAULT_NOTE_WIDTH;
      height = DEFAULT_NOTE_HEIGHT;
    } else {
      const density = node.densityMode ?? "full";
      width = DEFAULT_TABLE_WIDTH;
      height = node.table ? estimateTableNodeHeight(node.table, density) : 140;
    }
  }

  return {
    id: node.id,
    x: node.x,
    y: node.y,
    width,
    height,
  };
}

/**
 * Builds a stable geometry snapshot keyed by rounded node coordinates & sizes so
 * global orthogonal routing only re-runs when cards move or resize.
 */
export function buildErdNodeGeometrySnapshot(nodes: readonly ErdGeometryNodeInput[]): ErdNodeGeometrySnapshot {
  let key = "";
  const boxById = new Map<string, NodeBox>();
  const obstacles: NodeBox[] = [];

  for (const node of nodes) {
    const box = resolveErdObstacleBox(node);
    if (!box) continue;
    key += `${box.id}:${Math.round(box.x)},${Math.round(box.y)},${Math.round(box.width)},${Math.round(box.height)}|`;
    if (node.type === "erdTable") {
      boxById.set(box.id, box);
    }
    obstacles.push(box);
  }

  return { key, boxById, obstacles };
}

/**
 * Obstacle- and occlusion-aware handle picker for ERD relationships, ensuring
 * connectors never exit/enter tightly stacked faces when a clear side exists.
 */
export function pickErdSmartHandles(
  sourceBox: SdHandleBox,
  targetBox: SdHandleBox,
  obstacles: readonly SdHandleBox[] = [],
): { sourceHandle: string; targetHandle: string } {
  if (sourceBox.id === targetBox.id) {
    return { sourceHandle: "out-right", targetHandle: "in-top" };
  }
  return pickSdSmartHandles(sourceBox, targetBox, obstacles);
}

/** Fast O(1) handle + 3-segment route used exclusively for edges attached to a card being dragged. */
export function routeFastErdDragEdge(params: {
  sourceBox: NodeBox;
  targetBox: NodeBox;
}): ErdRoutedEdgeEntry {
  const handles =
    params.sourceBox.id === params.targetBox.id
      ? { sourceHandle: "out-right", targetHandle: "in-top" }
      : pickSdFacingHandles(params.sourceBox, params.targetBox);
  const routed = routeFastDragEdge({
    sourceBox: params.sourceBox,
    targetBox: params.targetBox,
    sourceSide: handleIdToPosition(handles.sourceHandle),
    targetSide: handleIdToPosition(handles.targetHandle),
  });
  return { handles, routed };
}

export interface ErdRelationshipRouteSpec {
  id: string;
  parentId: string;
  childId: string;
}

/**
 * Globally routes all visible ERD relationships with multi-port distribution,
 * obstacle avoidance (1/3/5-segment lanes + visibility-grid orthogonal A* fallback),
 * wire-to-wire separation, and semicircular crossing bridge hops.
 */
export function routeAllErdEdges(
  relationships: readonly ErdRelationshipRouteSpec[],
  boxById: ReadonlyMap<string, NodeBox>,
  obstacles: readonly NodeBox[],
): Map<string, ErdRoutedEdgeEntry> {
  const handleByRelId = new Map<string, { sourceHandle: string; targetHandle: string }>();
  const routeInputs: BatchEdgeRouteInput[] = [];

  for (const rel of relationships) {
    const srcBox = boxById.get(rel.parentId);
    const tgtBox = boxById.get(rel.childId);
    if (!srcBox || !tgtBox) continue;

    const handles = pickErdSmartHandles(srcBox, tgtBox, obstacles);
    handleByRelId.set(rel.id, handles);
    routeInputs.push({
      id: rel.id,
      sourceId: rel.parentId,
      targetId: rel.childId,
      sourceSide: handleIdToPosition(handles.sourceHandle),
      targetSide: handleIdToPosition(handles.targetHandle),
      // ERD badges appear on hover/selection so resting wires don't reserve oversized label lanes
      hasLabel: false,
    });
  }

  const routedById = routeAllSdEdges(routeInputs, obstacles);
  const result = new Map<string, ErdRoutedEdgeEntry>();
  for (const rel of relationships) {
    const routed = routedById.get(rel.id);
    const handles = handleByRelId.get(rel.id);
    if (routed && handles) {
      result.set(rel.id, { handles, routed });
    }
  }
  return result;
}

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Renders a softer, smoothly curved SVG path strictly inside an obstacle-free
 * orthogonal polyline corridor. Keeps perpendicular port landing stubs intact
 * so Crow's Foot markers always sit squarely against table borders and corners
 * never bulge into neighboring cards.
 */
export function buildObstacleSafeCurvedPath(points: readonly Point2D[], maxCornerRadius = 22): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${roundCoord(points[0]!.x)} ${roundCoord(points[0]!.y)}`;
  if (points.length === 2) {
    return `M ${roundCoord(points[0]!.x)} ${roundCoord(points[0]!.y)} L ${roundCoord(points[1]!.x)} ${roundCoord(points[1]!.y)}`;
  }

  let d = `M ${roundCoord(points[0]!.x)} ${roundCoord(points[0]!.y)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    const next = points[i + 1]!;

    const dx1 = cur.x - prev.x;
    const dy1 = cur.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);
    const dx2 = next.x - cur.x;
    const dy2 = next.y - cur.y;
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 0.5 || len2 < 0.5) {
      d += ` L ${roundCoord(cur.x)} ${roundCoord(cur.y)}`;
      continue;
    }

    // Reserve at least 14px straight landing stub at source/target ends for Crow's Foot markers
    const avail1 = i === 1 ? Math.max(0, len1 - 14) : len1 * 0.45;
    const avail2 = i === points.length - 2 ? Math.max(0, len2 - 14) : len2 * 0.45;
    const r = Math.min(maxCornerRadius, avail1, avail2);

    if (r < 2) {
      d += ` L ${roundCoord(cur.x)} ${roundCoord(cur.y)}`;
      continue;
    }

    const beforeX = cur.x - (dx1 / len1) * r;
    const beforeY = cur.y - (dy1 / len1) * r;
    const afterX = cur.x + (dx2 / len2) * r;
    const afterY = cur.y + (dy2 / len2) * r;
    d += ` L ${roundCoord(beforeX)} ${roundCoord(beforeY)} Q ${roundCoord(cur.x)} ${roundCoord(cur.y)} ${roundCoord(afterX)} ${roundCoord(afterY)}`;
  }

  const last = points[points.length - 1]!;
  d += ` L ${roundCoord(last.x)} ${roundCoord(last.y)}`;
  return d;
}
