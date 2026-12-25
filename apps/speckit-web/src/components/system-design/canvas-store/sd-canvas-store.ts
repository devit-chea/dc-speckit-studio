import type { ArchitectureRelationshipRecord, RuntimeFlowRecord } from "@speckit-studio/client/browser";
import { createStore, type StoreApi } from "zustand/vanilla";
import {
  computeFocusNeighborhood,
  resolveFlowHighlight,
  resolveSpotlightState,
  resolveZoomBand,
  type SdDirectionFilter,
  type SdFlowHighlightState,
  type SdSpotlightState,
  type SdZoomBand,
} from "../sd-canvas-state";
import type { NodeBox, RoutedEdgePath } from "../sd-edge-routing";
import type { SdMermaidDirection, SdMermaidGroupBy, SdMermaidSyntax } from "../sd-mermaid";
import type { SdConnectorLabelMode } from "../sd-visual-tokens";
import {
  EMPTY_SCENARIO_HIGHLIGHT,
  resolveScenarioHighlight,
  type SdPlaybackSpeed,
  type SdScenarioHighlightState,
} from "../sd-scenario-presentation";

export type SdCanvasRenderer = "interactive" | "mermaid";
export type SdCanvasToolMode = "pan" | "select";

export interface CachedFullEdgeRoute {
  handles: { sourceHandle: string; targetHandle: string };
  routed: RoutedEdgePath;
}

export interface SdWorkspaceSyncPayload {
  projectId: string;
  viewId: string | null;
  viewZoom: number;
  isReadonly: boolean;
  selectedElementId: string | null;
  visibleElementIds: ReadonlySet<string>;
  visibleRelationships: readonly ArchitectureRelationshipRecord[];
  activeFlow: RuntimeFlowRecord | null;
  /** Full list of runtime flows in the project so any scenario can be presented on any view. */
  runtimeFlows?: readonly RuntimeFlowRecord[];
}

export interface SdCanvasStoreState {
  // 1. Viewport & Camera Domain
  zoomBand: SdZoomBand;
  isViewportMoving: boolean;
  lastFittedTargetKey: string | null;

  // 2. Ephemeral Interaction Domain
  hoveredElementId: string | null;
  hoveredEdgeId: string | null;
  isDragging: boolean;
  draggedNodeIds: ReadonlySet<string>;
  isSpacePanning: boolean;

  // 3. Selection & Focus Domain
  selectedElementId: string | null;
  selectedEdgeId: string | null;
  focusHops: 0 | 1 | 2;
  isIsolated: boolean;
  directionFilter: SdDirectionFilter;
  activeFlowStepIndex: number | null;
  spotlight: SdSpotlightState;
  flowHighlight: SdFlowHighlightState;

  // 3b. Scenario Presentation & Live Playback Domain
  presentedFlowId: string | null;
  activeBeatIndex: number | null;
  isScenarioPlaying: boolean;
  playbackSpeed: SdPlaybackSpeed;
  isScenarioLooping: boolean;
  isAutoFollowCamera: boolean;
  isCameraFollowYielded: boolean;
  isScenarioCompleted: boolean;
  cameraRecenterVersion: number;
  scenarioHighlight: SdScenarioHighlightState;

  // 4. Display & Mode Preferences Domain
  renderer: SdCanvasRenderer;
  toolMode: SdCanvasToolMode;
  labelMode: SdConnectorLabelMode;
  mermaidLabelMode: SdConnectorLabelMode;
  isFlowAnimated: boolean;
  showMinimap: boolean;
  isFullscreen: boolean;
  mermaidSyntaxOverride: SdMermaidSyntax | null;
  mermaidDirection: SdMermaidDirection;
  mermaidGroupByOverride: SdMermaidGroupBy | null;
  isMermaidSourceVisible: boolean;
  mermaidFitVersion: number;
  mermaidSvg: string | null;
  isMermaidCopied: boolean;
  isExportingPng: boolean;

  // 5. Derived Layout & Routing Cache Domain
  geometryKey: string;
  stableBoxById: ReadonlyMap<string, NodeBox>;
  stableObstacles: readonly NodeBox[];
  fullRoutedById: ReadonlyMap<string, CachedFullEdgeRoute>;

  // 6. Persistence Coordination Domain
  latestSaveSeq: number;
  committedSaveSeq: number;
  inFlightSaveCount: number;
  lastSaveError: string | null;

  // Synced external context snapshot
  projectId: string | null;
  viewId: string | null;
  isReadonly: boolean;
}

export interface SdCanvasStoreActions {
  // Workspace lifecycle sync
  syncWorkspaceContext: (payload: SdWorkspaceSyncPayload) => void;
  resetForProjectSwitch: (projectId: string, viewId: string | null, viewZoom: number) => void;

  // Viewport & camera
  setViewportMoving: (moving: boolean) => void;
  commitZoom: (zoom: number) => void;
  markViewFitted: (fitTargetKey: string) => void;

  // Ephemeral interaction (strictly separate element & edge hover slots)
  setHoveredElementId: (elementId: string | null) => void;
  clearHoveredElementIdIfMatches: (elementId: string) => void;
  setHoveredEdgeId: (edgeId: string | null) => void;
  clearHoveredEdgeIdIfMatches: (edgeId: string) => void;
  setSpacePanning: (active: boolean) => void;

  // Drag lifecycle
  startDrag: (initialNodeIds?: Iterable<string>) => void;
  recordDraggedNodes: (movedNodeIds: Iterable<string>) => void;
  finishDrag: () => ReadonlySet<string>;
  cancelDrag: () => void;

  // Selection & focus
  selectEdge: (edgeId: string | null) => void;
  toggleSelectedEdge: (edgeId: string) => void;
  setFocusHops: (hops: 0 | 1 | 2) => void;
  cycleFocusHops: () => void;
  toggleIsolated: () => void;
  setDirectionFilter: (filter: SdDirectionFilter) => void;
  stepActiveFlow: (delta: -1 | 1) => void;
  setActiveFlowStepIndex: (index: number | null) => void;

  // Scenario presentation & live playback
  presentScenario: (flowId: string, opts?: { autoPlay?: boolean; startAtBeat?: number | null }) => void;
  exitScenarioPresentation: () => void;
  playScenario: () => void;
  pauseScenario: () => void;
  toggleScenarioPlayback: () => void;
  restartScenario: (opts?: { autoPlay?: boolean }) => void;
  stepScenarioBeat: (delta: -1 | 1) => void;
  jumpToScenarioBeat: (beatIndex: number | null) => void;
  advanceScenarioTick: () => void;
  setPlaybackSpeed: (speed: SdPlaybackSpeed) => void;
  toggleScenarioLooping: () => void;
  toggleAutoFollowCamera: () => void;
  yieldAutoFollowCamera: () => void;
  recenterScenarioCamera: () => void;

  // Display & mode preferences
  setRenderer: (renderer: SdCanvasRenderer) => void;
  setToolMode: (mode: SdCanvasToolMode) => void;
  setLabelMode: (mode: SdConnectorLabelMode) => void;
  setMermaidLabelMode: (mode: SdConnectorLabelMode) => void;
  toggleFlowAnimated: () => void;
  toggleMinimap: () => void;
  setFullscreen: (open: boolean) => void;
  toggleFullscreen: () => void;
  setMermaidSyntaxOverride: (syntax: SdMermaidSyntax | null) => void;
  setMermaidDirection: (direction: SdMermaidDirection) => void;
  setMermaidGroupByOverride: (groupBy: SdMermaidGroupBy | null) => void;
  toggleMermaidSourceVisible: () => void;
  requestMermaidFit: () => void;
  setMermaidSvg: (svg: string | null) => void;
  setMermaidCopied: (copied: boolean) => void;
  setExportingPng: (exporting: boolean) => void;

  // Routing cache updates
  commitGeometrySnapshot: (key: string, boxById: Map<string, NodeBox>, obstacles: NodeBox[]) => boolean;
  commitFullRoutes: (routes: Map<string, CachedFullEdgeRoute>) => void;

  // Monotonic layout persistence coordination
  beginLayoutSave: () => number;
  completeLayoutSave: (seq: number) => void;
  failLayoutSave: (seq: number, message: string) => void;
  dismissSaveError: () => void;
}

export type SdCanvasStore = SdCanvasStoreState & { actions: SdCanvasStoreActions };
export type SdCanvasStoreApi = StoreApi<SdCanvasStore>;

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>();
const EMPTY_BOX_MAP: ReadonlyMap<string, NodeBox> = new Map<string, NodeBox>();
const EMPTY_OBSTACLES: readonly NodeBox[] = [];
const EMPTY_ROUTES_MAP: ReadonlyMap<string, CachedFullEdgeRoute> = new Map<string, CachedFullEdgeRoute>();

const EMPTY_SPOTLIGHT: SdSpotlightState = {
  isActive: false,
  isSingleEdge: false,
  focusedEdgeId: null,
  anchorElementId: null,
  elementIds: new Set<string>(),
  relationshipIds: new Set<string>(),
};

const EMPTY_FLOW_HIGHLIGHT: SdFlowHighlightState = {
  activeStep: null,
  highlightedElementIds: new Set<string>(),
  stepBadgesByPair: new Map<string, string[]>(),
};

function isSameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const item of a) {
    if (!b.has(item)) return false;
  }
  return true;
}

function isSameSpotlight(a: SdSpotlightState, b: SdSpotlightState): boolean {
  if (a === b) return true;
  return (
    a.isActive === b.isActive &&
    a.isSingleEdge === b.isSingleEdge &&
    a.focusedEdgeId === b.focusedEdgeId &&
    a.anchorElementId === b.anchorElementId &&
    isSameSet(a.elementIds, b.elementIds) &&
    isSameSet(a.relationshipIds, b.relationshipIds)
  );
}

export function createSdCanvasStore(options?: {
  initialRenderer?: SdCanvasRenderer;
  initialZoom?: number;
}): SdCanvasStoreApi {
  // Non-reactive external graph inputs kept inside store closure so actions can
  // synchronously compute spotlight, flowHighlight & scenarioHighlight without storing large arrays in React state.
  let syncedVisibleElementIds: ReadonlySet<string> = EMPTY_STRING_SET;
  let syncedRelationships: readonly ArchitectureRelationshipRecord[] = [];
  let syncedActiveFlow: RuntimeFlowRecord | null = null;
  let syncedRuntimeFlows: readonly RuntimeFlowRecord[] = [];

  function findSyncedFlow(flowId: string | null): RuntimeFlowRecord | null {
    if (!flowId) return null;
    const inList = syncedRuntimeFlows.find((f) => f.id === flowId);
    if (inList) return inList;
    if (syncedActiveFlow?.id === flowId) return syncedActiveFlow;
    return null;
  }

  function computeFlowViews(
    flow: RuntimeFlowRecord | null,
    beatIndex: number | null,
    prevScenario?: SdScenarioHighlightState,
  ): {
    scenarioHighlight: SdScenarioHighlightState;
    flowHighlight: SdFlowHighlightState;
    resolvedBeatIndex: number | null;
  } {
    if (!flow) {
      return {
        scenarioHighlight: EMPTY_SCENARIO_HIGHLIGHT,
        flowHighlight: EMPTY_FLOW_HIGHLIGHT,
        resolvedBeatIndex: null,
      };
    }
    const scenarioHighlight = resolveScenarioHighlight(
      flow,
      beatIndex,
      syncedRelationships,
      syncedVisibleElementIds,
      prevScenario,
    );
    const resolvedBeatIndex = scenarioHighlight.activeBeatIndex;
    const flowHighlight = resolveFlowHighlight(flow, resolvedBeatIndex);
    return { scenarioHighlight, flowHighlight, resolvedBeatIndex };
  }

  function deriveSpotlight(
    prevSpotlight: SdSpotlightState,
    params: {
      hoveredElementId: string | null;
      selectedElementId: string | null;
      hoveredEdgeId: string | null;
      selectedEdgeId: string | null;
      focusHops: 0 | 1 | 2;
      isIsolated: boolean;
      directionFilter: SdDirectionFilter;
    },
  ): SdSpotlightState {
    const effectiveRelationships =
      params.isIsolated && params.selectedElementId
        ? (() => {
            const hops: 1 | 2 = params.focusHops === 2 ? 2 : 1;
            const iso = computeFocusNeighborhood(
              params.selectedElementId,
              syncedRelationships,
              hops,
              params.directionFilter,
            );
            return syncedRelationships.filter((r) => iso.relationshipIds.has(r.id));
          })()
        : syncedRelationships;

    const focusSet =
      params.focusHops !== 0 && params.selectedElementId
        ? computeFocusNeighborhood(
            params.selectedElementId,
            effectiveRelationships,
            params.focusHops,
            params.directionFilter,
          )
        : null;

    const computed = resolveSpotlightState({
      hoveredElementId: params.hoveredElementId,
      selectedElementId: params.selectedElementId,
      hoveredEdgeId: params.hoveredEdgeId,
      selectedEdgeId: params.selectedEdgeId,
      relationships: effectiveRelationships,
      focusSet,
      directionFilter: params.directionFilter,
    });

    if (!computed.isActive) {
      return EMPTY_SPOTLIGHT;
    }
    return isSameSpotlight(prevSpotlight, computed) ? prevSpotlight : computed;
  }

  return createStore<SdCanvasStore>((set, get) => {
    const actions: SdCanvasStoreActions = {
      resetForProjectSwitch: (projectId, viewId, viewZoom) => {
        syncedVisibleElementIds = EMPTY_STRING_SET;
        syncedRelationships = [];
        syncedActiveFlow = null;
        syncedRuntimeFlows = [];
        set({
          projectId,
          viewId,
          zoomBand: resolveZoomBand(viewZoom),
          isViewportMoving: false,
          lastFittedTargetKey: null,
          hoveredElementId: null,
          hoveredEdgeId: null,
          isDragging: false,
          draggedNodeIds: EMPTY_STRING_SET,
          isSpacePanning: false,
          selectedElementId: null,
          selectedEdgeId: null,
          focusHops: 0,
          isIsolated: false,
          directionFilter: "all",
          activeFlowStepIndex: null,
          spotlight: EMPTY_SPOTLIGHT,
          flowHighlight: EMPTY_FLOW_HIGHLIGHT,
          presentedFlowId: null,
          activeBeatIndex: null,
          isScenarioPlaying: false,
          isCameraFollowYielded: false,
          isScenarioCompleted: false,
          scenarioHighlight: EMPTY_SCENARIO_HIGHLIGHT,
          mermaidSyntaxOverride: null,
          mermaidGroupByOverride: null,
          isMermaidSourceVisible: false,
          mermaidSvg: null,
          isMermaidCopied: false,
          isExportingPng: false,
          geometryKey: "",
          stableBoxById: EMPTY_BOX_MAP,
          stableObstacles: EMPTY_OBSTACLES,
          fullRoutedById: EMPTY_ROUTES_MAP,
          latestSaveSeq: 0,
          committedSaveSeq: 0,
          inFlightSaveCount: 0,
          lastSaveError: null,
        });
      },

      syncWorkspaceContext: (payload) => {
        const cur = get();
        const prevVisibleElementIds = syncedVisibleElementIds;
        const prevRelationships = syncedRelationships;
        const prevActiveFlow = syncedActiveFlow;
        const prevPresentedFlow = findSyncedFlow(cur.presentedFlowId);

        syncedVisibleElementIds = payload.visibleElementIds;
        syncedRelationships = payload.visibleRelationships;
        syncedActiveFlow = payload.activeFlow;
        syncedRuntimeFlows = payload.runtimeFlows ?? (payload.activeFlow ? [payload.activeFlow] : []);

        const switchedProject = cur.projectId !== null && cur.projectId !== payload.projectId;
        const initializedProject = cur.projectId === null;
        const switchedView = !switchedProject && !initializedProject && cur.viewId !== payload.viewId;

        if (switchedProject) {
          const initialFlow = payload.activeFlow;
          const { scenarioHighlight, flowHighlight } = computeFlowViews(initialFlow, null);
          const nextSpotlight = deriveSpotlight(EMPTY_SPOTLIGHT, {
            hoveredElementId: null,
            selectedElementId: payload.selectedElementId,
            hoveredEdgeId: null,
            selectedEdgeId: null,
            focusHops: 0,
            isIsolated: false,
            directionFilter: "all",
          });
          set({
            projectId: payload.projectId,
            viewId: payload.viewId,
            isReadonly: payload.isReadonly,
            zoomBand: resolveZoomBand(payload.viewZoom),
            isViewportMoving: false,
            lastFittedTargetKey: null,
            hoveredElementId: null,
            hoveredEdgeId: null,
            isDragging: false,
            draggedNodeIds: EMPTY_STRING_SET,
            isSpacePanning: false,
            selectedElementId: payload.selectedElementId,
            selectedEdgeId: null,
            focusHops: 0,
            isIsolated: false,
            directionFilter: "all",
            activeFlowStepIndex: null,
            spotlight: nextSpotlight,
            flowHighlight,
            presentedFlowId: initialFlow?.id ?? null,
            activeBeatIndex: null,
            isScenarioPlaying: false,
            isCameraFollowYielded: false,
            isScenarioCompleted: false,
            scenarioHighlight,
            mermaidSyntaxOverride: null,
            mermaidGroupByOverride: null,
            isMermaidSourceVisible: false,
            mermaidSvg: null,
            isMermaidCopied: false,
            isExportingPng: false,
            geometryKey: "",
            stableBoxById: EMPTY_BOX_MAP,
            stableObstacles: EMPTY_OBSTACLES,
            fullRoutedById: EMPTY_ROUTES_MAP,
            latestSaveSeq: 0,
            committedSaveSeq: 0,
            inFlightSaveCount: 0,
            lastSaveError: null,
          });
          return;
        }

        if (switchedView) {
          const nextSelectedElementId = payload.selectedElementId;
          const nextIsIsolated = nextSelectedElementId ? cur.isIsolated : false;
          const nextDirectionFilter = nextSelectedElementId ? cur.directionFilter : "all";
          const nextFlow = payload.activeFlow;
          const { scenarioHighlight, flowHighlight } = computeFlowViews(nextFlow, null);
          const nextSpotlight = deriveSpotlight(cur.spotlight, {
            hoveredElementId: null,
            selectedElementId: nextSelectedElementId,
            hoveredEdgeId: null,
            selectedEdgeId: null,
            focusHops: cur.focusHops,
            isIsolated: nextIsIsolated,
            directionFilter: nextDirectionFilter,
          });
          set({
            projectId: payload.projectId,
            viewId: payload.viewId,
            isReadonly: payload.isReadonly,
            zoomBand: resolveZoomBand(payload.viewZoom),
            hoveredElementId: null,
            hoveredEdgeId: null,
            selectedElementId: nextSelectedElementId,
            selectedEdgeId: null,
            isDragging: false,
            draggedNodeIds: EMPTY_STRING_SET,
            isIsolated: nextIsIsolated,
            directionFilter: nextDirectionFilter,
            activeFlowStepIndex: null,
            spotlight: nextSpotlight,
            flowHighlight,
            presentedFlowId: nextFlow?.id ?? null,
            activeBeatIndex: null,
            isScenarioPlaying: false,
            isCameraFollowYielded: false,
            isScenarioCompleted: false,
            scenarioHighlight,
            lastSaveError: null,
          });
          return;
        }

        // Same project & view (or initial mount): reconcile incremental updates and prune deleted IDs.
        const relIds = new Set<string>();
        for (const r of payload.visibleRelationships) relIds.add(r.id);

        const nextSelectedElementId = payload.selectedElementId;
        const selectionChanged = nextSelectedElementId !== cur.selectedElementId;
        const nextIsIsolated = nextSelectedElementId ? cur.isIsolated : false;
        const nextDirectionFilter = nextSelectedElementId ? cur.directionFilter : "all";

        let nextSelectedEdgeId = cur.selectedEdgeId;
        if (nextSelectedElementId && selectionChanged) {
          nextSelectedEdgeId = null;
        } else if (nextSelectedEdgeId && !relIds.has(nextSelectedEdgeId)) {
          nextSelectedEdgeId = null;
        }

        const nextHoveredElementId =
          cur.hoveredElementId && payload.visibleElementIds.has(cur.hoveredElementId)
            ? cur.hoveredElementId
            : null;
        const nextHoveredEdgeId =
          cur.hoveredEdgeId && relIds.has(cur.hoveredEdgeId) ? cur.hoveredEdgeId : null;

        // Resolve presented scenario (explicitly chosen on any view, or auto-seeded on a flow-type view)
        let nextPresentedFlowId = cur.presentedFlowId;
        if (initializedProject && !nextPresentedFlowId && payload.activeFlow) {
          nextPresentedFlowId = payload.activeFlow.id;
        } else if (!nextPresentedFlowId && prevActiveFlow === null && payload.activeFlow) {
          nextPresentedFlowId = payload.activeFlow.id;
        }
        const resolvedPresentedFlow = findSyncedFlow(nextPresentedFlowId);
        if (!resolvedPresentedFlow) {
          nextPresentedFlowId = null;
        }

        const flowInputsChanged =
          initializedProject ||
          prevPresentedFlow !== resolvedPresentedFlow ||
          prevActiveFlow !== payload.activeFlow ||
          prevRelationships !== payload.visibleRelationships ||
          prevVisibleElementIds !== payload.visibleElementIds ||
          nextPresentedFlowId !== cur.presentedFlowId;

        let nextBeatIndex = cur.activeBeatIndex;
        let nextIsPlaying = cur.isScenarioPlaying;
        let nextIsCompleted = cur.isScenarioCompleted;
        let nextScenarioHighlight = cur.scenarioHighlight;
        let nextFlowHighlight = cur.flowHighlight;

        if (flowInputsChanged) {
          if (!resolvedPresentedFlow) {
            nextBeatIndex = null;
            nextIsPlaying = false;
            nextIsCompleted = false;
            nextScenarioHighlight = EMPTY_SCENARIO_HIGHLIGHT;
            nextFlowHighlight = EMPTY_FLOW_HIGHLIGHT;
          } else {
            const views = computeFlowViews(resolvedPresentedFlow, cur.activeBeatIndex, cur.scenarioHighlight);
            nextScenarioHighlight = views.scenarioHighlight;
            nextFlowHighlight = views.flowHighlight;
            nextBeatIndex = views.resolvedBeatIndex;
            if (views.scenarioHighlight.beats.length === 0) {
              nextIsPlaying = false;
              nextIsCompleted = false;
            } else if (nextBeatIndex !== cur.activeBeatIndex) {
              nextIsCompleted = false;
            }
          }
        }

        const nextActiveFlowStepIndex = nextBeatIndex;

        const nextSpotlight =
          initializedProject ||
          prevRelationships !== payload.visibleRelationships ||
          nextHoveredElementId !== cur.hoveredElementId ||
          nextHoveredEdgeId !== cur.hoveredEdgeId ||
          nextSelectedElementId !== cur.selectedElementId ||
          nextSelectedEdgeId !== cur.selectedEdgeId ||
          nextIsIsolated !== cur.isIsolated ||
          nextDirectionFilter !== cur.directionFilter
            ? deriveSpotlight(cur.spotlight, {
                hoveredElementId: nextHoveredElementId,
                selectedElementId: nextSelectedElementId,
                hoveredEdgeId: nextHoveredEdgeId,
                selectedEdgeId: nextSelectedEdgeId,
                focusHops: cur.focusHops,
                isIsolated: nextIsIsolated,
                directionFilter: nextDirectionFilter,
              })
            : cur.spotlight;

        const nextZoomBand = initializedProject ? resolveZoomBand(payload.viewZoom) : cur.zoomBand;

        if (
          cur.projectId === payload.projectId &&
          cur.viewId === payload.viewId &&
          cur.isReadonly === payload.isReadonly &&
          cur.zoomBand === nextZoomBand &&
          cur.hoveredElementId === nextHoveredElementId &&
          cur.hoveredEdgeId === nextHoveredEdgeId &&
          cur.selectedElementId === nextSelectedElementId &&
          cur.selectedEdgeId === nextSelectedEdgeId &&
          cur.isIsolated === nextIsIsolated &&
          cur.directionFilter === nextDirectionFilter &&
          cur.activeFlowStepIndex === nextActiveFlowStepIndex &&
          cur.presentedFlowId === nextPresentedFlowId &&
          cur.activeBeatIndex === nextBeatIndex &&
          cur.isScenarioPlaying === nextIsPlaying &&
          cur.isScenarioCompleted === nextIsCompleted &&
          cur.spotlight === nextSpotlight &&
          cur.flowHighlight === nextFlowHighlight &&
          cur.scenarioHighlight === nextScenarioHighlight
        ) {
          return;
        }

        set({
          projectId: payload.projectId,
          viewId: payload.viewId,
          isReadonly: payload.isReadonly,
          zoomBand: nextZoomBand,
          hoveredElementId: nextHoveredElementId,
          hoveredEdgeId: nextHoveredEdgeId,
          selectedElementId: nextSelectedElementId,
          selectedEdgeId: nextSelectedEdgeId,
          isIsolated: nextIsIsolated,
          directionFilter: nextDirectionFilter,
          activeFlowStepIndex: nextActiveFlowStepIndex,
          presentedFlowId: nextPresentedFlowId,
          activeBeatIndex: nextBeatIndex,
          isScenarioPlaying: nextIsPlaying,
          isScenarioCompleted: nextIsCompleted,
          spotlight: nextSpotlight,
          flowHighlight: nextFlowHighlight,
          scenarioHighlight: nextScenarioHighlight,
        });
      },

      setViewportMoving: (moving) => {
        const cur = get();
        if (cur.isViewportMoving === moving) return;
        if (moving && (cur.hoveredElementId !== null || cur.hoveredEdgeId !== null)) {
          const spotlight = deriveSpotlight(cur.spotlight, {
            hoveredElementId: null,
            selectedElementId: cur.selectedElementId,
            hoveredEdgeId: null,
            selectedEdgeId: cur.selectedEdgeId,
            focusHops: cur.focusHops,
            isIsolated: cur.isIsolated,
            directionFilter: cur.directionFilter,
          });
          set({
            isViewportMoving: true,
            hoveredElementId: null,
            hoveredEdgeId: null,
            spotlight,
          });
          return;
        }
        set({ isViewportMoving: moving });
      },

      commitZoom: (zoom) => {
        const nextBand = resolveZoomBand(zoom);
        if (get().zoomBand === nextBand) return;
        set({ zoomBand: nextBand });
      },

      markViewFitted: (fitTargetKey) => {
        if (get().lastFittedTargetKey === fitTargetKey) return;
        set({ lastFittedTargetKey: fitTargetKey });
      },

      setHoveredElementId: (elementId) => {
        const cur = get();
        if (elementId !== null && (cur.isDragging || cur.isViewportMoving)) return;
        if (cur.hoveredElementId === elementId) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: elementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: cur.isIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ hoveredElementId: elementId, spotlight });
      },

      clearHoveredElementIdIfMatches: (elementId) => {
        const cur = get();
        if (cur.isDragging || cur.hoveredElementId !== elementId) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: null,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: cur.isIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ hoveredElementId: null, spotlight });
      },

      setHoveredEdgeId: (edgeId) => {
        const cur = get();
        if (edgeId !== null && (cur.isDragging || cur.isViewportMoving)) return;
        if (cur.hoveredEdgeId === edgeId) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: edgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: cur.isIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ hoveredEdgeId: edgeId, spotlight });
      },

      clearHoveredEdgeIdIfMatches: (edgeId) => {
        const cur = get();
        if (cur.isDragging || cur.hoveredEdgeId !== edgeId) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: null,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: cur.isIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ hoveredEdgeId: null, spotlight });
      },

      setSpacePanning: (active) => {
        if (get().isSpacePanning === active) return;
        set({ isSpacePanning: active });
      },

      startDrag: (initialNodeIds) => {
        const cur = get();
        if (cur.isReadonly) return;
        const nextDragged = initialNodeIds ? new Set(initialNodeIds) : new Set<string>();
        const spotlight =
          cur.hoveredElementId !== null || cur.hoveredEdgeId !== null
            ? deriveSpotlight(cur.spotlight, {
                hoveredElementId: null,
                selectedElementId: cur.selectedElementId,
                hoveredEdgeId: null,
                selectedEdgeId: cur.selectedEdgeId,
                focusHops: cur.focusHops,
                isIsolated: cur.isIsolated,
                directionFilter: cur.directionFilter,
              })
            : cur.spotlight;
        set({
          isDragging: true,
          draggedNodeIds: nextDragged,
          hoveredElementId: null,
          hoveredEdgeId: null,
          spotlight,
        });
      },

      recordDraggedNodes: (movedNodeIds) => {
        const cur = get();
        if (!cur.isDragging) return;
        let changed = false;
        for (const id of movedNodeIds) {
          if (!cur.draggedNodeIds.has(id)) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
        const next = new Set(cur.draggedNodeIds);
        for (const id of movedNodeIds) next.add(id);
        set({ draggedNodeIds: next });
      },

      finishDrag: () => {
        const cur = get();
        const moved = cur.draggedNodeIds;
        if (!cur.isDragging && moved.size === 0) return EMPTY_STRING_SET;
        set({ isDragging: false, draggedNodeIds: EMPTY_STRING_SET });
        return moved;
      },

      cancelDrag: () => {
        const cur = get();
        if (!cur.isDragging && cur.draggedNodeIds.size === 0) return;
        set({ isDragging: false, draggedNodeIds: EMPTY_STRING_SET });
      },

      selectEdge: (edgeId) => {
        const cur = get();
        if (cur.selectedEdgeId === edgeId) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: edgeId ? null : cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: edgeId,
          focusHops: cur.focusHops,
          isIsolated: edgeId ? false : cur.isIsolated,
          directionFilter: edgeId ? "all" : cur.directionFilter,
        });
        set({ selectedEdgeId: edgeId, spotlight });
      },

      toggleSelectedEdge: (edgeId) => {
        const cur = get();
        const next = cur.selectedEdgeId === edgeId ? null : edgeId;
        actions.selectEdge(next);
      },

      setFocusHops: (nextHops) => {
        const cur = get();
        if (cur.focusHops === nextHops) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: nextHops,
          isIsolated: cur.isIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ focusHops: nextHops, spotlight });
      },

      cycleFocusHops: () => {
        const cur = get();
        actions.setFocusHops(((cur.focusHops + 1) % 3) as 0 | 1 | 2);
      },

      toggleIsolated: () => {
        const cur = get();
        if (!cur.selectedElementId && !cur.isIsolated) return;
        const nextIsolated = !cur.isIsolated;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: nextIsolated,
          directionFilter: cur.directionFilter,
        });
        set({ isIsolated: nextIsolated, spotlight });
      },

      setDirectionFilter: (filter) => {
        const cur = get();
        if (cur.directionFilter === filter) return;
        const spotlight = deriveSpotlight(cur.spotlight, {
          hoveredElementId: cur.hoveredElementId,
          selectedElementId: cur.selectedElementId,
          hoveredEdgeId: cur.hoveredEdgeId,
          selectedEdgeId: cur.selectedEdgeId,
          focusHops: cur.focusHops,
          isIsolated: cur.isIsolated,
          directionFilter: filter,
        });
        set({ directionFilter: filter, spotlight });
      },

      stepActiveFlow: (delta) => {
        actions.stepScenarioBeat(delta);
      },

      setActiveFlowStepIndex: (index) => {
        actions.jumpToScenarioBeat(index);
      },

      presentScenario: (flowId, opts) => {
        const flow = findSyncedFlow(flowId);
        if (!flow) return;
        const cur = get();
        const autoPlay = Boolean(opts?.autoPlay);
        const desiredBeat =
          opts?.startAtBeat !== undefined ? opts.startAtBeat : autoPlay ? 0 : null;
        const views = computeFlowViews(flow, desiredBeat, cur.scenarioHighlight);
        const hasBeats = views.scenarioHighlight.beats.length > 0;
        const shouldPlay = autoPlay && hasBeats && cur.renderer === "interactive";

        set({
          presentedFlowId: flow.id,
          activeBeatIndex: views.resolvedBeatIndex,
          activeFlowStepIndex: views.resolvedBeatIndex,
          isScenarioPlaying: shouldPlay,
          isScenarioCompleted: false,
          isCameraFollowYielded: false,
          selectedEdgeId: null,
          scenarioHighlight: views.scenarioHighlight,
          flowHighlight: views.flowHighlight,
        });
      },

      exitScenarioPresentation: () => {
        const cur = get();
        if (
          cur.presentedFlowId === null &&
          cur.activeBeatIndex === null &&
          !cur.isScenarioPlaying
        ) {
          return;
        }
        set({
          presentedFlowId: null,
          activeBeatIndex: null,
          activeFlowStepIndex: null,
          isScenarioPlaying: false,
          isScenarioCompleted: false,
          isCameraFollowYielded: false,
          scenarioHighlight: EMPTY_SCENARIO_HIGHLIGHT,
          flowHighlight: EMPTY_FLOW_HIGHLIGHT,
        });
      },

      playScenario: () => {
        const cur = get();
        const flow = findSyncedFlow(cur.presentedFlowId ?? syncedActiveFlow?.id ?? null);
        if (!flow) return;
        const startBeat =
          cur.activeBeatIndex === null || cur.isScenarioCompleted ? 0 : cur.activeBeatIndex;
        const views = computeFlowViews(flow, startBeat, cur.scenarioHighlight);
        if (views.scenarioHighlight.beats.length === 0) return;

        set({
          presentedFlowId: flow.id,
          activeBeatIndex: views.resolvedBeatIndex,
          activeFlowStepIndex: views.resolvedBeatIndex,
          isScenarioPlaying: cur.renderer === "interactive",
          isScenarioCompleted: false,
          isCameraFollowYielded: false,
          selectedEdgeId: null,
          scenarioHighlight: views.scenarioHighlight,
          flowHighlight: views.flowHighlight,
        });
      },

      pauseScenario: () => {
        if (!get().isScenarioPlaying) return;
        set({ isScenarioPlaying: false });
      },

      toggleScenarioPlayback: () => {
        const cur = get();
        if (cur.isScenarioPlaying) {
          actions.pauseScenario();
        } else {
          actions.playScenario();
        }
      },

      restartScenario: (opts) => {
        const cur = get();
        const flow = findSyncedFlow(cur.presentedFlowId ?? syncedActiveFlow?.id ?? null);
        if (!flow) return;
        const views = computeFlowViews(flow, 0, cur.scenarioHighlight);
        if (views.scenarioHighlight.beats.length === 0) return;
        const autoPlay = opts?.autoPlay ?? true;

        set({
          presentedFlowId: flow.id,
          activeBeatIndex: 0,
          activeFlowStepIndex: 0,
          isScenarioPlaying: autoPlay && cur.renderer === "interactive",
          isScenarioCompleted: false,
          isCameraFollowYielded: false,
          cameraRecenterVersion: cur.cameraRecenterVersion + 1,
          scenarioHighlight: views.scenarioHighlight,
          flowHighlight: views.flowHighlight,
        });
      },

      stepScenarioBeat: (delta) => {
        const cur = get();
        const flow = findSyncedFlow(cur.presentedFlowId ?? syncedActiveFlow?.id ?? null);
        if (!flow) return;
        const baseViews =
          cur.scenarioHighlight.flowId === flow.id
            ? { scenarioHighlight: cur.scenarioHighlight }
            : computeFlowViews(flow, cur.activeBeatIndex);
        const count = baseViews.scenarioHighlight.beats.length;
        if (count === 0) return;

        const prev = cur.activeBeatIndex;
        let next: number | null;
        if (delta < 0) {
          next = prev === null ? count - 1 : prev > 0 ? prev - 1 : null;
        } else {
          next = prev === null ? 0 : prev + 1 < count ? prev + 1 : null;
        }
        actions.jumpToScenarioBeat(next);
      },

      jumpToScenarioBeat: (beatIndex) => {
        const cur = get();
        const flow = findSyncedFlow(cur.presentedFlowId ?? syncedActiveFlow?.id ?? null);
        if (!flow) return;
        const views = computeFlowViews(flow, beatIndex, cur.scenarioHighlight);
        set({
          presentedFlowId: flow.id,
          activeBeatIndex: views.resolvedBeatIndex,
          activeFlowStepIndex: views.resolvedBeatIndex,
          isScenarioPlaying: false,
          isScenarioCompleted: false,
          scenarioHighlight: views.scenarioHighlight,
          flowHighlight: views.flowHighlight,
        });
      },

      advanceScenarioTick: () => {
        const cur = get();
        if (!cur.isScenarioPlaying) return;
        const flow = findSyncedFlow(cur.presentedFlowId);
        if (!flow) {
          set({ isScenarioPlaying: false });
          return;
        }
        const count = cur.scenarioHighlight.beats.length;
        if (count === 0) {
          set({ isScenarioPlaying: false, isScenarioCompleted: false });
          return;
        }
        const currentBeat = cur.activeBeatIndex ?? -1;
        if (currentBeat + 1 < count) {
          const nextBeat = currentBeat + 1;
          const views = computeFlowViews(flow, nextBeat, cur.scenarioHighlight);
          set({
            activeBeatIndex: views.resolvedBeatIndex,
            activeFlowStepIndex: views.resolvedBeatIndex,
            isScenarioCompleted: false,
            scenarioHighlight: views.scenarioHighlight,
            flowHighlight: views.flowHighlight,
          });
          return;
        }
        if (cur.isScenarioLooping) {
          const views = computeFlowViews(flow, 0, cur.scenarioHighlight);
          set({
            activeBeatIndex: views.resolvedBeatIndex,
            activeFlowStepIndex: views.resolvedBeatIndex,
            isScenarioCompleted: false,
            scenarioHighlight: views.scenarioHighlight,
            flowHighlight: views.flowHighlight,
          });
          return;
        }
        set({ isScenarioPlaying: false, isScenarioCompleted: true });
      },

      setPlaybackSpeed: (speed) => {
        if (get().playbackSpeed === speed) return;
        set({ playbackSpeed: speed });
      },

      toggleScenarioLooping: () => {
        set((s) => ({ isScenarioLooping: !s.isScenarioLooping }));
      },

      toggleAutoFollowCamera: () => {
        set((s) => {
          const next = !s.isAutoFollowCamera;
          return {
            isAutoFollowCamera: next,
            isCameraFollowYielded: false,
            cameraRecenterVersion: next ? s.cameraRecenterVersion + 1 : s.cameraRecenterVersion,
          };
        });
      },

      yieldAutoFollowCamera: () => {
        const cur = get();
        if (!cur.presentedFlowId || !cur.isAutoFollowCamera || cur.isCameraFollowYielded) return;
        set({ isCameraFollowYielded: true });
      },

      recenterScenarioCamera: () => {
        set((s) => ({
          isAutoFollowCamera: true,
          isCameraFollowYielded: false,
          cameraRecenterVersion: s.cameraRecenterVersion + 1,
        }));
      },

      setRenderer: (renderer) => {
        const cur = get();
        if (cur.renderer === renderer) return;
        set({
          renderer,
          isSpacePanning: renderer === "interactive" ? cur.isSpacePanning : false,
          isScenarioPlaying: renderer === "interactive" ? cur.isScenarioPlaying : false,
        });
      },

      setToolMode: (mode) => {
        if (get().toolMode === mode) return;
        set({ toolMode: mode });
      },

      setLabelMode: (mode) => {
        if (get().labelMode === mode) return;
        set({ labelMode: mode });
      },

      setMermaidLabelMode: (mode) => {
        if (get().mermaidLabelMode === mode) return;
        set({ mermaidLabelMode: mode });
      },

      toggleFlowAnimated: () => {
        set((s) => ({ isFlowAnimated: !s.isFlowAnimated }));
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

      setMermaidSyntaxOverride: (syntax) => {
        if (get().mermaidSyntaxOverride === syntax) return;
        set({ mermaidSyntaxOverride: syntax });
      },

      setMermaidDirection: (direction) => {
        if (get().mermaidDirection === direction) return;
        set({ mermaidDirection: direction });
      },

      setMermaidGroupByOverride: (groupBy) => {
        if (get().mermaidGroupByOverride === groupBy) return;
        set({ mermaidGroupByOverride: groupBy });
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

      commitGeometrySnapshot: (key, boxById, obstacles) => {
        if (get().geometryKey === key) return false;
        set({ geometryKey: key, stableBoxById: boxById, stableObstacles: obstacles });
        return true;
      },

      commitFullRoutes: (routes) => {
        set({ fullRoutedById: routes });
      },

      beginLayoutSave: () => {
        const nextSeq = get().latestSaveSeq + 1;
        set((s) => ({
          latestSaveSeq: nextSeq,
          inFlightSaveCount: s.inFlightSaveCount + 1,
        }));
        return nextSeq;
      },

      completeLayoutSave: (seq) => {
        set((s) => {
          const nextInFlight = Math.max(0, s.inFlightSaveCount - 1);
          const nextCommitted = Math.max(s.committedSaveSeq, seq);
          const clearError = seq >= s.committedSaveSeq;
          return {
            inFlightSaveCount: nextInFlight,
            committedSaveSeq: nextCommitted,
            lastSaveError: clearError ? null : s.lastSaveError,
          };
        });
      },

      failLayoutSave: (seq, message) => {
        set((s) => ({
          inFlightSaveCount: Math.max(0, s.inFlightSaveCount - 1),
          lastSaveError: seq === s.latestSaveSeq ? message : s.lastSaveError,
        }));
      },

      dismissSaveError: () => {
        if (get().lastSaveError === null) return;
        set({ lastSaveError: null });
      },
    };

    return {
      // 1. Viewport & Camera
      zoomBand: resolveZoomBand(options?.initialZoom ?? 0.9),
      isViewportMoving: false,
      lastFittedTargetKey: null,

      // 2. Ephemeral Interaction
      hoveredElementId: null,
      hoveredEdgeId: null,
      isDragging: false,
      draggedNodeIds: EMPTY_STRING_SET,
      isSpacePanning: false,

      // 3. Selection & Focus
      selectedElementId: null,
      selectedEdgeId: null,
      focusHops: 0,
      isIsolated: false,
      directionFilter: "all",
      activeFlowStepIndex: null,
      spotlight: EMPTY_SPOTLIGHT,
      flowHighlight: EMPTY_FLOW_HIGHLIGHT,

      // 3b. Scenario Presentation & Live Playback
      presentedFlowId: null,
      activeBeatIndex: null,
      isScenarioPlaying: false,
      playbackSpeed: "normal",
      isScenarioLooping: false,
      isAutoFollowCamera: true,
      isCameraFollowYielded: false,
      isScenarioCompleted: false,
      cameraRecenterVersion: 0,
      scenarioHighlight: EMPTY_SCENARIO_HIGHLIGHT,

      // 4. Display & Mode Preferences
      renderer: options?.initialRenderer ?? "interactive",
      toolMode: "pan",
      labelMode: "none",
      mermaidLabelMode: "compact",
      isFlowAnimated: false,
      showMinimap: false,
      isFullscreen: false,
      mermaidSyntaxOverride: null,
      mermaidDirection: "LR",
      mermaidGroupByOverride: null,
      isMermaidSourceVisible: false,
      mermaidFitVersion: 0,
      mermaidSvg: null,
      isMermaidCopied: false,
      isExportingPng: false,

      // 5. Derived Layout & Routing Cache
      geometryKey: "",
      stableBoxById: EMPTY_BOX_MAP,
      stableObstacles: EMPTY_OBSTACLES,
      fullRoutedById: EMPTY_ROUTES_MAP,

      // 6. Persistence Coordination
      latestSaveSeq: 0,
      committedSaveSeq: 0,
      inFlightSaveCount: 0,
      lastSaveError: null,

      // Synced external context
      projectId: null,
      viewId: null,
      isReadonly: false,

      actions,
    };
  });
}
