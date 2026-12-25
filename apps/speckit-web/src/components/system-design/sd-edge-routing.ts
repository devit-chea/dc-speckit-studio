import { AnchorPosition, type AnchorSide } from "@speckit-studio/canvas-graph";
import { computePortRayClearance, routeEdgeWithOrthogonalAStar } from "./sd-orthogonal-astar";

const Position = AnchorPosition;
type Position = AnchorSide;

export interface NodeBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface RoutedEdgePath {
  path: string;
  /** Unbroken solid SVG subpath containing only the semicircular bridge hops (used to keep hops solid on dashed edges). */
  bridgesPath?: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  labelX: number;
  labelY: number;
  wasDetoured: boolean;
  points: readonly Point2D[];
}

export interface BatchEdgeRouteInput {
  id: string;
  sourceId: string;
  targetId: string;
  sourceSide: Position;
  targetSide: Position;
  /** Estimated pill width in canvas px for label-collision avoidance. */
  labelWidth?: number;
  /** Estimated pill height in canvas px for label-collision avoidance. */
  labelHeight?: number;
  /** When false, skips reserving label-collision space for this edge. */
  hasLabel?: boolean;
}

interface HSegment {
  edgeId?: string;
  y: number;
  minX: number;
  maxX: number;
}

interface VSegment {
  edgeId?: string;
  x: number;
  minY: number;
  maxY: number;
}

interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const OBSTACLE_PAD = 22;
const CHANNEL_CLEARANCE = 28;
const CARD_HARD_PAD = 2;
const CARD_BODY_PAD = 8;
const CARD_HARD_HIT_PENALTY = 100_000_000;
const CARD_BODY_HIT_PENALTY = 10_000_000;
const CARD_CLEARANCE_PENALTY = 2_000_000;
const DETOUR_MARGIN = 38;
const CORNER_RADIUS = 12;
const LANE_SPACING = 16;
const MIN_WIRE_GAP = 10;
const HARD_COLLAPSE_GAP = 5;
const MIN_PORT_STUB = 16;
const PORT_STEP_MAX = 22;
const STUB_BASE = 26;
const DEFAULT_LABEL_W = 172;
const DEFAULT_LABEL_H = 26;
const LABEL_PAD_X = 8;
const LABEL_PAD_Y = 6;
const ARROW_CLEARANCE = 34;
const SOURCE_CLEARANCE = 22;
const BRIDGE_RADIUS = 4.5;
const BRIDGE_MIN_RADIUS = 3.5;
const BRIDGE_END_MARGIN = 2;
const BRIDGE_VERTICAL_MARGIN = 4;
const BRIDGE_MERGE_EPS = 5;
const MIN_CORNER_RADIUS_FOR_BRIDGE = 4;
const BRIDGE_FP_EPS = 1e-4;

function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

function appendHorizontalSpanWithJumps(
  startX: number,
  endX: number,
  y: number,
  crossingVerticals?: readonly VSegment[],
  bridgeArcsOut?: string[],
): string {
  const dx = endX - startX;
  if (!crossingVerticals || crossingVerticals.length === 0 || Math.abs(dx) < BRIDGE_MIN_RADIUS * 2 + BRIDGE_END_MARGIN * 2 - BRIDGE_FP_EPS) {
    return ` L ${roundCoord(endX)} ${roundCoord(y)}`;
  }

  const segMinX = Math.min(startX, endX);
  const segMaxX = Math.max(startX, endX);
  const usableMinX = segMinX + BRIDGE_END_MARGIN;
  const usableMaxX = segMaxX - BRIDGE_END_MARGIN;

  const rawXs: number[] = [];
  for (const v of crossingVerticals) {
    if (v.minY + BRIDGE_VERTICAL_MARGIN < y && y < v.maxY - BRIDGE_VERTICAL_MARGIN) {
      if (v.x >= usableMinX + BRIDGE_MIN_RADIUS - BRIDGE_FP_EPS && v.x <= usableMaxX - BRIDGE_MIN_RADIUS + BRIDGE_FP_EPS) {
        rawXs.push(v.x);
      }
    }
  }
  if (rawXs.length === 0) {
    return ` L ${roundCoord(endX)} ${roundCoord(y)}`;
  }

  rawXs.sort((a, b) => a - b);

  // Merge nearly-coincident vertical lines into a single bridge center
  const mergedXs: number[] = [];
  let clusterSum = rawXs[0]!;
  let clusterCount = 1;
  let clusterLast = rawXs[0]!;
  for (let i = 1; i < rawXs.length; i++) {
    const x = rawXs[i]!;
    if (x - clusterLast < BRIDGE_MERGE_EPS) {
      clusterSum += x;
      clusterCount += 1;
      clusterLast = x;
    } else {
      mergedXs.push(clusterSum / clusterCount);
      clusterSum = x;
      clusterCount = 1;
      clusterLast = x;
    }
  }
  mergedXs.push(clusterSum / clusterCount);

  // Compute non-overlapping arc radii per crossing
  const bridges: Array<{ cx: number; r: number }> = [];
  for (let i = 0; i < mergedXs.length; i++) {
    const cx = mergedXs[i]!;
    const leftLimit = i > 0 ? (cx + mergedXs[i - 1]!) / 2 + 0.5 : usableMinX;
    const rightLimit = i + 1 < mergedXs.length ? (cx + mergedXs[i + 1]!) / 2 - 0.5 : usableMaxX;
    const r = Math.min(BRIDGE_RADIUS, cx - leftLimit, rightLimit - cx);
    if (r >= BRIDGE_MIN_RADIUS - BRIDGE_FP_EPS) {
      bridges.push({ cx, r: Math.max(BRIDGE_MIN_RADIUS, r) });
    }
  }
  if (bridges.length === 0) {
    return ` L ${roundCoord(endX)} ${roundCoord(y)}`;
  }

  const goingRight = dx > 0;
  const ordered = goingRight ? bridges : [...bridges].reverse();
  const yR = roundCoord(y);
  let cmd = "";
  for (const { cx, r } of ordered) {
    const rR = roundCoord(r);
    const leftX = roundCoord(cx - r);
    const rightX = roundCoord(cx + r);
    bridgeArcsOut?.push(`M ${leftX} ${yR} A ${rR} ${rR} 0 0 1 ${rightX} ${yR}`);
    if (goingRight) {
      // Sweep 1 (clockwise in +y-down SVG coords) arches cleanly upward over the crossed wire
      cmd += ` L ${leftX} ${yR} A ${rR} ${rR} 0 0 1 ${rightX} ${yR}`;
    } else {
      // Sweep 0 (counter-clockwise) arches consistently upward when travelling right-to-left
      cmd += ` L ${rightX} ${yR} A ${rR} ${rR} 0 0 0 ${leftX} ${yR}`;
    }
  }
  cmd += ` L ${roundCoord(endX)} ${yR}`;
  return cmd;
}

function segmentIntersectsHorizontalBox(
  x1: number,
  x2: number,
  y: number,
  box: NodeBox,
  pad: number,
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  return (
    maxX > box.x - pad &&
    minX < box.x + box.width + pad &&
    y > box.y - pad &&
    y < box.y + box.height + pad
  );
}

function segmentIntersectsVerticalBox(
  x: number,
  y1: number,
  y2: number,
  box: NodeBox,
  pad: number,
): boolean {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return (
    x > box.x - pad &&
    x < box.x + box.width + pad &&
    maxY > box.y - pad &&
    minY < box.y + box.height + pad
  );
}

function rectsOverlap(a: RectBox, b: RectBox): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Locally trims a bend's corner radius when a crossing vertical wire sits just
 * before/after the bend (e.g. adjacent 16px parallel lanes) so a bridge hop
 * fits cleanly without altering unrelated corners.
 */
function clampCornerRadiusForCrossings(
  baseRadius: number,
  cornerX: number,
  otherX: number,
  y: number,
  crossingVerticals?: readonly VSegment[],
): number {
  if (!crossingVerticals || crossingVerticals.length === 0 || baseRadius <= MIN_CORNER_RADIUS_FOR_BRIDGE) {
    return baseRadius;
  }
  const segMinX = Math.min(cornerX, otherX);
  const segMaxX = Math.max(cornerX, otherX);
  const minDistToFit = MIN_CORNER_RADIUS_FOR_BRIDGE + BRIDGE_MIN_RADIUS + BRIDGE_END_MARGIN;
  let clamped = baseRadius;
  for (const v of crossingVerticals) {
    if (v.minY + BRIDGE_VERTICAL_MARGIN >= y || y >= v.maxY - BRIDGE_VERTICAL_MARGIN) continue;
    if (v.x <= segMinX + 0.5 || v.x >= segMaxX - 0.5) continue;
    const dist = Math.abs(cornerX - v.x);
    if (dist < minDistToFit - BRIDGE_FP_EPS) continue;
    const maxForFullBridge = dist - BRIDGE_RADIUS - BRIDGE_END_MARGIN;
    if (maxForFullBridge < clamped) {
      clamped = Math.max(MIN_CORNER_RADIUS_FOR_BRIDGE, maxForFullBridge);
    }
  }
  return clamped;
}

/** Converts an orthogonal polyline into a crisp SVG path with rounded corners and optional crossing bridge hops. */
export function buildRoundedOrthogonalPath(
  points: readonly Point2D[],
  radius = CORNER_RADIUS,
  crossingVerticals?: readonly VSegment[],
  bridgeArcsOut?: string[],
): string {
  if (points.length < 2) return "";
  const deduped: Point2D[] = [points[0]!];
  for (let i = 1; i < points.length; i++) {
    const prev = deduped[deduped.length - 1]!;
    const cur = points[i]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 0.5) continue;
    deduped.push(cur);
  }
  if (deduped.length < 2) return "";

  // Collapse collinear intermediate vertices so corners only round actual bends
  const clean: Point2D[] = [deduped[0]!];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = clean[clean.length - 1]!;
    const cur = deduped[i]!;
    const next = deduped[i + 1]!;
    const sameX = Math.abs(prev.x - cur.x) < 0.5 && Math.abs(cur.x - next.x) < 0.5;
    const sameY = Math.abs(prev.y - cur.y) < 0.5 && Math.abs(cur.y - next.y) < 0.5;
    if (sameX || sameY) continue;
    clean.push(cur);
  }
  clean.push(deduped[deduped.length - 1]!);

  let curX = clean[0]!.x;
  let curY = clean[0]!.y;
  let d = `M ${roundCoord(curX)} ${roundCoord(curY)}`;

  const appendSpan = (toX: number, toY: number) => {
    if (Math.abs(curY - toY) < 0.5) {
      d += appendHorizontalSpanWithJumps(curX, toX, curY, crossingVerticals, bridgeArcsOut);
    } else {
      d += ` L ${roundCoord(toX)} ${roundCoord(toY)}`;
    }
  };

  for (let i = 1; i < clean.length - 1; i++) {
    const p0 = clean[i - 1]!;
    const p1 = clean[i]!;
    const p2 = clean[i + 1]!;
    const v1x = p1.x - p0.x;
    const v1y = p1.y - p0.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    let r = Math.min(radius, len1 / 2, len2 / 2);
    if (crossingVerticals && crossingVerticals.length > 0 && r > MIN_CORNER_RADIUS_FOR_BRIDGE) {
      if (Math.abs(v1y) < 0.5) {
        r = clampCornerRadiusForCrossings(r, p1.x, p0.x, p1.y, crossingVerticals);
      } else if (Math.abs(v2y) < 0.5) {
        r = clampCornerRadiusForCrossings(r, p1.x, p2.x, p1.y, crossingVerticals);
      }
    }
    if (r < 1) {
      appendSpan(p1.x, p1.y);
      curX = p1.x;
      curY = p1.y;
      continue;
    }
    const sx = p1.x - (v1x / len1) * r;
    const sy = p1.y - (v1y / len1) * r;
    const ex = p1.x + (v2x / len2) * r;
    const ey = p1.y + (v2y / len2) * r;
    appendSpan(sx, sy);
    d += ` Q ${roundCoord(p1.x)} ${roundCoord(p1.y)} ${roundCoord(ex)} ${roundCoord(ey)}`;
    curX = ex;
    curY = ey;
  }
  const last = clean[clean.length - 1]!;
  appendSpan(last.x, last.y);
  return d;
}

function computeHorizontalLanePenalty(
  y: number,
  x1: number,
  x2: number,
  usedH: readonly HSegment[],
  ignoreEdgeId?: string,
): number {
  const minX = Math.min(x1, x2) - 4;
  const maxX = Math.max(x1, x2) + 4;
  if (maxX - minX < 2) return 0;
  let penalty = 0;
  for (const seg of usedH) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (maxX <= seg.minX || minX >= seg.maxX) continue;
    const gap = Math.abs(seg.y - y);
    if (gap < HARD_COLLAPSE_GAP) {
      penalty += 500_000 + (HARD_COLLAPSE_GAP - gap) * 50_000;
    } else if (gap < MIN_WIRE_GAP) {
      penalty += 80_000 + (MIN_WIRE_GAP - gap) * 10_000;
    } else if (gap < LANE_SPACING) {
      penalty += 2_000 + (LANE_SPACING - gap) * 350;
    }
  }
  return penalty;
}

function computeVerticalLanePenalty(
  x: number,
  y1: number,
  y2: number,
  usedV: readonly VSegment[],
  ignoreEdgeId?: string,
): number {
  const minY = Math.min(y1, y2) - 4;
  const maxY = Math.max(y1, y2) + 4;
  if (maxY - minY < 2) return 0;
  let penalty = 0;
  for (const seg of usedV) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (maxY <= seg.minY || minY >= seg.maxY) continue;
    const gap = Math.abs(seg.x - x);
    if (gap < HARD_COLLAPSE_GAP) {
      penalty += 500_000 + (HARD_COLLAPSE_GAP - gap) * 50_000;
    } else if (gap < MIN_WIRE_GAP) {
      penalty += 80_000 + (MIN_WIRE_GAP - gap) * 10_000;
    } else if (gap < LANE_SPACING) {
      penalty += 2_000 + (LANE_SPACING - gap) * 350;
    }
  }
  return penalty;
}

function hasHorizontalCollapse(
  y: number,
  x1: number,
  x2: number,
  usedH: readonly HSegment[],
  ignoreEdgeId?: string,
  minGap = MIN_WIRE_GAP,
): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  if (maxX - minX < 2) return false;
  for (const seg of usedH) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (Math.min(maxX, seg.maxX) - Math.max(minX, seg.minX) <= 2) continue;
    if (Math.abs(seg.y - y) < minGap) return true;
  }
  return false;
}

function hasVerticalCollapse(
  x: number,
  y1: number,
  y2: number,
  usedV: readonly VSegment[],
  ignoreEdgeId?: string,
  minGap = MIN_WIRE_GAP,
): boolean {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  if (maxY - minY < 2) return false;
  for (const seg of usedV) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (Math.min(maxY, seg.maxY) - Math.max(minY, seg.minY) <= 2) continue;
    if (Math.abs(seg.x - x) < minGap) return true;
  }
  return false;
}

function scoreHorizontalChannel(
  y: number,
  exitX: number,
  enterX: number,
  obstacles: readonly NodeBox[],
  refY: number,
  usedH: readonly HSegment[] = [],
  pad = CHANNEL_CLEARANCE,
  ignoreEdgeId?: string,
): number {
  let hardHits = 0;
  let bodyHits = 0;
  let softHits = 0;
  for (const box of obstacles) {
    if (segmentIntersectsHorizontalBox(exitX, enterX, y, box, CARD_HARD_PAD)) {
      hardHits += 1;
    } else if (segmentIntersectsHorizontalBox(exitX, enterX, y, box, CARD_BODY_PAD)) {
      bodyHits += 1;
    } else if (pad > CARD_BODY_PAD && segmentIntersectsHorizontalBox(exitX, enterX, y, box, pad)) {
      softHits += 1;
    }
  }
  const lanePenalty = computeHorizontalLanePenalty(y, exitX, enterX, usedH, ignoreEdgeId);
  return (
    hardHits * CARD_HARD_HIT_PENALTY +
    bodyHits * CARD_BODY_HIT_PENALTY +
    softHits * CARD_CLEARANCE_PENALTY +
    lanePenalty +
    Math.abs(y - refY) * 0.5
  );
}

function scoreVerticalChannel(
  x: number,
  exitY: number,
  enterY: number,
  obstacles: readonly NodeBox[],
  refX: number,
  usedV: readonly VSegment[] = [],
  pad = CHANNEL_CLEARANCE,
  ignoreEdgeId?: string,
): number {
  let hardHits = 0;
  let bodyHits = 0;
  let softHits = 0;
  for (const box of obstacles) {
    if (segmentIntersectsVerticalBox(x, exitY, enterY, box, CARD_HARD_PAD)) {
      hardHits += 1;
    } else if (segmentIntersectsVerticalBox(x, exitY, enterY, box, CARD_BODY_PAD)) {
      bodyHits += 1;
    } else if (pad > CARD_BODY_PAD && segmentIntersectsVerticalBox(x, exitY, enterY, box, pad)) {
      softHits += 1;
    }
  }
  const lanePenalty = computeVerticalLanePenalty(x, exitY, enterY, usedV, ignoreEdgeId);
  return (
    hardHits * CARD_HARD_HIT_PENALTY +
    bodyHits * CARD_BODY_HIT_PENALTY +
    softHits * CARD_CLEARANCE_PENALTY +
    lanePenalty +
    Math.abs(x - refX) * 0.5
  );
}

function buildAdaptiveAxisCandidates(
  preferred: number,
  occupiedCoords: readonly number[],
  bounds?: { min?: number; max?: number },
): number[] {
  const raw: number[] = [];
  const push = (v: number) => {
    if (!Number.isFinite(v)) return;
    if (bounds?.min !== undefined && v < bounds.min) return;
    if (bounds?.max !== undefined && v > bounds.max) return;
    raw.push(roundCoord(v));
  };

  // Primary preferred lanes at LANE_SPACING (up to ±14 tracks)
  push(preferred);
  for (let step = 1; step <= 14; step++) {
    push(preferred + step * LANE_SPACING);
    push(preferred - step * LANE_SPACING);
  }

  // Compressed fallback tracks at MIN_WIRE_GAP inside crowded corridors
  for (let step = 1; step <= 10; step++) {
    push(preferred + step * MIN_WIRE_GAP);
    push(preferred - step * MIN_WIRE_GAP);
  }

  // Midpoints & adjacent shoulders around existing overlapping wires guarantee finding any open slot
  const relevant = occupiedCoords
    .filter((c) => {
      if (bounds?.min !== undefined && c < bounds.min - LANE_SPACING * 2) return false;
      if (bounds?.max !== undefined && c > bounds.max + LANE_SPACING * 2) return false;
      return Math.abs(c - preferred) <= LANE_SPACING * 18;
    })
    .sort((a, b) => a - b);

  if (bounds?.min !== undefined) push(bounds.min);
  if (bounds?.max !== undefined) push(bounds.max);
  for (let i = 0; i < relevant.length; i++) {
    const c = relevant[i]!;
    push(c - LANE_SPACING);
    push(c + LANE_SPACING);
    push(c - MIN_WIRE_GAP);
    push(c + MIN_WIRE_GAP);
    if (i > 0) {
      push((relevant[i - 1]! + c) / 2);
    }
  }
  if (relevant.length > 0) {
    if (bounds?.min !== undefined) push((bounds.min + relevant[0]!) / 2);
    if (bounds?.max !== undefined) push((relevant[relevant.length - 1]! + bounds.max) / 2);
  }

  if (raw.length === 0) {
    const fallback =
      bounds?.min !== undefined && bounds?.max !== undefined
        ? (bounds.min + bounds.max) / 2
        : bounds?.min ?? bounds?.max ?? preferred;
    return [roundCoord(fallback)];
  }

  raw.sort((a, b) => a - b);
  const deduped: number[] = [raw[0]!];
  for (let i = 1; i < raw.length; i++) {
    if (raw[i]! - deduped[deduped.length - 1]! >= 1) {
      deduped.push(raw[i]!);
    }
  }
  return deduped;
}

function findFreeVerticalX(
  preferredX: number,
  y1: number,
  y2: number,
  obstacles: readonly NodeBox[],
  usedV: readonly VSegment[],
  bounds?: { min?: number; max?: number },
  ignoreEdgeId?: string,
  pad = OBSTACLE_PAD,
  extraPenalty?: (candX: number) => number,
): number {
  const minY = Math.min(y1, y2) - 4;
  const maxY = Math.max(y1, y2) + 4;
  const occupied: number[] = [];
  for (const seg of usedV) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (maxY > seg.minY && minY < seg.maxY) occupied.push(seg.x);
  }

  const candidates = buildAdaptiveAxisCandidates(preferredX, occupied, bounds);
  // Seed obstacle shoulder lanes so wide cards directly on preferredX are always cleanly bypassable
  const extraShoulder: number[] = [];
  for (const box of obstacles) {
    if (maxY > box.y - OBSTACLE_PAD && minY < box.y + box.height + OBSTACLE_PAD) {
      for (const sx of [
        box.x - DETOUR_MARGIN,
        box.x - 14,
        box.x + box.width + 14,
        box.x + box.width + DETOUR_MARGIN,
      ]) {
        if (bounds?.min !== undefined && sx < bounds.min) continue;
        if (bounds?.max !== undefined && sx > bounds.max) continue;
        extraShoulder.push(roundCoord(sx));
      }
    }
  }
  const allCandidates = extraShoulder.length > 0 ? [...candidates, ...extraShoulder] : candidates;
  let bestX = allCandidates[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const cand of allCandidates) {
    const score =
      scoreVerticalChannel(cand, y1, y2, obstacles, preferredX, usedV, pad, ignoreEdgeId) +
      (extraPenalty ? extraPenalty(cand) : 0);
    if (score < bestScore) {
      bestScore = score;
      bestX = cand;
    }
  }
  return bestX;
}

function findFreeHorizontalY(
  preferredY: number,
  x1: number,
  x2: number,
  obstacles: readonly NodeBox[],
  usedH: readonly HSegment[],
  bounds?: { min?: number; max?: number },
  ignoreEdgeId?: string,
  pad = OBSTACLE_PAD,
  extraPenalty?: (candY: number) => number,
): number {
  const minX = Math.min(x1, x2) - 4;
  const maxX = Math.max(x1, x2) + 4;
  const occupied: number[] = [];
  for (const seg of usedH) {
    if (ignoreEdgeId && seg.edgeId === ignoreEdgeId) continue;
    if (maxX > seg.minX && minX < seg.maxX) occupied.push(seg.y);
  }

  const candidates = buildAdaptiveAxisCandidates(preferredY, occupied, bounds);
  const extraShoulder: number[] = [];
  for (const box of obstacles) {
    if (maxX > box.x - OBSTACLE_PAD && minX < box.x + box.width + OBSTACLE_PAD) {
      for (const sy of [
        box.y - DETOUR_MARGIN,
        box.y - 14,
        box.y + box.height + 14,
        box.y + box.height + DETOUR_MARGIN,
      ]) {
        if (bounds?.min !== undefined && sy < bounds.min) continue;
        if (bounds?.max !== undefined && sy > bounds.max) continue;
        extraShoulder.push(roundCoord(sy));
      }
    }
  }
  const allCandidates = extraShoulder.length > 0 ? [...candidates, ...extraShoulder] : candidates;
  let bestY = allCandidates[0]!;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const cand of allCandidates) {
    const score =
      scoreHorizontalChannel(cand, x1, x2, obstacles, preferredY, usedH, pad, ignoreEdgeId) +
      (extraPenalty ? extraPenalty(cand) : 0);
    if (score < bestScore) {
      bestScore = score;
      bestY = cand;
    }
  }
  return bestY;
}

function recordPolylineSegments(
  points: readonly Point2D[],
  usedH: HSegment[],
  usedV: VSegment[],
  edgeId?: string,
): void {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 6) {
      usedH.push({ edgeId, y: a.y, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x) });
    } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 6) {
      usedV.push({ edgeId, x: a.x, minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) });
    }
  }
}

/**
 * Picks a clear label anchor along an edge's polyline that avoids overlapping
 * architecture cards, arrowheads, and previously placed edge label pills.
 */
function placeEdgeLabel(
  points: readonly Point2D[],
  allBoxes: readonly NodeBox[],
  placedLabels: readonly RectBox[],
  labelWidth: number,
  labelHeight: number,
  otherH: readonly HSegment[] = [],
  otherV: readonly VSegment[] = [],
): Point2D {
  const first = points[0]!;
  const last = points[points.length - 1]!;

  interface CandidateSeg {
    a: Point2D;
    b: Point2D;
    len: number;
    isHorizontal: boolean;
    index: number;
  }

  const segs: CandidateSeg[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) continue;
    segs.push({
      a,
      b,
      len,
      isHorizontal: Math.abs(a.y - b.y) < Math.abs(a.x - b.x),
      index: i,
    });
  }

  if (segs.length === 0) {
    return { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
  }

  // Prefer longer horizontal interior segments, while keeping short Z-bend centers eligible
  // because they sit right in the middle of the open gutter between two cards.
  segs.sort((s1, s2) => {
    const s1Interior = s1.index > 0 && s1.index < points.length - 2 ? 40 : 0;
    const s2Interior = s2.index > 0 && s2.index < points.length - 2 ? 40 : 0;
    const s1Score = s1.len + (s1.isHorizontal ? 70 : 0) + s1Interior;
    const s2Score = s2.len + (s2.isHorizontal ? 70 : 0) + s2Interior;
    return s2Score - s1Score;
  });

  const tSamples = [0.5, 0.36, 0.64, 0.25, 0.75, 0.18, 0.82];
  const scorePoint = (cx: number, cy: number, segRank: number, t: number, isHorizontal: boolean): number => {
    const rect: RectBox = {
      x: cx - labelWidth / 2 - LABEL_PAD_X,
      y: cy - labelHeight / 2 - LABEL_PAD_Y,
      width: labelWidth + LABEL_PAD_X * 2,
      height: labelHeight + LABEL_PAD_Y * 2,
    };

    let penalty = 0;
    for (const box of allBoxes) {
      const paddedBox: RectBox = {
        x: box.x - 6,
        y: box.y - 6,
        width: box.width + 12,
        height: box.height + 12,
      };
      if (rectsOverlap(rect, paddedBox)) penalty += 100_000;
    }

    for (const other of placedLabels) {
      if (rectsOverlap(rect, other)) penalty += 25_000;
    }

    // Prefer spots that don't sit directly on top of another connector's crossing wire
    for (const seg of otherH) {
      if (seg.y >= rect.y && seg.y <= rect.y + rect.height && seg.maxX >= rect.x && seg.minX <= rect.x + rect.width) {
        penalty += 1_200;
      }
    }
    for (const seg of otherV) {
      if (seg.x >= rect.x && seg.x <= rect.x + rect.width && seg.maxY >= rect.y && seg.minY <= rect.y + rect.height) {
        penalty += 1_200;
      }
    }

    const distToTarget = Math.hypot(cx - last.x, cy - last.y);
    if (distToTarget < ARROW_CLEARANCE + labelWidth * 0.22) penalty += 40_000;

    const distToSource = Math.hypot(cx - first.x, cy - first.y);
    if (distToSource < SOURCE_CLEARANCE) penalty += 4_000;

    return penalty + segRank * 90 + Math.abs(t - 0.5) * 60 + (isHorizontal ? 0 : 75);
  };

  let best: Point2D = {
    x: (segs[0]!.a.x + segs[0]!.b.x) / 2,
    y: (segs[0]!.a.y + segs[0]!.b.y) / 2,
  };
  let bestScore = Number.POSITIVE_INFINITY;

  for (let r = 0; r < segs.length; r++) {
    const seg = segs[r]!;
    for (const t of tSamples) {
      const cx = seg.a.x + (seg.b.x - seg.a.x) * t;
      const cy = seg.a.y + (seg.b.y - seg.a.y) * t;
      const s = scorePoint(cx, cy, r, t, seg.isHorizontal);
      if (s < bestScore) {
        bestScore = s;
        best = { x: cx, y: cy };
      }
    }
  }

  // If every on-segment candidate collided with another label pill, try perpendicular nudges
  if (bestScore >= 20_000) {
    const primary = segs[0]!;
    const midX = (primary.a.x + primary.b.x) / 2;
    const midY = (primary.a.y + primary.b.y) / 2;
    const nudgeStep = labelHeight + LABEL_PAD_Y + 4;
    for (const mult of [1, -1, 2, -2]) {
      const cx = primary.isHorizontal ? midX : midX + mult * (labelWidth * 0.45);
      const cy = primary.isHorizontal ? midY + mult * nudgeStep : midY;
      const s = scorePoint(cx, cy, 0, 0.5, primary.isHorizontal) + Math.abs(mult) * 140;
      if (s < bestScore) {
        bestScore = s;
        best = { x: cx, y: cy };
      }
    }
  }

  return best;
}

interface SideAttachment {
  edgeId: string;
  end: "source" | "target";
  otherCenterX: number;
  otherCenterY: number;
  isOutgoing: boolean;
}

function computeDistributedPorts(
  edges: readonly BatchEdgeRouteInput[],
  boxById: ReadonlyMap<string, NodeBox>,
): Map<string, { source: Point2D; target: Point2D }> {
  const groups = new Map<string, SideAttachment[]>();
  const addToGroup = (nodeId: string, side: Position, att: SideAttachment) => {
    const key = `${nodeId}::${side}`;
    const list = groups.get(key) ?? [];
    list.push(att);
    groups.set(key, list);
  };

  for (const e of edges) {
    const sb = boxById.get(e.sourceId);
    const tb = boxById.get(e.targetId);
    if (!sb || !tb) continue;
    addToGroup(e.sourceId, e.sourceSide, {
      edgeId: e.id,
      end: "source",
      otherCenterX: tb.x + tb.width / 2,
      otherCenterY: tb.y + tb.height / 2,
      isOutgoing: true,
    });
    addToGroup(e.targetId, e.targetSide, {
      edgeId: e.id,
      end: "target",
      otherCenterX: sb.x + sb.width / 2,
      otherCenterY: sb.y + sb.height / 2,
      isOutgoing: false,
    });
  }

  const resolved = new Map<string, { source?: Point2D; target?: Point2D }>();
  const setPoint = (edgeId: string, end: "source" | "target", pt: Point2D) => {
    const entry = resolved.get(edgeId) ?? {};
    entry[end] = pt;
    resolved.set(edgeId, entry);
  };

  for (const [key, list] of groups.entries()) {
    const [nodeId, sideStr] = key.split("::");
    const side = sideStr as Position;
    const box = boxById.get(nodeId!);
    if (!box) continue;

    const isHorizontalSide = side === Position.Left || side === Position.Right;
    // Sort by opposite node's perpendicular coordinate to minimize port crossings.
    // On facing sides (Bottom vs Top, Right vs Left), mirror the outgoing/incoming tie-breaker
    // so bidirectional pairs run as clean parallel tracks instead of crossing in an X.
    const outgoingFirst = side === Position.Bottom || side === Position.Right;
    list.sort((a, b) => {
      const diff = isHorizontalSide ? a.otherCenterY - b.otherCenterY : a.otherCenterX - b.otherCenterX;
      if (Math.abs(diff) > 1) return diff;
      if (a.isOutgoing !== b.isOutgoing) {
        return outgoingFirst ? (a.isOutgoing ? -1 : 1) : (a.isOutgoing ? 1 : -1);
      }
      return a.edgeId.localeCompare(b.edgeId);
    });

    const count = list.length;
    if (isHorizontalSide) {
      const borderX = side === Position.Right ? box.x + box.width : box.x;
      // Keep ports cleanly inside the card body below the ~34px colored header band
      const minY = box.height >= 88 ? box.y + 42 : box.y + box.height * 0.22;
      const maxY = box.height >= 88 ? box.y + box.height - 16 : box.y + box.height * 0.78;
      const centerY = (minY + maxY) / 2;
      const usableSpan = Math.max(0, maxY - minY);
      const step = count > 1 ? Math.min(PORT_STEP_MAX, usableSpan / (count - 1)) : 0;

      list.forEach((att, idx) => {
        const y = count === 1 ? box.y + box.height / 2 : centerY + (idx - (count - 1) / 2) * step;
        setPoint(att.edgeId, att.end, { x: borderX, y });
      });
    } else {
      const borderY = side === Position.Bottom ? box.y + box.height : box.y;
      const minX = box.width >= 100 ? box.x + 30 : box.x + box.width * 0.22;
      const maxX = box.width >= 100 ? box.x + box.width - 30 : box.x + box.width * 0.78;
      const centerX = (minX + maxX) / 2;
      const usableSpan = Math.max(0, maxX - minX);
      const step = count > 1 ? Math.min(PORT_STEP_MAX, usableSpan / (count - 1)) : 0;

      list.forEach((att, idx) => {
        const x = count === 1 ? box.x + box.width / 2 : centerX + (idx - (count - 1) / 2) * step;
        setPoint(att.edgeId, att.end, { x, y: borderY });
      });
    }
  }

  const finalMap = new Map<string, { source: Point2D; target: Point2D }>();
  for (const e of edges) {
    const entry = resolved.get(e.id);
    if (entry?.source && entry?.target) {
      finalMap.set(e.id, { source: entry.source, target: entry.target });
    }
  }
  return finalMap;
}

function segmentOverlapsBoxBodyHorizontal(x1: number, x2: number, y: number, box: NodeBox, pad = 12): boolean {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  return maxX > box.x + 2 && minX < box.x + box.width - 2 && y > box.y - pad && y < box.y + box.height + pad;
}

function segmentOverlapsBoxBodyVertical(x: number, y1: number, y2: number, box: NodeBox, pad = 12): boolean {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  return x > box.x - pad && x < box.x + box.width + pad && maxY > box.y + 2 && minY < box.y + box.height - 2;
}

function horizontalHitsAnyCard(
  x1: number,
  x2: number,
  y: number,
  otherBoxes: readonly NodeBox[],
  endBoxes: readonly NodeBox[],
  pad = CARD_BODY_PAD,
): boolean {
  for (const b of otherBoxes) {
    if (segmentIntersectsHorizontalBox(x1, x2, y, b, pad)) return true;
  }
  for (const eb of endBoxes) {
    if (segmentOverlapsBoxBodyHorizontal(x1, x2, y, eb, pad)) return true;
  }
  return false;
}

function verticalHitsAnyCard(
  x: number,
  y1: number,
  y2: number,
  otherBoxes: readonly NodeBox[],
  endBoxes: readonly NodeBox[],
  pad = CARD_BODY_PAD,
): boolean {
  for (const b of otherBoxes) {
    if (segmentIntersectsVerticalBox(x, y1, y2, b, pad)) return true;
  }
  for (const eb of endBoxes) {
    if (segmentOverlapsBoxBodyVertical(x, y1, y2, eb, pad)) return true;
  }
  return false;
}

function scoreHorizontalStubObstacles(
  x1: number,
  x2: number,
  y: number,
  otherBoxes: readonly NodeBox[],
): number {
  let penalty = 0;
  for (const b of otherBoxes) {
    if (segmentIntersectsHorizontalBox(x1, x2, y, b, CARD_HARD_PAD)) {
      penalty += CARD_HARD_HIT_PENALTY;
    } else if (segmentIntersectsHorizontalBox(x1, x2, y, b, CARD_BODY_PAD)) {
      penalty += CARD_BODY_HIT_PENALTY;
    } else if (segmentIntersectsHorizontalBox(x1, x2, y, b, OBSTACLE_PAD)) {
      penalty += CARD_CLEARANCE_PENALTY;
    }
  }
  return penalty;
}

function scoreVerticalStubObstacles(
  x: number,
  y1: number,
  y2: number,
  otherBoxes: readonly NodeBox[],
): number {
  let penalty = 0;
  for (const b of otherBoxes) {
    if (segmentIntersectsVerticalBox(x, y1, y2, b, CARD_HARD_PAD)) {
      penalty += CARD_HARD_HIT_PENALTY;
    } else if (segmentIntersectsVerticalBox(x, y1, y2, b, CARD_BODY_PAD)) {
      penalty += CARD_BODY_HIT_PENALTY;
    } else if (segmentIntersectsVerticalBox(x, y1, y2, b, OBSTACLE_PAD)) {
      penalty += CARD_CLEARANCE_PENALTY;
    }
  }
  return penalty;
}

function scoreEndBoxHorizontalOverlap(x1: number, x2: number, y: number, endBoxes: readonly NodeBox[]): number {
  let penalty = 0;
  for (const eb of endBoxes) {
    if (segmentOverlapsBoxBodyHorizontal(x1, x2, y, eb, CARD_HARD_PAD)) {
      penalty += CARD_HARD_HIT_PENALTY;
    } else if (segmentOverlapsBoxBodyHorizontal(x1, x2, y, eb, CARD_BODY_PAD)) {
      penalty += CARD_BODY_HIT_PENALTY;
    } else if (segmentOverlapsBoxBodyHorizontal(x1, x2, y, eb, 16)) {
      penalty += CARD_CLEARANCE_PENALTY;
    }
  }
  return penalty;
}

function scoreEndBoxVerticalOverlap(x: number, y1: number, y2: number, endBoxes: readonly NodeBox[]): number {
  let penalty = 0;
  for (const eb of endBoxes) {
    if (segmentOverlapsBoxBodyVertical(x, y1, y2, eb, CARD_HARD_PAD)) {
      penalty += CARD_HARD_HIT_PENALTY;
    } else if (segmentOverlapsBoxBodyVertical(x, y1, y2, eb, CARD_BODY_PAD)) {
      penalty += CARD_BODY_HIT_PENALTY;
    } else if (segmentOverlapsBoxBodyVertical(x, y1, y2, eb, 16)) {
      penalty += CARD_CLEARANCE_PENALTY;
    }
  }
  return penalty;
}

function polylineHitsAnyCard(
  points: readonly Point2D[],
  otherBoxes: readonly NodeBox[],
  endBoxes: readonly NodeBox[],
  pad: number,
): boolean {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const isHoriz = Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 1;
    const isVert = Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 1;
    if (isHoriz) {
      if (horizontalHitsAnyCard(a.x, b.x, a.y, otherBoxes, endBoxes, pad)) return true;
    } else if (isVert) {
      if (verticalHitsAnyCard(a.x, a.y, b.y, otherBoxes, endBoxes, pad)) return true;
    } else if (Math.hypot(b.x - a.x, b.y - a.y) >= 1) {
      return true;
    }
  }
  return false;
}

function resolveAdaptiveStubMin(
  pt: Point2D,
  side: Position,
  blockingBoxes: readonly NodeBox[],
): number {
  const clearance = computePortRayClearance(pt, side, blockingBoxes, CARD_HARD_PAD);
  if (clearance < MIN_PORT_STUB + CARD_HARD_PAD) {
    return Math.max(3, roundCoord(clearance / 2));
  }
  return MIN_PORT_STUB;
}

function routeSingleEdgeFast(params: {
  edgeId?: string;
  sourceId: string;
  targetId: string;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sourceSide: Position;
  targetSide: Position;
  obstacles: readonly NodeBox[];
  usedH: readonly HSegment[];
  usedV: readonly VSegment[];
}): { points: Point2D[]; wasDetoured: boolean } {
  const { edgeId, sourceId, targetId, sx, sy, tx, ty, sourceSide, targetSide, obstacles, usedH, usedV } = params;

  // Self-loop edge with lane separation
  if (sourceId === targetId) {
    const selfBox = obstacles.find((b) => b.id === sourceId);
    const otherBoxes = obstacles.filter((b) => b.id !== sourceId);
    const prefLoopX = (selfBox ? selfBox.x + selfBox.width : sx) + 36;
    const prefLoopY = (selfBox ? selfBox.y : sy) - 30;
    const loopX = findFreeVerticalX(prefLoopX, prefLoopY, sy, otherBoxes, usedV, { min: sx + 22 }, edgeId);
    const loopY = findFreeHorizontalY(prefLoopY, tx, loopX, otherBoxes, usedH, { max: ty - 22 }, edgeId);
    return {
      points: [
        { x: sx, y: sy },
        { x: loopX, y: sy },
        { x: loopX, y: loopY },
        { x: tx, y: loopY },
        { x: tx, y: ty },
      ],
      wasDetoured: true,
    };
  }

  const otherBoxes = obstacles.filter((b) => b.id !== sourceId && b.id !== targetId);
  const srcBox = obstacles.find((b) => b.id === sourceId);
  const tgtBox = obstacles.find((b) => b.id === targetId);
  const endBoxes = [srcBox, tgtBox].filter((b): b is NodeBox => Boolean(b));
  const srcIsVert = sourceSide === Position.Top || sourceSide === Position.Bottom;
  const tgtIsVert = targetSide === Position.Top || targetSide === Position.Bottom;
  const srcMinStub = resolveAdaptiveStubMin(
    { x: sx, y: sy },
    sourceSide,
    obstacles.filter((b) => b.id !== sourceId),
  );
  const tgtMinStub = resolveAdaptiveStubMin(
    { x: tx, y: ty },
    targetSide,
    obstacles.filter((b) => b.id !== targetId),
  );

  // Perpendicular ports (Horizontal <-> Vertical): try clean L-bend first, then 4-segment corner detour
  if (srcIsVert !== tgtIsVert) {
    if (!srcIsVert && tgtIsVert) {
      const exitDir = sourceSide === Position.Left ? -1 : 1;
      const enterDir = targetSide === Position.Bottom ? 1 : -1;
      if ((tx - sx) * exitDir >= srcMinStub && (sy - ty) * enterDir >= tgtMinStub) {
        const lPts: Point2D[] = [
          { x: sx, y: sy },
          { x: tx, y: sy },
          { x: tx, y: ty },
        ];
        const lBlocked = polylineHitsAnyCard(lPts, otherBoxes, endBoxes, OBSTACLE_PAD);
        const lCollapsed =
          hasHorizontalCollapse(sy, sx, tx, usedH, edgeId) ||
          hasVerticalCollapse(tx, sy, ty, usedV, edgeId);
        if (!lBlocked && !lCollapsed) {
          return { points: lPts, wasDetoured: false };
        }
      }

      const rawExitX = sx + exitDir * Math.max(srcMinStub, STUB_BASE);
      const rawEnterY = ty + enterDir * Math.max(tgtMinStub, STUB_BASE);
      const exitX = findFreeVerticalX(
        rawExitX,
        sy,
        rawEnterY,
        otherBoxes,
        usedV,
        exitDir > 0 ? { min: sx + srcMinStub } : { max: sx - srcMinStub },
        edgeId,
        OBSTACLE_PAD,
        (candX) =>
          computeHorizontalLanePenalty(sy, sx, candX, usedH, edgeId) +
          scoreHorizontalStubObstacles(sx, candX, sy, otherBoxes) +
          scoreEndBoxVerticalOverlap(candX, sy, rawEnterY, endBoxes),
      );
      const enterY = findFreeHorizontalY(
        rawEnterY,
        exitX,
        tx,
        otherBoxes,
        usedH,
        enterDir > 0 ? { min: ty + tgtMinStub } : { max: ty - tgtMinStub },
        edgeId,
        OBSTACLE_PAD,
        (candY) =>
          computeVerticalLanePenalty(tx, candY, ty, usedV, edgeId) +
          scoreVerticalStubObstacles(tx, candY, ty, otherBoxes) +
          scoreEndBoxHorizontalOverlap(exitX, tx, candY, endBoxes),
      );
      return {
        points: [
          { x: sx, y: sy },
          { x: exitX, y: sy },
          { x: exitX, y: enterY },
          { x: tx, y: enterY },
          { x: tx, y: ty },
        ],
        wasDetoured: true,
      };
    }

    // Vertical -> Horizontal
    const exitDir = sourceSide === Position.Top ? -1 : 1;
    const enterDir = targetSide === Position.Right ? 1 : -1;
    if ((ty - sy) * exitDir >= srcMinStub && (sx - tx) * enterDir >= tgtMinStub) {
      const lPts: Point2D[] = [
        { x: sx, y: sy },
        { x: sx, y: ty },
        { x: tx, y: ty },
      ];
      const lBlocked = polylineHitsAnyCard(lPts, otherBoxes, endBoxes, OBSTACLE_PAD);
      const lCollapsed =
        hasVerticalCollapse(sx, sy, ty, usedV, edgeId) ||
        hasHorizontalCollapse(ty, sx, tx, usedH, edgeId);
      if (!lBlocked && !lCollapsed) {
        return { points: lPts, wasDetoured: false };
      }
    }

    const rawExitY = sy + exitDir * Math.max(srcMinStub, STUB_BASE);
    const rawEnterX = tx + enterDir * Math.max(tgtMinStub, STUB_BASE);
    const exitY = findFreeHorizontalY(
      rawExitY,
      sx,
      rawEnterX,
      otherBoxes,
      usedH,
      exitDir > 0 ? { min: sy + srcMinStub } : { max: sy - srcMinStub },
      edgeId,
      OBSTACLE_PAD,
      (candY) =>
        computeVerticalLanePenalty(sx, sy, candY, usedV, edgeId) +
        scoreVerticalStubObstacles(sx, sy, candY, otherBoxes) +
        scoreEndBoxHorizontalOverlap(sx, rawEnterX, candY, endBoxes),
    );
    const enterX = findFreeVerticalX(
      rawEnterX,
      exitY,
      ty,
      otherBoxes,
      usedV,
      enterDir > 0 ? { min: tx + tgtMinStub } : { max: tx - tgtMinStub },
      edgeId,
      OBSTACLE_PAD,
      (candX) =>
        computeHorizontalLanePenalty(ty, candX, tx, usedH, edgeId) +
        scoreHorizontalStubObstacles(candX, tx, ty, otherBoxes) +
        scoreEndBoxVerticalOverlap(candX, exitY, ty, endBoxes),
    );
    return {
      points: [
        { x: sx, y: sy },
        { x: sx, y: exitY },
        { x: enterX, y: exitY },
        { x: enterX, y: ty },
        { x: tx, y: ty },
      ],
      wasDetoured: true,
    };
  }

  const isVertical = srcIsVert;

  if (!isVertical) {
    const exitDir = sourceSide === Position.Left ? -1 : 1;
    const enterDir = targetSide === Position.Right ? 1 : -1;

    // Clean 3-segment C-route when both ports face the same side (Left->Left or Right->Right)
    if (sourceSide === targetSide) {
      const outerRef = exitDir > 0 ? Math.max(sx, tx) + STUB_BASE : Math.min(sx, tx) - STUB_BASE;
      const cMinStub = Math.min(srcMinStub, tgtMinStub);
      const cBounds =
        exitDir > 0 ? { min: Math.max(sx, tx) + cMinStub } : { max: Math.min(sx, tx) - cMinStub };
      const laneX = findFreeVerticalX(
        outerRef,
        sy,
        ty,
        otherBoxes,
        usedV,
        cBounds,
        edgeId,
        OBSTACLE_PAD,
        (candX) =>
          computeHorizontalLanePenalty(sy, sx, candX, usedH, edgeId) +
          computeHorizontalLanePenalty(ty, candX, tx, usedH, edgeId) +
          scoreHorizontalStubObstacles(sx, candX, sy, otherBoxes) +
          scoreHorizontalStubObstacles(candX, tx, ty, otherBoxes) +
          scoreEndBoxVerticalOverlap(candX, sy, ty, endBoxes),
      );
      const cPts: Point2D[] = [
        { x: sx, y: sy },
        { x: laneX, y: sy },
        { x: laneX, y: ty },
        { x: tx, y: ty },
      ];
      if (!polylineHitsAnyCard(cPts, otherBoxes, endBoxes, CARD_BODY_PAD)) {
        return { points: cPts, wasDetoured: true };
      }
    }

    const isForwardFacing =
      (sourceSide === Position.Right && targetSide === Position.Left && tx > sx + 38) ||
      (sourceSide === Position.Left && targetSide === Position.Right && tx < sx - 38);

    // Try a clean direct straight or 3-segment Z-route first when forward-facing
    if (isForwardFacing) {
      if (Math.abs(sy - ty) <= 2) {
        const blockedStraight = otherBoxes.some((b) => segmentIntersectsHorizontalBox(sx, tx, sy, b, OBSTACLE_PAD));
        const overlappedStraight = hasHorizontalCollapse(sy, sx, tx, usedH, edgeId);
        if (!blockedStraight && !overlappedStraight) {
          return {
            points: [
              { x: sx, y: sy },
              { x: tx, y: ty },
            ],
            wasDetoured: false,
          };
        }
      }

      const minMidX = Math.min(sx, tx) + 22;
      const maxMidX = Math.max(sx, tx) - 22;
      const preferredMidX = (sx + tx) / 2;
      const midX = findFreeVerticalX(
        preferredMidX,
        sy,
        ty,
        otherBoxes,
        usedV,
        { min: minMidX, max: maxMidX },
        edgeId,
        OBSTACLE_PAD,
        (candX) =>
          computeHorizontalLanePenalty(sy, sx, candX, usedH, edgeId) +
          computeHorizontalLanePenalty(ty, candX, tx, usedH, edgeId),
      );

      const zBlocked =
        otherBoxes.some(
          (b) =>
            segmentIntersectsHorizontalBox(sx, midX, sy, b, OBSTACLE_PAD) ||
            segmentIntersectsVerticalBox(midX, sy, ty, b, OBSTACLE_PAD) ||
            segmentIntersectsHorizontalBox(midX, tx, ty, b, OBSTACLE_PAD),
        ) ||
        endBoxes.some((eb) => segmentOverlapsBoxBodyVertical(midX, sy, ty, eb, CARD_BODY_PAD));
      const zCollapsed =
        hasVerticalCollapse(midX, sy, ty, usedV, edgeId) ||
        hasHorizontalCollapse(sy, sx, midX, usedH, edgeId) ||
        hasHorizontalCollapse(ty, midX, tx, usedH, edgeId);

      if (!zBlocked && !zCollapsed) {
        return {
          points: [
            { x: sx, y: sy },
            { x: midX, y: sy },
            { x: midX, y: ty },
            { x: tx, y: ty },
          ],
          wasDetoured: false,
        };
      }
    }

    // Obstacle detour or multi-lane corridor route with global lane separation
    const rawExitX = sx + exitDir * STUB_BASE;
    const rawEnterX = tx + enterDir * STUB_BASE;
    const refY = (sy + ty) / 2;

    const pickDetourY = (spanX1: number, spanX2: number): number => {
      const spanMinX = Math.min(spanX1, spanX2) - 4;
      const spanMaxX = Math.max(spanX1, spanX2) + 4;
      const occupiedYs: number[] = [];
      for (const seg of usedH) {
        if (edgeId && seg.edgeId === edgeId) continue;
        if (spanMaxX > seg.minX && spanMinX < seg.maxX) occupiedYs.push(seg.y);
      }

      const baseCandidates: number[] = [];
      if (isForwardFacing) {
        baseCandidates.push(refY, sy, ty);
      }
      const inCorridor = obstacles.filter(
        (b) =>
          spanMaxX > b.x - OBSTACLE_PAD &&
          spanMinX < b.x + b.width + OBSTACLE_PAD,
      );
      for (const b of inCorridor) {
        baseCandidates.push(
          b.y - DETOUR_MARGIN,
          b.y - 14,
          b.y + b.height + 14,
          b.y + b.height + DETOUR_MARGIN,
        );
      }
      if (inCorridor.length > 1) {
        const sortedByTop = [...inCorridor].sort((a, b) => a.y - b.y);
        for (let i = 0; i < sortedByTop.length - 1; i++) {
          const upper = sortedByTop[i]!;
          const lower = sortedByTop[i + 1]!;
          const gap = lower.y - (upper.y + upper.height);
          if (gap >= 12) {
            baseCandidates.push(roundCoord((upper.y + upper.height + lower.y) / 2));
          }
        }
      }
      if (inCorridor.length > 0) {
        const minTop = Math.min(...inCorridor.map((b) => b.y)) - DETOUR_MARGIN;
        const maxBottom = Math.max(...inCorridor.map((b) => b.y + b.height)) + DETOUR_MARGIN;
        baseCandidates.push(minTop, maxBottom, minTop - 48, maxBottom + 48, minTop - 112, maxBottom + 112);
      }
      if (srcBox) baseCandidates.push(srcBox.y - DETOUR_MARGIN, srcBox.y + srcBox.height + DETOUR_MARGIN);
      if (tgtBox) baseCandidates.push(tgtBox.y - DETOUR_MARGIN, tgtBox.y + tgtBox.height + DETOUR_MARGIN);
      if (baseCandidates.length === 0) baseCandidates.push(refY - DETOUR_MARGIN, refY + DETOUR_MARGIN);

      const rawCands: number[] = [];
      for (const base of baseCandidates) {
        for (let lane = -10; lane <= 10; lane++) {
          rawCands.push(roundCoord(base + lane * LANE_SPACING));
        }
        for (const sub of [-MIN_WIRE_GAP, MIN_WIRE_GAP]) {
          rawCands.push(roundCoord(base + sub));
        }
      }
      occupiedYs.sort((a, b) => a - b);
      for (let i = 0; i < occupiedYs.length; i++) {
        const y = occupiedYs[i]!;
        rawCands.push(roundCoord(y - LANE_SPACING), roundCoord(y + LANE_SPACING));
        if (i > 0) rawCands.push(roundCoord((occupiedYs[i - 1]! + y) / 2));
      }

      rawCands.sort((a, b) => a - b);
      const expanded: number[] = [rawCands[0]!];
      for (let i = 1; i < rawCands.length; i++) {
        if (rawCands[i]! - expanded[expanded.length - 1]! >= 1) expanded.push(rawCands[i]!);
      }

      let best = expanded[0]!;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const candY of expanded) {
        const score =
          scoreHorizontalChannel(candY, spanX1, spanX2, otherBoxes, refY, usedH, CHANNEL_CLEARANCE, edgeId) +
          scoreEndBoxHorizontalOverlap(spanX1, spanX2, candY, endBoxes);
        if (score < bestScore) {
          bestScore = score;
          best = candY;
        }
      }
      return best;
    };

    const pickExitX = (targetY: number) =>
      findFreeVerticalX(
        rawExitX,
        sy,
        targetY,
        otherBoxes,
        usedV,
        exitDir > 0 ? { min: sx + srcMinStub } : { max: sx - srcMinStub },
        edgeId,
        OBSTACLE_PAD,
        (candX) =>
          computeHorizontalLanePenalty(sy, sx, candX, usedH, edgeId) +
          scoreHorizontalStubObstacles(sx, candX, sy, otherBoxes) +
          scoreEndBoxVerticalOverlap(candX, sy, targetY, endBoxes),
      );

    const pickEnterX = (sourceY: number) =>
      findFreeVerticalX(
        rawEnterX,
        sourceY,
        ty,
        otherBoxes,
        usedV,
        enterDir > 0 ? { min: tx + tgtMinStub } : { max: tx - tgtMinStub },
        edgeId,
        OBSTACLE_PAD,
        (candX) =>
          computeHorizontalLanePenalty(ty, candX, tx, usedH, edgeId) +
          scoreHorizontalStubObstacles(candX, tx, ty, otherBoxes) +
          scoreEndBoxVerticalOverlap(candX, sourceY, ty, endBoxes),
      );

    let bestY = pickDetourY(rawExitX, rawEnterX);
    let exitX = pickExitX(bestY);
    let enterX = pickEnterX(bestY);

    // Re-check bestY across the final [exitX, enterX] span so widened stubs never intersect a card or collapse wires
    if (
      horizontalHitsAnyCard(exitX, enterX, bestY, otherBoxes, endBoxes, CARD_BODY_PAD) ||
      hasHorizontalCollapse(bestY, exitX, enterX, usedH, edgeId)
    ) {
      bestY = pickDetourY(exitX, enterX);
      exitX = pickExitX(bestY);
      enterX = pickEnterX(bestY);
      if (horizontalHitsAnyCard(exitX, enterX, bestY, otherBoxes, endBoxes, CARD_BODY_PAD)) {
        bestY = pickDetourY(exitX, enterX);
      }
    }

    return {
      points: [
        { x: sx, y: sy },
        { x: exitX, y: sy },
        { x: exitX, y: bestY },
        { x: enterX, y: bestY },
        { x: enterX, y: ty },
        { x: tx, y: ty },
      ],
      wasDetoured: true,
    };
  }

  // Vertical ports (Top / Bottom)
  const exitDir = sourceSide === Position.Top ? -1 : 1;
  const enterDir = targetSide === Position.Bottom ? 1 : -1;

  // Clean 3-segment C-route when both ports face the same side (Top->Top or Bottom->Bottom)
  if (sourceSide === targetSide) {
    const outerRef = exitDir > 0 ? Math.max(sy, ty) + STUB_BASE : Math.min(sy, ty) - STUB_BASE;
    const cMinStub = Math.min(srcMinStub, tgtMinStub);
    const cBounds =
      exitDir > 0 ? { min: Math.max(sy, ty) + cMinStub } : { max: Math.min(sy, ty) - cMinStub };
    const laneY = findFreeHorizontalY(
      outerRef,
      sx,
      tx,
      otherBoxes,
      usedH,
      cBounds,
      edgeId,
      OBSTACLE_PAD,
      (candY) =>
        computeVerticalLanePenalty(sx, sy, candY, usedV, edgeId) +
        computeVerticalLanePenalty(tx, candY, ty, usedV, edgeId) +
        scoreVerticalStubObstacles(sx, sy, candY, otherBoxes) +
        scoreVerticalStubObstacles(tx, candY, ty, otherBoxes) +
        scoreEndBoxHorizontalOverlap(sx, tx, candY, endBoxes),
    );
    const cPts: Point2D[] = [
      { x: sx, y: sy },
      { x: sx, y: laneY },
      { x: tx, y: laneY },
      { x: tx, y: ty },
    ];
    if (!polylineHitsAnyCard(cPts, otherBoxes, endBoxes, CARD_BODY_PAD)) {
      return { points: cPts, wasDetoured: true };
    }
  }

  const isForwardFacing =
    (sourceSide === Position.Bottom && targetSide === Position.Top && ty > sy + 38) ||
    (sourceSide === Position.Top && targetSide === Position.Bottom && ty < sy - 38);

  if (isForwardFacing) {
    if (Math.abs(sx - tx) <= 2) {
      const blockedStraight = otherBoxes.some((b) => segmentIntersectsVerticalBox(sx, sy, ty, b, OBSTACLE_PAD));
      const overlappedStraight = hasVerticalCollapse(sx, sy, ty, usedV, edgeId);
      if (!blockedStraight && !overlappedStraight) {
        return {
          points: [
            { x: sx, y: sy },
            { x: tx, y: ty },
          ],
          wasDetoured: false,
        };
      }
    }

    const minMidY = Math.min(sy, ty) + 22;
    const maxMidY = Math.max(sy, ty) - 22;
    const midY = findFreeHorizontalY(
      (sy + ty) / 2,
      sx,
      tx,
      otherBoxes,
      usedH,
      { min: minMidY, max: maxMidY },
      edgeId,
      OBSTACLE_PAD,
      (candY) =>
        computeVerticalLanePenalty(sx, sy, candY, usedV, edgeId) +
        computeVerticalLanePenalty(tx, candY, ty, usedV, edgeId),
    );

    const zBlocked =
      otherBoxes.some(
        (b) =>
          segmentIntersectsVerticalBox(sx, sy, midY, b, OBSTACLE_PAD) ||
          segmentIntersectsHorizontalBox(sx, tx, midY, b, OBSTACLE_PAD) ||
          segmentIntersectsVerticalBox(tx, midY, ty, b, OBSTACLE_PAD),
      ) ||
      endBoxes.some((eb) => segmentOverlapsBoxBodyHorizontal(sx, tx, midY, eb, CARD_BODY_PAD));
    const zCollapsed =
      hasHorizontalCollapse(midY, sx, tx, usedH, edgeId) ||
      hasVerticalCollapse(sx, sy, midY, usedV, edgeId) ||
      hasVerticalCollapse(tx, midY, ty, usedV, edgeId);

    if (!zBlocked && !zCollapsed) {
      return {
        points: [
          { x: sx, y: sy },
          { x: sx, y: midY },
          { x: tx, y: midY },
          { x: tx, y: ty },
        ],
        wasDetoured: false,
      };
    }
  }

  const rawExitY = sy + exitDir * STUB_BASE;
  const rawEnterY = ty + enterDir * STUB_BASE;
  const refX = (sx + tx) / 2;

  const pickDetourX = (spanY1: number, spanY2: number): number => {
    const spanMinY = Math.min(spanY1, spanY2) - 4;
    const spanMaxY = Math.max(spanY1, spanY2) + 4;
    const occupiedXs: number[] = [];
    for (const seg of usedV) {
      if (edgeId && seg.edgeId === edgeId) continue;
      if (spanMaxY > seg.minY && spanMinY < seg.maxY) occupiedXs.push(seg.x);
    }

    const baseCandidates: number[] = [];
    if (isForwardFacing) {
      baseCandidates.push(refX, sx, tx);
    }
    const inCorridor = obstacles.filter(
      (b) =>
        spanMaxY > b.y - OBSTACLE_PAD &&
        spanMinY < b.y + b.height + OBSTACLE_PAD,
    );
    for (const b of inCorridor) {
      baseCandidates.push(
        b.x - DETOUR_MARGIN,
        b.x - 14,
        b.x + b.width + 14,
        b.x + b.width + DETOUR_MARGIN,
      );
    }
    if (inCorridor.length > 1) {
      const sortedByLeft = [...inCorridor].sort((a, b) => a.x - b.x);
      for (let i = 0; i < sortedByLeft.length - 1; i++) {
        const left = sortedByLeft[i]!;
        const right = sortedByLeft[i + 1]!;
        const gap = right.x - (left.x + left.width);
        if (gap >= 12) {
          baseCandidates.push(roundCoord((left.x + left.width + right.x) / 2));
        }
      }
    }
    if (inCorridor.length > 0) {
      const minLeft = Math.min(...inCorridor.map((b) => b.x)) - DETOUR_MARGIN;
      const maxRight = Math.max(...inCorridor.map((b) => b.x + b.width)) + DETOUR_MARGIN;
      baseCandidates.push(minLeft, maxRight, minLeft - 48, maxRight + 48, minLeft - 112, maxRight + 112);
    }
    if (srcBox) baseCandidates.push(srcBox.x - DETOUR_MARGIN, srcBox.x + srcBox.width + DETOUR_MARGIN);
    if (tgtBox) baseCandidates.push(tgtBox.x - DETOUR_MARGIN, tgtBox.x + tgtBox.width + DETOUR_MARGIN);
    if (baseCandidates.length === 0) baseCandidates.push(refX - DETOUR_MARGIN, refX + DETOUR_MARGIN);

    const rawCands: number[] = [];
    for (const base of baseCandidates) {
      for (let lane = -10; lane <= 10; lane++) {
        rawCands.push(roundCoord(base + lane * LANE_SPACING));
      }
      for (const sub of [-MIN_WIRE_GAP, MIN_WIRE_GAP]) {
        rawCands.push(roundCoord(base + sub));
      }
    }
    occupiedXs.sort((a, b) => a - b);
    for (let i = 0; i < occupiedXs.length; i++) {
      const x = occupiedXs[i]!;
      rawCands.push(roundCoord(x - LANE_SPACING), roundCoord(x + LANE_SPACING));
      if (i > 0) rawCands.push(roundCoord((occupiedXs[i - 1]! + x) / 2));
    }

    rawCands.sort((a, b) => a - b);
    const expanded: number[] = [rawCands[0]!];
    for (let i = 1; i < rawCands.length; i++) {
      if (rawCands[i]! - expanded[expanded.length - 1]! >= 1) expanded.push(rawCands[i]!);
    }

    let best = expanded[0]!;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const candX of expanded) {
      const score =
        scoreVerticalChannel(candX, spanY1, spanY2, otherBoxes, refX, usedV, CHANNEL_CLEARANCE, edgeId) +
        scoreEndBoxVerticalOverlap(candX, spanY1, spanY2, endBoxes);
      if (score < bestScore) {
        bestScore = score;
        best = candX;
      }
    }
    return best;
  };

  const pickExitY = (targetX: number) =>
    findFreeHorizontalY(
      rawExitY,
      sx,
      targetX,
      otherBoxes,
      usedH,
      exitDir > 0 ? { min: sy + srcMinStub } : { max: sy - srcMinStub },
      edgeId,
      OBSTACLE_PAD,
      (candY) =>
        computeVerticalLanePenalty(sx, sy, candY, usedV, edgeId) +
        scoreVerticalStubObstacles(sx, sy, candY, otherBoxes) +
        scoreEndBoxHorizontalOverlap(sx, targetX, candY, endBoxes),
    );

  const pickEnterY = (sourceX: number) =>
    findFreeHorizontalY(
      rawEnterY,
      sourceX,
      tx,
      otherBoxes,
      usedH,
      enterDir > 0 ? { min: ty + tgtMinStub } : { max: ty - tgtMinStub },
      edgeId,
      OBSTACLE_PAD,
      (candY) =>
        computeVerticalLanePenalty(tx, candY, ty, usedV, edgeId) +
        scoreVerticalStubObstacles(tx, candY, ty, otherBoxes) +
        scoreEndBoxHorizontalOverlap(sourceX, tx, candY, endBoxes),
    );

  let bestX = pickDetourX(rawExitY, rawEnterY);
  let exitY = pickExitY(bestX);
  let enterY = pickEnterY(bestX);

  if (
    verticalHitsAnyCard(bestX, exitY, enterY, otherBoxes, endBoxes, CARD_BODY_PAD) ||
    hasVerticalCollapse(bestX, exitY, enterY, usedV, edgeId)
  ) {
    bestX = pickDetourX(exitY, enterY);
    exitY = pickExitY(bestX);
    enterY = pickEnterY(bestX);
    if (verticalHitsAnyCard(bestX, exitY, enterY, otherBoxes, endBoxes, CARD_BODY_PAD)) {
      bestX = pickDetourX(exitY, enterY);
    }
  }

  return {
    points: [
      { x: sx, y: sy },
      { x: sx, y: exitY },
      { x: bestX, y: exitY },
      { x: bestX, y: enterY },
      { x: tx, y: enterY },
      { x: tx, y: ty },
    ],
    wasDetoured: true,
  };
}

function routeSingleEdgeWithLanes(params: {
  edgeId?: string;
  sourceId: string;
  targetId: string;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sourceSide: Position;
  targetSide: Position;
  obstacles: readonly NodeBox[];
  usedH: readonly HSegment[];
  usedV: readonly VSegment[];
}): { points: Point2D[]; wasDetoured: boolean } {
  const fast = routeSingleEdgeFast(params);
  if (params.sourceId === params.targetId) return fast;

  const otherBoxes = params.obstacles.filter((b) => b.id !== params.sourceId && b.id !== params.targetId);
  const srcBox = params.obstacles.find((b) => b.id === params.sourceId);
  const tgtBox = params.obstacles.find((b) => b.id === params.targetId);
  const endBoxes = [srcBox, tgtBox].filter((b): b is NodeBox => Boolean(b));

  const cardHitSeverity = (pts: readonly Point2D[]): number => {
    if (polylineHitsAnyCard(pts, otherBoxes, endBoxes, 0)) return 3;
    if (polylineHitsAnyCard(pts, otherBoxes, endBoxes, CARD_HARD_PAD)) return 2;
    if (polylineHitsAnyCard(pts, otherBoxes, endBoxes, CARD_BODY_PAD)) return 1;
    return 0;
  };

  const fastSeverity = cardHitSeverity(fast.points);
  if (fastSeverity === 0) {
    return fast;
  }

  // Exact orthogonal visibility-grid A* fallback guarantees zero card crossings whenever any open corridor exists
  const astarPoints = routeEdgeWithOrthogonalAStar({
    edgeId: params.edgeId,
    sx: params.sx,
    sy: params.sy,
    sourceSide: params.sourceSide,
    tx: params.tx,
    ty: params.ty,
    targetSide: params.targetSide,
    srcBox,
    tgtBox,
    otherBoxes,
    obstacles: params.obstacles,
    usedH: params.usedH,
    usedV: params.usedV,
  });

  if (astarPoints && cardHitSeverity(astarPoints) < fastSeverity) {
    return { points: astarPoints, wasDetoured: true };
  }

  return fast;
}

export interface CollinearOverlapReport {
  orientation: "horizontal" | "vertical";
  edgeA: string;
  edgeB: string;
  gap: number;
  overlapSpan: number;
}

/**
 * Inspects routed polylines across different edges and returns any collinear / collapsed
 * same-orientation segment pairs whose parallel spans overlap with separation `< minGap`.
 */
export function findCollinearEdgeOverlaps(
  routedEdges: ReadonlyMap<string, Pick<RoutedEdgePath, "points">>,
  minGap = 6,
): CollinearOverlapReport[] {
  const hSegs: Array<{ edgeId: string; y: number; minX: number; maxX: number }> = [];
  const vSegs: Array<{ edgeId: string; x: number; minY: number; maxY: number }> = [];

  for (const [edgeId, routed] of routedEdges.entries()) {
    const pts = routed.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 6) {
        hSegs.push({ edgeId, y: a.y, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x) });
      } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 6) {
        vSegs.push({ edgeId, x: a.x, minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) });
      }
    }
  }

  const overlaps: CollinearOverlapReport[] = [];
  for (let i = 0; i < hSegs.length; i++) {
    const a = hSegs[i]!;
    for (let j = i + 1; j < hSegs.length; j++) {
      const b = hSegs[j]!;
      if (a.edgeId === b.edgeId) continue;
      const gap = Math.abs(a.y - b.y);
      if (gap >= minGap) continue;
      const span = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
      if (span > 2) {
        overlaps.push({ orientation: "horizontal", edgeA: a.edgeId, edgeB: b.edgeId, gap, overlapSpan: span });
      }
    }
  }
  for (let i = 0; i < vSegs.length; i++) {
    const a = vSegs[i]!;
    for (let j = i + 1; j < vSegs.length; j++) {
      const b = vSegs[j]!;
      if (a.edgeId === b.edgeId) continue;
      const gap = Math.abs(a.x - b.x);
      if (gap >= minGap) continue;
      const span = Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY);
      if (span > 2) {
        overlaps.push({ orientation: "vertical", edgeA: a.edgeId, edgeB: b.edgeId, gap, overlapSpan: span });
      }
    }
  }
  return overlaps;
}

export interface EdgeCardIntersectionReport {
  edgeId: string;
  cardId: string;
  segIndex: number;
  orientation: "horizontal" | "vertical";
}

/**
 * Inspects routed polylines against every architecture card and returns any segment
 * that enters a card body (excluding valid port-border touches on an edge's own endpoints).
 */
export function findEdgeCardIntersections(
  routedEdges: ReadonlyMap<string, Pick<RoutedEdgePath, "points">>,
  edges: readonly Pick<BatchEdgeRouteInput, "id" | "sourceId" | "targetId">[],
  obstacles: readonly NodeBox[],
  pad = 0,
): EdgeCardIntersectionReport[] {
  const edgeMetaById = new Map(edges.map((e) => [e.id, e]));
  const hits: EdgeCardIntersectionReport[] = [];

  for (const [edgeId, routed] of routedEdges.entries()) {
    const meta = edgeMetaById.get(edgeId);
    const pts = routed.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const isHoriz = Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 1;
      const isVert = Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 1;
      if (!isHoriz && !isVert) continue;

      for (const box of obstacles) {
        const isEndpoint = meta ? box.id === meta.sourceId || box.id === meta.targetId : false;
        const crosses = isHoriz
          ? isEndpoint
            ? segmentOverlapsBoxBodyHorizontal(a.x, b.x, a.y, box, pad)
            : segmentIntersectsHorizontalBox(a.x, b.x, a.y, box, pad)
          : isEndpoint
            ? segmentOverlapsBoxBodyVertical(a.x, a.y, b.y, box, pad)
            : segmentIntersectsVerticalBox(a.x, a.y, b.y, box, pad);
        if (crosses) {
          hits.push({
            edgeId,
            cardId: box.id,
            segIndex: i,
            orientation: isHoriz ? "horizontal" : "vertical",
          });
        }
      }
    }
  }
  return hits;
}

interface IndexedRoutedItem {
  edge: BatchEdgeRouteInput;
  source: Point2D;
  target: Point2D;
  points: Point2D[];
  wasDetoured: boolean;
}

/**
 * Pass 1.5: Global collinear segment de-collision & card-clearance enforcement.
 * Detects any residual collinear/near-collinear overlaps between different edges or
 * card-body intersections and shifts interior corridor segments into clear parallel tracks.
 */
function decollideCollinearSegments(
  routedGeometry: IndexedRoutedItem[],
  obstacles: readonly NodeBox[],
): void {
  const MAX_PASSES = 6;

  const rebuildAllSegments = () => {
    const allH: Array<HSegment & { itemIdx: number; segIdx: number }> = [];
    const allV: Array<VSegment & { itemIdx: number; segIdx: number }> = [];
    for (let itemIdx = 0; itemIdx < routedGeometry.length; itemIdx++) {
      const item = routedGeometry[itemIdx]!;
      const pts = item.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        if (Math.abs(a.y - b.y) < 0.5 && Math.abs(a.x - b.x) >= 6) {
          allH.push({ itemIdx, segIdx: i, edgeId: item.edge.id, y: a.y, minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x) });
        } else if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) >= 6) {
          allV.push({ itemIdx, segIdx: i, edgeId: item.edge.id, x: a.x, minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) });
        }
      }
    }
    return { allH, allV };
  };

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    const { allH, allV } = rebuildAllSegments();

    // Try shifting interior horizontal segments that collide with wires or graze/cross any card
    for (const seg of allH) {
      const item = routedGeometry[seg.itemIdx]!;
      const pts = item.points;
      const k = seg.segIdx;
      if (k <= 0 || k >= pts.length - 2) continue; // Fixed port stub
      const prevPt = pts[k - 1]!;
      const nextPt = pts[k + 2]!;
      const curA = pts[k]!;
      const curB = pts[k + 1]!;

      const otherBoxes = obstacles.filter((b) => b.id !== item.edge.sourceId && b.id !== item.edge.targetId);
      const endBoxes = obstacles.filter((b) => b.id === item.edge.sourceId || b.id === item.edge.targetId);

      const hitsCardAtY = (candY: number, pad: number) =>
        horizontalHitsAnyCard(curA.x, curB.x, candY, otherBoxes, endBoxes, pad) ||
        verticalHitsAnyCard(curA.x, prevPt.y, candY, otherBoxes, endBoxes, pad) ||
        verticalHitsAnyCard(curB.x, candY, nextPt.y, otherBoxes, endBoxes, pad);

      const currentlyHitsCard = hitsCardAtY(seg.y, CARD_BODY_PAD);
      const needsFix =
        currentlyHitsCard ||
        hasHorizontalCollapse(seg.y, seg.minX, seg.maxX, allH, item.edge.id, MIN_WIRE_GAP) ||
        hasVerticalCollapse(curA.x, prevPt.y, curA.y, allV, item.edge.id, MIN_WIRE_GAP) ||
        hasVerticalCollapse(curB.x, curB.y, nextPt.y, allV, item.edge.id, MIN_WIRE_GAP);
      if (!needsFix) continue;

      // Respect port-exit direction if k === 1 or k + 1 === pts.length - 2 (preserving tight-gap stubs)
      let minBound: number | undefined;
      let maxBound: number | undefined;
      if (k === 1) {
        const curStub = Math.max(2, Math.min(MIN_PORT_STUB, Math.abs(curA.y - item.source.y)));
        if (item.edge.sourceSide === Position.Bottom) minBound = item.source.y + curStub;
        if (item.edge.sourceSide === Position.Top) maxBound = item.source.y - curStub;
      }
      if (k + 1 === pts.length - 2) {
        const curStub = Math.max(2, Math.min(MIN_PORT_STUB, Math.abs(curB.y - item.target.y)));
        if (item.edge.targetSide === Position.Top) {
          const cap = item.target.y - curStub;
          maxBound = maxBound !== undefined ? Math.min(maxBound, cap) : cap;
        }
        if (item.edge.targetSide === Position.Bottom) {
          const floor = item.target.y + curStub;
          minBound = minBound !== undefined ? Math.max(minBound, floor) : floor;
        }
      }
      if (minBound !== undefined && maxBound !== undefined && minBound > maxBound) continue;

      const occupiedYs = allH
        .filter((o) => o.edgeId !== item.edge.id && Math.min(seg.maxX, o.maxX) - Math.max(seg.minX, o.minX) > 2)
        .map((o) => o.y);
      const candidates = buildAdaptiveAxisCandidates(seg.y, occupiedYs, { min: minBound, max: maxBound });
      if (currentlyHitsCard) {
        for (const box of obstacles) {
          if (seg.maxX > box.x - OBSTACLE_PAD && seg.minX < box.x + box.width + OBSTACLE_PAD) {
            for (const escapeY of [
              box.y - DETOUR_MARGIN,
              box.y - 14,
              box.y + box.height + 14,
              box.y + box.height + DETOUR_MARGIN,
            ]) {
              if (minBound !== undefined && escapeY < minBound) continue;
              if (maxBound !== undefined && escapeY > maxBound) continue;
              candidates.push(roundCoord(escapeY));
            }
          }
        }
      }

      const currentPenalty =
        (hitsCardAtY(seg.y, CARD_HARD_PAD)
          ? CARD_HARD_HIT_PENALTY
          : currentlyHitsCard
            ? CARD_BODY_HIT_PENALTY
            : 0) +
        computeHorizontalLanePenalty(seg.y, seg.minX, seg.maxX, allH, item.edge.id) +
        computeVerticalLanePenalty(curA.x, prevPt.y, curA.y, allV, item.edge.id) +
        computeVerticalLanePenalty(curB.x, curB.y, nextPt.y, allV, item.edge.id);
      let bestY = seg.y;
      let bestScore = currentPenalty;
      for (const candY of candidates) {
        if (hitsCardAtY(candY, CARD_HARD_PAD)) continue;
        const bodyHit = hitsCardAtY(candY, CARD_BODY_PAD) ? CARD_BODY_HIT_PENALTY : 0;
        const softHit = !bodyHit && hitsCardAtY(candY, 12) ? CARD_CLEARANCE_PENALTY : 0;
        const pen =
          bodyHit +
          softHit +
          computeHorizontalLanePenalty(candY, seg.minX, seg.maxX, allH, item.edge.id) +
          computeVerticalLanePenalty(curA.x, prevPt.y, candY, allV, item.edge.id) +
          computeVerticalLanePenalty(curB.x, candY, nextPt.y, allV, item.edge.id) +
          Math.abs(candY - seg.y) * 0.5;
        if (pen < bestScore - 100) {
          bestScore = pen;
          bestY = candY;
        }
      }

      if (Math.abs(bestY - seg.y) >= 0.5) {
        curA.y = bestY;
        curB.y = bestY;
        seg.y = bestY;
        changed = true;
      }
    }

    // Try shifting interior vertical segments that collide with wires or graze/cross any card
    for (const seg of allV) {
      const item = routedGeometry[seg.itemIdx]!;
      const pts = item.points;
      const k = seg.segIdx;
      if (k <= 0 || k >= pts.length - 2) continue;
      const prevPt = pts[k - 1]!;
      const nextPt = pts[k + 2]!;
      const curA = pts[k]!;
      const curB = pts[k + 1]!;

      const otherBoxes = obstacles.filter((b) => b.id !== item.edge.sourceId && b.id !== item.edge.targetId);
      const endBoxes = obstacles.filter((b) => b.id === item.edge.sourceId || b.id === item.edge.targetId);

      const hitsCardAtX = (candX: number, pad: number) =>
        verticalHitsAnyCard(candX, curA.y, curB.y, otherBoxes, endBoxes, pad) ||
        horizontalHitsAnyCard(prevPt.x, candX, curA.y, otherBoxes, endBoxes, pad) ||
        horizontalHitsAnyCard(candX, nextPt.x, curB.y, otherBoxes, endBoxes, pad);

      const currentlyHitsCard = hitsCardAtX(seg.x, CARD_BODY_PAD);
      const needsFix =
        currentlyHitsCard ||
        hasVerticalCollapse(seg.x, seg.minY, seg.maxY, allV, item.edge.id, MIN_WIRE_GAP) ||
        hasHorizontalCollapse(curA.y, prevPt.x, curA.x, allH, item.edge.id, MIN_WIRE_GAP) ||
        hasHorizontalCollapse(curB.y, curB.x, nextPt.x, allH, item.edge.id, MIN_WIRE_GAP);
      if (!needsFix) continue;

      let minBound: number | undefined;
      let maxBound: number | undefined;
      if (k === 1) {
        const curStub = Math.max(2, Math.min(MIN_PORT_STUB, Math.abs(curA.x - item.source.x)));
        if (item.edge.sourceSide === Position.Right) minBound = item.source.x + curStub;
        if (item.edge.sourceSide === Position.Left) maxBound = item.source.x - curStub;
      }
      if (k + 1 === pts.length - 2) {
        const curStub = Math.max(2, Math.min(MIN_PORT_STUB, Math.abs(curB.x - item.target.x)));
        if (item.edge.targetSide === Position.Left) {
          const cap = item.target.x - curStub;
          maxBound = maxBound !== undefined ? Math.min(maxBound, cap) : cap;
        }
        if (item.edge.targetSide === Position.Right) {
          const floor = item.target.x + curStub;
          minBound = minBound !== undefined ? Math.max(minBound, floor) : floor;
        }
      }
      if (minBound !== undefined && maxBound !== undefined && minBound > maxBound) continue;

      const occupiedXs = allV
        .filter((o) => o.edgeId !== item.edge.id && Math.min(seg.maxY, o.maxY) - Math.max(seg.minY, o.minY) > 2)
        .map((o) => o.x);
      const candidates = buildAdaptiveAxisCandidates(seg.x, occupiedXs, { min: minBound, max: maxBound });
      if (currentlyHitsCard) {
        for (const box of obstacles) {
          if (seg.maxY > box.y - OBSTACLE_PAD && seg.minY < box.y + box.height + OBSTACLE_PAD) {
            for (const escapeX of [
              box.x - DETOUR_MARGIN,
              box.x - 14,
              box.x + box.width + 14,
              box.x + box.width + DETOUR_MARGIN,
            ]) {
              if (minBound !== undefined && escapeX < minBound) continue;
              if (maxBound !== undefined && escapeX > maxBound) continue;
              candidates.push(roundCoord(escapeX));
            }
          }
        }
      }

      const currentPenalty =
        (hitsCardAtX(seg.x, CARD_HARD_PAD)
          ? CARD_HARD_HIT_PENALTY
          : currentlyHitsCard
            ? CARD_BODY_HIT_PENALTY
            : 0) +
        computeVerticalLanePenalty(seg.x, seg.minY, seg.maxY, allV, item.edge.id) +
        computeHorizontalLanePenalty(curA.y, prevPt.x, curA.x, allH, item.edge.id) +
        computeHorizontalLanePenalty(curB.y, curB.x, nextPt.x, allH, item.edge.id);
      let bestX = seg.x;
      let bestScore = currentPenalty;
      for (const candX of candidates) {
        if (hitsCardAtX(candX, CARD_HARD_PAD)) continue;
        const bodyHit = hitsCardAtX(candX, CARD_BODY_PAD) ? CARD_BODY_HIT_PENALTY : 0;
        const softHit = !bodyHit && hitsCardAtX(candX, 12) ? CARD_CLEARANCE_PENALTY : 0;
        const pen =
          bodyHit +
          softHit +
          computeVerticalLanePenalty(candX, seg.minY, seg.maxY, allV, item.edge.id) +
          computeHorizontalLanePenalty(curA.y, prevPt.x, candX, allH, item.edge.id) +
          computeHorizontalLanePenalty(curB.y, candX, nextPt.x, allH, item.edge.id) +
          Math.abs(candX - seg.x) * 0.5;
        if (pen < bestScore - 100) {
          bestScore = pen;
          bestX = candX;
        }
      }

      if (Math.abs(bestX - seg.x) >= 0.5) {
        curA.x = bestX;
        curB.x = bestX;
        seg.x = bestX;
        changed = true;
      }
    }

    if (!changed) break;
  }
}

function preRegisterPortStubs(
  ordered: readonly { edge: BatchEdgeRouteInput }[],
  ports: ReadonlyMap<string, { source: Point2D; target: Point2D }>,
  usedH: HSegment[],
  usedV: VSegment[],
): void {
  const pushStub = (edgeId: string, pt: Point2D, side: Position) => {
    if (side === Position.Right) {
      usedH.push({ edgeId, y: pt.y, minX: pt.x, maxX: pt.x + MIN_PORT_STUB });
    } else if (side === Position.Left) {
      usedH.push({ edgeId, y: pt.y, minX: pt.x - MIN_PORT_STUB, maxX: pt.x });
    } else if (side === Position.Bottom) {
      usedV.push({ edgeId, x: pt.x, minY: pt.y, maxY: pt.y + MIN_PORT_STUB });
    } else if (side === Position.Top) {
      usedV.push({ edgeId, x: pt.x, minY: pt.y - MIN_PORT_STUB, maxY: pt.y });
    }
  };

  for (const { edge } of ordered) {
    const p = ports.get(edge.id);
    if (!p) continue;
    pushStub(edge.id, p.source, edge.sourceSide);
    pushStub(edge.id, p.target, edge.targetSide);
  }
}

function fastPolylineMidpoint(points: readonly Point2D[]): Point2D {
  let bestLen = -1;
  let midX = points[0]?.x ?? 0;
  let midY = points[0]?.y ?? 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      midX = (a.x + b.x) / 2;
      midY = (a.y + b.y) / 2;
    }
  }
  return { x: midX, y: midY };
}

/**
 * Globally routes all System Design connectors together so:
 * 1. Multiple edges on the same card side spread cleanly across distinct border ports
 *    ordered by opposite endpoint to prevent unnecessary crossings.
 * 2. Unrelated connectors sharing a gutter or detour corridor receive separate parallel
 *    lanes (never collapsing pixel-for-pixel onto the same track).
 * 3. Edge label pills are placed on unobstructed straight segments with global
 *    label-to-label and arrowhead collision avoidance.
 */
export function routeAllSdEdges(
  edges: readonly BatchEdgeRouteInput[],
  obstacles: readonly NodeBox[],
): Map<string, RoutedEdgePath> {
  const result = new Map<string, RoutedEdgePath>();
  if (edges.length === 0) return result;

  const boxById = new Map<string, NodeBox>();
  for (const box of obstacles) boxById.set(box.id, box);

  const ports = computeDistributedPorts(edges, boxById);

  // Route shorter direct edges first so long-range skip edges cleanly claim outer lanes
  const ordered = edges
    .map((edge) => {
      const p = ports.get(edge.id);
      const dist = p ? Math.abs(p.target.x - p.source.x) + Math.abs(p.target.y - p.source.y) : Number.MAX_SAFE_INTEGER;
      return { edge, dist };
    })
    .sort((a, b) => a.dist - b.dist || a.edge.id.localeCompare(b.edge.id));

  const usedH: HSegment[] = [];
  const usedV: VSegment[] = [];
  preRegisterPortStubs(ordered, ports, usedH, usedV);

  const routedGeometry: IndexedRoutedItem[] = [];

  // Pass 1: route all polylines with global lane separation
  for (const { edge } of ordered) {
    const p = ports.get(edge.id);
    if (!p) continue;

    const { points, wasDetoured } = routeSingleEdgeWithLanes({
      edgeId: edge.id,
      sourceId: edge.sourceId,
      targetId: edge.targetId,
      sx: p.source.x,
      sy: p.source.y,
      tx: p.target.x,
      ty: p.target.y,
      sourceSide: edge.sourceSide,
      targetSide: edge.targetSide,
      obstacles,
      usedH,
      usedV,
    });

    recordPolylineSegments(points, usedH, usedV, edge.id);
    routedGeometry.push({ edge, source: p.source, target: p.target, points, wasDetoured });
  }

  // Pass 1.5: resolve any residual collinear segment overlaps globally
  decollideCollinearSegments(routedGeometry, obstacles);

  // Rebuild final segment maps from post-decollision geometry for accurate bridge hops & label placement
  const finalH: HSegment[] = [];
  const finalV: VSegment[] = [];
  for (const item of routedGeometry) {
    recordPolylineSegments(item.points, finalH, finalV, item.edge.id);
  }

  // Pass 2: place all edge label pills knowing every connector's full path
  const placedLabels: RectBox[] = [];
  for (const item of routedGeometry) {
    const { edge, source, target, points, wasDetoured } = item;
    const labelW = edge.labelWidth ?? DEFAULT_LABEL_W;
    const labelH = edge.labelHeight ?? DEFAULT_LABEL_H;
    const otherV = finalV.filter((s) => s.edgeId !== edge.id);

    let labelPos: Point2D;
    if (edge.hasLabel === false) {
      // Fast-path when labels are hidden (e.g. Labels: None): skip O(E*N) label-collision grid search
      labelPos = fastPolylineMidpoint(points);
    } else {
      const otherH = finalH.filter((s) => s.edgeId !== edge.id);
      labelPos = placeEdgeLabel(points, obstacles, placedLabels, labelW, labelH, otherH, otherV);
      placedLabels.push({
        x: labelPos.x - labelW / 2 - LABEL_PAD_X,
        y: labelPos.y - labelH / 2 - LABEL_PAD_Y,
        width: labelW + LABEL_PAD_X * 2,
        height: labelH + LABEL_PAD_Y * 2,
      });
    }

    const bridgeArcs: string[] = [];
    const path = buildRoundedOrthogonalPath(points, CORNER_RADIUS, otherV, bridgeArcs);

    result.set(edge.id, {
      path,
      bridgesPath: bridgeArcs.length > 0 ? bridgeArcs.join(" ") : undefined,
      sourceX: source.x,
      sourceY: source.y,
      targetX: target.x,
      targetY: target.y,
      labelX: labelPos.x,
      labelY: labelPos.y,
      wasDetoured,
      points,
    });
  }

  return result;
}

function resolveBoxCenterPort(box: NodeBox, side: Position): Point2D {
  if (side === Position.Left) return { x: box.x, y: box.y + box.height / 2 };
  if (side === Position.Right) return { x: box.x + box.width, y: box.y + box.height / 2 };
  if (side === Position.Top) return { x: box.x + box.width / 2, y: box.y };
  return { x: box.x + box.width / 2, y: box.y + box.height };
}

/**
 * O(1) lightweight orthogonal edge router used strictly while a card is actively being dragged
 * so pointer movement stays locked at 60-120fps; full global lane routing runs once on drop.
 */
export function routeFastDragEdge(params: {
  sourceBox: NodeBox;
  targetBox: NodeBox;
  sourceSide: Position;
  targetSide: Position;
}): RoutedEdgePath {
  const { sourceBox, targetBox, sourceSide, targetSide } = params;
  const src = resolveBoxCenterPort(sourceBox, sourceSide);
  const tgt = resolveBoxCenterPort(targetBox, targetSide);
  const sx = src.x;
  const sy = src.y;
  const tx = tgt.x;
  const ty = tgt.y;

  let points: Point2D[];
  const srcIsVert = sourceSide === Position.Top || sourceSide === Position.Bottom;
  const tgtIsVert = targetSide === Position.Top || targetSide === Position.Bottom;
  if (sourceBox.id === targetBox.id) {
    const loopX = sourceBox.x + sourceBox.width + 32;
    const loopY = sourceBox.y - 28;
    points = [
      { x: sx, y: sy },
      { x: loopX, y: sy },
      { x: loopX, y: loopY },
      { x: tx, y: loopY },
      { x: tx, y: ty },
    ];
  } else if (srcIsVert !== tgtIsVert) {
    if (!srcIsVert && tgtIsVert) {
      const exitDir = sourceSide === Position.Left ? -1 : 1;
      const enterDir = targetSide === Position.Bottom ? 1 : -1;
      if ((tx - sx) * exitDir >= 16 && (sy - ty) * enterDir >= 16) {
        points = [
          { x: sx, y: sy },
          { x: tx, y: sy },
          { x: tx, y: ty },
        ];
      } else {
        const exitX = sx + exitDir * STUB_BASE;
        const enterY = ty + enterDir * STUB_BASE;
        points = [
          { x: sx, y: sy },
          { x: exitX, y: sy },
          { x: exitX, y: enterY },
          { x: tx, y: enterY },
          { x: tx, y: ty },
        ];
      }
    } else {
      const exitDir = sourceSide === Position.Top ? -1 : 1;
      const enterDir = targetSide === Position.Right ? 1 : -1;
      if ((ty - sy) * exitDir >= 16 && (sx - tx) * enterDir >= 16) {
        points = [
          { x: sx, y: sy },
          { x: sx, y: ty },
          { x: tx, y: ty },
        ];
      } else {
        const exitY = sy + exitDir * STUB_BASE;
        const enterX = tx + enterDir * STUB_BASE;
        points = [
          { x: sx, y: sy },
          { x: sx, y: exitY },
          { x: enterX, y: exitY },
          { x: enterX, y: ty },
          { x: tx, y: ty },
        ];
      }
    }
  } else if (!srcIsVert) {
    const exitDir = sourceSide === Position.Left ? -1 : 1;
    const enterDir = targetSide === Position.Right ? 1 : -1;
    const forward =
      (sourceSide === Position.Right && targetSide === Position.Left && tx > sx + 24) ||
      (sourceSide === Position.Left && targetSide === Position.Right && tx < sx - 24);
    if (forward) {
      if (Math.abs(sy - ty) <= 2) {
        points = [
          { x: sx, y: sy },
          { x: tx, y: ty },
        ];
      } else {
        const midX = (sx + tx) / 2;
        points = [
          { x: sx, y: sy },
          { x: midX, y: sy },
          { x: midX, y: ty },
          { x: tx, y: ty },
        ];
      }
    } else {
      const exitX = sx + exitDir * STUB_BASE;
      const enterX = tx + enterDir * STUB_BASE;
      const midY = (sy + ty) / 2;
      points = [
        { x: sx, y: sy },
        { x: exitX, y: sy },
        { x: exitX, y: midY },
        { x: enterX, y: midY },
        { x: enterX, y: ty },
        { x: tx, y: ty },
      ];
    }
  } else {
    const exitDir = sourceSide === Position.Top ? -1 : 1;
    const enterDir = targetSide === Position.Bottom ? 1 : -1;
    const forward =
      (sourceSide === Position.Bottom && targetSide === Position.Top && ty > sy + 24) ||
      (sourceSide === Position.Top && targetSide === Position.Bottom && ty < sy - 24);
    if (forward) {
      if (Math.abs(sx - tx) <= 2) {
        points = [
          { x: sx, y: sy },
          { x: tx, y: ty },
        ];
      } else {
        const midY = (sy + ty) / 2;
        points = [
          { x: sx, y: sy },
          { x: sx, y: midY },
          { x: tx, y: midY },
          { x: tx, y: ty },
        ];
      }
    } else {
      const exitY = sy + exitDir * STUB_BASE;
      const enterY = ty + enterDir * STUB_BASE;
      const midX = (sx + tx) / 2;
      points = [
        { x: sx, y: sy },
        { x: sx, y: exitY },
        { x: midX, y: exitY },
        { x: midX, y: enterY },
        { x: tx, y: enterY },
        { x: tx, y: ty },
      ];
    }
  }

  return {
    path: buildRoundedOrthogonalPath(points, CORNER_RADIUS),
    sourceX: sx,
    sourceY: sy,
    targetX: tx,
    targetY: ty,
    labelX: (sx + tx) / 2,
    labelY: (sy + ty) / 2,
    wasDetoured: points.length > 4,
    points,
  };
}

/**
 * Single-edge fallback router (kept for standalone callers and unit tests).
 * Computes an orthogonal edge path that automatically detours around intermediate cards.
 */
export function buildObstacleAwareEdgePath(params: {
  sourceId: string;
  targetId: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  sourcePosition: Position;
  targetPosition: Position;
  obstacles: readonly NodeBox[];
  parallelOffset?: number;
  parallelIndex?: number;
  parallelCount?: number;
}): RoutedEdgePath {
  const {
    sourceId,
    targetId,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    obstacles,
    parallelOffset = 0,
    parallelIndex = 0,
    parallelCount = 1,
  } = params;

  const isVertical = sourcePosition === Position.Top || sourcePosition === Position.Bottom;
  const sx = isVertical ? sourceX + parallelOffset : sourceX;
  const sy = isVertical ? sourceY : sourceY + parallelOffset;
  const tx = isVertical ? targetX + parallelOffset : targetX;
  const ty = isVertical ? targetY : targetY + parallelOffset;

  const otherBoxes = obstacles.filter((b) => b.id !== sourceId && b.id !== targetId);

  if (otherBoxes.length > 0) {
    const routed = routeSingleEdgeWithLanes({
      sourceId,
      targetId,
      sx,
      sy,
      tx,
      ty,
      sourceSide: sourcePosition,
      targetSide: targetPosition,
      obstacles,
      usedH: [],
      usedV: [],
    });

    if (routed.wasDetoured) {
      const labelPos = placeEdgeLabel(routed.points, obstacles, [], DEFAULT_LABEL_W, DEFAULT_LABEL_H);
      return {
        path: buildRoundedOrthogonalPath(routed.points),
        sourceX: sx,
        sourceY: sy,
        targetX: tx,
        targetY: ty,
        labelX: labelPos.x,
        labelY: labelPos.y,
        wasDetoured: true,
        points: routed.points,
      };
    }
  }

  const fallbackPoints = buildSimpleOrthogonalPoints(sx, sy, sourcePosition, tx, ty, targetPosition, 30);
  const edgePath = buildRoundedOrthogonalPath(fallbackPoints);
  const mid = computePolylineMidpoint(fallbackPoints);

  const slot = parallelCount > 1 ? parallelIndex - (parallelCount - 1) / 2 : 0;
  return {
    path: edgePath,
    sourceX: sx,
    sourceY: sy,
    targetX: tx,
    targetY: ty,
    labelX: mid.x,
    labelY: mid.y + (parallelCount > 1 ? slot * 26 : 0),
    wasDetoured: false,
    points: fallbackPoints,
  };
}

function buildSimpleOrthogonalPoints(
  sx: number,
  sy: number,
  sourceSide: Position,
  tx: number,
  ty: number,
  targetSide: Position,
  offset: number,
): Point2D[] {
  const srcIsVert = sourceSide === Position.Top || sourceSide === Position.Bottom;
  const tgtIsVert = targetSide === Position.Top || targetSide === Position.Bottom;

  if (!srcIsVert && !tgtIsVert) {
    const midX = (sx + tx) / 2;
    if ((sourceSide === Position.Right && tx > sx + 8) || (sourceSide === Position.Left && tx < sx - 8)) {
      return [
        { x: sx, y: sy },
        { x: midX, y: sy },
        { x: midX, y: ty },
        { x: tx, y: ty },
      ];
    }
    const exitX = sx + (sourceSide === Position.Left ? -offset : offset);
    const enterX = tx + (targetSide === Position.Left ? -offset : offset);
    const midY = (sy + ty) / 2;
    return [
      { x: sx, y: sy },
      { x: exitX, y: sy },
      { x: exitX, y: midY },
      { x: enterX, y: midY },
      { x: enterX, y: ty },
      { x: tx, y: ty },
    ];
  }

  if (srcIsVert && tgtIsVert) {
    const midY = (sy + ty) / 2;
    if ((sourceSide === Position.Bottom && ty > sy + 8) || (sourceSide === Position.Top && ty < sy - 8)) {
      return [
        { x: sx, y: sy },
        { x: sx, y: midY },
        { x: tx, y: midY },
        { x: tx, y: ty },
      ];
    }
    const exitY = sy + (sourceSide === Position.Top ? -offset : offset);
    const enterY = ty + (targetSide === Position.Top ? -offset : offset);
    const midX = (sx + tx) / 2;
    return [
      { x: sx, y: sy },
      { x: sx, y: exitY },
      { x: midX, y: exitY },
      { x: midX, y: enterY },
      { x: tx, y: enterY },
      { x: tx, y: ty },
    ];
  }

  if (!srcIsVert && tgtIsVert) {
    return [
      { x: sx, y: sy },
      { x: tx, y: sy },
      { x: tx, y: ty },
    ];
  }

  return [
    { x: sx, y: sy },
    { x: sx, y: ty },
    { x: tx, y: ty },
  ];
}

function computePolylineMidpoint(points: readonly Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + len >= half && len > 0) {
      const t = (half - acc) / len;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    acc += len;
  }
  return points[Math.floor(points.length / 2)]!;
}
