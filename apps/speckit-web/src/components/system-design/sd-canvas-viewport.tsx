import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
  SdDiagnostic,
  SystemDesignMutationOp,
  ViewDensity,
} from "@speckit-studio/client/browser";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
} from "react";
import { formatError } from "../../api";
import {
  resolveThemeTokens,
  worldRectToScreenRect,
  type AnchorSide,
  type CameraTransform,
  type DiagramCanvasHostHandle,
  type DiagramInteractionCallbacks,
  type Point2D,
  type ViewportSize,
} from "@speckit-studio/canvas-graph";
import { DiagramCanvasHost, DiagramMinimap, type DiagramMinimapHandle } from "@speckit-studio/canvas-graph/react";
import { useSdCanvasActions, useSdCanvasStore, useSdCanvasStoreApi } from "./canvas-store/sd-canvas-provider";
import type { CachedFullEdgeRoute } from "./canvas-store/sd-canvas-store";
import { SdCanvasControls } from "./sd-canvas-controls";
import { createSdCanvasPainter } from "./sd-canvas-painter";
import {
  buildSdDiagramScene,
  computeSdElementCardSize,
  estimateSdEdgeLabelWidth,
} from "./sd-canvas-scene";
import {
  pickSdSmartHandles,
  resolveEffectiveDensity,
  resolvePerspectiveBadge,
} from "./sd-canvas-state";
import { routeAllSdEdges, type NodeBox } from "./sd-edge-routing";
import {
  computeAutoLayout,
  computeAutoLayoutAsync,
  computeDeploymentNodePositions,
  ensureMinimumCardGaps,
  type SdLayoutMode,
} from "./sd-layout";
import { exportSdSceneToPng } from "./sd-png-export";

export const SD_FIT_VIEW_OPTIONS = { padding: 0.14, maxZoom: 1 } as const;

function handleIdToSide(handleId: string): AnchorSide {
  if (handleId.endsWith("left")) return "left";
  if (handleId.endsWith("right")) return "right";
  if (handleId.endsWith("top")) return "top";
  return "bottom";
}

export interface SdCanvasViewportHandle {
  fitView: () => void;
  focusElements: (
    elementIds: readonly string[],
    opts?: { instant?: boolean; bottomReservePx?: number },
  ) => void;
  runAutoLayout: (mode?: SdLayoutMode) => Promise<void>;
  removeSelectedFromView: () => Promise<void>;
  addNote: () => Promise<void>;
  exportPng: (filename: string) => Promise<boolean>;
}

export type SdViewNodeSaveInput = Omit<ArchitectureViewDocument["nodes"][number], "id"> & { id?: string };
export type SdViewFrameSaveInput = Omit<ArchitectureViewDocument["frames"][number], "id"> & { id?: string };
export type SdViewNoteSaveInput = Omit<ArchitectureViewDocument["notes"][number], "id"> & { id?: string };

export interface SdViewLayoutSavePayload {
  density?: ViewDensity;
  activePerspective?: string;
  isGridVisible?: boolean;
  isSnapToGrid?: boolean;
  viewport?: { x: number; y: number; zoom: number };
  nodes?: SdViewNodeSaveInput[];
  frames?: SdViewFrameSaveInput[];
  notes?: SdViewNoteSaveInput[];
}

export interface SdCanvasViewportProps {
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  diagnostics: readonly SdDiagnostic[];
  selectedElementId: string | null;
  isReadonly: boolean;
  allowLocalExploration?: boolean;
  baseVisibleElements: readonly ArchitectureElementRecord[];
  baseVisibleRelationships: readonly ArchitectureRelationshipRecord[];
  visibleElements: readonly ArchitectureElementRecord[];
  visibleRelationships: readonly ArchitectureRelationshipRecord[];
  elMap: ReadonlyMap<string, ArchitectureElementRecord>;
  viewportHandleRef: MutableRefObject<SdCanvasViewportHandle | null>;
  onSelectElement: (elementId: string | null) => void;
  onDrillDown: (elementId: string) => void;
  onSaveViewLayout: (viewId: string, payload: SdViewLayoutSavePayload) => Promise<unknown>;
  onApplyOperations: (ops: SystemDesignMutationOp[], opts?: { label?: string; confirmDestructive?: boolean }) => Promise<unknown>;
}

interface InlineNoteEditorState {
  readonly noteId: string;
  readonly draftText: string;
}

/**
 * Low-level Canvas 2D System Design viewport.
 * Subscribes imperatively to `SdCanvasStoreApi` for hover, spotlight, flow animation,
 * and scenario highlights so high-frequency visual updates trigger 0 React re-renders.
 */
export const SdCanvasViewport = memo(function SdCanvasViewport(props: SdCanvasViewportProps) {
  const {
    model,
    activeView,
    diagnostics,
    selectedElementId,
    isReadonly,
    allowLocalExploration = false,
    baseVisibleElements,
    baseVisibleRelationships,
    visibleElements,
    visibleRelationships,
    elMap,
    viewportHandleRef,
    onSelectElement,
    onDrillDown,
    onSaveViewLayout,
    onApplyOperations,
  } = props;

  const storeApi = useSdCanvasStoreApi();
  const actions = useSdCanvasActions();

  // Granular structural subscriptions ONLY — NEVER hover, spotlight, or animation ticks.
  const viewDensity = activeView?.density ?? "auto";
  const visibleElementCount = visibleElements.length;
  const density = useSdCanvasStore((s) => {
    const bandZoom = s.zoomBand === "low" ? 0.35 : s.zoomBand === "mid" ? 0.6 : 0.9;
    return resolveEffectiveDensity(viewDensity, bandZoom, visibleElementCount);
  });
  const isPanTool = useSdCanvasStore((s) => s.isSpacePanning || s.toolMode === "pan");
  const labelMode = useSdCanvasStore((s) => s.labelMode);
  const showMinimap = useSdCanvasStore((s) => s.showMinimap);
  const isIsolated = useSdCanvasStore((s) => s.isIsolated);
  const directionFilter = useSdCanvasStore((s) => s.directionFilter);

  const hostRef = useRef<DiagramCanvasHostHandle | null>(null);
  const minimapRef = useRef<DiagramMinimapHandle | null>(null);
  const zoomLabelRef = useRef<HTMLSpanElement | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [editingNote, setEditingNote] = useState<InlineNoteEditorState | null>(null);
  const [multiSelectedIds, setMultiSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [positionsById, setPositionsById] = useState<Map<string, Point2D>>(() => new Map());
  const positionsRef = useRef<Map<string, Point2D>>(positionsById);
  positionsRef.current = positionsById;

  const prevViewIdRef = useRef<string | null>(null);
  const [arrangeFitVersion, setArrangeFitVersion] = useState(0);
  const cachedFullRoutesRef = useRef<Map<string, CachedFullEdgeRoute>>(new Map());
  const lastNodeGeomRef = useRef<{ key: string; boxById: Map<string, NodeBox>; obstacles: NodeBox[] } | null>(null);

  const perspective = activeView?.activePerspective ?? "none";
  const canArrangeLayout = !isReadonly || allowLocalExploration;

  // Combine workspace-selected element + local multi-selection cleanly
  const selectedNodeIds = useMemo(() => {
    if (multiSelectedIds.size > 1) return multiSelectedIds;
    if (selectedElementId) return new Set<string>([selectedElementId]);
    return multiSelectedIds;
  }, [multiSelectedIds, selectedElementId]);

  const selectedNodeIdsRef = useRef(selectedNodeIds);
  selectedNodeIdsRef.current = selectedNodeIds;

  const isPanToolRef = useRef(isPanTool);
  isPanToolRef.current = isPanTool;
  const isReadonlyRef = useRef(isReadonly);
  isReadonlyRef.current = isReadonly;

  // Imperative Zustand subscription: repaints Canvas 2D on hover/spotlight/scenario/animation with 0 React re-renders
  useEffect(() => {
    const unsubscribe = storeApi.subscribe((state, prev) => {
      if (
        state.hoveredElementId !== prev.hoveredElementId ||
        state.hoveredEdgeId !== prev.hoveredEdgeId ||
        state.selectedEdgeId !== prev.selectedEdgeId ||
        state.spotlight !== prev.spotlight ||
        state.scenarioHighlight !== prev.scenarioHighlight ||
        state.isFlowAnimated !== prev.isFlowAnimated ||
        state.labelMode !== prev.labelMode ||
        state.isViewportMoving !== prev.isViewportMoving
      ) {
        hostRef.current?.markDirty();
      }
    });
    return unsubscribe;
  }, [storeApi]);

  // Announce selection changes for screen-reader accessibility (FR-016)
  useEffect(() => {
    if (!selectedElementId) return;
    const el = elMap.get(selectedElementId);
    if (!el) return;
    const connCount = visibleRelationships.filter(
      (r) => r.sourceElementId === selectedElementId || r.targetElementId === selectedElementId,
    ).length;
    setLiveAnnouncement(`Selected ${el.name} (${el.kind.replace(/_/g, " ")}), ${connCount} connections`);
  }, [selectedElementId, elMap, visibleRelationships]);

  const diagCountByElement = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of diagnostics) {
      if (d.entityType === "element") map.set(d.entityId, (map.get(d.entityId) ?? 0) + 1);
    }
    return map;
  }, [diagnostics]);

  const childParentSet = useMemo(() => {
    const set = new Set<string>();
    for (const e of model.elements) if (e.parentElementId) set.add(e.parentElementId);
    return set;
  }, [model.elements]);

  const tbNameById = useMemo(
    () => new Map(model.trustBoundaries.map((t) => [t.id, t.name])),
    [model.trustBoundaries],
  );

  const perspectiveBadgeByElement = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const el of visibleElements) {
      map.set(
        el.id,
        resolvePerspectiveBadge(el, perspective, el.trustBoundaryId ? tbNameById.get(el.trustBoundaryId) : undefined),
      );
    }
    return map;
  }, [visibleElements, perspective, tbNameById]);

  const savedPosByElement = useMemo(() => {
    const map = new Map<string, Point2D>();
    for (const n of activeView?.nodes ?? []) {
      if (n.elementId) map.set(n.elementId, { x: n.x, y: n.y });
    }
    return map;
  }, [activeView?.nodes]);

  const savedPosByDeployment = useMemo(() => {
    const map = new Map<string, Point2D>();
    for (const n of activeView?.nodes ?? []) {
      if (n.deploymentNodeId) map.set(n.deploymentNodeId, { x: n.x, y: n.y });
    }
    return map;
  }, [activeView?.nodes]);

  // Synchronize node positions from view layout / auto-layout without overriding in-flight local drags
  useEffect(() => {
    const viewId = activeView?.id ?? null;
    const switchedView = prevViewIdRef.current !== viewId;
    prevViewIdRef.current = viewId;
    if (switchedView) {
      setMultiSelectedIds(new Set());
      setEditingNote(null);
    }

    const storeSnap = storeApi.getState();
    const shouldPreservePositions = !switchedView && (storeSnap.isDragging || storeSnap.inFlightSaveCount > 0);

    const hasMissingPositions = visibleElements.some((e) => !savedPosByElement.has(e.id));
    const deterministicSizes = new Map<string, { width: number; height: number }>();
    for (const el of visibleElements) {
      deterministicSizes.set(el.id, computeSdElementCardSize(el, density, perspectiveBadgeByElement.get(el.id) ?? null));
    }

    const fallbackAutoPos = hasMissingPositions
      ? computeAutoLayout(visibleElements, visibleRelationships, "LR", {
          trustBoundaries: model.trustBoundaries,
          boundedContexts: model.boundedContexts,
          nodeSizes: deterministicSizes,
        })
      : new Map<string, Point2D>();

    const rawElementPositions = new Map<string, Point2D>();
    for (let i = 0; i < visibleElements.length; i++) {
      const el = visibleElements[i]!;
      const pos =
        savedPosByElement.get(el.id) ??
        fallbackAutoPos.get(el.id) ?? {
          x: (i % 4) * 384 + 64,
          y: Math.floor(i / 4) * 320 + 64,
        };
      rawElementPositions.set(el.id, pos);
    }
    const spacedElementPositions = hasMissingPositions
      ? (ensureMinimumCardGaps(
          visibleElements.map((el) => {
            const p = rawElementPositions.get(el.id)!;
            const sz = deterministicSizes.get(el.id)!;
            return { id: el.id, x: p.x, y: p.y, width: sz.width, height: sz.height };
          }),
        ) ?? rawElementPositions)
      : rawElementPositions;

    const deployFallback =
      activeView?.viewType === "deployment"
        ? computeDeploymentNodePositions(model.deploymentNodes, model.deploymentPlacements, spacedElementPositions)
        : new Map<string, Point2D>();

    setPositionsById((prev) => {
      const next = new Map<string, Point2D>();
      const pickPos = (id: string, desired: Point2D): Point2D => {
        if (shouldPreservePositions && prev.has(id)) return prev.get(id)!;
        const existing = prev.get(id);
        if (existing && Math.round(existing.x) === Math.round(desired.x) && Math.round(existing.y) === Math.round(desired.y)) {
          return existing;
        }
        return desired;
      };

      for (const frame of activeView?.frames ?? []) {
        next.set(frame.id, pickPos(frame.id, { x: frame.x, y: frame.y }));
      }
      for (const el of visibleElements) {
        next.set(el.id, pickPos(el.id, spacedElementPositions.get(el.id)!));
      }
      if (activeView?.viewType === "deployment") {
        for (let i = 0; i < model.deploymentNodes.length; i++) {
          const dn = model.deploymentNodes[i]!;
          const desired =
            savedPosByDeployment.get(dn.id) ??
            deployFallback.get(dn.id) ?? {
              x: (i % 3) * 340 + 64,
              y: Math.floor(i / 3) * 260 + 64,
            };
          next.set(dn.id, pickPos(dn.id, desired));
        }
      }
      for (const note of activeView?.notes ?? []) {
        next.set(note.id, pickPos(note.id, { x: note.x, y: note.y }));
      }

      if (prev.size === next.size) {
        let same = true;
        for (const [k, v] of next) {
          if (prev.get(k) !== v) {
            same = false;
            break;
          }
        }
        if (same) return prev;
      }
      return next;
    });
  }, [
    activeView,
    visibleElements,
    visibleRelationships,
    savedPosByElement,
    savedPosByDeployment,
    density,
    perspectiveBadgeByElement,
    model.trustBoundaries,
    model.boundedContexts,
    model.deploymentNodes,
    model.deploymentPlacements,
    storeApi,
  ]);

  // Stable obstacle geometry snapshot (deterministic card boxes)
  const stableNodeGeometry = useMemo(() => {
    const boxById = new Map<string, NodeBox>();
    const obstacles: NodeBox[] = [];
    let key = "";
    for (const el of visibleElements) {
      const pos = positionsById.get(el.id);
      if (!pos) continue;
      const size = computeSdElementCardSize(el, density, perspectiveBadgeByElement.get(el.id) ?? null);
      const bx = Math.round(pos.x);
      const by = Math.round(pos.y);
      const box: NodeBox = { id: el.id, x: bx, y: by, width: size.width, height: size.height };
      boxById.set(el.id, box);
      obstacles.push(box);
      key += `${el.id}:${bx},${by},${size.width}x${size.height}|`;
    }
    if (lastNodeGeomRef.current && lastNodeGeomRef.current.key === key) {
      return lastNodeGeomRef.current;
    }
    const next = { key, boxById, obstacles };
    lastNodeGeomRef.current = next;
    actions.commitGeometrySnapshot(key, boxById, obstacles);
    return next;
  }, [visibleElements, positionsById, density, perspectiveBadgeByElement, actions]);

  const stableBoxByIdRef = useRef(stableNodeGeometry.boxById);
  stableBoxByIdRef.current = stableNodeGeometry.boxById;

  // Full collision-free orthogonal routing (runs ONLY on geometry/relationship/labelMode change, NEVER on hover/zoom)
  const fullRoutedLayout = useMemo(() => {
    const { boxById, obstacles } = stableNodeGeometry;
    const handleByRelId = new Map<string, { sourceHandle: string; targetHandle: string }>();
    const batchInputs: Array<{
      id: string;
      sourceId: string;
      targetId: string;
      sourceSide: AnchorSide;
      targetSide: AnchorSide;
      labelWidth?: number;
      labelHeight?: number;
      hasLabel?: boolean;
    }> = [];

    for (const rel of visibleRelationships) {
      const sBox = boxById.get(rel.sourceElementId);
      const tBox = boxById.get(rel.targetElementId);
      if (!sBox || !tBox) continue;
      const handles = pickSdSmartHandles(sBox, tBox, obstacles);
      handleByRelId.set(rel.id, handles);
      const hasLabel = labelMode !== "none" && labelMode !== "hover" && Boolean(rel.label || rel.protocol);
      batchInputs.push({
        id: rel.id,
        sourceId: rel.sourceElementId,
        targetId: rel.targetElementId,
        sourceSide: handleIdToSide(handles.sourceHandle),
        targetSide: handleIdToSide(handles.targetHandle),
        labelWidth: estimateSdEdgeLabelWidth(rel, labelMode),
        labelHeight: 28,
        hasLabel,
      });
    }

    const routedPaths = routeAllSdEdges(batchInputs, obstacles);
    const cache = new Map<string, CachedFullEdgeRoute>();
    for (const rel of visibleRelationships) {
      const handles = handleByRelId.get(rel.id);
      const routed = routedPaths.get(rel.id);
      if (handles && routed) {
        cache.set(rel.id, { handles, routed });
      }
    }
    cachedFullRoutesRef.current = cache;
    actions.commitFullRoutes(cache);
    return routedPaths;
  }, [stableNodeGeometry, visibleRelationships, labelMode, actions]);

  // Compile pure domain-agnostic DiagramScene
  const scene = useMemo(
    () =>
      buildSdDiagramScene({
        model,
        activeView,
        visibleElements,
        visibleRelationships,
        elMap,
        positionsById,
        routedById: fullRoutedLayout,
        density,
        labelMode,
        diagCountByElement,
        childParentSet,
        perspectiveBadgeByElement,
        isReadonly,
      }),
    [
      model,
      activeView,
      visibleElements,
      visibleRelationships,
      elMap,
      positionsById,
      fullRoutedLayout,
      density,
      labelMode,
      diagCountByElement,
      childParentSet,
      perspectiveBadgeByElement,
      isReadonly,
    ],
  );

  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  // Stable Canvas 2D painter reading visual emphasis imperatively (0 React re-renders on hover/spotlight)
  const delegate = useMemo(
    () =>
      createSdCanvasPainter({
        getEmphasis: () => {
          const s = storeApi.getState();
          return {
            selectedNodeIds: selectedNodeIdsRef.current,
            selectedEdgeId: s.selectedEdgeId,
            hoveredElementId: s.hoveredElementId,
            hoveredEdgeId: s.hoveredEdgeId,
            spotlight: s.spotlight,
            scenarioHighlight: s.scenarioHighlight,
            labelMode: s.labelMode,
            isFlowAnimated: s.isFlowAnimated,
            isReadonly: isReadonlyRef.current,
            isPanTool: isPanToolRef.current,
          };
        },
        getNodeBoxById: () => stableBoxByIdRef.current,
      }),
    [storeApi],
  );

  // Continuous animation loop activates ONLY when flow animation or active spotlight/scenario edge exists
  const hasActiveAnimation = useCallback(() => {
    const s = storeApi.getState();
    if (s.isViewportMoving) return false;
    if (s.isFlowAnimated && sceneRef.current.edges.length > 0) return true;
    if (s.spotlight.isActive && s.spotlight.relationshipIds.size > 0) return true;
    if (s.scenarioHighlight.activeRelationshipIds.size > 0) return true;
    return false;
  }, [storeApi]);

  // Auto-fit once per view/isolation/arrange change
  const fitTargetKey = `${activeView?.id ?? "all"}:${isIsolated ? `iso:${selectedElementId ?? ""}:${directionFilter}` : "full"}:${arrangeFitVersion}`;
  useEffect(() => {
    if (scene.nodes.length === 0) return;
    if (storeApi.getState().lastFittedTargetKey === fitTargetKey) return;
    const timer = window.setTimeout(() => {
      hostRef.current?.fitView({ ...SD_FIT_VIEW_OPTIONS, durationMs: 0 });
      actions.markViewFitted(fitTargetKey);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [fitTargetKey, scene.nodes.length, storeApi, actions]);

  // Persist layout positions using monotonic latest-wins coordination
  const persistPositions = useCallback(
    async (posMap: ReadonlyMap<string, Point2D>, overrideNotes?: SdViewNoteSaveInput[]) => {
      if (!activeView || !canArrangeLayout) return;

      const nextNodes: SdViewNodeSaveInput[] = baseVisibleElements.map((el, idx) => {
        const pos =
          posMap.get(el.id) ??
          savedPosByElement.get(el.id) ?? { x: (idx % 4) * 384 + 64, y: Math.floor(idx / 4) * 320 + 64 };
        const existing = activeView.nodes.find((n) => n.elementId === el.id);
        return {
          ...(existing ? { id: existing.id } : {}),
          targetKind: "element" as const,
          elementId: el.id,
          deploymentNodeId: null,
          x: Math.round(pos.x),
          y: Math.round(pos.y),
          width: existing?.width ?? null,
          height: existing?.height ?? null,
          isCollapsed: existing?.isCollapsed ?? false,
        };
      });

      if (activeView.viewType === "deployment") {
        for (const dn of model.deploymentNodes) {
          const pos = posMap.get(dn.id);
          if (!pos) continue;
          const existing = activeView.nodes.find((n) => n.deploymentNodeId === dn.id);
          nextNodes.push({
            ...(existing ? { id: existing.id } : {}),
            targetKind: "deployment_node",
            elementId: null,
            deploymentNodeId: dn.id,
            x: Math.round(pos.x),
            y: Math.round(pos.y),
            width: existing?.width ?? null,
            height: existing?.height ?? null,
            isCollapsed: existing?.isCollapsed ?? false,
          });
        }
      }

      const nextNotes =
        overrideNotes ??
        activeView.notes.map((note) => {
          const pos = posMap.get(note.id);
          return pos ? { ...note, x: Math.round(pos.x), y: Math.round(pos.y) } : note;
        });

      const nextFrames = activeView.frames.map((frame) => {
        const pos = posMap.get(frame.id);
        return pos ? { ...frame, x: Math.round(pos.x), y: Math.round(pos.y) } : frame;
      });

      const saveSeq = actions.beginLayoutSave();
      try {
        await onSaveViewLayout(activeView.id, { nodes: nextNodes, notes: nextNotes, frames: nextFrames });
        actions.completeLayoutSave(saveSeq);
      } catch (err) {
        actions.failLayoutSave(saveSeq, formatError(err));
      }
    },
    [activeView, canArrangeLayout, baseVisibleElements, savedPosByElement, model.deploymentNodes, onSaveViewLayout, actions],
  );

  const handleConnect = useCallback(
    async (sourceId: string, targetId: string) => {
      if (isReadonly || !sourceId || !targetId || sourceId === targetId) return;
      const src = elMap.get(sourceId);
      const tgt = elMap.get(targetId);
      if (!src || !tgt) return;
      const key = `${src.key}_to_${tgt.key}_${Date.now().toString(36).slice(-4)}`;
      await onApplyOperations(
        [
          {
            op: "create_relationship",
            key,
            sourceKeyOrId: src.key,
            targetKeyOrId: tgt.key,
            label: "Calls",
            communicationMode: "sync",
            protocol: "HTTPS",
          },
        ],
        { label: `Connect ${src.name} -> ${tgt.name}` },
      );
    },
    [isReadonly, elMap, onApplyOperations],
  );

  const commitInlineNoteEdit = useCallback(
    async (noteId: string, nextText: string) => {
      setEditingNote(null);
      if (!activeView || isReadonly) return;
      const existing = activeView.notes.find((n) => n.id === noteId);
      if (!existing || existing.text === nextText) return;
      const updatedNotes = activeView.notes.map((n) => (n.id === noteId ? { ...n, text: nextText } : n));
      const saveSeq = actions.beginLayoutSave();
      try {
        await onSaveViewLayout(activeView.id, { notes: updatedNotes });
        actions.completeLayoutSave(saveSeq);
      } catch (err) {
        actions.failLayoutSave(saveSeq, formatError(err));
      }
    },
    [activeView, isReadonly, actions, onSaveViewLayout],
  );

  const runAutoLayout = useCallback(
    async (mode: SdLayoutMode = "LR") => {
      if (!canArrangeLayout) return;
      const nodeSizes = new Map<string, { width: number; height: number }>();
      for (const el of baseVisibleElements) {
        nodeSizes.set(el.id, computeSdElementCardSize(el, density, perspectiveBadgeByElement.get(el.id) ?? null));
      }
      const computed = await computeAutoLayoutAsync(baseVisibleElements, baseVisibleRelationships, mode, {
        trustBoundaries: model.trustBoundaries,
        boundedContexts: model.boundedContexts,
        nodeSizes,
      });
      const deployComputed =
        activeView?.viewType === "deployment"
          ? computeDeploymentNodePositions(model.deploymentNodes, model.deploymentPlacements, computed)
          : new Map<string, Point2D>();

      const updated = new Map(positionsRef.current);
      for (const [id, pos] of computed) updated.set(id, pos);
      for (const [id, pos] of deployComputed) updated.set(id, pos);
      positionsRef.current = updated;
      setPositionsById(updated);
      await persistPositions(updated);
      setArrangeFitVersion((v) => v + 1);
    },
    [
      canArrangeLayout,
      baseVisibleElements,
      baseVisibleRelationships,
      density,
      perspectiveBadgeByElement,
      model.trustBoundaries,
      model.boundedContexts,
      activeView?.viewType,
      model.deploymentNodes,
      model.deploymentPlacements,
      persistPositions,
    ],
  );

  const removeSelectedFromView = useCallback(async () => {
    if (!activeView || !selectedElementId || isReadonly) return;
    const remaining: SdViewNodeSaveInput[] = baseVisibleElements
      .filter((e) => e.id !== selectedElementId)
      .map((el, idx) => {
        const pos =
          positionsRef.current.get(el.id) ??
          savedPosByElement.get(el.id) ?? { x: (idx % 4) * 384 + 64, y: Math.floor(idx / 4) * 320 + 64 };
        const existing = activeView.nodes.find((n) => n.elementId === el.id);
        return {
          ...(existing ? { id: existing.id } : {}),
          targetKind: "element" as const,
          elementId: el.id,
          deploymentNodeId: null,
          x: Math.round(pos.x),
          y: Math.round(pos.y),
          width: existing?.width ?? null,
          height: existing?.height ?? null,
          isCollapsed: existing?.isCollapsed ?? false,
        };
      });
    const saveSeq = actions.beginLayoutSave();
    try {
      await onSaveViewLayout(activeView.id, { nodes: remaining });
      actions.completeLayoutSave(saveSeq);
      onSelectElement(null);
    } catch (err) {
      actions.failLayoutSave(saveSeq, formatError(err));
    }
  }, [activeView, selectedElementId, isReadonly, baseVisibleElements, savedPosByElement, onSaveViewLayout, onSelectElement, actions]);

  const addNote = useCallback(async () => {
    if (!activeView || isReadonly) return;
    const saveSeq = actions.beginLayoutSave();
    try {
      await onSaveViewLayout(activeView.id, {
        notes: [
          ...activeView.notes,
          {
            text: "Architecture note",
            colorToken: "amber",
            x: 64,
            y: 64,
            width: 220,
            height: 100,
          },
        ],
      });
      actions.completeLayoutSave(saveSeq);
    } catch (err) {
      actions.failLayoutSave(saveSeq, formatError(err));
    }
  }, [activeView, isReadonly, onSaveViewLayout, actions]);

  const focusElements = useCallback(
    (elementIds: readonly string[], opts?: { instant?: boolean; bottomReservePx?: number }) => {
      if (elementIds.length === 0) return;
      const boxById = stableBoxByIdRef.current;
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      let count = 0;
      for (const id of elementIds) {
        const box = boxById.get(id);
        if (!box) continue;
        minX = Math.min(minX, box.x);
        minY = Math.min(minY, box.y);
        maxX = Math.max(maxX, box.x + box.width);
        maxY = Math.max(maxY, box.y + box.height);
        count += 1;
      }
      if (count === 0) return;
      hostRef.current?.focusBounds(
        { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) },
        { instant: opts?.instant, bottomReservePx: opts?.bottomReservePx ?? 188, maxZoom: 1.15 },
      );
    },
    [],
  );

  const exportPng = useCallback(
    async (filename: string): Promise<boolean> => {
      const curScene = sceneRef.current;
      if (curScene.nodes.length === 0) return false;
      const theme = hostRef.current?.getThemeTokens() ?? resolveThemeTokens();
      const blob = await exportSdSceneToPng({
        scene: curScene,
        delegate,
        theme,
        filename,
      });
      return Boolean(blob);
    },
    [delegate],
  );

  // Publish imperative viewport handle for toolbar, scenario player & PNG exporter
  useEffect(() => {
    viewportHandleRef.current = {
      fitView: () => hostRef.current?.fitView({ ...SD_FIT_VIEW_OPTIONS, durationMs: 200 }),
      focusElements,
      runAutoLayout,
      removeSelectedFromView,
      addNote,
      exportPng,
    };
    return () => {
      viewportHandleRef.current = null;
    };
  }, [viewportHandleRef, focusElements, runAutoLayout, removeSelectedFromView, addNote, exportPng]);

  const handleCameraChange = useCallback((camera: CameraTransform, viewport: ViewportSize) => {
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = `${Math.round(camera.zoom * 100)}%`;
    }
    const theme = hostRef.current?.getThemeTokens() ?? resolveThemeTokens();
    minimapRef.current?.syncCamera(camera, viewport, theme);
  }, []);

  const callbacks = useMemo<DiagramInteractionCallbacks>(
    () => ({
      onHoverNode(nodeId) {
        if (!nodeId) {
          actions.setHoveredElementId(null);
          return;
        }
        const entry = sceneRef.current.nodeById.get(nodeId);
        if (entry?.kind === "sdElement") {
          actions.setHoveredElementId(nodeId);
        } else {
          actions.setHoveredElementId(null);
        }
      },
      onHoverEdge(edgeId) {
        actions.setHoveredEdgeId(edgeId);
      },
      onSelectNodes(nodeIds, { additive }) {
        actions.selectEdge(null);
        setMultiSelectedIds((prev) => {
          const next = additive ? new Set(prev) : new Set<string>();
          for (const id of nodeIds) next.add(id);
          return next;
        });
        const firstElement = nodeIds.find((id) => sceneRef.current.nodeById.get(id)?.kind === "sdElement") ?? null;
        if (firstElement) {
          onSelectElement(firstElement);
        } else if (!additive) {
          onSelectElement(null);
        }
      },
      onSelectEdge(edgeId) {
        setMultiSelectedIds(new Set());
        actions.toggleSelectedEdge(edgeId);
        onSelectElement(null);
      },
      onClearSelection() {
        setMultiSelectedIds(new Set());
        setEditingNote(null);
        actions.selectEdge(null);
        onSelectElement(null);
      },
      onNodeAction(nodeId, actionId) {
        if (actionId === "drill-down") {
          onDrillDown(nodeId);
        }
      },
      onNodeDoubleClick(nodeId) {
        const entry = sceneRef.current.nodeById.get(nodeId);
        if (!entry) return;
        if (entry.data.type === "sdNote" && !isReadonlyRef.current) {
          setEditingNote({ noteId: entry.id, draftText: entry.data.note.text });
        } else if (entry.data.type === "sdElement" && entry.data.hasChildren) {
          onDrillDown(entry.id);
        }
      },
      onDragStart(nodeIds) {
        setEditingNote(null);
        actions.startDrag(nodeIds);
      },
      onDragMove(nodeIds) {
        actions.recordDraggedNodes(nodeIds);
      },
      onDragEnd(finalPositions, movedIds) {
        actions.finishDrag();
        if (movedIds.size === 0) return;
        const nextPositions = new Map(positionsRef.current);
        for (const [id, pt] of finalPositions) {
          nextPositions.set(id, pt);
        }
        positionsRef.current = nextPositions;
        setPositionsById(nextPositions);
        void persistPositions(nextPositions);
      },
      onDragCancel() {
        actions.cancelDrag();
      },
      onConnect(sourceId, targetId) {
        void handleConnect(sourceId, targetId);
      },
      onMoveStart(isUserInitiated) {
        setEditingNote(null);
        actions.setViewportMoving(true);
        if (isUserInitiated) {
          actions.yieldAutoFollowCamera();
        }
      },
      onMoveEnd(camera) {
        actions.setViewportMoving(false);
        actions.commitZoom(camera.zoom);
      },
    }),
    [actions, onSelectElement, onDrillDown, persistPositions, handleConnect],
  );

  const handleCanvasKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Enter" && selectedElementId && childParentSet.has(selectedElementId)) {
        event.preventDefault();
        onDrillDown(selectedElementId);
      }
    },
    [selectedElementId, childParentSet, onDrillDown],
  );

  // Aligned inline sticky-note editor overlay (mounted ONLY while editing a note)
  const inlineEditorOverlay = useMemo(() => {
    if (!editingNote || isReadonly) return null;
    const noteNode = scene.nodeById.get(editingNote.noteId);
    if (!noteNode) return null;
    const cam = hostRef.current?.getCamera() ?? { x: 0, y: 0, zoom: 1 };
    const screenRect = worldRectToScreenRect(noteNode, cam);
    return (
      <textarea
        autoFocus
        aria-label="Edit architecture note"
        value={editingNote.draftText}
        onChange={(e) => setEditingNote((prev) => (prev ? { ...prev, draftText: e.target.value } : null))}
        onBlur={() => void commitInlineNoteEdit(editingNote.noteId, editingNote.draftText)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") {
            e.preventDefault();
            setEditingNote(null);
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void commitInlineNoteEdit(editingNote.noteId, editingNote.draftText);
          }
        }}
        style={{
          position: "absolute",
          left: screenRect.x,
          top: screenRect.y,
          width: Math.max(160, screenRect.width),
          height: Math.max(84, screenRect.height),
          zIndex: 60,
          padding: "10px 12px",
          borderRadius: "var(--radius-container)",
          border: "2px solid var(--color-data-categorical-orange)",
          background: "var(--color-background-surface)",
          color: "var(--color-text-primary)",
          fontFamily: "var(--font-sans, inherit)",
          fontSize: Math.max(11, Math.round(12 * cam.zoom)),
          lineHeight: 1.4,
          resize: "none",
          outline: "none",
          boxShadow: "var(--shadow-med)",
        }}
      />
    );
  }, [editingNote, isReadonly, scene.nodeById, commitInlineNoteEdit]);

  const handleZoomIn = useCallback(() => hostRef.current?.zoomBy(1.25), []);
  const handleZoomOut = useCallback(() => hostRef.current?.zoomBy(0.8), []);
  const handleFitView = useCallback(() => hostRef.current?.fitView({ ...SD_FIT_VIEW_OPTIONS, durationMs: 200 }), []);
  const handleMinimapNavigate = useCallback((camera: CameraTransform) => {
    hostRef.current?.setCamera(camera, { notifyMove: true });
  }, []);

  return (
    <DiagramCanvasHost
      scene={scene}
      delegate={delegate}
      hostRef={hostRef}
      ariaLabel="System Design interactive diagram"
      liveAnnouncement={liveAnnouncement}
      minZoom={0.1}
      maxZoom={4.0}
      isPanTool={isPanTool}
      isReadonly={isReadonly}
      isSnapToGrid={activeView?.isSnapToGrid ?? true}
      selectedNodeIds={selectedNodeIds}
      selectedEdgeId={storeApi.getState().selectedEdgeId}
      hoveredNodeId={storeApi.getState().hoveredElementId}
      hoveredEdgeId={storeApi.getState().hoveredEdgeId}
      hasActiveAnimation={hasActiveAnimation}
      onCameraChange={handleCameraChange}
      onKeyDown={handleCanvasKeyDown}
      callbacks={callbacks}
      inlineEditor={inlineEditorOverlay}
    >
      <SdCanvasControls
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onFitView={handleFitView}
        zoomLabelRef={zoomLabelRef}
      />
      {showMinimap && (
        <DiagramMinimap
          scene={scene}
          delegate={delegate}
          minimapRef={minimapRef}
          initialCamera={hostRef.current?.getCamera() ?? { x: 0, y: 0, zoom: 0.9 }}
          initialViewport={hostRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 }}
          initialTheme={hostRef.current?.getThemeTokens() ?? resolveThemeTokens()}
          onNavigateCamera={handleMinimapNavigate}
        />
      )}
    </DiagramCanvasHost>
  );
});
