import {
  getNodeHandlePosition,
  type AnchorSide,
  type DiagramEdgeEntry,
  type DiagramNodeEntry,
  type DiagramScene,
  type Point2D,
  type Rect,
} from "@speckit-studio/canvas-graph";
import type {
  CanonicalSchemaDocument,
  DiagramDensityMode,
  DomainColorToken,
  ErdRelationship,
  ErdTable,
} from "@speckit-studio/client/browser";
import type { ErdCanvasLayoutState, ErdZoomBand } from "./erd-canvas-state";
import {
  buildObstacleSafeCurvedPath,
  handleIdToPosition,
  type ErdRoutedEdgeEntry,
} from "./erd-edge-routing";
import {
  buildCrowFootBezierPath,
  computeCrowFootLabelPosition,
  formatErdColumnType,
  resolveCrowFootBadgeText,
  resolveCrowFootMarkers,
  resolveEffectiveErdDensity,
  type CrowFootMarkerKind,
} from "./erd-visual-tokens";

export const ERD_TABLE_WIDTH = 272;
export const ERD_TABLE_HEADER_HEIGHT = 35;
export const ERD_TABLE_SUMMARY_HEIGHT = 26;
export const ERD_TABLE_BODY_PAD_Y = 4;
export const ERD_COLUMN_ROW_HEIGHT = 24;
export const ERD_DOMAIN_COLLAPSED_HEIGHT = 42;
export const ERD_DEFAULT_NOTE_WIDTH = 210;
export const ERD_DEFAULT_NOTE_HEIGHT = 100;

export interface ErdColumnRowLayout {
  readonly columnId: string;
  readonly name: string;
  readonly typeText: string;
  readonly isPrimaryKey: boolean;
  readonly isForeignKey: boolean;
  readonly isUnique: boolean;
  readonly isNullable: boolean;
  readonly rowTopOffset: number;
  readonly rowHeight: number;
}

export interface ErdTableSceneData {
  readonly type: "erdTable";
  readonly table: ErdTable;
  readonly domainId: string | null;
  readonly domainName: string | null;
  readonly domainColorToken: DomainColorToken;
  readonly density: "full" | "keys" | "header";
  readonly headerHeight: number;
  readonly visibleColumns: readonly ErdColumnRowLayout[];
  readonly hiddenColumnCount: number;
  readonly totalColumnCount: number;
  readonly fkColumnCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly isReadonly: boolean;
}

export interface ErdDomainSceneData {
  readonly type: "erdDomain";
  readonly frameId: string;
  readonly domainId: string | null;
  readonly label: string;
  readonly colorToken: DomainColorToken;
  readonly collapsed: boolean;
  readonly headerPillRect: Rect;
}

export interface ErdNoteSceneData {
  readonly type: "erdNote";
  readonly noteId: string;
  readonly text: string;
  readonly colorToken: DomainColorToken;
  readonly isReadonly: boolean;
  readonly deleteButtonRect: Rect;
}

export type ErdSceneNodeData = ErdTableSceneData | ErdDomainSceneData | ErdNoteSceneData;

export interface ErdSceneEdgeData {
  readonly relationshipId: string;
  readonly sourceSide: AnchorSide;
  readonly targetSide: AnchorSide;
  readonly label: string;
  readonly columnPairLabel: string;
  readonly badgePrimary: string;
  readonly badgeTarget: string | null;
  readonly tooltip: string;
  readonly cardinality: ErdRelationship["cardinality"];
  readonly sourceMarker: CrowFootMarkerKind;
  readonly targetMarker: CrowFootMarkerKind;
  readonly isOptional: boolean;
  readonly onDelete: string;
  readonly parallelOffset: number;
  readonly parallelIndex: number;
  readonly parallelCount: number;
  readonly stepPath: string;
  readonly curvedPath: string;
  readonly bridgesPath?: string;
  readonly labelAnchor: Point2D;
}

export function computeErdTableCardSize(
  table: ErdTable,
  density: "full" | "keys" | "header",
  fkColumnIds: readonly string[],
): {
  width: number;
  height: number;
  visibleColumns: readonly ErdColumnRowLayout[];
  hiddenColumnCount: number;
} {
  if (density === "header") {
    return {
      width: ERD_TABLE_WIDTH,
      height: ERD_TABLE_HEADER_HEIGHT + ERD_TABLE_SUMMARY_HEIGHT,
      visibleColumns: [],
      hiddenColumnCount: table.columns.length,
    };
  }

  const fkSet = new Set(fkColumnIds);
  const filtered =
    density === "keys"
      ? table.columns.filter((c) => c.isPrimaryKey || fkSet.has(c.id))
      : table.columns;
  const hiddenColumnCount = Math.max(0, table.columns.length - filtered.length);

  const visibleColumns: ErdColumnRowLayout[] = filtered.map((col, idx) => ({
    columnId: col.id,
    name: col.name,
    typeText: formatErdColumnType(col),
    isPrimaryKey: col.isPrimaryKey,
    isForeignKey: fkSet.has(col.id),
    isUnique: col.isUnique,
    isNullable: col.isNullable,
    rowTopOffset: ERD_TABLE_HEADER_HEIGHT + ERD_TABLE_BODY_PAD_Y + idx * ERD_COLUMN_ROW_HEIGHT,
    rowHeight: ERD_COLUMN_ROW_HEIGHT,
  }));

  const bodyRowsHeight =
    ERD_TABLE_BODY_PAD_Y * 2 +
    visibleColumns.length * ERD_COLUMN_ROW_HEIGHT +
    (hiddenColumnCount > 0 ? ERD_COLUMN_ROW_HEIGHT : 0);

  return {
    width: ERD_TABLE_WIDTH,
    height: Math.max(ERD_TABLE_HEADER_HEIGHT + 28, ERD_TABLE_HEADER_HEIGHT + bodyRowsHeight),
    visibleColumns,
    hiddenColumnCount,
  };
}

export function estimateErdEdgeBadgeWidth(primary: string, target: string | null): number {
  const text = target ? `${primary} → ${target}` : primary;
  return Math.min(260, Math.max(52, Math.ceil(text.length * 6.8 + 20)));
}

function computePointsBbox(points: readonly Point2D[], margin = 18): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  return {
    x: minX - margin,
    y: minY - margin,
    width: Math.max(1, maxX - minX + margin * 2),
    height: Math.max(1, maxY - minY + margin * 2),
  };
}

export interface BuildErdDiagramSceneParams {
  readonly layout: ErdCanvasLayoutState;
  readonly schema: CanonicalSchemaDocument;
  readonly density: DiagramDensityMode;
  readonly zoomBand: ErdZoomBand;
  readonly diagCounts: ReadonlyMap<string, { errors: number; warnings: number }>;
  readonly fkColsByTable: ReadonlyMap<string, string[]>;
  readonly routedById: ReadonlyMap<string, ErdRoutedEdgeEntry>;
  readonly visibleRelationships: readonly ErdRelationship[];
  readonly isReadonly: boolean;
  readonly showGrid: boolean;
  readonly gridSize: number;
}

export function buildErdDiagramScene(
  params: BuildErdDiagramSceneParams,
): DiagramScene<ErdSceneNodeData, ErdSceneEdgeData> {
  const {
    layout,
    schema,
    density,
    zoomBand,
    diagCounts,
    fkColsByTable,
    routedById,
    visibleRelationships,
    isReadonly,
    showGrid,
    gridSize,
  } = params;

  const effectiveDensity = resolveEffectiveErdDensity(density, zoomBand);
  const tableById = new Map(schema.tables.map((t) => [t.id, t]));
  const domainById = new Map(schema.domains.map((d) => [d.id, d]));

  const nodes: DiagramNodeEntry<ErdSceneNodeData>[] = [];
  const nodeById = new Map<string, DiagramNodeEntry<ErdSceneNodeData>>();

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includeRect = (r: Rect) => {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  };

  // 1. Background domain frames
  for (const frame of layout.domainFrames) {
    const width = Math.max(180, frame.width);
    const height = frame.collapsed ? ERD_DOMAIN_COLLAPSED_HEIGHT : Math.max(80, frame.height);
    const pillW = Math.min(width - 24, Math.max(68, Math.ceil(frame.label.length * 7.6 + 20)));
    const entry: DiagramNodeEntry<ErdSceneNodeData> = {
      id: frame.id,
      kind: "erdDomain",
      x: frame.x,
      y: frame.y,
      width,
      height,
      zIndex: -10,
      isContainer: true,
      selectable: true,
      draggable: !isReadonly,
      connectable: false,
      data: {
        type: "erdDomain",
        frameId: frame.id,
        domainId: frame.domainId ?? null,
        label: frame.label,
        colorToken: frame.colorToken,
        collapsed: frame.collapsed,
        headerPillRect: {
          x: frame.x + 12,
          y: frame.y + 8,
          width: pillW,
          height: 24,
        },
      },
    };
    nodes.push(entry);
    nodeById.set(entry.id, entry);
    includeRect(entry);
  }

  // 2. Foreground table cards
  for (const placed of layout.nodes) {
    const table = tableById.get(placed.tableId);
    if (!table) continue;
    const domain = table.domainId ? domainById.get(table.domainId) : undefined;
    const fkCols = fkColsByTable.get(table.id) ?? [];
    const diag = diagCounts.get(table.id);
    const sized = computeErdTableCardSize(table, effectiveDensity, fkCols);

    const entry: DiagramNodeEntry<ErdSceneNodeData> = {
      id: table.id,
      kind: "erdTable",
      x: placed.x,
      y: placed.y,
      width: sized.width,
      height: sized.height,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: !isReadonly,
      connectable: !isReadonly,
      data: {
        type: "erdTable",
        table,
        domainId: table.domainId,
        domainName: domain?.name ?? null,
        domainColorToken: domain?.colorToken ?? "slate",
        density: effectiveDensity,
        headerHeight: ERD_TABLE_HEADER_HEIGHT,
        visibleColumns: sized.visibleColumns,
        hiddenColumnCount: sized.hiddenColumnCount,
        totalColumnCount: table.columns.length,
        fkColumnCount: fkCols.length,
        errorCount: diag?.errors ?? 0,
        warningCount: diag?.warnings ?? 0,
        isReadonly,
      },
    };
    nodes.push(entry);
    nodeById.set(entry.id, entry);
    includeRect(entry);
  }

  // 3. Annotation notes
  for (const note of layout.notes) {
    const width = Math.max(160, note.width || ERD_DEFAULT_NOTE_WIDTH);
    const height = Math.max(76, note.height || ERD_DEFAULT_NOTE_HEIGHT);
    const entry: DiagramNodeEntry<ErdSceneNodeData> = {
      id: note.id,
      kind: "erdNote",
      x: note.x,
      y: note.y,
      width,
      height,
      zIndex: 15,
      isContainer: false,
      selectable: true,
      draggable: !isReadonly,
      connectable: false,
      data: {
        type: "erdNote",
        noteId: note.id,
        text: note.text,
        colorToken: note.colorToken,
        isReadonly,
        deleteButtonRect: {
          x: note.x + width - 26,
          y: note.y + 4,
          width: 20,
          height: 20,
        },
      },
    };
    nodes.push(entry);
    nodeById.set(entry.id, entry);
    includeRect(entry);
  }

  // 4. Crow's Foot relationship edges (Parent = source, Child = target)
  const pairCounts = new Map<string, number>();
  const pairSeen = new Map<string, number>();
  for (const rel of visibleRelationships) {
    const pairKey = [rel.targetTableId, rel.sourceTableId].sort().join("::");
    pairCounts.set(pairKey, (pairCounts.get(pairKey) ?? 0) + 1);
  }

  const edges: DiagramEdgeEntry<ErdSceneEdgeData>[] = [];
  const edgeById = new Map<string, DiagramEdgeEntry<ErdSceneEdgeData>>();

  for (const rel of visibleRelationships) {
    const parentId = rel.targetTableId;
    const childId = rel.sourceTableId;
    const parentNode = nodeById.get(parentId);
    const childNode = nodeById.get(childId);
    if (!parentNode || !childNode) continue;

    const parentTable = tableById.get(parentId);
    const childTable = tableById.get(childId);
    const routeEntry = routedById.get(rel.id);
    const sourceSide = routeEntry ? handleIdToPosition(routeEntry.handles.sourceHandle) : "right";
    const targetSide = routeEntry ? handleIdToPosition(routeEntry.handles.targetHandle) : "left";

    const pairKey = [parentId, childId].sort().join("::");
    const parallelCount = pairCounts.get(pairKey) ?? 1;
    const parallelIndex = pairSeen.get(pairKey) ?? 0;
    pairSeen.set(pairKey, parallelIndex + 1);
    const parallelOffset = parallelCount > 1 ? (parallelIndex - (parallelCount - 1) / 2) * 18 : 0;

    let points: readonly Point2D[];
    let stepPath: string;
    let curvedPath: string;
    let bridgesPath: string | undefined;
    let rawLabelX: number;
    let rawLabelY: number;

    if (routeEntry && routeEntry.routed.points.length >= 2) {
      points = routeEntry.routed.points;
      stepPath = routeEntry.routed.path;
      curvedPath = buildObstacleSafeCurvedPath(points);
      bridgesPath = routeEntry.routed.bridgesPath;
      rawLabelX = routeEntry.routed.labelX;
      rawLabelY = routeEntry.routed.labelY;
    } else {
      const srcPt = getNodeHandlePosition(parentNode, sourceSide);
      const tgtPt = getNodeHandlePosition(childNode, targetSide);
      const fallback = buildCrowFootBezierPath({
        sourceX: srcPt.x,
        sourceY: srcPt.y,
        sourceSide,
        targetX: tgtPt.x,
        targetY: tgtPt.y,
        targetSide,
      });
      points = fallback.points;
      stepPath = fallback.path;
      curvedPath = fallback.path;
      rawLabelX = fallback.labelX;
      rawLabelY = fallback.labelY;
    }

    const rawLabelAnchor = computeCrowFootLabelPosition({
      labelX: rawLabelX,
      labelY: rawLabelY,
      sourceSide,
      parallelOffset: routeEntry ? 0 : parallelOffset,
      parallelIndex,
      parallelCount,
    });

    // Keep badge centered inside horizontal gap between facing table cards when space allows
    let anchorX = rawLabelAnchor.x;
    if (parentNode.id !== childNode.id && (sourceSide === "left" || sourceSide === "right")) {
      const leftBox = parentNode.x <= childNode.x ? parentNode : childNode;
      const rightBox = parentNode.x <= childNode.x ? childNode : parentNode;
      const gapStart = leftBox.x + leftBox.width;
      const gapEnd = rightBox.x;
      if (gapEnd - gapStart >= 48) {
        anchorX = (gapStart + gapEnd) / 2;
      }
    }
    const labelAnchor: Point2D = { x: anchorX, y: rawLabelAnchor.y };

    const srcCol = childTable?.columns.find((c) => c.id === rel.sourceColumnIds[0]);
    const tgtCol = parentTable?.columns.find((c) => c.id === rel.targetColumnIds[0]);
    const isOptional = rel.cardinality === "0..1:N" || Boolean(srcCol?.isNullable);
    const label = rel.name || `${childTable?.name ?? childId}->${parentTable?.name ?? parentId}`;
    const columnPairLabel =
      srcCol && tgtCol ? `${childTable?.name}.${srcCol.name} → ${parentTable?.name}.${tgtCol.name}` : rel.name;
    const badge = resolveCrowFootBadgeText({
      label,
      columnPairLabel,
      sourceColumnName: srcCol?.name,
      targetColumnName: tgtCol?.name,
      cardinality: rel.cardinality,
      onDelete: rel.onDelete,
    });
    const markers = resolveCrowFootMarkers(rel.cardinality);
    const badgeW = estimateErdEdgeBadgeWidth(badge.primary, badge.target);
    const badgeH = 22;
    const labelRect: Rect = {
      x: labelAnchor.x - badgeW / 2,
      y: labelAnchor.y - badgeH / 2,
      width: badgeW,
      height: badgeH,
    };

    const bbox = computePointsBbox(points, 18);
    includeRect(bbox);
    includeRect(labelRect);

    const edgeEntry: DiagramEdgeEntry<ErdSceneEdgeData> = {
      id: rel.id,
      sourceId: parentId,
      targetId: childId,
      points,
      path: stepPath,
      bridgesPath,
      bbox,
      labelRect,
      zIndex: 5,
      interactive: true,
      data: {
        relationshipId: rel.id,
        sourceSide,
        targetSide,
        label,
        columnPairLabel,
        badgePrimary: badge.primary,
        badgeTarget: badge.target,
        tooltip: badge.tooltip,
        cardinality: rel.cardinality,
        sourceMarker: markers.source,
        targetMarker: markers.target,
        isOptional,
        onDelete: rel.onDelete,
        parallelOffset,
        parallelIndex,
        parallelCount,
        stepPath,
        curvedPath,
        bridgesPath,
        labelAnchor,
      },
    };
    edges.push(edgeEntry);
    edgeById.set(edgeEntry.id, edgeEntry);
  }

  const contentBounds: Rect | null =
    nodes.length > 0 && Number.isFinite(minX)
      ? {
          x: minX,
          y: minY,
          width: Math.max(1, maxX - minX),
          height: Math.max(1, maxY - minY),
        }
      : null;

  return {
    nodes,
    edges,
    nodeById,
    edgeById,
    contentBounds,
    showGrid,
    gridSize,
  };
}
