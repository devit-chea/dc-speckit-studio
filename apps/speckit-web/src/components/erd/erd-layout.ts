import dagre from "@dagrejs/dagre";
import type { ErdDomain, ErdRelationship, ErdTable, SubDiagramFrame, SubDiagramNode } from "@speckit-studio/client/browser";

export type ErdSyncLayoutMode = "domain_lr" | "domain_tb" | "LR" | "TB" | "radial" | "grid";
export type ErdAsyncLayoutMode = "elk_layered" | "elk_stress";
export type ErdLayoutMode = ErdSyncLayoutMode | ErdAsyncLayoutMode;

export interface ErdAutoLayoutOptions {
  tables: ErdTable[];
  relationships: ErdRelationship[];
  domains: ErdDomain[];
  density: "auto" | "full" | "keys" | "header";
  groupByDomain?: boolean;
  mode?: ErdLayoutMode;
  /** Optional measured DOM dimensions per table ID so auto-layout respects tall/wide rendered cards. */
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>;
}

export interface ErdAutoLayoutResult {
  nodes: SubDiagramNode[];
  domainFrames: SubDiagramFrame[];
}

const DEFAULT_NODE_WIDTH = 272;
const BASE_HEADER_HEIGHT = 46;
const ROW_HEIGHT = 26;
const DOMAIN_PADDING = 56;
const SHELF_GAP = 96;
const MAX_SHELF_WIDTH = 2600;
const GRID_SNAP = 16;
export const ERD_MIN_CARD_GAP_X = 96;
export const ERD_MIN_CARD_GAP_Y = 72;

function snap(value: number): number {
  return Math.round(value / GRID_SNAP) * GRID_SNAP;
}

export function estimateTableNodeHeight(table: ErdTable, density: "auto" | "full" | "keys" | "header"): number {
  if (density === "header") return 68;
  const visibleRows =
    density === "keys"
      ? Math.max(1, table.columns.filter((c) => c.isPrimaryKey).length + 2)
      : Math.max(1, table.columns.length);
  return BASE_HEADER_HEIGHT + visibleRows * ROW_HEIGHT + 16;
}

function resolveTableSize(
  table: ErdTable,
  density: "auto" | "full" | "keys" | "header",
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>,
): { width: number; height: number } {
  const measured = nodeSizes?.get(table.id);
  const estHeight = estimateTableNodeHeight(table, density);
  return {
    width: Math.max(DEFAULT_NODE_WIDTH, Math.round(measured?.width ?? 0)),
    height: Math.max(estHeight, Math.round(measured?.height ?? 0)),
  };
}

/**
 * Guarantees minimum horizontal and vertical routing corridors between every
 * pair of tables inside a cluster or global canvas so orthogonal connector lanes
 * and Crow's Foot markers never get squeezed into tight gaps.
 */
function ensureClusterMinimumGaps(
  positions: Map<string, { x: number; y: number; width: number; height: number }>,
): void {
  const items = [...positions.values()];
  if (items.length < 2) return;

  for (let pass = 0; pass < 16; pass++) {
    let moved = false;
    items.sort((a, b) => a.x - b.x || a.y - b.y);
    for (let i = 0; i < items.length; i++) {
      const a = items[i]!;
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j]!;
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        const gapX = -overlapX;
        const gapY = -overlapY;

        if (gapX < ERD_MIN_CARD_GAP_X && gapY < ERD_MIN_CARD_GAP_Y) {
          const pushX = ERD_MIN_CARD_GAP_X - gapX;
          const pushY = ERD_MIN_CARD_GAP_Y - gapY;
          if (overlapX > overlapY) {
            if (b.y >= a.y) b.y += Math.ceil(pushY);
            else a.y += Math.ceil(pushY);
          } else {
            if (b.x >= a.x) b.x += Math.ceil(pushX);
            else a.x += Math.ceil(pushX);
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
}

function normalizeAndExportFlatNodes(
  tables: readonly ErdTable[],
  positions: Map<string, { x: number; y: number; width: number; height: number }>,
  originOffset = 48,
): ErdAutoLayoutResult {
  ensureClusterMinimumGaps(positions);

  let minX = Infinity;
  let minY = Infinity;
  for (const pos of positions.values()) {
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
  }
  const shiftX = Number.isFinite(minX) ? originOffset - minX : 0;
  const shiftY = Number.isFinite(minY) ? originOffset - minY : 0;

  const nodes: SubDiagramNode[] = tables.map((t) => {
    const pos = positions.get(t.id);
    return {
      tableId: t.id,
      x: Math.round((pos?.x ?? originOffset) + shiftX),
      y: Math.round((pos?.y ?? originOffset) + shiftY),
      width: pos?.width ?? DEFAULT_NODE_WIDTH,
    };
  });

  return { nodes, domainFrames: [] };
}

function layoutClusterWithDagre(
  tables: ErdTable[],
  relationships: ErdRelationship[],
  density: "auto" | "full" | "keys" | "header",
  rankdir: "LR" | "TB",
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>,
): { positions: Map<string, { x: number; y: number; width: number; height: number }>; width: number; height: number } {
  const g = new dagre.graphlib.Graph();
  g.setGraph({
    rankdir,
    nodesep: rankdir === "LR" ? 88 : 112,
    ranksep: rankdir === "LR" ? 196 : 144,
    edgesep: 40,
    marginx: 32,
    marginy: 32,
  });
  g.setDefaultEdgeLabel(() => ({}));

  const tableIds = new Set(tables.map((t) => t.id));
  for (const t of tables) {
    const size = resolveTableSize(t, density, nodeSizes);
    g.setNode(t.id, { width: size.width, height: size.height });
  }
  for (const r of relationships) {
    if (tableIds.has(r.sourceTableId) && tableIds.has(r.targetTableId) && r.sourceTableId !== r.targetTableId) {
      g.setEdge(r.targetTableId, r.sourceTableId);
    }
  }

  dagre.layout(g);

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const t of tables) {
    const node = g.node(t.id);
    if (!node) continue;
    const x = Math.round(node.x - node.width / 2);
    const y = Math.round(node.y - node.height / 2);
    positions.set(t.id, { x, y, width: node.width, height: node.height });
  }

  ensureClusterMinimumGaps(positions);

  for (const pos of positions.values()) {
    minX = Math.min(minX, pos.x);
    minY = Math.min(minY, pos.y);
    maxX = Math.max(maxX, pos.x + pos.width);
    maxY = Math.max(maxY, pos.y + pos.height);
  }

  if (!Number.isFinite(minX)) {
    return { positions, width: 0, height: 0 };
  }

  for (const pos of positions.values()) {
    pos.x -= minX;
    pos.y -= minY;
  }

  return {
    positions,
    width: Math.max(DEFAULT_NODE_WIDTH, maxX - minX),
    height: Math.max(120, maxY - minY),
  };
}

function layoutRadialHubAndSpoke(
  tables: ErdTable[],
  relationships: ErdRelationship[],
  density: "auto" | "full" | "keys" | "header",
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>,
): ErdAutoLayoutResult {
  const tableIds = new Set(tables.map((t) => t.id));
  const adjacency = new Map<string, Set<string>>();
  for (const t of tables) adjacency.set(t.id, new Set());
  for (const r of relationships) {
    if (tableIds.has(r.sourceTableId) && tableIds.has(r.targetTableId) && r.sourceTableId !== r.targetTableId) {
      adjacency.get(r.sourceTableId)!.add(r.targetTableId);
      adjacency.get(r.targetTableId)!.add(r.sourceTableId);
    }
  }

  // Pick highest-degree table as central hub (tie-break by name for determinism)
  const orderedByDegree = [...tables].sort(
    (a, b) => (adjacency.get(b.id)?.size ?? 0) - (adjacency.get(a.id)?.size ?? 0) || a.name.localeCompare(b.name),
  );
  const hub = orderedByDegree[0]!;

  // BFS rings outward from hub
  const ringById = new Map<string, number>([[hub.id, 0]]);
  const queue: string[] = [hub.id];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const nextRing = (ringById.get(cur) ?? 0) + 1;
    const neighbors = [...(adjacency.get(cur) ?? [])].sort();
    for (const n of neighbors) {
      if (!ringById.has(n)) {
        ringById.set(n, nextRing);
        queue.push(n);
      }
    }
  }

  const maxConnectedRing = Math.max(0, ...ringById.values());
  for (const t of orderedByDegree) {
    if (!ringById.has(t.id)) {
      ringById.set(t.id, maxConnectedRing + 1);
    }
  }

  const rings = new Map<number, ErdTable[]>();
  for (const t of orderedByDegree) {
    const ring = ringById.get(t.id) ?? 1;
    const list = rings.get(ring) ?? [];
    list.push(t);
    rings.set(ring, list);
  }

  const sizes = new Map(tables.map((t) => [t.id, resolveTableSize(t, density, nodeSizes)]));
  const maxW = Math.max(DEFAULT_NODE_WIDTH, ...Array.from(sizes.values(), (s) => s.width));
  const maxH = Math.max(160, ...Array.from(sizes.values(), (s) => s.height));
  const ringStepX = maxW + ERD_MIN_CARD_GAP_X + 48;
  const ringStepY = maxH + ERD_MIN_CARD_GAP_Y + 48;

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  const hubSize = sizes.get(hub.id)!;
  positions.set(hub.id, {
    x: snap(-hubSize.width / 2),
    y: snap(-hubSize.height / 2),
    width: hubSize.width,
    height: hubSize.height,
  });

  const sortedRingKeys = [...rings.keys()].filter((r) => r > 0).sort((a, b) => a - b);
  for (const ringIdx of sortedRingKeys) {
    const members = rings.get(ringIdx)!;
    const count = members.length;
    const minCircumference = count * (Math.max(maxW, maxH) + 84);
    const radiusFromCount = minCircumference / (2 * Math.PI);
    const rx = Math.max(ringIdx * ringStepX, radiusFromCount);
    const ry = Math.max(ringIdx * ringStepY, radiusFromCount * 0.82);

    members.forEach((t, idx) => {
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      const size = sizes.get(t.id)!;
      positions.set(t.id, {
        x: snap(Math.cos(angle) * rx - size.width / 2),
        y: snap(Math.sin(angle) * ry - size.height / 2),
        width: size.width,
        height: size.height,
      });
    });
  }

  return normalizeAndExportFlatNodes(tables, positions);
}

function layoutCompactGrid(
  tables: ErdTable[],
  relationships: ErdRelationship[],
  domains: ErdDomain[],
  density: "auto" | "full" | "keys" | "header",
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>,
): ErdAutoLayoutResult {
  const domainOrder = new Map(domains.map((d) => [d.id, d.name]));
  const degree = new Map<string, number>();
  for (const r of relationships) {
    degree.set(r.sourceTableId, (degree.get(r.sourceTableId) ?? 0) + 1);
    degree.set(r.targetTableId, (degree.get(r.targetTableId) ?? 0) + 1);
  }

  const ordered = [...tables].sort((a, b) => {
    const da = a.domainId ? (domainOrder.get(a.domainId) ?? "\uffff") : "\uffff";
    const db = b.domainId ? (domainOrder.get(b.domainId) ?? "\uffff") : "\uffff";
    if (da !== db) return da.localeCompare(db);
    const degDiff = (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0);
    if (degDiff !== 0) return degDiff;
    return a.name.localeCompare(b.name);
  });

  const cols = Math.max(1, Math.ceil(Math.sqrt(ordered.length * 1.25)));
  const sizes = new Map(ordered.map((t) => [t.id, resolveTableSize(t, density, nodeSizes)]));

  // Measure column widths & row heights dynamically so tall tables never crowd rows below
  const rowCount = Math.ceil(ordered.length / cols);
  const colWidths = Array.from({ length: cols }, () => DEFAULT_NODE_WIDTH);
  const rowHeights = Array.from({ length: rowCount }, () => 120);

  ordered.forEach((t, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const size = sizes.get(t.id)!;
    colWidths[col] = Math.max(colWidths[col]!, size.width);
    rowHeights[row] = Math.max(rowHeights[row]!, size.height);
  });

  const colOffsets: number[] = [];
  let cx = 48;
  for (let c = 0; c < cols; c++) {
    colOffsets.push(cx);
    cx += colWidths[c]! + ERD_MIN_CARD_GAP_X + 16;
  }

  const rowOffsets: number[] = [];
  let cy = 48;
  for (let r = 0; r < rowCount; r++) {
    rowOffsets.push(cy);
    cy += rowHeights[r]! + ERD_MIN_CARD_GAP_Y + 16;
  }

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  ordered.forEach((t, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const size = sizes.get(t.id)!;
    positions.set(t.id, {
      x: snap(colOffsets[col]!),
      y: snap(rowOffsets[row]!),
      width: size.width,
      height: size.height,
    });
  });

  return normalizeAndExportFlatNodes(tables, positions);
}

function layoutGroupedByDomain(
  tables: ErdTable[],
  relationships: ErdRelationship[],
  domains: ErdDomain[],
  density: "auto" | "full" | "keys" | "header",
  rankdir: "LR" | "TB",
  nodeSizes?: ReadonlyMap<string, { width: number; height: number }>,
): ErdAutoLayoutResult {
  const domainById = new Map(domains.map((d) => [d.id, d]));
  const buckets = new Map<string, ErdTable[]>();

  if (domains.length > 0) {
    for (const t of tables) {
      const key = t.domainId && domainById.has(t.domainId) ? t.domainId : "__unassigned__";
      const list = buckets.get(key) ?? [];
      list.push(t);
      buckets.set(key, list);
    }
  } else {
    buckets.set("__all__", tables);
  }

  const orderedKeys = [...buckets.keys()].sort((a, b) => {
    if (a === "__unassigned__") return 1;
    if (b === "__unassigned__") return -1;
    return (domainById.get(a)?.name ?? a).localeCompare(domainById.get(b)?.name ?? b);
  });

  const nodes: SubDiagramNode[] = [];
  const domainFrames: SubDiagramFrame[] = [];

  let cursorX = 40;
  let cursorY = 40;
  let shelfHeight = 0;

  for (const key of orderedKeys) {
    const groupTables = buckets.get(key)!;
    const cluster = layoutClusterWithDagre(groupTables, relationships, density, rankdir, nodeSizes);
    const domain = domainById.get(key);
    const hasFrame = Boolean(domain);
    const frameW = cluster.width + (hasFrame ? DOMAIN_PADDING * 2 : 0);
    const frameH = cluster.height + (hasFrame ? DOMAIN_PADDING * 2 + 24 : 0);

    if (cursorX > 40 && cursorX + frameW > MAX_SHELF_WIDTH) {
      cursorX = 40;
      cursorY += shelfHeight + SHELF_GAP;
      shelfHeight = 0;
    }

    if (domain) {
      domainFrames.push({
        id: `frame_${domain.id}`,
        domainId: domain.id,
        label: `${domain.name} (${groupTables.length})`,
        colorToken: domain.colorToken,
        x: cursorX,
        y: cursorY,
        width: frameW,
        height: frameH,
        collapsed: false,
      });
    }

    const innerOffsetX = cursorX + (hasFrame ? DOMAIN_PADDING : 0);
    const innerOffsetY = cursorY + (hasFrame ? DOMAIN_PADDING + 24 : 0);

    for (const t of groupTables) {
      const pos = cluster.positions.get(t.id);
      nodes.push({
        tableId: t.id,
        x: Math.round(innerOffsetX + (pos?.x ?? 0)),
        y: Math.round(innerOffsetY + (pos?.y ?? 0)),
        width: pos?.width ?? DEFAULT_NODE_WIDTH,
      });
    }

    cursorX += frameW + SHELF_GAP;
    shelfHeight = Math.max(shelfHeight, frameH);
  }

  return { nodes, domainFrames };
}

/**
 * Deterministic synchronous ERD auto-layout supporting domain-grouped Dagre
 * (`domain_lr`, `domain_tb`), schema-wide Dagre (`LR`, `TB`), Hub & Spoke
 * (`radial`), and Compact Matrix (`grid`).
 *
 * For ELK-powered modes (`elk_layered`, `elk_stress`), call `computeAutoLayoutAsync`.
 */
export function computeAutoLayout(opts: ErdAutoLayoutOptions): ErdAutoLayoutResult {
  const { tables, relationships, domains, density, groupByDomain = true, nodeSizes } = opts;
  if (tables.length === 0) return { nodes: [], domainFrames: [] };

  const resolvedMode: ErdSyncLayoutMode =
    opts.mode === "elk_layered" || opts.mode === "elk_stress"
      ? "LR"
      : (opts.mode ?? (groupByDomain ? "domain_lr" : "LR"));

  if (resolvedMode === "domain_lr") {
    return layoutGroupedByDomain(tables, relationships, domains, density, "LR", nodeSizes);
  }
  if (resolvedMode === "domain_tb") {
    return layoutGroupedByDomain(tables, relationships, domains, density, "TB", nodeSizes);
  }
  if (resolvedMode === "LR" || resolvedMode === "TB") {
    const cluster = layoutClusterWithDagre(tables, relationships, density, resolvedMode, nodeSizes);
    return normalizeAndExportFlatNodes(tables, cluster.positions);
  }
  if (resolvedMode === "radial") {
    return layoutRadialHubAndSpoke(tables, relationships, density, nodeSizes);
  }
  return layoutCompactGrid(tables, relationships, domains, density, nodeSizes);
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
 * Full ERD layout runner supporting both instant structural/domain modes and
 * lazy-loaded `elkjs` engines (`elk_layered` for orthogonal crossing minimization
 * and `elk_stress` for organic force clustering).
 */
export async function computeAutoLayoutAsync(opts: ErdAutoLayoutOptions): Promise<ErdAutoLayoutResult> {
  const mode = opts.mode ?? (opts.groupByDomain === false ? "LR" : "domain_lr");
  if (mode !== "elk_layered" && mode !== "elk_stress") {
    return computeAutoLayout({ ...opts, mode });
  }

  const { tables, relationships, density, nodeSizes } = opts;
  if (tables.length === 0) return { nodes: [], domainFrames: [] };

  const elk = await getElk();
  const tableIds = new Set(tables.map((t) => t.id));
  const elkEdges = relationships
    .filter((r) => tableIds.has(r.sourceTableId) && tableIds.has(r.targetTableId) && r.sourceTableId !== r.targetTableId)
    .map((r) => ({
      id: r.id,
      sources: [r.targetTableId],
      targets: [r.sourceTableId],
    }));

  const layoutOptions: Record<string, string> =
    mode === "elk_layered"
      ? {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.edgeRouting": "ORTHOGONAL",
          "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
          "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
          "elk.spacing.nodeNode": "104",
          "elk.layered.spacing.nodeNodeBetweenLayers": "220",
          "elk.spacing.componentComponent": "136",
          "elk.padding": "[top=56,left=56,bottom=56,right=56]",
        }
      : {
          "elk.algorithm": "stress",
          "elk.stress.desiredEdgeLength": "460",
          "elk.spacing.nodeNode": "112",
          "elk.spacing.componentComponent": "152",
          "elk.padding": "[top=56,left=56,bottom=56,right=56]",
        };

  const sizeById = new Map(tables.map((t) => [t.id, resolveTableSize(t, density, nodeSizes)]));
  const laidOut = await elk.layout({
    id: "root",
    layoutOptions,
    children: tables.map((t) => {
      const size = sizeById.get(t.id)!;
      return {
        id: t.id,
        width: size.width,
        height: size.height,
      };
    }),
    edges: elkEdges,
  });

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  for (const child of laidOut.children ?? []) {
    const size = sizeById.get(child.id) ?? { width: DEFAULT_NODE_WIDTH, height: 140 };
    positions.set(child.id, {
      x: snap(child.x ?? 56),
      y: snap(child.y ?? 56),
      width: size.width,
      height: size.height,
    });
  }

  return normalizeAndExportFlatNodes(tables, positions);
}
