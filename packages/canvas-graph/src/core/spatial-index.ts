import {
  getNodeHandlePosition,
  type AnchorSide,
  type DiagramEdgeEntry,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
  type HitTarget,
  type Point2D,
  type Rect,
} from "./types.js";

const CELL_SIZE = 256;
const CELL_BIAS = 32_768;
const CELL_STRIDE = 65_536;
const MAX_CELLS_PER_INSERT = 4096;
const HANDLE_SIDES: readonly AnchorSide[] = ["left", "right", "top", "bottom"];

function cellKey(cx: number, cy: number): number {
  return (cx + CELL_BIAS) * CELL_STRIDE + (cy + CELL_BIAS);
}

function isFiniteRect(rect: Rect): boolean {
  return (
    Number.isFinite(rect.x) &&
    Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height)
  );
}

function sanitizeRect(rect: Rect): Rect | null {
  if (!isFiniteRect(rect)) return null;
  return {
    x: rect.x,
    y: rect.y,
    width: Math.max(0, rect.width),
    height: Math.max(0, rect.height),
  };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  const aw = Math.max(0, a.width);
  const ah = Math.max(0, a.height);
  const bw = Math.max(0, b.width);
  const bh = Math.max(0, b.height);
  return a.x <= b.x + bw && a.x + aw >= b.x && a.y <= b.y + bh && a.y + ah >= b.y;
}

export function pointInRect(pt: Point2D, rect: Rect, pad = 0): boolean {
  const rw = Math.max(0, rect.width);
  const rh = Math.max(0, rect.height);
  return (
    pt.x >= rect.x - pad &&
    pt.x <= rect.x + rw + pad &&
    pt.y >= rect.y - pad &&
    pt.y <= rect.y + rh + pad
  );
}

export function distanceToSegmentSq(pt: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    const ex = pt.x - a.x;
    const ey = pt.y - a.y;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  const ex = pt.x - projX;
  const ey = pt.y - projY;
  return ex * ex + ey * ey;
}

export function distanceToPolylineSq(pt: Point2D, points: readonly Point2D[]): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (points.length === 1) {
    const dx = pt.x - points[0]!.x;
    const dy = pt.y - points[0]!.y;
    return dx * dx + dy * dy;
  }
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < points.length; i++) {
    const d = distanceToSegmentSq(pt, points[i - 1]!, points[i]!);
    if (d < best) best = d;
  }
  return best;
}

export interface VisibleSceneSlice {
  readonly nodeIndices: readonly number[];
  readonly edgeIndices: readonly number[];
}

export interface HitTestOptions<TNodeData, TEdgeData> {
  readonly hoveredNodeId: string | null;
  readonly selectedNodeIds: ReadonlySet<string>;
  readonly allowHandles: boolean;
  readonly delegate: DiagramRendererDelegate<TNodeData, TEdgeData>;
  readonly includeDimmedEdges?: boolean;
}

/**
 * 256px uniform spatial hash grid indexing nodes and every routed connector segment + label pill.
 * Guarantees detoured edges with off-screen endpoints remain visible & hittable whenever any segment crosses the viewport.
 */
export class SpatialGrid<TNodeData = unknown, TEdgeData = unknown> {
  private readonly scene: DiagramScene<TNodeData, TEdgeData>;
  public readonly nodeBuckets = new Map<number, number[]>();
  public readonly edgeBuckets = new Map<number, number[]>();
  private readonly nodeStamps: Int32Array;
  private readonly edgeStamps: Int32Array;
  private stamp = 0;

  constructor(scene: DiagramScene<TNodeData, TEdgeData>) {
    this.scene = scene;
    this.nodeStamps = new Int32Array(scene.nodes.length);
    this.edgeStamps = new Int32Array(scene.edges.length);

    // Deduplicate duplicate node IDs (last entry wins) while preserving indices
    const lastNodeIndexById = new Map<string, number>();
    for (let i = 0; i < scene.nodes.length; i++) {
      lastNodeIndexById.set(scene.nodes[i]!.id, i);
    }

    for (let i = 0; i < scene.nodes.length; i++) {
      const n = scene.nodes[i]!;
      if (lastNodeIndexById.get(n.id) !== i) continue;
      const safe = sanitizeRect(n);
      if (!safe) continue;
      this.insertRect(this.nodeBuckets, safe.x, safe.y, safe.x + safe.width, safe.y + safe.height, i);
    }

    const lastEdgeIndexById = new Map<string, number>();
    for (let i = 0; i < scene.edges.length; i++) {
      lastEdgeIndexById.set(scene.edges[i]!.id, i);
    }

    for (let i = 0; i < scene.edges.length; i++) {
      const e = scene.edges[i]!;
      if (lastEdgeIndexById.get(e.id) !== i) continue;
      const pts = e.points;
      if (pts.length >= 2) {
        for (let s = 1; s < pts.length; s++) {
          const a = pts[s - 1]!;
          const b = pts[s]!;
          if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
            continue;
          }
          const minX = Math.min(a.x, b.x) - 16;
          const minY = Math.min(a.y, b.y) - 16;
          const maxX = Math.max(a.x, b.x) + 16;
          const maxY = Math.max(a.y, b.y) + 16;
          this.insertRect(this.edgeBuckets, minX, minY, maxX, maxY, i);
        }
      } else {
        const safeBbox = sanitizeRect(e.bbox);
        if (safeBbox) {
          this.insertRect(
            this.edgeBuckets,
            safeBbox.x,
            safeBbox.y,
            safeBbox.x + safeBbox.width,
            safeBbox.y + safeBbox.height,
            i,
          );
        }
      }

      if (e.labelRect) {
        const safeLabel = sanitizeRect(e.labelRect);
        if (safeLabel) {
          this.insertRect(
            this.edgeBuckets,
            safeLabel.x,
            safeLabel.y,
            safeLabel.x + safeLabel.width,
            safeLabel.y + safeLabel.height,
            i,
          );
        }
      }
    }
  }

  private insertRect(
    buckets: Map<number, number[]>,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    index: number,
  ): void {
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      return;
    }
    const cx0 = Math.floor(Math.min(minX, maxX) / CELL_SIZE);
    const cy0 = Math.floor(Math.min(minY, maxY) / CELL_SIZE);
    const cx1 = Math.floor(Math.max(minX, maxX) / CELL_SIZE);
    const cy1 = Math.floor(Math.max(minY, maxY) / CELL_SIZE);
    const span = (cx1 - cx0 + 1) * (cy1 - cy0 + 1);
    if (span <= 0 || span > MAX_CELLS_PER_INSERT) return;

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cellKey(cx, cy);
        let bucket = buckets.get(key);
        if (!bucket) {
          bucket = [];
          buckets.set(key, bucket);
        }
        if (bucket[bucket.length - 1] !== index) {
          bucket.push(index);
        }
      }
    }
  }

  private nextStamp(): number {
    this.stamp += 1;
    if (this.stamp >= 0x7fff_ff00) {
      this.nodeStamps.fill(0);
      this.edgeStamps.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  public queryVisible(worldBounds: Rect): VisibleSceneSlice {
    const safeBounds = sanitizeRect(worldBounds);
    if (!safeBounds) {
      return { nodeIndices: [], edgeIndices: [] };
    }
    const stamp = this.nextStamp();
    const nodeIndices: number[] = [];
    const edgeIndices: number[] = [];

    const cx0 = Math.floor(safeBounds.x / CELL_SIZE);
    const cy0 = Math.floor(safeBounds.y / CELL_SIZE);
    const cx1 = Math.floor((safeBounds.x + safeBounds.width) / CELL_SIZE);
    const cy1 = Math.floor((safeBounds.y + safeBounds.height) / CELL_SIZE);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const key = cellKey(cx, cy);

        const nBucket = this.nodeBuckets.get(key);
        if (nBucket) {
          for (let i = 0; i < nBucket.length; i++) {
            const idx = nBucket[i]!;
            if (this.nodeStamps[idx] === stamp) continue;
            this.nodeStamps[idx] = stamp;
            const node = this.scene.nodes[idx]!;
            if (rectsIntersect(node, safeBounds)) {
              nodeIndices.push(idx);
            }
          }
        }

        const eBucket = this.edgeBuckets.get(key);
        if (eBucket) {
          for (let i = 0; i < eBucket.length; i++) {
            const idx = eBucket[i]!;
            if (this.edgeStamps[idx] === stamp) continue;
            this.edgeStamps[idx] = stamp;
            const edge = this.scene.edges[idx]!;
            if (rectsIntersect(edge.bbox, safeBounds) || (edge.labelRect && rectsIntersect(edge.labelRect, safeBounds))) {
              edgeIndices.push(idx);
            }
          }
        }
      }
    }

    nodeIndices.sort((a, b) => a - b);
    edgeIndices.sort((a, b) => a - b);
    return { nodeIndices, edgeIndices };
  }

  public hitTest(worldPt: Point2D, cameraZoom: number, opts: HitTestOptions<TNodeData, TEdgeData>): HitTarget {
    if (!Number.isFinite(worldPt.x) || !Number.isFinite(worldPt.y)) {
      return { kind: "none" };
    }
    const safeZoom = Math.max(0.1, Number.isFinite(cameraZoom) ? cameraZoom : 1);
    const hitRadiusWorld = Math.max(8, 10 / safeZoom);
    const handleRadiusWorld = Math.max(8, 10 / safeZoom);

    // 1. Check handles on hovered or selected connectable nodes first (can protrude outside node box)
    if (opts.allowHandles) {
      const candidateIds = new Set<string>(opts.selectedNodeIds);
      if (opts.hoveredNodeId) candidateIds.add(opts.hoveredNodeId);
      let bestHandle: { nodeId: string; side: AnchorSide; distSq: number } | null = null;
      const handleRadSq = handleRadiusWorld * handleRadiusWorld;

      for (const id of candidateIds) {
        const node = this.scene.nodeById.get(id);
        if (!node || !node.connectable) continue;
        for (const side of HANDLE_SIDES) {
          const hp = getNodeHandlePosition(node, side);
          const dx = worldPt.x - hp.x;
          const dy = worldPt.y - hp.y;
          const distSq = dx * dx + dy * dy;
          if (distSq <= handleRadSq && (!bestHandle || distSq < bestHandle.distSq)) {
            bestHandle = { nodeId: node.id, side, distSq };
          }
        }
      }
      if (bestHandle) {
        return { kind: "handle", nodeId: bestHandle.nodeId, side: bestHandle.side };
      }
    }

    const queryBox: Rect = {
      x: worldPt.x - hitRadiusWorld,
      y: worldPt.y - hitRadiusWorld,
      width: hitRadiusWorld * 2,
      height: hitRadiusWorld * 2,
    };
    const { nodeIndices, edgeIndices } = this.queryVisible(queryBox);

    // Separate non-container nodes vs background containers, sorted by descending zIndex then draw order
    const regularNodes: Array<{ idx: number; node: DiagramNodeEntry<TNodeData> }> = [];
    const containers: Array<{ idx: number; node: DiagramNodeEntry<TNodeData> }> = [];
    for (const idx of nodeIndices) {
      const node = this.scene.nodes[idx]!;
      if (!pointInRect(worldPt, node)) continue;
      if (node.isContainer) {
        containers.push({ idx, node });
      } else {
        regularNodes.push({ idx, node });
      }
    }
    const sortTopFirst = (
      a: { idx: number; node: DiagramNodeEntry<TNodeData> },
      b: { idx: number; node: DiagramNodeEntry<TNodeData> },
    ) => b.node.zIndex - a.node.zIndex || b.idx - a.idx;
    regularNodes.sort(sortTopFirst);
    containers.sort(sortTopFirst);

    // 2. Active node action rects (e.g., drill-down icon button) on top-most hit node
    if (regularNodes.length > 0 && opts.delegate.getNodeActionRects) {
      const topNode = regularNodes[0]!.node;
      const actions = opts.delegate.getNodeActionRects(topNode);
      for (const action of actions) {
        if (pointInRect(worldPt, action.rect, 2)) {
          return { kind: "node-action", nodeId: topNode.id, actionId: action.actionId, cursor: action.cursor };
        }
      }
    }

    // 3. Top-most regular node
    if (regularNodes.length > 0) {
      return { kind: "node", nodeId: regularNodes[0]!.node.id };
    }

    // 4. Visible connector label pills (focused/active edges win ties; optionally fall back to dimmed edges)
    const findBestLabelEdge = (allowDimmed: boolean): DiagramEdgeEntry<TEdgeData> | null => {
      let bestLabelEdge: DiagramEdgeEntry<TEdgeData> | null = null;
      let bestLabelFocused = false;
      for (const idx of edgeIndices) {
        const edge = this.scene.edges[idx]!;
        if (!edge.interactive || !edge.labelRect) continue;
        const isDimmed = opts.delegate.isEdgeDimmed(edge);
        if (allowDimmed ? !isDimmed : isDimmed) continue;
        if (!opts.delegate.isEdgeLabelVisible(edge)) continue;
        if (!pointInRect(worldPt, edge.labelRect, 2)) continue;
        const focused = opts.delegate.isEdgeFocused(edge);
        if (
          !bestLabelEdge ||
          (focused && !bestLabelFocused) ||
          (focused === bestLabelFocused && edge.zIndex >= bestLabelEdge.zIndex)
        ) {
          bestLabelEdge = edge;
          bestLabelFocused = focused;
        }
      }
      return bestLabelEdge;
    };

    const bestLabelEdge =
      findBestLabelEdge(false) ?? (opts.includeDimmedEdges ? findBestLabelEdge(true) : null);
    if (bestLabelEdge) {
      return { kind: "edge-label", edgeId: bestLabelEdge.id };
    }

    // 5. Closest connector polyline within zoom-normalized corridor (non-dimmed preferred, dimmed optional)
    const hitRadSq = hitRadiusWorld * hitRadiusWorld;
    const findBestPolylineEdge = (allowDimmed: boolean): DiagramEdgeEntry<TEdgeData> | null => {
      let bestEdge: DiagramEdgeEntry<TEdgeData> | null = null;
      let bestEdgeDistSq = Number.POSITIVE_INFINITY;
      let bestEdgeFocused = false;

      for (const idx of edgeIndices) {
        const edge = this.scene.edges[idx]!;
        if (!edge.interactive) continue;
        const isDimmed = opts.delegate.isEdgeDimmed(edge);
        if (allowDimmed ? !isDimmed : isDimmed) continue;
        const distSq = distanceToPolylineSq(worldPt, edge.points);
        if (distSq > hitRadSq) continue;
        const focused = opts.delegate.isEdgeFocused(edge);
        const distTieEps = (3 / safeZoom) * (3 / safeZoom);
        if (
          !bestEdge ||
          distSq + distTieEps < bestEdgeDistSq ||
          (Math.abs(distSq - bestEdgeDistSq) <= distTieEps && focused && !bestEdgeFocused) ||
          (Math.abs(distSq - bestEdgeDistSq) <= distTieEps && focused === bestEdgeFocused && distSq < bestEdgeDistSq)
        ) {
          bestEdge = edge;
          bestEdgeDistSq = distSq;
          bestEdgeFocused = focused;
        }
      }
      return bestEdge;
    };

    const bestEdge =
      findBestPolylineEdge(false) ?? (opts.includeDimmedEdges ? findBestPolylineEdge(true) : null);
    if (bestEdge) {
      return { kind: "edge", edgeId: bestEdge.id };
    }

    // 6. Background containers (boundaries / frames)
    if (containers.length > 0) {
      return { kind: "container", nodeId: containers[0]!.node.id };
    }

    return { kind: "none" };
  }
}

export function createSpatialGrid<TNodeData, TEdgeData>(
  scene: DiagramScene<TNodeData, TEdgeData>,
): SpatialGrid<TNodeData, TEdgeData> {
  return new SpatialGrid(scene);
}
