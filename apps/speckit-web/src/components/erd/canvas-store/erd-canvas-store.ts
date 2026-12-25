import type { ErdRelationship } from "@speckit-studio/client/browser";
import { createStore, type StoreApi } from "zustand/vanilla";
import {
  computeErdFocusNeighborhood,
  EMPTY_ERD_SPOTLIGHT,
  resolveErdSpotlightState,
  resolveErdZoomBand,
  type ErdSpotlightState,
  type ErdZoomBand,
} from "../erd-canvas-state";
import type { EdgeRoutingStyle } from "../erd-visual-tokens";
import type { CanvasDomainSelection } from "../erd-diagram-utils";
import type { ErdRoutedEdgeEntry, NodeBox } from "../erd-edge-routing";
import type { ErdLayoutMode } from "../erd-layout";
import type { MermaidDirection } from "../erd-mermaid";

export type ErdCanvasRenderer = "interactive" | "mermaid";
export type ErdCanvasToolMode = "pan" | "select";
export type ErdFocusModeHops = 0 | 1 | 2;

export interface ErdWorkspaceSyncPayload {
  projectId: string;
  diagramId: string;
  diagramZoom: number;
  isReadonly: boolean;
  selectedTableId: string | null;
  focusHops: ErdFocusModeHops;
  visibleTableIds: ReadonlySet<string>;
  visibleNoteIds: ReadonlySet<string>;
  visibleRelationships: readonly ErdRelationship[];
}

export interface ErdCanvasStoreState {
  // 1. Viewport & Camera Domain
  zoomBand: ErdZoomBand;
  isViewportMoving: boolean;
  lastFittedDiagramKey: string | null;

  // 2. Ephemeral Interaction Domain
  hoveredTableId: string | null;
  hoveredEdgeId: string | null;
  isDragging: boolean;
  draggedNodeIds: ReadonlySet<string>;
  isSpacePanning: boolean;

  // 3. Selection & Focus Domain
  selectedTableId: string | null;
  selectedNoteId: string | null;
  selectedEdgeId: string | null;
  focusHops: ErdFocusModeHops;
  focusNeighborhood: ReadonlySet<string> | null;
  spotlight: ErdSpotlightState;

  // 4. Display & Mode Preferences Domain
  renderer: ErdCanvasRenderer;
  toolMode: ErdCanvasToolMode;
  routingStyle: EdgeRoutingStyle;
  layoutMode: ErdLayoutMode;
  isArranging: boolean;
  showMinimap: boolean;
  isFullscreen: boolean;
  liveDomainSelection: CanvasDomainSelection;
  mermaidDirection: MermaidDirection;
  isMermaidSourceVisible: boolean;
  mermaidFitVersion: number;
  mermaidSvg: string | null;
  isMermaidCopied: boolean;
  isExportingPng: boolean;
  exportError: string | null;
  notice: string | null;

  // 5. Derived Layout & Routing Cache Domain
  geometryKey: string;
  stableBoxById: ReadonlyMap<string, NodeBox>;
  stableObstacles: readonly NodeBox[];
  fullRoutedById: ReadonlyMap<string, ErdRoutedEdgeEntry>;

  // 6. Persistence Coordination & Workspace Sync Domain
  latestSaveSeq: number;
  committedSaveSeq: number;
  inFlightSaveCount: number;
  lastSaveError: string | null;
  projectId: string | null;
  diagramId: string | null;
  isReadonly: boolean;
}

export interface ErdCanvasStoreActions {
  // Workspace lifecycle sync
  syncWorkspaceContext: (payload: ErdWorkspaceSyncPayload) => void;
  resetForProjectSwitch: (projectId: string, diagramId: string, diagramZoom: number) => void;

  // Viewport & camera
  setViewportMoving: (moving: boolean) => void;
  commitZoom: (zoom: number) => void;
  markDiagramFitted: (diagramKey: string) => void;

  // Ephemeral interaction (strictly separate table & edge hover slots)
  setHoveredTableId: (tableId: string | null) => void;
  clearHoveredTableIdIfMatches: (tableId: string) => void;
  setHoveredEdgeId: (edgeId: string | null) => void;
  clearHoveredEdgeIdIfMatches: (edgeId: string) => void;
  setSpacePanning: (active: boolean) => void;

  // Drag lifecycle
  startDrag: (initialNodeIds?: Iterable<string>) => void;
  recordDraggedNodes: (movedNodeIds: Iterable<string>) => void;
  finishDrag: () => ReadonlySet<string>;
  cancelDrag: () => void;

  // Selection
  selectEdge: (edgeId: string | null) => void;
  toggleSelectedEdge: (edgeId: string) => void;
  selectNote: (noteId: string | null) => void;

  // Display & mode preferences
  setRenderer: (renderer: ErdCanvasRenderer) => void;
  setToolMode: (mode: ErdCanvasToolMode) => void;
  setRoutingStyle: (style: EdgeRoutingStyle) => void;
  setLayoutMode: (mode: ErdLayoutMode) => void;
  setArranging: (arranging: boolean) => void;
  toggleMinimap: () => void;
  setFullscreen: (open: boolean) => void;
  toggleFullscreen: () => void;
  setLiveDomainSelection: (selection: CanvasDomainSelection) => void;
  setMermaidDirection: (direction: MermaidDirection) => void;
  toggleMermaidSourceVisible: () => void;
  requestMermaidFit: () => void;
  setMermaidSvg: (svg: string | null) => void;
  setMermaidCopied: (copied: boolean) => void;
  setExportingPng: (exporting: boolean) => void;
  setExportError: (error: string | null) => void;
  setNotice: (notice: string | null) => void;

  // Routing cache updates
  commitGeometrySnapshot: (
    key: string,
    boxById: Map<string, NodeBox>,
    obstacles: NodeBox[],
  ) => boolean;
  commitFullRoutes: (routes: Map<string, ErdRoutedEdgeEntry>) => void;

  // Monotonic layout persistence coordination
  beginLayoutSave: () => number;
  completeLayoutSave: (seq: number) => void;
  failLayoutSave: (seq: number, message: string) => void;
  dismissSaveError: () => void;
}

export type ErdCanvasStore = ErdCanvasStoreState & { actions: ErdCanvasStoreActions };
export type ErdCanvasStoreApi = StoreApi<ErdCanvasStore>;

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();
const EMPTY_BOX_MAP: ReadonlyMap<string, NodeBox> = new Map<string, NodeBox>();
const EMPTY_OBSTACLES: readonly NodeBox[] = [];
const EMPTY_ROUTES_MAP: ReadonlyMap<string, ErdRoutedEdgeEntry> = new Map<string, ErdRoutedEdgeEntry>();

function isSameSet(a: ReadonlySet<string> | null, b: ReadonlySet<string> | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

function isSameSpotlight(a: ErdSpotlightState, b: ErdSpotlightState): boolean {
  return (
    a.isActive === b.isActive &&
    a.isSingleEdge === b.isSingleEdge &&
    a.focusedEdgeId === b.focusedEdgeId &&
    a.anchorTableId === b.anchorTableId &&
    isSameSet(a.tableIds, b.tableIds) &&
    isSameSet(a.relationshipIds, b.relationshipIds)
  );
}

export function createErdCanvasStore(options?: {
  initialRenderer?: ErdCanvasRenderer;
  initialZoom?: number;
}): ErdCanvasStoreApi {
  let syncedRelationships: readonly ErdRelationship[] = [];

  const buildInitialState = (
    overrides?: Partial<ErdCanvasStoreState>,
  ): ErdCanvasStoreState => ({
    // 1. Viewport & Camera
    zoomBand: resolveErdZoomBand(options?.initialZoom ?? 1),
    isViewportMoving: false,
    lastFittedDiagramKey: null,

    // 2. Ephemeral Interaction
    hoveredTableId: null,
    hoveredEdgeId: null,
    isDragging: false,
    draggedNodeIds: EMPTY_STRING_SET,
    isSpacePanning: false,

    // 3. Selection & Focus
    selectedTableId: null,
    selectedNoteId: null,
    selectedEdgeId: null,
    focusHops: 0,
    focusNeighborhood: null,
    spotlight: EMPTY_ERD_SPOTLIGHT,

    // 4. Display & Mode Preferences
    renderer: options?.initialRenderer ?? "interactive",
    toolMode: "pan",
    routingStyle: "step",
    layoutMode: "domain_lr",
    isArranging: false,
    showMinimap: false,
    isFullscreen: false,
    liveDomainSelection: null,
    mermaidDirection: "LR",
    isMermaidSourceVisible: false,
    mermaidFitVersion: 0,
    mermaidSvg: null,
    isMermaidCopied: false,
    isExportingPng: false,
    exportError: null,
    notice: null,

    // 5. Derived Layout & Routing Cache
    geometryKey: "",
    stableBoxById: EMPTY_BOX_MAP,
    stableObstacles: EMPTY_OBSTACLES,
    fullRoutedById: EMPTY_ROUTES_MAP,

    // 6. Persistence Coordination & Workspace Sync
    latestSaveSeq: 0,
    committedSaveSeq: 0,
    inFlightSaveCount: 0,
    lastSaveError: null,
    projectId: null,
    diagramId: null,
    isReadonly: false,

    ...overrides,
  });

  const deriveSpotlight = (state: {
    hoveredEdgeId: string | null;
    selectedEdgeId: string | null;
    hoveredTableId: string | null;
    selectedTableId: string | null;
    spotlight: ErdSpotlightState;
  }): ErdSpotlightState => {
    const next = resolveErdSpotlightState({
      hoveredEdgeId: state.hoveredEdgeId,
      selectedEdgeId: state.selectedEdgeId,
      hoveredTableId: state.hoveredTableId,
      selectedTableId: state.selectedTableId,
      visibleRelationships: syncedRelationships,
    });
    return isSameSpotlight(state.spotlight, next) ? state.spotlight : next;
  };

  return createStore<ErdCanvasStore>((set, get) => {
    const actions: ErdCanvasStoreActions = {
      resetForProjectSwitch: (projectId, diagramId, diagramZoom) => {
        syncedRelationships = [];
        set({
          ...buildInitialState({
            projectId,
            diagramId,
            zoomBand: resolveErdZoomBand(diagramZoom),
          }),
          actions,
        });
      },

      syncWorkspaceContext: (payload) => {
        const prev = get();
        const isProjectSwitch = prev.projectId !== null && prev.projectId !== payload.projectId;
        const isDiagramSwitch = !isProjectSwitch && prev.diagramId !== null && prev.diagramId !== payload.diagramId;

        syncedRelationships = payload.visibleRelationships;

        if (isProjectSwitch) {
          const focusNeighborhood = computeErdFocusNeighborhood(
            payload.selectedTableId,
            payload.focusHops,
            payload.visibleRelationships,
          );
          const spotlight = resolveErdSpotlightState({
            hoveredEdgeId: null,
            selectedEdgeId: null,
            hoveredTableId: null,
            selectedTableId: payload.selectedTableId,
            visibleRelationships: payload.visibleRelationships,
          });
          set({
            ...buildInitialState({
              projectId: payload.projectId,
              diagramId: payload.diagramId,
              isReadonly: payload.isReadonly,
              zoomBand: resolveErdZoomBand(payload.diagramZoom),
              selectedTableId: payload.selectedTableId,
              focusHops: payload.focusHops,
              focusNeighborhood,
              spotlight,
            }),
            actions,
          });
          return;
        }

        const relIdSet = new Set(payload.visibleRelationships.map((r) => r.id));

        const nextHoveredTableId = isDiagramSwitch
          ? null
          : prev.hoveredTableId && payload.visibleTableIds.has(prev.hoveredTableId)
            ? prev.hoveredTableId
            : null;
        const nextHoveredEdgeId = isDiagramSwitch
          ? null
          : prev.hoveredEdgeId && relIdSet.has(prev.hoveredEdgeId)
            ? prev.hoveredEdgeId
            : null;
        const nextSelectedEdgeId = isDiagramSwitch
          ? null
          : prev.selectedEdgeId && relIdSet.has(prev.selectedEdgeId)
            ? prev.selectedEdgeId
            : null;
        const nextSelectedNoteId = isDiagramSwitch
          ? null
          : prev.selectedNoteId && payload.visibleNoteIds.has(prev.selectedNoteId)
            ? prev.selectedNoteId
            : null;

        const nextFocusRaw = computeErdFocusNeighborhood(
          payload.selectedTableId,
          payload.focusHops,
          payload.visibleRelationships,
        );
        const nextFocus = isSameSet(prev.focusNeighborhood, nextFocusRaw)
          ? prev.focusNeighborhood
          : nextFocusRaw;

        const nextSpotlight = deriveSpotlight({
          hoveredEdgeId: nextHoveredEdgeId,
          selectedEdgeId: nextSelectedEdgeId,
          hoveredTableId: nextHoveredTableId,
          selectedTableId: payload.selectedTableId,
          spotlight: prev.spotlight,
        });

        const patch: Partial<ErdCanvasStoreState> = {};
        if (prev.projectId !== payload.projectId) patch.projectId = payload.projectId;
        if (prev.diagramId !== payload.diagramId) patch.diagramId = payload.diagramId;
        if (prev.isReadonly !== payload.isReadonly) patch.isReadonly = payload.isReadonly;
        if (prev.selectedTableId !== payload.selectedTableId) patch.selectedTableId = payload.selectedTableId;
        if (prev.focusHops !== payload.focusHops) patch.focusHops = payload.focusHops;
        if (prev.focusNeighborhood !== nextFocus) patch.focusNeighborhood = nextFocus;
        if (prev.hoveredTableId !== nextHoveredTableId) patch.hoveredTableId = nextHoveredTableId;
        if (prev.hoveredEdgeId !== nextHoveredEdgeId) patch.hoveredEdgeId = nextHoveredEdgeId;
        if (prev.selectedEdgeId !== nextSelectedEdgeId) patch.selectedEdgeId = nextSelectedEdgeId;
        if (prev.selectedNoteId !== nextSelectedNoteId) patch.selectedNoteId = nextSelectedNoteId;
        if (prev.spotlight !== nextSpotlight) patch.spotlight = nextSpotlight;

        if (isDiagramSwitch) {
          patch.isDragging = false;
          patch.draggedNodeIds = EMPTY_STRING_SET;
          patch.liveDomainSelection = null;
          patch.lastFittedDiagramKey = null;
          patch.layoutMode = "domain_lr";
          patch.isArranging = false;
          patch.exportError = null;
          patch.notice = null;
          patch.lastSaveError = null;
          patch.zoomBand = resolveErdZoomBand(payload.diagramZoom);
        }

        if (Object.keys(patch).length > 0) {
          set(patch);
        }
      },

      setViewportMoving: (moving) => {
        const prev = get();
        if (prev.isViewportMoving === moving) return;
        if (moving && (prev.hoveredTableId !== null || prev.hoveredEdgeId !== null)) {
          const spotlight = deriveSpotlight({
            hoveredEdgeId: null,
            selectedEdgeId: prev.selectedEdgeId,
            hoveredTableId: null,
            selectedTableId: prev.selectedTableId,
            spotlight: prev.spotlight,
          });
          set({
            isViewportMoving: true,
            hoveredTableId: null,
            hoveredEdgeId: null,
            spotlight,
          });
          return;
        }
        set({ isViewportMoving: moving });
      },

      commitZoom: (zoom) => {
        const nextBand = resolveErdZoomBand(zoom);
        if (get().zoomBand === nextBand) return;
        set({ zoomBand: nextBand });
      },

      markDiagramFitted: (diagramKey) => {
        if (get().lastFittedDiagramKey === diagramKey) return;
        set({ lastFittedDiagramKey: diagramKey });
      },

      setHoveredTableId: (tableId) => {
        const prev = get();
        if (tableId !== null && (prev.isDragging || prev.isViewportMoving)) return;
        if (prev.hoveredTableId === tableId) return;
        const spotlight = deriveSpotlight({
          hoveredEdgeId: prev.hoveredEdgeId,
          selectedEdgeId: prev.selectedEdgeId,
          hoveredTableId: tableId,
          selectedTableId: prev.selectedTableId,
          spotlight: prev.spotlight,
        });
        set({ hoveredTableId: tableId, spotlight });
      },

      clearHoveredTableIdIfMatches: (tableId) => {
        if (get().hoveredTableId !== tableId) return;
        actions.setHoveredTableId(null);
      },

      setHoveredEdgeId: (edgeId) => {
        const prev = get();
        if (edgeId !== null && (prev.isDragging || prev.isViewportMoving)) return;
        if (prev.hoveredEdgeId === edgeId) return;
        const spotlight = deriveSpotlight({
          hoveredEdgeId: edgeId,
          selectedEdgeId: prev.selectedEdgeId,
          hoveredTableId: prev.hoveredTableId,
          selectedTableId: prev.selectedTableId,
          spotlight: prev.spotlight,
        });
        set({ hoveredEdgeId: edgeId, spotlight });
      },

      clearHoveredEdgeIdIfMatches: (edgeId) => {
        if (get().hoveredEdgeId !== edgeId) return;
        actions.setHoveredEdgeId(null);
      },

      setSpacePanning: (active) => {
        if (get().isSpacePanning === active) return;
        set({ isSpacePanning: active });
      },

      startDrag: (initialNodeIds) => {
        const prev = get();
        const dragged = initialNodeIds ? new Set(initialNodeIds) : new Set<string>();
        const spotlight = deriveSpotlight({
          hoveredEdgeId: null,
          selectedEdgeId: prev.selectedEdgeId,
          hoveredTableId: null,
          selectedTableId: prev.selectedTableId,
          spotlight: prev.spotlight,
        });
        set({
          isDragging: true,
          draggedNodeIds: dragged,
          hoveredTableId: null,
          hoveredEdgeId: null,
          spotlight,
        });
      },

      recordDraggedNodes: (movedNodeIds) => {
        const prev = get();
        if (!prev.isDragging) return;
        let changed = false;
        const next = new Set(prev.draggedNodeIds);
        for (const id of movedNodeIds) {
          if (!next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        if (changed) {
          set({ draggedNodeIds: next });
        }
      },

      finishDrag: () => {
        const prev = get();
        const moved = prev.draggedNodeIds;
        if (!prev.isDragging && prev.draggedNodeIds.size === 0) return moved;
        set({ isDragging: false, draggedNodeIds: EMPTY_STRING_SET });
        return moved;
      },

      cancelDrag: () => {
        const prev = get();
        if (!prev.isDragging && prev.draggedNodeIds.size === 0) return;
        set({ isDragging: false, draggedNodeIds: EMPTY_STRING_SET });
      },

      selectEdge: (edgeId) => {
        const prev = get();
        if (prev.selectedEdgeId === edgeId) return;
        const spotlight = deriveSpotlight({
          hoveredEdgeId: prev.hoveredEdgeId,
          selectedEdgeId: edgeId,
          hoveredTableId: prev.hoveredTableId,
          selectedTableId: prev.selectedTableId,
          spotlight: prev.spotlight,
        });
        set({ selectedEdgeId: edgeId, spotlight });
      },

      toggleSelectedEdge: (edgeId) => {
        const prev = get();
        actions.selectEdge(prev.selectedEdgeId === edgeId ? null : edgeId);
      },

      selectNote: (noteId) => {
        if (get().selectedNoteId === noteId) return;
        set({ selectedNoteId: noteId });
      },

      setRenderer: (renderer) => {
        if (get().renderer === renderer) return;
        set({ renderer, isSpacePanning: false });
      },

      setToolMode: (mode) => {
        if (get().toolMode === mode) return;
        set({ toolMode: mode });
      },

      setRoutingStyle: (style) => {
        if (get().routingStyle === style) return;
        set({ routingStyle: style });
      },

      setLayoutMode: (mode) => {
        if (get().layoutMode === mode) return;
        set({ layoutMode: mode });
      },

      setArranging: (arranging) => {
        if (get().isArranging === arranging) return;
        set({ isArranging: arranging });
      },

      toggleMinimap: () => {
        set((s) => ({ showMinimap: !s.showMinimap }));
      },

      setFullscreen: (open) => {
        if (get().isFullscreen === open) return;
        set({ isFullscreen: open });
      },

      toggleFullscreen: () => {
        set((s) => ({ isFullscreen: !s.isFullscreen }));
      },

      setLiveDomainSelection: (selection) => {
        set({
          liveDomainSelection: selection,
          hoveredTableId: null,
          hoveredEdgeId: null,
          selectedEdgeId: null,
        });
      },

      setMermaidDirection: (direction) => {
        if (get().mermaidDirection === direction) return;
        set({ mermaidDirection: direction });
      },

      toggleMermaidSourceVisible: () => {
        set((s) => ({ isMermaidSourceVisible: !s.isMermaidSourceVisible }));
      },

      requestMermaidFit: () => {
        set((s) => ({ mermaidFitVersion: s.mermaidFitVersion + 1 }));
      },

      setMermaidSvg: (svg) => {
        if (get().mermaidSvg === svg) return;
        set({ mermaidSvg: svg });
      },

      setMermaidCopied: (copied) => {
        if (get().isMermaidCopied === copied) return;
        set({ isMermaidCopied: copied });
      },

      setExportingPng: (exporting) => {
        if (get().isExportingPng === exporting) return;
        set({ isExportingPng: exporting });
      },

      setExportError: (error) => {
        if (get().exportError === error) return;
        set({ exportError: error });
      },

      setNotice: (notice) => {
        if (get().notice === notice) return;
        set({ notice });
      },

      commitGeometrySnapshot: (key, boxById, obstacles) => {
        if (get().geometryKey === key) return false;
        set({
          geometryKey: key,
          stableBoxById: boxById,
          stableObstacles: obstacles,
        });
        return true;
      },

      commitFullRoutes: (routes) => {
        if (get().fullRoutedById === routes) return;
        set({ fullRoutedById: routes });
      },

      beginLayoutSave: () => {
        const nextSeq = get().latestSaveSeq + 1;
        set((s) => ({
          latestSaveSeq: nextSeq,
          inFlightSaveCount: s.inFlightSaveCount + 1,
          lastSaveError: null,
        }));
        return nextSeq;
      },

      completeLayoutSave: (seq) => {
        set((s) => ({
          inFlightSaveCount: Math.max(0, s.inFlightSaveCount - 1),
          committedSaveSeq: Math.max(s.committedSaveSeq, seq),
          lastSaveError: seq >= s.latestSaveSeq ? null : s.lastSaveError,
        }));
      },

      failLayoutSave: (seq, message) => {
        set((s) => ({
          inFlightSaveCount: Math.max(0, s.inFlightSaveCount - 1),
          lastSaveError: seq >= s.latestSaveSeq ? message : s.lastSaveError,
        }));
      },

      dismissSaveError: () => {
        if (get().lastSaveError === null) return;
        set({ lastSaveError: null });
      },
    };

    return {
      ...buildInitialState(),
      actions,
    };
  });
}
