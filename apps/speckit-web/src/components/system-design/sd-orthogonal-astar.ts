import { AnchorPosition, type AnchorSide } from "@speckit-studio/canvas-graph";

const Position = AnchorPosition;
type Position = AnchorSide;

export interface AStarNodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AStarPoint {
  x: number;
  y: number;
}

export interface AStarHSegment {
  edgeId?: string;
  y: number;
  minX: number;
  maxX: number;
}

export interface AStarVSegment {
  edgeId?: string;
  x: number;
  minY: number;
  maxY: number;
}

// 0: Right (+x), 1: Left (-x), 2: Down (+y), 3: Up (-y)
const DIR_DX = [1, -1, 0, 0] as const;
const DIR_DY = [0, 0, 1, -1] as const;
const OPPOSITE_DIR = [1, 0, 3, 2] as const;

const MIN_PORT_STUB = 16;
const STUB_BASE = 26;
const DETOUR_MARGIN = 38;
const LANE_SPACING = 16;
const BEND_PENALTY = 65;
const SOFT_CLEARANCE_PAD = 18;
const SOFT_CLEARANCE_PENALTY = 45;
const MAX_EXPANSIONS = 18_000;

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

function sideToOutwardDir(side: Position): number {
  if (side === Position.Right) return 0;
  if (side === Position.Left) return 1;
  if (side === Position.Bottom) return 2;
  return 3; // Position.Top
}

function segHitsBoxHorizontal(x1: number, x2: number, y: number, box: AStarNodeBox, pad: number): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  return (
    maxX > box.x - pad &&
    minX < box.x + box.width + pad &&
    y > box.y - pad &&
    y < box.y + box.height + pad
  );
}

function segHitsBoxVertical(x: number, y1: number, y2: number, box: AStarNodeBox, pad: number): boolean {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return (
    x > box.x - pad &&
    x < box.x + box.width + pad &&
    maxY > box.y - pad &&
    minY < box.y + box.height + pad
  );
}

/** Measures the exact open distance from a port along its outward normal ray to the nearest blocking box. */
export function computePortRayClearance(
  pt: AStarPoint,
  side: Position,
  boxes: readonly AStarNodeBox[],
  lateralPad = 2,
): number {
  let minDist = Number.POSITIVE_INFINITY;
  if (side === Position.Right || side === Position.Left) {
    for (const b of boxes) {
      if (pt.y <= b.y - lateralPad || pt.y >= b.y + b.height + lateralPad) continue;
      if (side === Position.Right) {
        if (b.x + b.width <= pt.x - 1) continue;
        const d = Math.max(0, b.x - pt.x);
        if (d < minDist) minDist = d;
      } else {
        if (b.x >= pt.x + 1) continue;
        const d = Math.max(0, pt.x - (b.x + b.width));
        if (d < minDist) minDist = d;
      }
    }
    return minDist;
  }

  for (const b of boxes) {
    if (pt.x <= b.x - lateralPad || pt.x >= b.x + b.width + lateralPad) continue;
    if (side === Position.Bottom) {
      if (b.y + b.height <= pt.y - 1) continue;
      const d = Math.max(0, b.y - pt.y);
      if (d < minDist) minDist = d;
    } else {
      if (b.y >= pt.y + 1) continue;
      const d = Math.max(0, pt.y - (b.y + b.height));
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

class MinHeap {
  private readonly ids: number[] = [];
  private readonly priorities: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  push(id: number, priority: number): void {
    const ids = this.ids;
    const prios = this.priorities;
    let idx = ids.length;
    ids.push(id);
    prios.push(priority);
    while (idx > 0) {
      const parent = (idx - 1) >> 1;
      if (prios[parent]! <= priority) break;
      ids[idx] = ids[parent]!;
      prios[idx] = prios[parent]!;
      idx = parent;
    }
    ids[idx] = id;
    prios[idx] = priority;
  }

  pop(): { id: number; priority: number } | undefined {
    const ids = this.ids;
    const prios = this.priorities;
    const n = ids.length;
    if (n === 0) return undefined;
    const topId = ids[0]!;
    const topPrio = prios[0]!;
    const lastId = ids.pop()!;
    const lastPrio = prios.pop()!;
    const len = ids.length;
    if (len > 0) {
      let idx = 0;
      while (true) {
        const left = (idx << 1) + 1;
        const right = left + 1;
        let smallest = idx;
        let smallestPrio = lastPrio;
        if (left < len && prios[left]! < smallestPrio) {
          smallest = left;
          smallestPrio = prios[left]!;
        }
        if (right < len && prios[right]! < smallestPrio) {
          smallest = right;
        }
        if (smallest === idx) break;
        ids[idx] = ids[smallest]!;
        prios[idx] = prios[smallest]!;
        idx = smallest;
      }
      ids[idx] = lastId;
      prios[idx] = lastPrio;
    }
    return { id: topId, priority: topPrio };
  }
}

function buildGridAxis(
  required: readonly number[],
  candidates: readonly number[],
  maxCoords = 110,
): number[] {
  const reqSorted = [...required].map(roundCoord).sort((a, b) => a - b);
  const all = [...reqSorted, ...candidates.map(roundCoord)].sort((a, b) => a - b);

  const isRequired = (val: number) => reqSorted.some((r) => Math.abs(r - val) < 0.01);

  const compact = (mergeEps: number): number[] => {
    const out: number[] = [];
    for (const v of all) {
      if (!Number.isFinite(v)) continue;
      if (out.length === 0) {
        out.push(v);
        continue;
      }
      const prev = out[out.length - 1]!;
      if (Math.abs(v - prev) < 0.01) continue;
      if (isRequired(v)) {
        // Never drop an anchor; replace a non-anchor neighbor if too close
        if (v - prev < mergeEps && !isRequired(prev)) {
          out[out.length - 1] = v;
        } else {
          out.push(v);
        }
        continue;
      }
      if (v - prev >= mergeEps) {
        out.push(v);
      }
    }
    return out;
  };

  let axis = compact(2);
  if (axis.length > maxCoords) axis = compact(5);
  if (axis.length > maxCoords) axis = compact(10);
  return axis;
}

function simplifyOrthogonalPolyline(raw: readonly AStarPoint[]): AStarPoint[] {
  if (raw.length < 2) return [...raw];
  const deduped: AStarPoint[] = [raw[0]!];
  for (let i = 1; i < raw.length; i++) {
    const prev = deduped[deduped.length - 1]!;
    const cur = raw[i]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.25) continue;
    deduped.push(cur);
  }
  if (deduped.length < 2) return deduped;

  const clean: AStarPoint[] = [deduped[0]!];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = clean[clean.length - 1]!;
    const cur = deduped[i]!;
    const next = deduped[i + 1]!;
    const sameX = Math.abs(prev.x - cur.x) < 0.25 && Math.abs(cur.x - next.x) < 0.25;
    const sameY = Math.abs(prev.y - cur.y) < 0.25 && Math.abs(cur.y - next.y) < 0.25;
    if (sameX || sameY) continue;
    clean.push(cur);
  }
  clean.push(deduped[deduped.length - 1]!);
  return clean;
}

function runGridAStarWithClearance(params: {
  edgeId?: string;
  sx: number;
  sy: number;
  sourceSide: Position;
  tx: number;
  ty: number;
  targetSide: Position;
  srcBox?: AStarNodeBox;
  tgtBox?: AStarNodeBox;
  otherBoxes: readonly AStarNodeBox[];
  obstacles: readonly AStarNodeBox[];
  usedH: readonly AStarHSegment[];
  usedV: readonly AStarVSegment[];
  pad: number;
}): AStarPoint[] | null {
  const {
    edgeId,
    sx,
    sy,
    sourceSide,
    tx,
    ty,
    targetSide,
    srcBox,
    tgtBox,
    otherBoxes,
    obstacles,
    usedH,
    usedV,
    pad,
  } = params;

  const startDir = sideToOutwardDir(sourceSide);
  const targetOutwardDir = sideToOutwardDir(targetSide);
  const targetInwardDir = OPPOSITE_DIR[targetOutwardDir]!;

  const boxesBlockingStart = obstacles.filter((b) => b.id !== srcBox?.id);
  const boxesBlockingEnd = obstacles.filter((b) => b.id !== tgtBox?.id);
  const srcClear = computePortRayClearance({ x: sx, y: sy }, sourceSide, boxesBlockingStart, pad);
  const tgtClear = computePortRayClearance({ x: tx, y: ty }, targetSide, boxesBlockingEnd, pad);

  if (srcClear <= pad + 0.5 || tgtClear <= pad + 0.5) {
    return null;
  }

  const startStub =
    srcClear < MIN_PORT_STUB + pad + 1
      ? Math.max(pad + 0.5, Math.min(MIN_PORT_STUB, srcClear / 2))
      : MIN_PORT_STUB;
  const endStub =
    tgtClear < MIN_PORT_STUB + pad + 1
      ? Math.max(pad + 0.5, Math.min(MIN_PORT_STUB, tgtClear / 2))
      : MIN_PORT_STUB;

  const startX = roundCoord(sx + DIR_DX[startDir]! * startStub);
  const startY = roundCoord(sy + DIR_DY[startDir]! * startStub);
  const endX = roundCoord(tx + DIR_DX[targetOutwardDir]! * endStub);
  const endY = roundCoord(ty + DIR_DY[targetOutwardDir]! * endStub);

  // Verify the two port stubs themselves do not clip any non-owner card
  const stubHits = (a: AStarPoint, b: AStarPoint, boxes: readonly AStarNodeBox[]): boolean => {
    const isH = Math.abs(a.y - b.y) < 0.5;
    for (const box of boxes) {
      if (isH ? segHitsBoxHorizontal(a.x, b.x, a.y, box, pad) : segHitsBoxVertical(a.x, a.y, b.y, box, pad)) {
        return true;
      }
    }
    return false;
  };
  if (stubHits({ x: sx, y: sy }, { x: startX, y: startY }, boxesBlockingStart)) return null;
  if (stubHits({ x: endX, y: endY }, { x: tx, y: ty }, boxesBlockingEnd)) return null;

  // Build visibility grid coordinates from obstacle shoulders, corridor centerlines, and perimeter lanes
  const candX: number[] = [];
  const candY: number[] = [];
  if (DIR_DX[startDir] !== 0) candX.push(sx + DIR_DX[startDir]! * STUB_BASE);
  if (DIR_DY[startDir] !== 0) candY.push(sy + DIR_DY[startDir]! * STUB_BASE);
  if (DIR_DX[targetOutwardDir] !== 0) candX.push(tx + DIR_DX[targetOutwardDir]! * STUB_BASE);
  if (DIR_DY[targetOutwardDir] !== 0) candY.push(ty + DIR_DY[targetOutwardDir]! * STUB_BASE);

  const edgeXs: number[] = [];
  const edgeYs: number[] = [];
  let minX = Math.min(sx, tx, startX, endX);
  let maxX = Math.max(sx, tx, startX, endX);
  let minY = Math.min(sy, ty, startY, endY);
  let maxY = Math.max(sy, ty, startY, endY);

  for (const b of obstacles) {
    const left = b.x;
    const right = b.x + b.width;
    const top = b.y;
    const bottom = b.y + b.height;
    minX = Math.min(minX, left);
    maxX = Math.max(maxX, right);
    minY = Math.min(minY, top);
    maxY = Math.max(maxY, bottom);

    edgeXs.push(left, right);
    edgeYs.push(top, bottom);

    candX.push(left - pad - 1, right + pad + 1);
    candY.push(top - pad - 1, bottom + pad + 1);
    if (DETOUR_MARGIN > pad + 4) {
      candX.push(left - DETOUR_MARGIN, right + DETOUR_MARGIN);
      candY.push(top - DETOUR_MARGIN, bottom + DETOUR_MARGIN);
    }
  }

  // Exact midpoints of every gap between obstacle boundaries so narrow corridors always have a centered lane
  edgeXs.sort((a, b) => a - b);
  for (let i = 0; i < edgeXs.length - 1; i++) {
    const gap = edgeXs[i + 1]! - edgeXs[i]!;
    if (gap >= pad * 2 + 1) candX.push((edgeXs[i]! + edgeXs[i + 1]!) / 2);
  }
  edgeYs.sort((a, b) => a - b);
  for (let i = 0; i < edgeYs.length - 1; i++) {
    const gap = edgeYs[i + 1]! - edgeYs[i]!;
    if (gap >= pad * 2 + 1) candY.push((edgeYs[i]! + edgeYs[i + 1]!) / 2);
  }

  // Outer perimeter tracks around the entire diagram bounding box
  for (let k = 0; k < 4; k++) {
    const offset = DETOUR_MARGIN + k * LANE_SPACING;
    candX.push(minX - offset, maxX + offset);
    candY.push(minY - offset, maxY + offset);
  }

  const xs = buildGridAxis([startX, endX], candX);
  const ys = buildGridAxis([startY, endY], candY);

  const findIndex = (arr: readonly number[], target: number): number => {
    let best = 0;
    let bestDiff = Number.POSITIVE_INFINITY;
    for (let i = 0; i < arr.length; i++) {
      const diff = Math.abs(arr[i]! - target);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = i;
      }
    }
    return best;
  };

  const startIx = findIndex(xs, startX);
  const startIy = findIndex(ys, startY);
  const endIx = findIndex(xs, endX);
  const endIy = findIndex(ys, endY);

  const W = xs.length;
  const H = ys.length;
  const totalStates = W * H * 4;

  const srcPad = Math.min(pad, Math.max(0.5, startStub - 0.5));
  const tgtPad = Math.min(pad, Math.max(0.5, endStub - 0.5));

  const isStepBlocked = (x1: number, y1: number, x2: number, y2: number, isHoriz: boolean): boolean => {
    for (const box of obstacles) {
      const p = box === srcBox ? srcPad : box === tgtBox ? tgtPad : pad;
      if (isHoriz ? segHitsBoxHorizontal(x1, x2, y1, box, p) : segHitsBoxVertical(x1, y1, y2, box, p)) {
        return true;
      }
    }
    return false;
  };

  const computeSoftAndWireCost = (x1: number, y1: number, x2: number, y2: number, isHoriz: boolean): number => {
    let cost = 0;
    if (pad < SOFT_CLEARANCE_PAD) {
      for (const box of otherBoxes) {
        if (
          isHoriz
            ? segHitsBoxHorizontal(x1, x2, y1, box, SOFT_CLEARANCE_PAD)
            : segHitsBoxVertical(x1, y1, y2, box, SOFT_CLEARANCE_PAD)
        ) {
          cost += SOFT_CLEARANCE_PENALTY;
          break;
        }
      }
    }
    if (isHoriz) {
      const segMinX = Math.min(x1, x2);
      const segMaxX = Math.max(x1, x2);
      for (const seg of usedH) {
        if (edgeId && seg.edgeId === edgeId) continue;
        if (segMaxX <= seg.minX || segMinX >= seg.maxX) continue;
        const gap = Math.abs(seg.y - y1);
        if (gap < 5) cost += 900;
        else if (gap < 10) cost += 240;
        else if (gap < LANE_SPACING) cost += 40;
      }
    } else {
      const segMinY = Math.min(y1, y2);
      const segMaxY = Math.max(y1, y2);
      for (const seg of usedV) {
        if (edgeId && seg.edgeId === edgeId) continue;
        if (segMaxY <= seg.minY || segMinY >= seg.maxY) continue;
        const gap = Math.abs(seg.x - x1);
        if (gap < 5) cost += 900;
        else if (gap < 10) cost += 240;
        else if (gap < LANE_SPACING) cost += 40;
      }
    }
    return cost;
  };

  const gScore = new Float64Array(totalStates);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parentState = new Int32Array(totalStates);
  parentState.fill(-1);
  const closed = new Uint8Array(totalStates);

  const encode = (ix: number, iy: number, dir: number) => (iy * W + ix) * 4 + dir;
  const open = new MinHeap();

  const startState = encode(startIx, startIy, startDir);
  gScore[startState] = 0;
  open.push(startState, Math.abs(xs[startIx]! - endX) + Math.abs(ys[startIy]! - endY));

  let bestGoalState = -1;
  let bestGoalCost = Number.POSITIVE_INFINITY;
  let expansions = 0;

  // Handle degenerate case where startAnchor === endAnchor
  if (startIx === endIx && startIy === endIy) {
    bestGoalState = startState;
    bestGoalCost = 0;
  }

  while (open.size > 0 && expansions < MAX_EXPANSIONS) {
    const popped = open.pop()!;
    if (popped.priority >= bestGoalCost) break;
    const state = popped.id;
    if (closed[state]) continue;
    closed[state] = 1;
    expansions += 1;

    const dir = state & 3;
    const cell = state >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;
    const curG = gScore[state]!;

    if (ix === endIx && iy === endIy) {
      const endBend = dir === targetInwardDir ? 0 : dir === targetOutwardDir ? 400 : BEND_PENALTY;
      const total = curG + endBend;
      if (total < bestGoalCost) {
        bestGoalCost = total;
        bestGoalState = state;
      }
      continue;
    }

    const x1 = xs[ix]!;
    const y1 = ys[iy]!;
    const reverseDir = OPPOSITE_DIR[dir]!;

    for (let ndir = 0; ndir < 4; ndir++) {
      if (ndir === reverseDir) continue;
      const nix = ix + DIR_DX[ndir]!;
      const niy = iy + DIR_DY[ndir]!;
      if (nix < 0 || nix >= W || niy < 0 || niy >= H) continue;

      const nextState = encode(nix, niy, ndir);
      if (closed[nextState]) continue;

      const x2 = xs[nix]!;
      const y2 = ys[niy]!;
      const isHoriz = ndir < 2;
      if (isStepBlocked(x1, y1, x2, y2, isHoriz)) continue;

      const stepLen = isHoriz ? Math.abs(x2 - x1) : Math.abs(y2 - y1);
      const bendPen = ndir === dir ? 0 : BEND_PENALTY;
      const extraCost = computeSoftAndWireCost(x1, y1, x2, y2, isHoriz);
      const tentativeG = curG + stepLen + bendPen + extraCost;

      if (tentativeG < gScore[nextState]!) {
        gScore[nextState] = tentativeG;
        parentState[nextState] = state;
        const h = Math.abs(x2 - endX) + Math.abs(y2 - endY);
        open.push(nextState, tentativeG + h);
      }
    }
  }

  if (bestGoalState === -1) return null;

  const reversed: AStarPoint[] = [];
  let cur = bestGoalState;
  while (cur !== -1) {
    const cell = cur >> 2;
    const ix = cell % W;
    const iy = (cell - ix) / W;
    reversed.push({ x: xs[ix]!, y: ys[iy]! });
    cur = parentState[cur]!;
  }
  reversed.reverse();

  const full: AStarPoint[] = [{ x: sx, y: sy }, ...reversed, { x: tx, y: ty }];
  return simplifyOrthogonalPolyline(full);
}

/**
 * Exact orthogonal visibility-grid A* router over card-gutter coordinates.
 * Used as a guaranteed card-avoidance fallback whenever the fast 1/3/5-segment
 * lane router hits any architecture card.
 */
export function routeEdgeWithOrthogonalAStar(params: {
  edgeId?: string;
  sx: number;
  sy: number;
  sourceSide: Position;
  tx: number;
  ty: number;
  targetSide: Position;
  srcBox?: AStarNodeBox;
  tgtBox?: AStarNodeBox;
  otherBoxes: readonly AStarNodeBox[];
  obstacles: readonly AStarNodeBox[];
  usedH: readonly AStarHSegment[];
  usedV: readonly AStarVSegment[];
}): AStarPoint[] | null {
  for (const pad of [8, 2, 0.5]) {
    const pts = runGridAStarWithClearance({ ...params, pad });
    if (pts && pts.length >= 2) {
      return pts;
    }
  }
  return null;
}
