import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  RuntimeFlowRecord,
  RuntimeFlowStepRecord,
  ViewDensity,
} from "@speckit-studio/client/browser";

export type EffectiveDensity = "full" | "compact" | "minimal";
export type SdZoomBand = "low" | "mid" | "high";

/** Buckets continuous viewport zoom into 3 coarse bands so wheel zoom within a band triggers 0 re-renders. */
export function resolveZoomBand(zoom: number): SdZoomBand {
  if (zoom < 0.45) return "low";
  if (zoom < 0.72) return "mid";
  return "high";
}

/** Resolves semantic zoom detail density from explicit user selection + zoom level + element count. */
export function resolveEffectiveDensity(
  density: ViewDensity,
  zoom: number,
  visibleCount: number,
): EffectiveDensity {
  if (density !== "auto") return density;
  if (zoom < 0.45 || visibleCount > 120) return "minimal";
  if (zoom < 0.72 || visibleCount > 50) return "compact";
  return "full";
}

/** Resolves the element IDs belonging to an Architecture View (explicit nodes or viewType defaults). */
export function resolveViewElementIds(
  model: CanonicalSystemDesignDocument,
  view: ArchitectureViewDocument | null,
): Set<string> {
  if (!view) return new Set(model.elements.map((e) => e.id));
  const explicit = new Set(view.nodes.filter((n) => n.elementId).map((n) => n.elementId!));
  if (explicit.size > 0) return explicit;

  const ids = new Set<string>();
  if (view.viewType === "flow" && view.flowId) {
    const flow = model.runtimeFlows.find((f) => f.id === view.flowId);
    for (const st of flow?.steps ?? []) {
      ids.add(st.sourceElementId);
      ids.add(st.targetElementId);
    }
    return ids;
  }
  if (view.boundedContextId) {
    for (const el of model.elements) {
      if (el.boundedContextId === view.boundedContextId) ids.add(el.id);
    }
    return ids;
  }
  if (view.scopeElementId) {
    for (const el of model.elements) {
      if (el.parentElementId === view.scopeElementId) ids.add(el.id);
    }
    return ids;
  }
  if (view.viewType === "context") {
    for (const el of model.elements) {
      if (el.kind === "actor" || el.kind === "system" || el.kind === "external_system") ids.add(el.id);
    }
    return ids.size > 0 ? ids : new Set(model.elements.map((e) => e.id));
  }
  if (view.viewType === "container") {
    for (const el of model.elements) {
      if (el.kind === "actor" || el.kind === "container" || el.kind === "external_system") ids.add(el.id);
    }
    return ids.size > 0 ? ids : new Set(model.elements.map((e) => e.id));
  }
  if (view.viewType === "component") {
    for (const el of model.elements) {
      if (el.kind === "component") ids.add(el.id);
    }
    return ids;
  }
  if (view.viewType === "deployment") {
    for (const pl of model.deploymentPlacements) ids.add(pl.elementId);
    return ids;
  }
  return new Set(model.elements.map((e) => e.id));
}

export type SdDirectionFilter = "all" | "inbound" | "outbound";

/** Computes 1-hop or 2-hop upstream/downstream focus neighborhood for Focus Mode & Isolate Subgraph. */
export function computeFocusNeighborhood(
  centerElementId: string,
  relationships: readonly ArchitectureRelationshipRecord[],
  hops: 1 | 2,
  direction: SdDirectionFilter = "all",
): { elementIds: Set<string>; relationshipIds: Set<string> } {
  const elementIds = new Set<string>([centerElementId]);
  const relationshipIds = new Set<string>();
  let frontier = new Set<string>([centerElementId]);

  for (let d = 0; d < hops; d++) {
    const next = new Set<string>();
    for (const r of relationships) {
      if (direction !== "inbound" && frontier.has(r.sourceElementId)) {
        relationshipIds.add(r.id);
        if (!elementIds.has(r.targetElementId)) {
          elementIds.add(r.targetElementId);
          next.add(r.targetElementId);
        }
      }
      if (direction !== "outbound" && frontier.has(r.targetElementId)) {
        relationshipIds.add(r.id);
        if (!elementIds.has(r.sourceElementId)) {
          elementIds.add(r.sourceElementId);
          next.add(r.sourceElementId);
        }
      }
    }
    frontier = next;
    if (frontier.size === 0) break;
  }

  return { elementIds, relationshipIds };
}

export interface SdSpotlightState {
  isActive: boolean;
  isSingleEdge: boolean;
  focusedEdgeId: string | null;
  anchorElementId: string | null;
  elementIds: Set<string>;
  relationshipIds: Set<string>;
}

/**
 * Computes automatic Spotlight highlighting & dimming when hovering or selecting
 * a card or connector so users can trace any relationship cleanly through dense diagrams.
 */
export function resolveSpotlightState(params: {
  hoveredElementId: string | null;
  selectedElementId: string | null;
  hoveredEdgeId: string | null;
  selectedEdgeId: string | null;
  relationships: readonly ArchitectureRelationshipRecord[];
  focusSet?: { elementIds: Set<string>; relationshipIds: Set<string> } | null;
  directionFilter?: SdDirectionFilter;
}): SdSpotlightState {
  const {
    hoveredElementId,
    selectedElementId,
    hoveredEdgeId,
    selectedEdgeId,
    relationships,
    focusSet,
    directionFilter = "all",
  } = params;

  const focusedEdgeId = hoveredEdgeId ?? (!hoveredElementId ? selectedEdgeId : null);
  if (focusedEdgeId) {
    const rel = relationships.find((r) => r.id === focusedEdgeId);
    if (rel) {
      return {
        isActive: true,
        isSingleEdge: true,
        focusedEdgeId: rel.id,
        anchorElementId: null,
        elementIds: new Set([rel.sourceElementId, rel.targetElementId]),
        relationshipIds: new Set([rel.id]),
      };
    }
  }

  if (hoveredElementId) {
    const dir = hoveredElementId === selectedElementId ? directionFilter : "all";
    const hood = computeFocusNeighborhood(hoveredElementId, relationships, 1, dir);
    return {
      isActive: true,
      isSingleEdge: false,
      focusedEdgeId: null,
      anchorElementId: hoveredElementId,
      elementIds: hood.elementIds,
      relationshipIds: hood.relationshipIds,
    };
  }

  if (focusSet) {
    return {
      isActive: true,
      isSingleEdge: false,
      focusedEdgeId: null,
      anchorElementId: selectedElementId,
      elementIds: focusSet.elementIds,
      relationshipIds: focusSet.relationshipIds,
    };
  }

  if (selectedElementId) {
    const hood = computeFocusNeighborhood(selectedElementId, relationships, 1, directionFilter);
    return {
      isActive: true,
      isSingleEdge: false,
      focusedEdgeId: null,
      anchorElementId: selectedElementId,
      elementIds: hood.elementIds,
      relationshipIds: hood.relationshipIds,
    };
  }

  return {
    isActive: false,
    isSingleEdge: false,
    focusedEdgeId: null,
    anchorElementId: null,
    elementIds: new Set<string>(),
    relationshipIds: new Set<string>(),
  };
}

/** Returns true when a keydown event should trigger canvas keyboard shortcuts (ignores form inputs and modifier chords). */
export function isCanvasShortcutEventAllowed(event: {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return false;
  const el = event.target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el) return true;
  if (el.isContentEditable) return false;
  const tag = (el.tagName ?? "").toUpperCase();
  return tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT";
}

/** Resolves perspective badge text for an element under the active perspective overlay. */
export function resolvePerspectiveBadge(
  element: ArchitectureElementRecord,
  perspective: string,
  trustBoundaryName?: string,
): string | null {
  if (!perspective || perspective === "none") return null;
  if (perspective === "security") return trustBoundaryName ? `Zone: ${trustBoundaryName}` : "No Zone";
  if (perspective === "ownership") return element.owner ? `Owner: ${element.owner}` : "Unowned";
  if (perspective === "criticality") return `Criticality: ${element.criticality.toUpperCase()}`;
  if (perspective.startsWith("tag:")) {
    const tag = perspective.slice(4);
    return element.tags.includes(tag) ? `#${tag}` : null;
  }
  return null;
}

/** Builds breadcrumb chain for hierarchical C4 drill-down views. */
export function buildDrilldownBreadcrumbs(
  model: CanonicalSystemDesignDocument,
  view: ArchitectureViewDocument | null,
): Array<{ id: string; name: string; kind: ArchitectureElementRecord["kind"] }> {
  if (!view?.scopeElementId) return [];
  const byId = new Map(model.elements.map((e) => [e.id, e]));
  const chain: Array<{ id: string; name: string; kind: ArchitectureElementRecord["kind"] }> = [];
  const seen = new Set<string>();
  let cur = byId.get(view.scopeElementId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    chain.unshift({ id: cur.id, name: cur.name, kind: cur.kind });
    cur = cur.parentElementId ? byId.get(cur.parentElementId) : undefined;
  }
  return chain;
}

export interface SdFlowHighlightState {
  activeStep: RuntimeFlowStepRecord | null;
  highlightedElementIds: Set<string>;
  stepBadgesByPair: Map<string, string[]>;
}

/** Computes active Runtime Flow highlighting sets for a specific step index (null = show entire flow). */
export function resolveFlowHighlight(
  flow: RuntimeFlowRecord | null,
  activeStepIndex: number | null,
): SdFlowHighlightState {
  const stepBadgesByPair = new Map<string, string[]>();
  const highlightedElementIds = new Set<string>();
  if (!flow) return { activeStep: null, highlightedElementIds, stepBadgesByPair };

  for (const st of flow.steps) {
    const pairKey = `${st.sourceElementId}->${st.targetElementId}`;
    const list = stepBadgesByPair.get(pairKey) ?? [];
    list.push(st.stepLabel || String(st.stepOrder));
    stepBadgesByPair.set(pairKey, list);
  }

  if (activeStepIndex === null || activeStepIndex < 0 || activeStepIndex >= flow.steps.length) {
    for (const st of flow.steps) {
      highlightedElementIds.add(st.sourceElementId);
      highlightedElementIds.add(st.targetElementId);
    }
    return { activeStep: null, highlightedElementIds, stepBadgesByPair };
  }

  const activeStep = flow.steps[activeStepIndex]!;
  highlightedElementIds.add(activeStep.sourceElementId);
  highlightedElementIds.add(activeStep.targetElementId);
  return { activeStep, highlightedElementIds, stepBadgesByPair };
}

/**
 * Picks the shortest facing handle sides between source and target element nodes
 * so connectors never wrap backwards behind architecture cards.
 */
export function pickSdFacingHandles(
  sourcePos: { x: number; y: number },
  targetPos: { x: number; y: number },
): { sourceHandle: string; targetHandle: string } {
  const dx = targetPos.x - sourcePos.x;
  const dy = targetPos.y - sourcePos.y;
  if (Math.abs(dy) > Math.abs(dx) * 1.45) {
    return dy >= 0
      ? { sourceHandle: "out-bottom", targetHandle: "in-top" }
      : { sourceHandle: "out-top", targetHandle: "in-bottom" };
  }
  return dx >= 0
    ? { sourceHandle: "out-right", targetHandle: "in-left" }
    : { sourceHandle: "out-left", targetHandle: "in-right" };
}

export interface SdHandleBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

type SdHandleSide = "left" | "right" | "top" | "bottom";

const ALL_HANDLE_SIDES: readonly SdHandleSide[] = ["left", "right", "top", "bottom"];
/** Minimum open clearance outside a card face required for a clean port stub + turn without grazing a neighbor card. */
const PORT_FACE_MIN_CLEARANCE = 34;

function computeFaceClearance(
  box: SdHandleBox,
  side: SdHandleSide,
  others: readonly SdHandleBox[],
): number {
  let minClearance = Number.POSITIVE_INFINITY;
  if (side === "bottom" || side === "top") {
    const portMinX = box.width >= 100 ? box.x + 30 : box.x + box.width * 0.22;
    const portMaxX = box.width >= 100 ? box.x + box.width - 30 : box.x + box.width * 0.78;
    const borderY = side === "bottom" ? box.y + box.height : box.y;
    for (const other of others) {
      if (other.x >= portMaxX + 8 || other.x + other.width <= portMinX - 8) continue;
      if (side === "bottom") {
        if (other.y + other.height <= borderY - 2) continue;
        const dist = Math.max(0, other.y - borderY);
        if (dist < minClearance) minClearance = dist;
      } else {
        if (other.y >= borderY + 2) continue;
        const dist = Math.max(0, borderY - (other.y + other.height));
        if (dist < minClearance) minClearance = dist;
      }
    }
    return minClearance;
  }

  const portMinY = box.height >= 88 ? box.y + 42 : box.y + box.height * 0.22;
  const portMaxY = box.height >= 88 ? box.y + box.height - 16 : box.y + box.height * 0.78;
  const borderX = side === "right" ? box.x + box.width : box.x;
  for (const other of others) {
    if (other.y >= portMaxY + 8 || other.y + other.height <= portMinY - 8) continue;
    if (side === "right") {
      if (other.x + other.width <= borderX - 2) continue;
      const dist = Math.max(0, other.x - borderX);
      if (dist < minClearance) minClearance = dist;
    } else {
      if (other.x >= borderX + 2) continue;
      const dist = Math.max(0, borderX - (other.x + other.width));
      if (dist < minClearance) minClearance = dist;
    }
  }
  return minClearance;
}

function getFaceCenterPoint(box: SdHandleBox, side: SdHandleSide): { x: number; y: number } {
  if (side === "left") return { x: box.x, y: box.y + box.height / 2 };
  if (side === "right") return { x: box.x + box.width, y: box.y + box.height / 2 };
  if (side === "top") return { x: box.x + box.width / 2, y: box.y };
  return { x: box.x + box.width / 2, y: box.y + box.height };
}

function getFaceNormal(side: SdHandleSide): { x: number; y: number } {
  if (side === "left") return { x: -1, y: 0 };
  if (side === "right") return { x: 1, y: 0 };
  if (side === "top") return { x: 0, y: -1 };
  return { x: 0, y: 1 };
}

function countSegmentBoxHits(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  boxes: readonly SdHandleBox[],
  pad: number,
): number {
  let hits = 0;
  const isHoriz = Math.abs(y1 - y2) <= Math.abs(x1 - x2);
  if (isHoriz) {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const y = (y1 + y2) / 2;
    for (const b of boxes) {
      if (maxX > b.x - pad && minX < b.x + b.width + pad && y > b.y - pad && y < b.y + b.height + pad) {
        hits += 1;
      }
    }
  } else {
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const x = (x1 + x2) / 2;
    for (const b of boxes) {
      if (x > b.x - pad && x < b.x + b.width + pad && maxY > b.y - pad && minY < b.y + b.height + pad) {
        hits += 1;
      }
    }
  }
  return hits;
}

function pickUnoccludedHandlePair(
  sourceBox: SdHandleBox,
  targetBox: SdHandleBox,
  others: readonly SdHandleBox[],
  dx: number,
  dy: number,
  srcClearance: Record<SdHandleSide, number>,
  tgtClearance: Record<SdHandleSide, number>,
): { sourceHandle: string; targetHandle: string } {
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const pad = 12;
  const stub = 32;

  let bestSrc: SdHandleSide = "right";
  let bestTgt: SdHandleSide = "left";
  let bestScore = Number.POSITIVE_INFINITY;

  for (const sSide of ALL_HANDLE_SIDES) {
    const sc = srcClearance[sSide];
    const srcOccPen = sc < PORT_FACE_MIN_CLEARANCE ? 100_000 + (PORT_FACE_MIN_CLEARANCE - sc) * 1_000 : 0;
    const sn = getFaceNormal(sSide);
    const sAlign = sn.x * ux + sn.y * uy; // +1 toward target, 0 perpendicular, -1 away
    const srcDirPen = sAlign >= 0.35 ? 0 : sAlign >= -0.35 ? 45 : 190;
    const sp = getFaceCenterPoint(sourceBox, sSide);

    for (const tSide of ALL_HANDLE_SIDES) {
      const tc = tgtClearance[tSide];
      const tgtOccPen = tc < PORT_FACE_MIN_CLEARANCE ? 100_000 + (PORT_FACE_MIN_CLEARANCE - tc) * 1_000 : 0;
      const tn = getFaceNormal(tSide);
      const tAlign = tn.x * -ux + tn.y * -uy; // +1 facing source, 0 perpendicular, -1 away
      const tgtDirPen = tAlign >= 0.35 ? 0 : tAlign >= -0.35 ? 45 : 190;
      const tp = getFaceCenterPoint(targetBox, tSide);

      // Estimate obstacle hits along the simplest natural corridor for this side pair
      const sIsV = sSide === "top" || sSide === "bottom";
      const tIsV = tSide === "top" || tSide === "bottom";
      let corridorHits = 0;
      let bendPen = 0;

      if (sSide === tSide) {
        // Same-side C-route (e.g. Right -> Right or Left -> Left around a column)
        bendPen = 40;
        if (sIsV) {
          const laneY = sSide === "top" ? Math.min(sp.y, tp.y) - stub : Math.max(sp.y, tp.y) + stub;
          corridorHits += countSegmentBoxHits(sp.x, sp.y, sp.x, laneY, others, pad);
          corridorHits += countSegmentBoxHits(sp.x, laneY, tp.x, laneY, others, pad);
          corridorHits += countSegmentBoxHits(tp.x, laneY, tp.x, tp.y, others, pad);
        } else {
          const laneX = sSide === "left" ? Math.min(sp.x, tp.x) - stub : Math.max(sp.x, tp.x) + stub;
          corridorHits += countSegmentBoxHits(sp.x, sp.y, laneX, sp.y, others, pad);
          corridorHits += countSegmentBoxHits(laneX, sp.y, laneX, tp.y, others, pad);
          corridorHits += countSegmentBoxHits(laneX, tp.y, tp.x, tp.y, others, pad);
        }
      } else if (sIsV === tIsV) {
        // Opposite sides (Z-route)
        bendPen = 30;
        if (sIsV) {
          const midY = (sp.y + tp.y) / 2;
          corridorHits += countSegmentBoxHits(sp.x, sp.y, sp.x, midY, others, pad);
          corridorHits += countSegmentBoxHits(sp.x, midY, tp.x, midY, others, pad);
          corridorHits += countSegmentBoxHits(tp.x, midY, tp.x, tp.y, others, pad);
        } else {
          const midX = (sp.x + tp.x) / 2;
          corridorHits += countSegmentBoxHits(sp.x, sp.y, midX, sp.y, others, pad);
          corridorHits += countSegmentBoxHits(midX, sp.y, midX, tp.y, others, pad);
          corridorHits += countSegmentBoxHits(midX, tp.y, tp.x, tp.y, others, pad);
        }
      } else {
        // Perpendicular sides (L-route)
        bendPen = 20;
        if (!sIsV && tIsV) {
          corridorHits += countSegmentBoxHits(sp.x, sp.y, tp.x, sp.y, others, pad);
          corridorHits += countSegmentBoxHits(tp.x, sp.y, tp.x, tp.y, others, pad);
        } else {
          corridorHits += countSegmentBoxHits(sp.x, sp.y, sp.x, tp.y, others, pad);
          corridorHits += countSegmentBoxHits(sp.x, tp.y, tp.x, tp.y, others, pad);
        }
      }

      const portDist = Math.hypot(tp.x - sp.x, tp.y - sp.y);
      const score = srcOccPen + tgtOccPen + srcDirPen + tgtDirPen + bendPen + corridorHits * 450 + portDist * 0.05;
      if (score < bestScore) {
        bestScore = score;
        bestSrc = sSide;
        bestTgt = tSide;
      }
    }
  }

  return { sourceHandle: `out-${bestSrc}`, targetHandle: `in-${bestTgt}` };
}

/**
 * Row- and obstacle-aware handle picker for complex hubs and wide fan-out rows.
 * Prevents connectors between stacked rows from exiting card sides and staircasing
 * around sibling cards when a clean Top/Bottom corridor exists, and never picks
 * a card face occluded by a closely adjacent neighbor card when an open face exists.
 */
export function pickSdSmartHandles(
  sourceBox: SdHandleBox,
  targetBox: SdHandleBox,
  obstacles: readonly SdHandleBox[] = [],
): { sourceHandle: string; targetHandle: string } {
  const scx = sourceBox.x + sourceBox.width / 2;
  const scy = sourceBox.y + sourceBox.height / 2;
  const tcx = targetBox.x + targetBox.width / 2;
  const tcy = targetBox.y + targetBox.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;

  const gapX = Math.max(0, Math.abs(dx) - (sourceBox.width + targetBox.width) / 2);
  const gapY = Math.max(0, Math.abs(dy) - (sourceBox.height + targetBox.height) / 2);

  const verticalSides: { src: SdHandleSide; tgt: SdHandleSide } =
    dy >= 0 ? { src: "bottom", tgt: "top" } : { src: "top", tgt: "bottom" };
  const horizontalSides: { src: SdHandleSide; tgt: SdHandleSide } =
    dx >= 0 ? { src: "right", tgt: "left" } : { src: "left", tgt: "right" };

  const others = obstacles.filter((b) => b.id !== sourceBox.id && b.id !== targetBox.id);
  const srcClearance: Record<SdHandleSide, number> = {
    left: computeFaceClearance(sourceBox, "left", others),
    right: computeFaceClearance(sourceBox, "right", others),
    top: computeFaceClearance(sourceBox, "top", others),
    bottom: computeFaceClearance(sourceBox, "bottom", others),
  };
  const tgtClearance: Record<SdHandleSide, number> = {
    left: computeFaceClearance(targetBox, "left", others),
    right: computeFaceClearance(targetBox, "right", others),
    top: computeFaceClearance(targetBox, "top", others),
    bottom: computeFaceClearance(targetBox, "bottom", others),
  };

  const resolveOrFallback = (preferred: { src: SdHandleSide; tgt: SdHandleSide }) => {
    const srcOccluded = srcClearance[preferred.src] < PORT_FACE_MIN_CLEARANCE;
    const tgtOccluded = tgtClearance[preferred.tgt] < PORT_FACE_MIN_CLEARANCE;
    if (!srcOccluded && !tgtOccluded) {
      return { sourceHandle: `out-${preferred.src}`, targetHandle: `in-${preferred.tgt}` };
    }
    return pickUnoccludedHandlePair(sourceBox, targetBox, others, dx, dy, srcClearance, tgtClearance);
  };

  // Clearly same row (cards overlap vertically) -> connect horizontally
  if (gapY < 32 && gapX >= 16) return resolveOrFallback(horizontalSides);
  // Clearly same column (cards overlap horizontally) -> connect vertically
  if (gapX < 32 && gapY >= 16) return resolveOrFallback(verticalSides);
  // Tightly overlapping fallback
  if (gapX < 32 && gapY < 32) {
    return resolveOrFallback(Math.abs(dy) >= Math.abs(dx) ? verticalSides : horizontalSides);
  }

  // Diagonal pair (both gapX >= 32 and gapY >= 32): compare obstacle crossings along
  // the vertical Z-corridor vs horizontal Z-corridor, respecting face occlusion first.
  const vOccluded =
    srcClearance[verticalSides.src] < PORT_FACE_MIN_CLEARANCE ||
    tgtClearance[verticalSides.tgt] < PORT_FACE_MIN_CLEARANCE;
  const hOccluded =
    srcClearance[horizontalSides.src] < PORT_FACE_MIN_CLEARANCE ||
    tgtClearance[horizontalSides.tgt] < PORT_FACE_MIN_CLEARANCE;

  if (vOccluded && !hOccluded) {
    return { sourceHandle: `out-${horizontalSides.src}`, targetHandle: `in-${horizontalSides.tgt}` };
  }
  if (hOccluded && !vOccluded) {
    return { sourceHandle: `out-${verticalSides.src}`, targetHandle: `in-${verticalSides.tgt}` };
  }
  if (vOccluded && hOccluded) {
    return pickUnoccludedHandlePair(sourceBox, targetBox, others, dx, dy, srcClearance, tgtClearance);
  }

  const pad = 12;

  const vSy = dy >= 0 ? sourceBox.y + sourceBox.height : sourceBox.y;
  const vTy = dy >= 0 ? targetBox.y : targetBox.y + targetBox.height;
  const midY = (vSy + vTy) / 2;
  const minX = Math.min(scx, tcx);
  const maxX = Math.max(scx, tcx);

  const hSx = dx >= 0 ? sourceBox.x + sourceBox.width : sourceBox.x;
  const hTx = dx >= 0 ? targetBox.x : targetBox.x + targetBox.width;
  const midX = (hSx + hTx) / 2;
  const minY = Math.min(scy, tcy);
  const maxY = Math.max(scy, tcy);

  let vHits = 0;
  let hHits = 0;
  for (const b of others) {
    const hitsV =
      (maxX > b.x - pad && minX < b.x + b.width + pad && midY > b.y - pad && midY < b.y + b.height + pad) ||
      (scx > b.x - pad && scx < b.x + b.width + pad && Math.max(vSy, midY) > b.y - pad && Math.min(vSy, midY) < b.y + b.height + pad) ||
      (tcx > b.x - pad && tcx < b.x + b.width + pad && Math.max(midY, vTy) > b.y - pad && Math.min(midY, vTy) < b.y + b.height + pad);
    if (hitsV) vHits += 1;

    const hitsH =
      (midX > b.x - pad && midX < b.x + b.width + pad && maxY > b.y - pad && minY < b.y + b.height + pad) ||
      (Math.max(hSx, midX) > b.x - pad && Math.min(hSx, midX) < b.x + b.width + pad && scy > b.y - pad && scy < b.y + b.height + pad) ||
      (Math.max(midX, hTx) > b.x - pad && Math.min(midX, hTx) < b.x + b.width + pad && tcy > b.y - pad && tcy < b.y + b.height + pad);
    if (hitsH) hHits += 1;
  }

  if (vHits !== hHits) {
    const chosen = vHits < hHits ? verticalSides : horizontalSides;
    return { sourceHandle: `out-${chosen.src}`, targetHandle: `in-${chosen.tgt}` };
  }

  // Tie-breaker: if target sits in a horizontal row of sibling cards and there is a clear
  // row gap above/below it, prefer entering cleanly from Top/Bottom instead of squeezing
  // between adjacent siblings; otherwise prefer the wider gap axis.
  const targetHasRowSiblings = others.some(
    (b) => Math.abs((b.y + b.height / 2) - tcy) < targetBox.height * 0.65,
  );
  const targetHasColSiblings = others.some(
    (b) => Math.abs((b.x + b.width / 2) - tcx) < targetBox.width * 0.65,
  );

  if (targetHasRowSiblings && !targetHasColSiblings && gapY >= 48) {
    return { sourceHandle: `out-${verticalSides.src}`, targetHandle: `in-${verticalSides.tgt}` };
  }
  if (targetHasColSiblings && !targetHasRowSiblings && gapX >= 120) {
    return { sourceHandle: `out-${horizontalSides.src}`, targetHandle: `in-${horizontalSides.tgt}` };
  }

  const chosen = gapY >= gapX * 0.8 ? verticalSides : horizontalSides;
  return { sourceHandle: `out-${chosen.src}`, targetHandle: `in-${chosen.tgt}` };
}
