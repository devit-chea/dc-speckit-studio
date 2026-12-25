import dagre from "@dagrejs/dagre";
import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  BoundedContextRecord,
  DeploymentNodeRecord,
  DeploymentPlacementRecord,
  SecurityTier,
  TrustBoundaryRecord,
} from "@speckit-studio/client/browser";

export type SdSyncLayoutMode =
  | "LR"
  | "TB"
  | "tiered"
  | "tiered_tb"
  | "trust_zone"
  | "bounded_context"
  | "radial"
  | "grid";

export type SdAsyncLayoutMode = "elk_layered" | "elk_stress";

export type SdLayoutMode = SdSyncLayoutMode | SdAsyncLayoutMode;

export interface SdLayoutContext {
  trustBoundaries?: readonly TrustBoundaryRecord[];
  boundedContexts?: readonly BoundedContextRecord[];
  /** Optional measured DOM dimensions per element ID so auto-layout respects tall cards (e.g. perspective badges). */
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>;
}

export interface AutoLayoutPosition {
  id: string;
  x: number;
  y: number;
}

export interface MeasuredCardRect {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export const SD_CARD_WIDTH = 272;
/** Default vertical card footprint accommodating header, title, technology, 2-line description, and perspective badge. */
export const SD_CARD_HEIGHT = 216;
export const SD_MIN_CARD_GAP_X = 64;
export const SD_MIN_CARD_GAP_Y = 64;
const GRID = 16;

function resolveCardSize(
  id: string,
  context?: SdLayoutContext,
): { width: number; height: number } {
  const measured = context?.nodeSizes?.get(id);
  return {
    width: Math.max(SD_CARD_WIDTH, Math.round(measured?.width ?? 0)),
    height: Math.max(SD_CARD_HEIGHT, Math.round(measured?.height ?? 0)),
  };
}

function resolveMaxCardDimensions(
  elements: readonly ArchitectureElementRecord[],
  context?: SdLayoutContext,
): { maxW: number; maxH: number } {
  let maxW = SD_CARD_WIDTH;
  let maxH = SD_CARD_HEIGHT;
  if (context?.nodeSizes) {
    for (const el of elements) {
      const s = context.nodeSizes.get(el.id);
      if (s) {
        if (s.width > maxW) maxW = Math.round(s.width);
        if (s.height > maxH) maxH = Math.round(s.height);
      }
    }
  }
  return { maxW, maxH };
}

/**
 * Gently separates any cards whose edge-to-edge gap is smaller than `minGapX`/`minGapY`
 * (for example when perspective badges make cards taller or an older view saved cramped coordinates).
 * Preserves relative top-to-bottom / left-to-right order and returns `null` if all cards already have enough space.
 */
export function ensureMinimumCardGaps(
  rects: readonly MeasuredCardRect[],
  minGapX = SD_MIN_CARD_GAP_X,
  minGapY = SD_MIN_CARD_GAP_Y,
): Map<string, { x: number; y: number }> | null {
  if (rects.length < 2) return null;

  const working = rects
    .map((r) => ({ id: r.id, x: r.x, y: r.y, width: r.width, height: r.height }))
    .sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));

  let anyMoved = false;
  for (let pass = 0; pass < 20; pass++) {
    let moved = false;
    for (let i = 0; i < working.length; i++) {
      const a = working[i]!;
      for (let j = i + 1; j < working.length; j++) {
        const b = working[j]!;
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        if (gapX < minGapX && gapY < minGapY) {
          const needX = minGapX - gapX;
          const needY = minGapY - gapY;
          if (needY <= needX) {
            const delta = Math.ceil(needY / GRID) * GRID;
            if (b.y >= a.y) {
              b.y += delta;
            } else {
              a.y += delta;
            }
          } else {
            const delta = Math.ceil(needX / GRID) * GRID;
            if (b.x >= a.x) {
              b.x += delta;
            } else {
              a.x += delta;
            }
          }
          moved = true;
          anyMoved = true;
        }
      }
    }
    if (!moved) break;
  }

  if (!anyMoved) return null;
  const out = new Map<string, { x: number; y: number }>();
  for (const r of working) {
    out.set(r.id, { x: r.x, y: r.y });
  }
  return out;
}

const SECURITY_TIER_ORDER: Record<SecurityTier, number> = {
  public: 0,
  client_device: 0,
  edge_field: 1,
  dmz: 1,
  partner_b2b: 2,
  internal: 2,
  restricted: 3,
  air_gapped: 4,
  external: 4,
};

function snap(value: number): number {
  return Math.round(value / GRID) * GRID;
}

/** Semantic architectural tier index (0 = Clients/Actors → 4 = Data & External). */
function resolveArchitectureTier(el: ArchitectureElementRecord): number {
  if (el.kind === "actor") return 0;
  if (el.kind === "external_system") return 4;
  if (el.kind === "system") return 2;
  if (el.kind === "component") return 2;
  switch (el.subtype) {
    case "web_app":
    case "mobile_app":
    case "desktop_app":
    case "cli_app":
    case "browser_extension":
    case "sensor_actuator":
    case "firmware":
    case "cdn":
      return 0;
    case "load_balancer":
    case "api_gateway":
    case "firewall_waf":
    case "edge_gateway":
    case "service_mesh":
      return 1;
    case "service":
    case "worker":
    case "scheduler":
    case "serverless_function":
    case "ai_agent":
    case "llm_runtime":
    case "ml_pipeline":
    case "tool_server":
      return 2;
    case "queue":
    case "event_stream":
    case "cache":
    case "hsm_security":
      return 3;
    case "database":
    case "embedded_db":
    case "object_storage":
    case "search_index":
    case "data_warehouse":
    case "vector_store":
    case "file_system":
      return 4;
    default:
      return 2;
  }
}

function buildAdjacencyMap(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
): Map<string, Set<string>> {
  const idSet = new Set(elements.map((e) => e.id));
  const adj = new Map<string, Set<string>>();
  for (const el of elements) adj.set(el.id, new Set());
  for (const rel of relationships) {
    if (!idSet.has(rel.sourceElementId) || !idSet.has(rel.targetElementId)) continue;
    if (rel.sourceElementId === rel.targetElementId) continue;
    adj.get(rel.sourceElementId)!.add(rel.targetElementId);
    adj.get(rel.targetElementId)!.add(rel.sourceElementId);
  }
  return adj;
}

/** Orders items in a tier by the average coordinate of already-placed neighbors to minimize crossings. */
function orderByBarycenter(
  items: readonly ArchitectureElementRecord[],
  adj: ReadonlyMap<string, ReadonlySet<string>>,
  coordById: ReadonlyMap<string, number>,
): ArchitectureElementRecord[] {
  return [...items].sort((a, b) => {
    const score = (el: ArchitectureElementRecord) => {
      const neighbors = adj.get(el.id);
      if (!neighbors || neighbors.size === 0) return Number.POSITIVE_INFINITY;
      let sum = 0;
      let count = 0;
      for (const nId of neighbors) {
        const c = coordById.get(nId);
        if (c !== undefined) {
          sum += c;
          count += 1;
        }
      }
      return count > 0 ? sum / count : Number.POSITIVE_INFINITY;
    };
    const sa = score(a);
    const sb = score(b);
    if (sa !== sb) return sa - sb;
    return a.name.localeCompare(b.name);
  });
}

/** Deterministically nudges any overlapping or crowded cards apart while preserving relative layout structure. */
function separateOverlappingCards(
  positions: Map<string, { x: number; y: number }>,
  padX = 112,
  padY = 96,
  context?: SdLayoutContext,
): void {
  const ids = [...positions.keys()];
  const sizeById = new Map(ids.map((id) => [id, resolveCardSize(id, context)]));

  for (let iter = 0; iter < 24; iter++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) {
      const idA = ids[i]!;
      const a = positions.get(idA)!;
      const sa = sizeById.get(idA)!;
      for (let j = i + 1; j < ids.length; j++) {
        const idB = ids[j]!;
        const b = positions.get(idB)!;
        const sb = sizeById.get(idB)!;
        const acx = a.x + sa.width / 2;
        const acy = a.y + sa.height / 2;
        const bcx = b.x + sb.width / 2;
        const bcy = b.y + sb.height / 2;
        const dx = bcx - acx;
        const dy = bcy - acy;
        const minDx = (sa.width + sb.width) / 2 + padX;
        const minDy = (sa.height + sb.height) / 2 + padY;
        const overlapX = minDx - Math.abs(dx);
        const overlapY = minDy - Math.abs(dy);
        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapX < overlapY) {
            const push = overlapX / 2 + 4;
            const sign = dx >= 0 ? 1 : -1;
            a.x -= sign * push;
            b.x += sign * push;
          } else {
            const push = overlapY / 2 + 4;
            const sign = dy >= 0 ? 1 : -1;
            a.y -= sign * push;
            b.y += sign * push;
          }
        }
      }
    }
    if (!moved) break;
  }

  // Normalize origin to (64, 64) and snap to grid
  let minX = Infinity;
  let minY = Infinity;
  for (const p of positions.values()) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
  }
  const shiftX = Number.isFinite(minX) ? 64 - minX : 0;
  const shiftY = Number.isFinite(minY) ? 64 - minY : 0;
  for (const [id, p] of positions) {
    positions.set(id, { x: snap(p.x + shiftX), y: snap(p.y + shiftY) });
  }
}

function layoutTieredColumns(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const adj = buildAdjacencyMap(elements, relationships);
  const buckets = new Map<number, ArchitectureElementRecord[]>();
  for (const el of elements) {
    const tier = resolveArchitectureTier(el);
    const list = buckets.get(tier) ?? [];
    list.push(el);
    buckets.set(tier, list);
  }

  const { maxW, maxH } = resolveMaxCardDimensions(elements, context);
  const sortedTiers = [...buckets.keys()].sort((a, b) => a - b);
  const colGap = maxW + 224;
  const rowGap = maxH + 96;
  const maxCount = Math.max(...sortedTiers.map((t) => buckets.get(t)!.length));
  const totalHeight = maxCount * rowGap;
  const placedY = new Map<string, number>();

  sortedTiers.forEach((tier, colIdx) => {
    const items = orderByBarycenter(buckets.get(tier)!, adj, placedY);
    const colHeight = items.length * rowGap;
    const startY = 64 + Math.max(0, (totalHeight - colHeight) / 2);
    const x = snap(64 + colIdx * colGap);
    items.forEach((el, rowIdx) => {
      const y = snap(startY + rowIdx * rowGap);
      positions.set(el.id, { x, y });
      placedY.set(el.id, y);
    });
  });

  return positions;
}

function layoutTieredRows(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const adj = buildAdjacencyMap(elements, relationships);
  const buckets = new Map<number, ArchitectureElementRecord[]>();
  for (const el of elements) {
    const tier = resolveArchitectureTier(el);
    const list = buckets.get(tier) ?? [];
    list.push(el);
    buckets.set(tier, list);
  }

  const { maxW, maxH } = resolveMaxCardDimensions(elements, context);
  const sortedTiers = [...buckets.keys()].sort((a, b) => a - b);
  const colGap = maxW + 144;
  const rowGap = maxH + 128;
  const maxCount = Math.max(...sortedTiers.map((t) => buckets.get(t)!.length));
  const totalWidth = maxCount * colGap;
  const placedX = new Map<string, number>();

  sortedTiers.forEach((tier, rowIdx) => {
    const items = orderByBarycenter(buckets.get(tier)!, adj, placedX);
    const rowWidth = items.length * colGap;
    const startX = 64 + Math.max(0, (totalWidth - rowWidth) / 2);
    const y = snap(64 + rowIdx * rowGap);
    items.forEach((el, colIdx) => {
      const x = snap(startX + colIdx * colGap);
      positions.set(el.id, { x, y });
      placedX.set(el.id, x);
    });
  });

  return positions;
}

function layoutGroupedBlocks(
  groups: readonly { key: string; items: ArchitectureElementRecord[] }[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const allItems = groups.flatMap((g) => g.items);
  const { maxW, maxH } = resolveMaxCardDimensions(allItems, context);
  const innerColGap = maxW + 128;
  const innerRowGap = maxH + 96;
  const groupGapX = 192;

  let cursorX = 64;
  for (const group of groups) {
    if (group.items.length === 0) continue;
    // Order inside each group by architectural tier (clients/services on top, data stores below)
    const sorted = [...group.items].sort(
      (a, b) => resolveArchitectureTier(a) - resolveArchitectureTier(b) || a.name.localeCompare(b.name),
    );
    const cols = sorted.length <= 3 ? 1 : sorted.length <= 8 ? 2 : 3;
    sorted.forEach((el, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      positions.set(el.id, {
        x: snap(cursorX + col * innerColGap),
        y: snap(64 + row * innerRowGap),
      });
    });
    const blockWidth = (cols - 1) * innerColGap + maxW;
    cursorX = snap(cursorX + blockWidth + groupGapX);
  }

  return positions;
}

function layoutByTrustZone(
  elements: readonly ArchitectureElementRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const tbById = new Map((context?.trustBoundaries ?? []).map((tb) => [tb.id, tb]));
  const buckets = new Map<string, ArchitectureElementRecord[]>();
  for (const el of elements) {
    const key = el.trustBoundaryId && tbById.has(el.trustBoundaryId) ? el.trustBoundaryId : "__unassigned__";
    const list = buckets.get(key) ?? [];
    list.push(el);
    buckets.set(key, list);
  }

  const orderedGroups = [...buckets.entries()]
    .sort(([aKey], [bKey]) => {
      if (aKey === "__unassigned__") return 1;
      if (bKey === "__unassigned__") return -1;
      const tbA = tbById.get(aKey)!;
      const tbB = tbById.get(bKey)!;
      const tierDiff = SECURITY_TIER_ORDER[tbA.securityTier] - SECURITY_TIER_ORDER[tbB.securityTier];
      return tierDiff !== 0 ? tierDiff : tbA.name.localeCompare(tbB.name);
    })
    .map(([key, items]) => ({ key, items }));

  return layoutGroupedBlocks(orderedGroups, context);
}

function layoutByBoundedContext(
  elements: readonly ArchitectureElementRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const bcById = new Map((context?.boundedContexts ?? []).map((bc) => [bc.id, bc]));
  const buckets = new Map<string, ArchitectureElementRecord[]>();
  for (const el of elements) {
    const key = el.boundedContextId && bcById.has(el.boundedContextId) ? el.boundedContextId : "__shared__";
    const list = buckets.get(key) ?? [];
    list.push(el);
    buckets.set(key, list);
  }

  const orderedGroups = [...buckets.entries()]
    .sort(([aKey], [bKey]) => {
      if (aKey === "__shared__") return 1;
      if (bKey === "__shared__") return -1;
      return bcById.get(aKey)!.name.localeCompare(bcById.get(bKey)!.name);
    })
    .map(([key, items]) => ({ key, items }));

  return layoutGroupedBlocks(orderedGroups, context);
}

function layoutHubRadial(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (elements.length === 1) {
    positions.set(elements[0]!.id, { x: 64, y: 64 });
    return positions;
  }

  const adj = buildAdjacencyMap(elements, relationships);
  const inDegree = new Map<string, number>();
  const outDegree = new Map<string, number>();
  for (const rel of relationships) {
    if (rel.sourceElementId === rel.targetElementId) continue;
    outDegree.set(rel.sourceElementId, (outDegree.get(rel.sourceElementId) ?? 0) + 1);
    inDegree.set(rel.targetElementId, (inDegree.get(rel.targetElementId) ?? 0) + 1);
  }

  // Pick highest-degree element as center hub
  const hub = [...elements].sort((a, b) => {
    const degDiff = (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0);
    return degDiff !== 0 ? degDiff : a.name.localeCompare(b.name);
  })[0]!;

  // BFS rings outward from hub
  const depth = new Map<string, number>([[hub.id, 0]]);
  const queue: string[] = [hub.id];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const d = depth.get(cur)!;
    for (const next of adj.get(cur) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  let maxRing = 1;
  for (const d of depth.values()) maxRing = Math.max(maxRing, d);
  for (const el of elements) {
    if (!depth.has(el.id)) depth.set(el.id, maxRing + 1);
  }

  const rings = new Map<number, ArchitectureElementRecord[]>();
  for (const el of elements) {
    const r = depth.get(el.id)!;
    const list = rings.get(r) ?? [];
    list.push(el);
    rings.set(r, list);
  }

  positions.set(hub.id, { x: 0, y: 0 });

  const sortedRings = [...rings.keys()].filter((r) => r > 0).sort((a, b) => a - b);
  let prevRadius = 0;

  for (const ringIdx of sortedRings) {
    // Order ring items: inbound callers first, then by architectural tier so similar types cluster cleanly
    const ringItems = [...rings.get(ringIdx)!].sort((a, b) => {
      const aCallsHub = relationships.some((r) => r.sourceElementId === a.id && r.targetElementId === hub.id);
      const bCallsHub = relationships.some((r) => r.sourceElementId === b.id && r.targetElementId === hub.id);
      if (aCallsHub !== bCallsHub) return aCallsHub ? -1 : 1;
      const tierDiff = resolveArchitectureTier(a) - resolveArchitectureTier(b);
      if (tierDiff !== 0) return tierDiff;
      const degDiff = ((inDegree.get(b.id) ?? 0) + (outDegree.get(b.id) ?? 0)) - ((inDegree.get(a.id) ?? 0) + (outDegree.get(a.id) ?? 0));
      return degDiff !== 0 ? degDiff : a.name.localeCompare(b.name);
    });

    const { maxW, maxH } = resolveMaxCardDimensions(elements, context);
    const n = ringItems.length;
    const circumferenceRadius = (n * (maxW + 112)) / (2 * Math.PI);
    const radiusX = Math.max(prevRadius + 400, circumferenceRadius, 440);
    const radiusY = Math.max(prevRadius * 0.82 + 320, (n * (maxH + 112)) / (2 * Math.PI), 340);
    prevRadius = radiusX;

    ringItems.forEach((el, idx) => {
      // Start at left (-PI) so inbound callers naturally sit on the left/top and outbound dependencies on right/bottom
      const angle = -Math.PI + (idx / n) * Math.PI * 2;
      positions.set(el.id, {
        x: Math.cos(angle) * radiusX,
        y: Math.sin(angle) * radiusY,
      });
    });
  }

  separateOverlappingCards(positions, 112, 96, context);
  return positions;
}

function layoutCompactGrid(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const adj = buildAdjacencyMap(elements, relationships);

  // Order nodes via connectivity BFS starting from highest-degree nodes so neighbors sit close together
  const byDegree = [...elements].sort((a, b) => {
    const tierDiff = resolveArchitectureTier(a) - resolveArchitectureTier(b);
    if (tierDiff !== 0) return tierDiff;
    const degDiff = (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0);
    return degDiff !== 0 ? degDiff : a.name.localeCompare(b.name);
  });

  const visited = new Set<string>();
  const ordered: ArchitectureElementRecord[] = [];
  const elById = new Map(elements.map((e) => [e.id, e]));

  for (const seed of byDegree) {
    if (visited.has(seed.id)) continue;
    const queue = [seed.id];
    visited.add(seed.id);
    while (queue.length > 0) {
      const id = queue.shift()!;
      const el = elById.get(id);
      if (el) ordered.push(el);
      const nexts = [...(adj.get(id) ?? [])]
        .filter((nId) => !visited.has(nId))
        .sort((a, b) => (adj.get(b)?.size ?? 0) - (adj.get(a)?.size ?? 0));
      for (const nId of nexts) {
        visited.add(nId);
        queue.push(nId);
      }
    }
  }

  const { maxW, maxH } = resolveMaxCardDimensions(elements, context);
  const cols = Math.max(2, Math.ceil(Math.sqrt(ordered.length * 1.25)));
  const colGap = maxW + 144;
  const rowGap = maxH + 112;

  ordered.forEach((el, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    positions.set(el.id, {
      x: snap(64 + col * colGap),
      y: snap(64 + row * rowGap),
    });
  });

  return positions;
}

/**
 * Computes clean, non-overlapping coordinates for System Design elements synchronously.
 * For ELK-powered modes (`elk_layered`, `elk_stress`), call `computeAutoLayoutAsync`.
 */
export function computeAutoLayout(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  mode: SdSyncLayoutMode = "LR",
  context?: SdLayoutContext,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (elements.length === 0) return positions;

  if (mode === "tiered") return layoutTieredColumns(elements, relationships, context);
  if (mode === "tiered_tb") return layoutTieredRows(elements, relationships, context);
  if (mode === "trust_zone") return layoutByTrustZone(elements, context);
  if (mode === "bounded_context") return layoutByBoundedContext(elements, context);
  if (mode === "radial") return layoutHubRadial(elements, relationships, context);
  if (mode === "grid") return layoutCompactGrid(elements, relationships, context);

  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir: mode,
    ranker: "network-simplex",
    nodesep: 112,
    ranksep: mode === "LR" ? 240 : 192,
    edgesep: 56,
    marginx: 64,
    marginy: 64,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const idSet = new Set(elements.map((e) => e.id));
  for (const el of elements) {
    const size = resolveCardSize(el.id, context);
    g.setNode(el.id, { width: size.width, height: size.height });
  }
  for (const rel of relationships) {
    if (idSet.has(rel.sourceElementId) && idSet.has(rel.targetElementId) && rel.sourceElementId !== rel.targetElementId) {
      g.setEdge(rel.sourceElementId, rel.targetElementId);
    }
  }

  dagre.layout(g);

  for (const el of elements) {
    const n = g.node(el.id);
    if (n) {
      const size = resolveCardSize(el.id, context);
      positions.set(el.id, {
        x: snap(n.x - size.width / 2),
        y: snap(n.y - size.height / 2),
      });
    }
  }
  return positions;
}

let elkInstancePromise: Promise<InstanceType<(typeof import("elkjs/lib/elk.bundled.js"))["default"]>> | null = null;

async function getElk() {
  if (!elkInstancePromise) {
    elkInstancePromise = import("elkjs/lib/elk.bundled.js").then((mod) => {
      const ELK = mod.default;
      return new ELK();
    });
  }
  return elkInstancePromise;
}

/**
 * Full layout runner supporting both instant architectural modes and lazy-loaded
 * `elkjs` engines (`elk_layered` for smart orthogonal crossing minimization,
 * `elk_stress` for organic force/cluster topologies).
 */
export async function computeAutoLayoutAsync(
  elements: readonly ArchitectureElementRecord[],
  relationships: readonly ArchitectureRelationshipRecord[],
  mode: SdLayoutMode = "LR",
  context?: SdLayoutContext,
): Promise<Map<string, { x: number; y: number }>> {
  if (mode !== "elk_layered" && mode !== "elk_stress") {
    return computeAutoLayout(elements, relationships, mode, context);
  }

  const positions = new Map<string, { x: number; y: number }>();
  if (elements.length === 0) return positions;

  const elk = await getElk();
  const idSet = new Set(elements.map((e) => e.id));
  const elkEdges = relationships
    .filter((r) => idSet.has(r.sourceElementId) && idSet.has(r.targetElementId) && r.sourceElementId !== r.targetElementId)
    .map((r) => ({
      id: r.id,
      sources: [r.sourceElementId],
      targets: [r.targetElementId],
    }));

  const layoutOptions: Record<string, string> =
    mode === "elk_layered"
      ? {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
          "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
          "elk.spacing.nodeNode": "112",
          "elk.layered.spacing.nodeNodeBetweenLayers": "240",
          "elk.spacing.componentComponent": "144",
          "elk.padding": "[top=64,left=64,bottom=64,right=64]",
        }
      : {
          "elk.algorithm": "stress",
          "elk.stress.desiredEdgeLength": "440",
          "elk.spacing.nodeNode": "120",
          "elk.spacing.componentComponent": "160",
          "elk.padding": "[top=64,left=64,bottom=64,right=64]",
        };

  const laidOut = await elk.layout({
    id: "root",
    layoutOptions,
    children: elements.map((el) => {
      const size = resolveCardSize(el.id, context);
      return {
        id: el.id,
        width: size.width,
        height: size.height,
      };
    }),
    edges: elkEdges,
  });

  for (const child of laidOut.children ?? []) {
    positions.set(child.id, {
      x: snap(child.x ?? 64),
      y: snap(child.y ?? 64),
    });
  }

  // Stress layouts can occasionally place tightly linked clusters close together; ensure comfortable card spacing
  if (mode === "elk_stress") {
    separateOverlappingCards(positions, 112, 96, context);
  }

  return positions;
}

/**
 * Places deployment nodes in a clean non-overlapping header row above the laid-out elements
 * (sizing each card dynamically for its hosted services list so nothing ever crowds).
 */
export function computeDeploymentNodePositions(
  deploymentNodes: readonly DeploymentNodeRecord[],
  placements: readonly DeploymentPlacementRecord[],
  elementPositions: ReadonlyMap<string, { x: number; y: number }>,
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>();
  if (deploymentNodes.length === 0) return result;

  const hostedCounts = new Map<string, number>();
  for (const p of placements) {
    hostedCounts.set(p.deploymentNodeId, (hostedCounts.get(p.deploymentNodeId) ?? 0) + 1);
  }

  const maxCardHeight = Math.max(
    ...deploymentNodes.map((dn) => 136 + (hostedCounts.get(dn.id) ?? 0) * 28),
  );
  const minElementY =
    elementPositions.size > 0
      ? Math.min(...[...elementPositions.values()].map((p) => p.y))
      : 64;
  const rowY = snap(minElementY - maxCardHeight - 80);

  deploymentNodes.forEach((dn, idx) => {
    result.set(dn.id, {
      x: snap(64 + idx * 320),
      y: rowY,
    });
  });

  return result;
}
