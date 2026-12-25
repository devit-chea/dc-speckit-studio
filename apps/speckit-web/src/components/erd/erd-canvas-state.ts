import type { Point2D } from "@speckit-studio/canvas-graph";
import type {
  ErdRelationship,
  SubDiagramFrame,
  SubDiagramNode,
  SubDiagramNote,
} from "@speckit-studio/client/browser";

export interface ErdCanvasLayoutState {
  nodes: SubDiagramNode[];
  domainFrames: SubDiagramFrame[];
  notes: SubDiagramNote[];
}

export type ErdZoomBand = "header" | "keys" | "full";

export interface ErdSpotlightState {
  isActive: boolean;
  isSingleEdge: boolean;
  focusedEdgeId: string | null;
  anchorTableId: string | null;
  tableIds: ReadonlySet<string>;
  relationshipIds: ReadonlySet<string>;
}

export const EMPTY_ERD_SPOTLIGHT: ErdSpotlightState = {
  isActive: false,
  isSingleEdge: false,
  focusedEdgeId: null,
  anchorTableId: null,
  tableIds: new Set<string>(),
  relationshipIds: new Set<string>(),
};

/**
 * Applies dropped node coordinates onto the persisted `ErdCanvasLayoutState`
 * (`SubDiagramDocument` fields). When a domain group frame moves, all member
 * tables belonging to that domain translate by the same `(dx, dy)` delta so
 * domain groups drag cleanly as a unit.
 */
export function applyErdNodePositionsToLayout(
  prevLayout: ErdCanvasLayoutState,
  finalPositions: ReadonlyMap<string, Point2D>,
  opts: {
    tableDomainById: ReadonlyMap<string, string | null>;
    removedIds?: ReadonlySet<string>;
    snapGrid?: number;
  },
): ErdCanvasLayoutState {
  const { tableDomainById, removedIds, snapGrid } = opts;
  const formatCoord = (value: number) =>
    snapGrid && snapGrid > 1 ? Math.round(value / snapGrid) * snapGrid : Math.round(value);

  // Compute domain frame movement deltas so member tables shift together
  const domainDeltas = new Map<string, { dx: number; dy: number }>();
  const domainFrames = prevLayout.domainFrames
    .filter((f) => !removedIds?.has(f.id))
    .map((f) => {
      const pos = finalPositions.get(f.id);
      if (!pos) return f;
      const x = formatCoord(pos.x);
      const y = formatCoord(pos.y);
      if (f.domainId && (x !== f.x || y !== f.y)) {
        domainDeltas.set(f.domainId, { dx: x - f.x, dy: y - f.y });
      }
      return x === f.x && y === f.y ? f : { ...f, x, y };
    });

  const nodes = prevLayout.nodes
    .filter((n) => !removedIds?.has(n.tableId))
    .map((n) => {
      const directPos = finalPositions.get(n.tableId);
      if (directPos) {
        const x = formatCoord(directPos.x);
        const y = formatCoord(directPos.y);
        return x === n.x && y === n.y ? n : { ...n, x, y };
      }
      const domId = tableDomainById.get(n.tableId);
      const delta = domId ? domainDeltas.get(domId) : undefined;
      if (delta && (delta.dx !== 0 || delta.dy !== 0)) {
        const x = formatCoord(n.x + delta.dx);
        const y = formatCoord(n.y + delta.dy);
        return x === n.x && y === n.y ? n : { ...n, x, y };
      }
      return n;
    });

  const notes = prevLayout.notes
    .filter((note) => !removedIds?.has(note.id))
    .map((note) => {
      const pos = finalPositions.get(note.id);
      if (!pos) return note;
      const x = formatCoord(pos.x);
      const y = formatCoord(pos.y);
      return x === note.x && y === note.y ? note : { ...note, x, y };
    });

  return { nodes, domainFrames, notes };
}

/**
 * Quantizes continuous zoom floats into discrete table density bands so
 * scene rebuilds only occur when crossing `0.45` or `0.75`.
 */
export function resolveErdZoomBand(zoom: number): ErdZoomBand {
  if (zoom < 0.45) return "header";
  if (zoom < 0.75) return "keys";
  return "full";
}

/** Computes the N-hop undirected relationship neighborhood around `centerTableId`. */
export function computeErdFocusNeighborhood(
  centerTableId: string | null,
  hops: 0 | 1 | 2,
  relationships: readonly ErdRelationship[],
): Set<string> | null {
  if (!centerTableId || hops === 0) return null;
  const visited = new Set<string>([centerTableId]);
  let frontier = new Set<string>([centerTableId]);
  for (let step = 0; step < hops; step++) {
    const next = new Set<string>();
    for (const r of relationships) {
      if (frontier.has(r.sourceTableId) && !visited.has(r.targetTableId)) {
        visited.add(r.targetTableId);
        next.add(r.targetTableId);
      }
      if (frontier.has(r.targetTableId) && !visited.has(r.sourceTableId)) {
        visited.add(r.sourceTableId);
        next.add(r.sourceTableId);
      }
    }
    frontier = next;
    if (frontier.size === 0) break;
  }
  return visited;
}

/**
 * Resolves the active visual spotlight trace across ERD tables and Crow's Foot
 * connectors with priority: hovered edge > selected edge > hovered table > selected table.
 */
export function resolveErdSpotlightState(params: {
  hoveredEdgeId: string | null;
  selectedEdgeId: string | null;
  hoveredTableId: string | null;
  selectedTableId: string | null;
  visibleRelationships: readonly ErdRelationship[];
}): ErdSpotlightState {
  const { hoveredEdgeId, selectedEdgeId, hoveredTableId, selectedTableId, visibleRelationships } = params;

  const activeEdgeId = hoveredEdgeId ?? selectedEdgeId;
  if (activeEdgeId) {
    const rel = visibleRelationships.find((r) => r.id === activeEdgeId);
    if (rel) {
      return {
        isActive: true,
        isSingleEdge: true,
        focusedEdgeId: rel.id,
        anchorTableId: null,
        tableIds: new Set<string>([rel.sourceTableId, rel.targetTableId]),
        relationshipIds: new Set<string>([rel.id]),
      };
    }
  }

  const anchorTableId = hoveredTableId ?? selectedTableId;
  if (anchorTableId) {
    const tableIds = new Set<string>([anchorTableId]);
    const relationshipIds = new Set<string>();
    for (const r of visibleRelationships) {
      if (r.sourceTableId === anchorTableId || r.targetTableId === anchorTableId) {
        relationshipIds.add(r.id);
        tableIds.add(r.sourceTableId);
        tableIds.add(r.targetTableId);
      }
    }
    return {
      isActive: true,
      isSingleEdge: false,
      focusedEdgeId: null,
      anchorTableId,
      tableIds,
      relationshipIds,
    };
  }

  return EMPTY_ERD_SPOTLIGHT;
}

/**
 * Guards ERD canvas keyboard shortcuts so typing inside inline column rename
 * inputs, sticky note textareas, inspector fields, or agent composers is never hijacked.
 */
export function isErdCanvasShortcutEventAllowed(event: {
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  if (!target) return true;
  if (target.isContentEditable) return false;
  const tag = target.tagName?.toUpperCase();
  return tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT";
}
