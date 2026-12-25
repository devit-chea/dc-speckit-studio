import {
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  CameraAnimator,
  DEFAULT_MAX_ZOOM,
  DEFAULT_MIN_ZOOM,
  computeFitBoundsCamera,
  computeFocusBoundsCamera,
  getVisibleWorldBounds,
  zoomAtPoint,
} from "../core/camera.js";
import { drawDotGrid, traceRoundedRect } from "../core/canvas-primitives.js";
import { InteractionController } from "../core/interaction-controller.js";
import { RenderScheduler } from "../core/render-scheduler.js";
import { createSpatialGrid } from "../core/spatial-index.js";
import { observeThemeChanges, resolveThemeTokens, withAlpha } from "../core/theme-resolver.js";
import type {
  CameraTransform,
  DiagramCanvasHostHandle,
  DiagramEdgeEntry,
  DiagramInteractionCallbacks,
  DiagramNodeEntry,
  DiagramRendererDelegate,
  DiagramScene,
  DrawFrameContext,
  Point2D,
  Rect,
  ThemeResolverOptions,
  ViewportSize,
} from "../core/types.js";

export interface DiagramCanvasHostProps<TNodeData = unknown, TEdgeData = unknown> {
  scene: DiagramScene<TNodeData, TEdgeData>;
  delegate: DiagramRendererDelegate<TNodeData, TEdgeData>;
  hostRef?: MutableRefObject<DiagramCanvasHostHandle | null>;
  ariaLabel: string;
  liveAnnouncement?: string;
  minZoom?: number;
  maxZoom?: number;
  isPanTool: boolean;
  isReadonly: boolean;
  isSnapToGrid: boolean;
  selectedNodeIds: ReadonlySet<string>;
  selectedEdgeId: string | null;
  getSelectedEdgeId?: () => string | null;
  hoveredNodeId: string | null;
  hoveredEdgeId: string | null;
  hasActiveAnimation: () => boolean;
  themeOptions?: ThemeResolverOptions;
  onCameraChange?: (camera: CameraTransform, viewport: ViewportSize) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  callbacks: DiagramInteractionCallbacks;
  inlineEditor?: ReactNode;
  children?: ReactNode;
}

const CULL_WORLD_MARGIN = 80;
const KEYBOARD_PAN_STEP_PX = 64;

function drawSceneFrame<TNodeData, TEdgeData>(
  frame: DrawFrameContext,
  scene: DiagramCanvasHostProps<TNodeData, TEdgeData>["scene"],
  delegate: DiagramCanvasHostProps<TNodeData, TEdgeData>["delegate"],
  spatialGrid: ReturnType<typeof createSpatialGrid<TNodeData, TEdgeData>>,
  marqueeRect: Rect | null,
): void {
  const { ctx, camera, viewport, theme, dragOffsets, connectionPreview } = frame;
  const dpr = viewport.dpr;

  // 1. Clear full viewport in device pixels (strictly viewport-bounded backing store)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.backgroundBody;
  ctx.fillRect(0, 0, Math.round(viewport.width * dpr), Math.round(viewport.height * dpr));

  // 2. Apply single 2D affine camera transform (zoom never scales backing texture)
  ctx.save();
  ctx.setTransform(
    dpr * camera.zoom,
    0,
    0,
    dpr * camera.zoom,
    dpr * camera.x,
    dpr * camera.y,
  );

  const visibleWorld = getVisibleWorldBounds(camera, viewport, CULL_WORLD_MARGIN / Math.max(camera.zoom, 0.2));

  // 3. Background dot grid
  if (delegate.drawBackground) {
    delegate.drawBackground(frame, scene);
  } else if (scene.showGrid) {
    drawDotGrid(ctx, visibleWorld, scene.gridSize, camera.zoom, theme.border);
  }

  // 4. Spatial-grid viewport culling (includes off-screen-endpoint detoured edges + active dragged nodes)
  const { nodeIndices, edgeIndices } = spatialGrid.queryVisible(visibleWorld);
  const visibleNodeSet = new Set<number>(nodeIndices);
  const visibleEdgeSet = new Set<number>(edgeIndices);

  if (dragOffsets.size > 0) {
    for (let i = 0; i < scene.nodes.length; i++) {
      if (dragOffsets.has(scene.nodes[i]!.id)) visibleNodeSet.add(i);
    }
    for (let i = 0; i < scene.edges.length; i++) {
      const e = scene.edges[i]!;
      if (dragOffsets.has(e.sourceId) || dragOffsets.has(e.targetId)) visibleEdgeSet.add(i);
    }
  }

  const containers: DiagramNodeEntry<TNodeData>[] = [];
  const regularNodes: DiagramNodeEntry<TNodeData>[] = [];
  for (const idx of visibleNodeSet) {
    const node = scene.nodes[idx]!;
    if (node.isContainer) containers.push(node);
    else regularNodes.push(node);
  }
  containers.sort((a, b) => a.zIndex - b.zIndex);
  regularNodes.sort((a, b) => a.zIndex - b.zIndex);

  const edges: DiagramEdgeEntry<TEdgeData>[] = [];
  for (const idx of visibleEdgeSet) {
    edges.push(scene.edges[idx]!);
  }
  // Draw dimmed edges first, resting next, active next, focused last so focused connectors never get buried
  edges.sort((a, b) => {
    const aDim = delegate.isEdgeDimmed(a) ? 0 : delegate.isEdgeFocused(a) ? 2 : 1;
    const bDim = delegate.isEdgeDimmed(b) ? 0 : delegate.isEdgeFocused(b) ? 2 : 1;
    return aDim - bDim || a.zIndex - b.zIndex;
  });

  // 5. Layered draw passes: containers -> cards/notes -> connector wires -> label pills -> overlays
  for (const container of containers) {
    delegate.drawContainer(frame, container);
  }

  for (const node of regularNodes) {
    delegate.drawNode(frame, node);
  }

  for (const edge of edges) {
    delegate.drawEdge(frame, edge);
  }

  for (const edge of edges) {
    if (delegate.isEdgeLabelVisible(edge)) {
      delegate.drawEdgeLabel(frame, edge);
    }
  }

  // 6. Live anchor-to-anchor connection preview wire
  if (connectionPreview && delegate.drawConnectionPreview) {
    delegate.drawConnectionPreview(frame, connectionPreview);
  }

  // 7. Live marquee box selection rectangle
  if (marqueeRect && (marqueeRect.width > 1 || marqueeRect.height > 1)) {
    traceRoundedRect(ctx, marqueeRect.x, marqueeRect.y, marqueeRect.width, marqueeRect.height, 4 / camera.zoom);
    ctx.fillStyle = withAlpha(theme.accents.blue, 0.12);
    ctx.fill();
    ctx.strokeStyle = theme.accents.blue;
    ctx.lineWidth = 1.5 / camera.zoom;
    ctx.stroke();
  }

  ctx.restore();
}

export function DiagramCanvasHost<TNodeData = unknown, TEdgeData = unknown>(
  props: DiagramCanvasHostProps<TNodeData, TEdgeData>,
) {
  const {
    scene,
    delegate,
    hostRef,
    ariaLabel,
    liveAnnouncement,
    minZoom = DEFAULT_MIN_ZOOM,
    maxZoom = DEFAULT_MAX_ZOOM,
    isPanTool,
    isReadonly,
    isSnapToGrid,
    selectedNodeIds,
    selectedEdgeId,
    getSelectedEdgeId,
    hoveredNodeId,
    hoveredEdgeId,
    hasActiveAnimation,
    themeOptions,
    onCameraChange,
    onKeyDown,
    callbacks,
    inlineEditor,
    children,
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cursor, setCursor] = useState<string>(isPanTool ? "grab" : "default");

  const spatialGrid = useMemo(() => createSpatialGrid(scene), [scene]);

  // Keep latest props in refs so event listeners and rAF never re-subscribe or trigger React re-renders
  const latestRef = useRef({
    scene,
    delegate,
    spatialGrid,
    minZoom,
    maxZoom,
    isPanTool,
    isReadonly,
    isSnapToGrid,
    selectedNodeIds,
    selectedEdgeId,
    getSelectedEdgeId,
    hoveredNodeId,
    hoveredEdgeId,
    hasActiveAnimation,
    themeOptions,
    onCameraChange,
    callbacks,
  });
  latestRef.current = {
    scene,
    delegate,
    spatialGrid,
    minZoom,
    maxZoom,
    isPanTool,
    isReadonly,
    isSnapToGrid,
    selectedNodeIds,
    selectedEdgeId,
    getSelectedEdgeId,
    hoveredNodeId,
    hoveredEdgeId,
    hasActiveAnimation,
    themeOptions,
    onCameraChange,
    callbacks,
  };

  const cameraRef = useRef<CameraTransform>({ x: 0, y: 0, zoom: 0.9 });
  const themeRef = useRef(resolveThemeTokens(undefined, themeOptions));
  const animatorRef = useRef(new CameraAnimator());
  const schedulerRef = useRef<RenderScheduler | null>(null);
  const controllerRef = useRef<InteractionController<TNodeData, TEdgeData> | null>(null);

  const notifyCamera = (camera: CameraTransform) => {
    const vp = schedulerRef.current?.getViewportSize() ?? { width: 0, height: 0, dpr: 1 };
    latestRef.current.onCameraChange?.(camera, vp);
  };

  const applyCamera = (next: CameraTransform) => {
    cameraRef.current = next;
    notifyCamera(next);
  };

  const markDirty = () => {
    schedulerRef.current?.markDirty();
  };

  // Mount RenderScheduler, ThemeObserver, InteractionController & native wheel/window listeners once
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    themeRef.current = resolveThemeTokens(container, latestRef.current.themeOptions);

    const controller = new InteractionController<TNodeData, TEdgeData>({
      getScene: () => latestRef.current.scene,
      getSpatialGrid: () => latestRef.current.spatialGrid,
      getDelegate: () => latestRef.current.delegate,
      getCamera: () => cameraRef.current,
      setCamera: (next) => applyCamera(next),
      getMinZoom: () => latestRef.current.minZoom,
      getMaxZoom: () => latestRef.current.maxZoom,
      getIsPanTool: () => latestRef.current.isPanTool,
      getIsReadonly: () => latestRef.current.isReadonly,
      getIsSnapToGrid: () => latestRef.current.isSnapToGrid,
      getSelectedNodeIds: () => latestRef.current.selectedNodeIds,
      getHoveredNodeId: () => latestRef.current.hoveredNodeId,
      getHoveredEdgeId: () => latestRef.current.hoveredEdgeId,
      callbacks: {
        onHoverNode: (id) => latestRef.current.callbacks.onHoverNode(id),
        onHoverEdge: (id) => latestRef.current.callbacks.onHoverEdge(id),
        onSelectNodes: (ids, opts) => latestRef.current.callbacks.onSelectNodes(ids, opts),
        onSelectEdge: (id) => latestRef.current.callbacks.onSelectEdge(id),
        onEdgeContextMenu: (id, info) => latestRef.current.callbacks.onEdgeContextMenu?.(id, info),
        onClearSelection: () => latestRef.current.callbacks.onClearSelection(),
        onNodeAction: (nodeId, actionId) => latestRef.current.callbacks.onNodeAction(nodeId, actionId),
        onNodeDoubleClick: (nodeId) => latestRef.current.callbacks.onNodeDoubleClick(nodeId),
        onDragStart: (ids) => latestRef.current.callbacks.onDragStart(ids),
        onDragMove: (ids, delta) => latestRef.current.callbacks.onDragMove?.(ids, delta),
        onDragEnd: (positions, moved) => latestRef.current.callbacks.onDragEnd(positions, moved),
        onDragCancel: () => latestRef.current.callbacks.onDragCancel(),
        onConnect: (s, t, ss, ts) => latestRef.current.callbacks.onConnect(s, t, ss, ts),
        onMoveStart: (u) => latestRef.current.callbacks.onMoveStart(u),
        onMoveEnd: (c) => latestRef.current.callbacks.onMoveEnd(c),
      },
      onMarkDirty: () => schedulerRef.current?.markDirty(),
      onCursorChange: (nextCursor) => setCursor((prev) => (prev === nextCursor ? prev : nextCursor)),
      onCancelCameraAnimation: () => animatorRef.current.cancel(),
    });
    controllerRef.current = controller;

    const scheduler = new RenderScheduler({
      canvas,
      container,
      hasActiveAnimation: () => animatorRef.current.isActive() || latestRef.current.hasActiveAnimation(),
      onResize: (vp) => {
        latestRef.current.onCameraChange?.(cameraRef.current, vp);
      },
      onDraw: (ctx, viewport, nowMs, prefersReducedMotion) => {
        if (animatorRef.current.isActive()) {
          const step = animatorRef.current.step(nowMs);
          if (step) {
            applyCamera(step.camera);
          }
        }
        const { scene: curScene, delegate: curDelegate, spatialGrid: curGrid } = latestRef.current;
        const frame: DrawFrameContext = {
          ctx,
          camera: cameraRef.current,
          viewport,
          theme: themeRef.current,
          animationClockMs: prefersReducedMotion ? 0 : nowMs,
          prefersReducedMotion,
          isExport: false,
          isViewportMoving: controller.getIsViewportMoving(),
          dragOffsets: controller.dragOffsets,
          hoveredHandle: controller.getHoveredHandle(),
          connectionPreview: controller.getConnectionPreview(),
        };
        drawSceneFrame(frame, curScene, curDelegate, curGrid, controller.getMarquee()?.rect ?? null);
      },
    });
    schedulerRef.current = scheduler;

    const unobserveTheme = observeThemeChanges(
      () => {
        themeRef.current = resolveThemeTokens(container, latestRef.current.themeOptions);
        scheduler.markDirty();
      },
      container,
      latestRef.current.themeOptions,
    );

    // Repaint once custom web fonts finish loading so Canvas text matches host UI typography
    let isCancelled = false;
    if (typeof document !== "undefined" && "fonts" in document) {
      void document.fonts.ready.then(() => {
        if (!isCancelled) {
          themeRef.current = resolveThemeTokens(container, latestRef.current.themeOptions);
          scheduler.markDirty();
        }
      });
    }

    const getLocalCoords = (e: { clientX: number; clientY: number }): Point2D => {
      const rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== canvas) return;
      container.focus({ preventScroll: true });
      if (e.button === 0 || e.button === 1) {
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events without active pointerId
        }
      }
      const pt = getLocalCoords(e);
      controller.handlePointerDown({
        screenX: pt.x,
        screenY: pt.y,
        button: e.button,
        buttons: e.buttons,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      const pt = getLocalCoords(e);
      controller.handlePointerMove({
        screenX: pt.x,
        screenY: pt.y,
        button: e.button,
        buttons: e.buttons,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
      });
    };

    const onPointerUp = (e: PointerEvent) => {
      if (canvas.hasPointerCapture?.(e.pointerId)) {
        try {
          canvas.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
      const pt = getLocalCoords(e);
      controller.handlePointerUp({
        screenX: pt.x,
        screenY: pt.y,
        button: e.button,
        buttons: e.buttons,
        shiftKey: e.shiftKey,
        metaKey: e.metaKey,
        ctrlKey: e.ctrlKey,
      });
    };

    const onPointerCancel = () => {
      controller.cancelActiveGesture();
    };

    const onPointerLeave = () => {
      controller.handlePointerLeave();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pt = getLocalCoords(e);
      controller.handleWheel({
        screenX: pt.x,
        screenY: pt.y,
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaMode: e.deltaMode,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
      });
    };

    const onWindowBlur = () => {
      controller.cancelActiveGesture();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerCancel);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("blur", onWindowBlur);

    return () => {
      isCancelled = true;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerCancel);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("blur", onWindowBlur);
      unobserveTheme();
      controller.destroy();
      scheduler.destroy();
      controllerRef.current = null;
      schedulerRef.current = null;
    };
  }, []);

  // Re-resolve theme if consumer passes updated themeOptions
  useEffect(() => {
    const container = containerRef.current;
    themeRef.current = resolveThemeTokens(container, themeOptions);
    markDirty();
  }, [themeOptions]);

  // Repaint whenever structural scene or selection/tool props change
  useEffect(() => {
    setCursor((prev) => {
      if (controllerRef.current?.getMode() !== "idle") return prev;
      return isPanTool ? "grab" : "default";
    });
    markDirty();
  }, [scene, delegate, isPanTool, isReadonly, selectedNodeIds, selectedEdgeId, hoveredNodeId, hoveredEdgeId]);

  const animateCameraTo = (target: CameraTransform, durationMs: number, notifyMove = false) => {
    const prefersReducedMotion = schedulerRef.current?.getPrefersReducedMotion() ?? false;
    if (notifyMove) latestRef.current.callbacks.onMoveStart(false);
    const immediate = animatorRef.current.start(cameraRef.current, target, {
      durationMs,
      nowMs: typeof performance !== "undefined" ? performance.now() : Date.now(),
      prefersReducedMotion,
      onComplete: () => {
        if (notifyMove) latestRef.current.callbacks.onMoveEnd(cameraRef.current);
      },
    });
    if (immediate) {
      applyCamera(immediate);
    }
    markDirty();
  };

  useImperativeHandle(
    hostRef,
    (): DiagramCanvasHostHandle => ({
      fitView(opts) {
        const bounds = latestRef.current.scene.contentBounds;
        const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
        if (!bounds || vp.width <= 0 || vp.height <= 0) return;
        const target = computeFitBoundsCamera(bounds, vp, {
          padding: opts?.padding ?? 0.14,
          minZoom: latestRef.current.minZoom,
          maxZoom: opts?.maxZoom ?? 1,
        });
        animateCameraTo(target, opts?.durationMs ?? 200, true);
      },
      zoomBy(factor, opts) {
        const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
        const anchor = opts?.screenPoint ?? { x: vp.width / 2, y: vp.height / 2 };
        const cur = cameraRef.current;
        const target = zoomAtPoint(cur, anchor, cur.zoom * factor, latestRef.current.minZoom, latestRef.current.maxZoom);
        animateCameraTo(target, opts?.durationMs ?? 120, true);
      },
      setZoom(zoom, opts) {
        const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
        const anchor = opts?.screenPoint ?? { x: vp.width / 2, y: vp.height / 2 };
        const target = zoomAtPoint(cameraRef.current, anchor, zoom, latestRef.current.minZoom, latestRef.current.maxZoom);
        animateCameraTo(target, opts?.durationMs ?? 120, true);
      },
      focusBounds(bounds, opts) {
        const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
        const target = computeFocusBoundsCamera(bounds, vp, cameraRef.current, {
          sidePadPx: opts?.sidePadPx,
          topPadPx: opts?.topPadPx,
          bottomReservePx: opts?.bottomReservePx,
          minZoom: Math.max(0.25, latestRef.current.minZoom),
          maxZoom: opts?.maxZoom ?? 1.15,
        });
        if (!target) return;
        animateCameraTo(target, opts?.instant ? 0 : 400, true);
      },
      getCamera() {
        return cameraRef.current;
      },
      setCamera(camera, opts) {
        animatorRef.current.cancel();
        applyCamera(camera);
        if (opts?.notifyMove) {
          latestRef.current.callbacks.onMoveEnd(camera);
        }
        markDirty();
      },
      getViewportSize() {
        return schedulerRef.current?.getViewportSize() ?? { width: 0, height: 0, dpr: 1 };
      },
      hitTestAtScreen(screenPoint, opts) {
        return controllerRef.current?.hitTestAtScreen(screenPoint, opts) ?? { kind: "none" };
      },
      markDirty,
      getThemeTokens() {
        return themeRef.current;
      },
    }),
    [],
  );

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
    ) {
      return;
    }

    if (event.key === "Escape") {
      controllerRef.current?.cancelActiveGesture();
    }

    const cur = cameraRef.current;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      applyCamera({ ...cur, x: cur.x + KEYBOARD_PAN_STEP_PX });
      markDirty();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      applyCamera({ ...cur, x: cur.x - KEYBOARD_PAN_STEP_PX });
      markDirty();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      applyCamera({ ...cur, y: cur.y + KEYBOARD_PAN_STEP_PX });
      markDirty();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      applyCamera({ ...cur, y: cur.y - KEYBOARD_PAN_STEP_PX });
      markDirty();
      return;
    }
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
      const targetCam = zoomAtPoint(cur, { x: vp.width / 2, y: vp.height / 2 }, cur.zoom * 1.2, minZoom, maxZoom);
      animateCameraTo(targetCam, 120, true);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
      const targetCam = zoomAtPoint(cur, { x: vp.width / 2, y: vp.height / 2 }, cur.zoom / 1.2, minZoom, maxZoom);
      animateCameraTo(targetCam, 120, true);
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      const bounds = scene.contentBounds;
      const vp = schedulerRef.current?.getViewportSize() ?? { width: 1200, height: 720, dpr: 1 };
      if (bounds && vp.width > 0 && vp.height > 0) {
        const targetCam = computeFitBoundsCamera(bounds, vp, { padding: 0.14, minZoom, maxZoom: 1 });
        animateCameraTo(targetCam, 200, true);
      }
      return;
    }

    onKeyDown?.(event);
  };

  const handleContainerContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const onEdgeContextMenu = latestRef.current.callbacks.onEdgeContextMenu;
    if (!onEdgeContextMenu) return;

    const canvas = canvasRef.current;
    const controller = controllerRef.current;
    const isKeyboardInvoked = event.clientX === 0 && event.clientY === 0 && event.detail === 0;

    if (isKeyboardInvoked) {
      const selectedEdge = latestRef.current.getSelectedEdgeId?.() ?? latestRef.current.selectedEdgeId;
      if (selectedEdge) {
        onEdgeContextMenu(selectedEdge, {
          screenPoint: { x: 0, y: 0 },
          clientPoint: { x: 0, y: 0 },
        });
        return;
      }
      event.stopPropagation();
      return;
    }

    if (!canvas || !controller || event.target !== canvas) {
      event.stopPropagation();
      return;
    }

    const rect = canvas.getBoundingClientRect();
    const screenPoint: Point2D = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    const target = controller.hitTestAtScreen(screenPoint, {
      includeDimmedEdges: true,
      allowHandles: false,
    });
    if (target.kind === "edge" || target.kind === "edge-label") {
      onEdgeContextMenu(target.edgeId, {
        screenPoint,
        clientPoint: { x: event.clientX, y: event.clientY },
      });
      return;
    }

    // Stop propagation so an enclosing edge ContextMenu does not open on empty canvas or nodes.
    event.stopPropagation();
  };

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={handleContainerKeyDown}
      onContextMenu={handleContainerContextMenu}
      data-canvas-graph="true"
      data-diagram-engine="canvas-2d"
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        flex: 1,
        overflow: "hidden",
        outline: "none",
        userSelect: "none",
        touchAction: "none",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          display: "block",
          width: "100%",
          height: "100%",
          cursor,
        }}
      />
      {liveAnnouncement !== undefined && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "absolute",
            width: 1,
            height: 1,
            overflow: "hidden",
            clipPath: "inset(50%)",
            whiteSpace: "nowrap",
          }}
        >
          {liveAnnouncement}
        </div>
      )}
      {inlineEditor}
      {children}
    </div>
  );
}
