import { DEFAULT_MAX_ZOOM, DEFAULT_MIN_ZOOM, screenToWorld, zoomAtPoint } from "./camera.js";
import { rectsIntersect, type SpatialGrid } from "./spatial-index.js";
import {
  getNodeHandlePosition,
  type AnchorSide,
  type CameraTransform,
  type ConnectionPreviewState,
  type DiagramInteractionCallbacks,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
  type HitTarget,
  type MarqueeState,
  type Point2D,
} from "./types.js";

const DRAG_THRESHOLD_PX = 2;
const VIEWPORT_SETTLE_DELAY_MS = 140;
const DOUBLE_CLICK_MAX_MS = 320;
const DOUBLE_CLICK_MAX_DIST_PX = 6;
const HANDLE_SIDES: readonly AnchorSide[] = ["left", "right", "top", "bottom"];

export type GestureMode = "idle" | "panning" | "pending-drag" | "dragging" | "marquee" | "connecting";

export interface InteractionControllerContext<TNodeData, TEdgeData> {
  getScene: () => DiagramScene<TNodeData, TEdgeData>;
  getSpatialGrid: () => SpatialGrid<TNodeData, TEdgeData>;
  getDelegate: () => DiagramRendererDelegate<TNodeData, TEdgeData>;
  getCamera: () => CameraTransform;
  setCamera: (camera: CameraTransform) => void;
  getMinZoom: () => number;
  getMaxZoom: () => number;
  getIsPanTool: () => boolean;
  getIsReadonly: () => boolean;
  getIsSnapToGrid: () => boolean;
  getSelectedNodeIds: () => ReadonlySet<string>;
  getHoveredNodeId: () => string | null;
  getHoveredEdgeId: () => string | null;
  callbacks: DiagramInteractionCallbacks;
  onMarkDirty: () => void;
  onCursorChange: (cursor: string) => void;
  onCancelCameraAnimation: () => void;
}

export interface PointerInput {
  readonly screenX: number;
  readonly screenY: number;
  readonly button: number;
  readonly buttons: number;
  readonly shiftKey: boolean;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly nowMs?: number;
}

export interface WheelInput {
  readonly screenX: number;
  readonly screenY: number;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Pure, DOM-independent direct-manipulation gesture state machine for the Canvas 2D engine.
 * Manages pan, cursor-anchored wheel/pinch zoom, motion hover suppression + settle re-hit-test,
 * single/multi-node drag with snap-on-drop, marquee box select, anchor-to-anchor connect, and double-click.
 */
export class InteractionController<TNodeData = unknown, TEdgeData = unknown> {
  private readonly ctx: InteractionControllerContext<TNodeData, TEdgeData>;

  private mode: GestureMode = "idle";
  private pointerDownScreen: Point2D = { x: 0, y: 0 };
  private pointerDownWorld: Point2D = { x: 0, y: 0 };
  private lastScreen: Point2D | null = null;
  private panStartCamera: CameraTransform | null = null;

  private dragNodeIds: string[] = [];
  private dragStartPositions = new Map<string, Point2D>();
  public readonly dragOffsets = new Map<string, Point2D>();

  private marquee: MarqueeState | null = null;
  private connectionPreview: ConnectionPreviewState | null = null;
  private hoveredHandle: { nodeId: string; side: AnchorSide } | null = null;
  private localHoveredNodeId: string | null = null;
  private pendingClickTarget: HitTarget = { kind: "none" };
  private pendingAdditive = false;

  private lastClickNodeId: string | null = null;
  private lastClickTimeMs = 0;
  private lastClickScreen: Point2D = { x: 0, y: 0 };

  private isViewportMoving = false;
  private moveSettleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: InteractionControllerContext<TNodeData, TEdgeData>) {
    this.ctx = ctx;
  }

  public getMode(): GestureMode {
    return this.mode;
  }

  public getMarquee(): MarqueeState | null {
    return this.marquee;
  }

  public getConnectionPreview(): ConnectionPreviewState | null {
    return this.connectionPreview;
  }

  public getHoveredHandle(): { nodeId: string; side: AnchorSide } | null {
    return this.hoveredHandle;
  }

  public getIsViewportMoving(): boolean {
    return this.isViewportMoving;
  }

  public destroy(): void {
    this.clearSettleTimer();
    this.cancelActiveGesture();
  }

  private clearSettleTimer(): void {
    if (this.moveSettleTimer !== null) {
      clearTimeout(this.moveSettleTimer);
      this.moveSettleTimer = null;
    }
  }

  private beginViewportMotion(): void {
    this.ctx.onCancelCameraAnimation();
    this.clearSettleTimer();
    if (!this.isViewportMoving) {
      this.isViewportMoving = true;
      this.hoveredHandle = null;
      this.localHoveredNodeId = null;
      this.ctx.callbacks.onHoverNode(null);
      this.ctx.callbacks.onHoverEdge(null);
      this.ctx.callbacks.onMoveStart(true);
    }
  }

  private scheduleViewportSettle(): void {
    this.clearSettleTimer();
    this.moveSettleTimer = setTimeout(() => {
      this.moveSettleTimer = null;
      this.finishViewportMotionNow();
    }, VIEWPORT_SETTLE_DELAY_MS);
  }

  /** Exposed for deterministic tests and immediate settle on pan release. */
  public finishViewportMotionNow(): void {
    this.clearSettleTimer();
    if (!this.isViewportMoving) return;
    this.isViewportMoving = false;
    this.ctx.callbacks.onMoveEnd(this.ctx.getCamera());
    if (this.mode === "idle" && this.lastScreen) {
      this.updateHoverAtScreen(this.lastScreen);
    }
    this.ctx.onMarkDirty();
  }

  public hitTestAtScreen(
    screenPt: Point2D,
    opts?: { includeDimmedEdges?: boolean; allowHandles?: boolean },
  ): HitTarget {
    return this.resolveHitAtScreen(screenPt, opts).target;
  }

  private resolveHitAtScreen(
    screenPt: Point2D,
    opts?: { includeDimmedEdges?: boolean; allowHandles?: boolean },
  ): { worldPt: Point2D; target: HitTarget } {
    const camera = this.ctx.getCamera();
    const worldPt = screenToWorld(screenPt, camera);
    const allowHandles = opts?.allowHandles ?? !this.ctx.getIsReadonly();
    const target = this.ctx.getSpatialGrid().hitTest(worldPt, camera.zoom, {
      hoveredNodeId: this.localHoveredNodeId ?? this.ctx.getHoveredNodeId(),
      selectedNodeIds: this.ctx.getSelectedNodeIds(),
      allowHandles,
      delegate: this.ctx.getDelegate(),
      includeDimmedEdges: opts?.includeDimmedEdges,
    });
    return { worldPt, target };
  }

  private updateHoverAtScreen(screenPt: Point2D): void {
    const { target } = this.resolveHitAtScreen(screenPt);
    const prevHandle = this.hoveredHandle;

    switch (target.kind) {
      case "node-action":
        this.hoveredHandle = null;
        this.localHoveredNodeId = target.nodeId;
        this.ctx.callbacks.onHoverEdge(null);
        this.ctx.callbacks.onHoverNode(target.nodeId);
        this.ctx.onCursorChange(target.cursor);
        break;
      case "handle":
        this.hoveredHandle = { nodeId: target.nodeId, side: target.side };
        this.localHoveredNodeId = target.nodeId;
        this.ctx.callbacks.onHoverEdge(null);
        this.ctx.callbacks.onHoverNode(target.nodeId);
        this.ctx.onCursorChange("crosshair");
        break;
      case "node":
        this.hoveredHandle = null;
        this.localHoveredNodeId = target.nodeId;
        this.ctx.callbacks.onHoverEdge(null);
        this.ctx.callbacks.onHoverNode(target.nodeId);
        this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "pointer");
        break;
      case "edge-label":
      case "edge":
        this.hoveredHandle = null;
        this.localHoveredNodeId = null;
        this.ctx.callbacks.onHoverNode(null);
        this.ctx.callbacks.onHoverEdge(target.edgeId);
        this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "pointer");
        break;
      case "container":
        this.hoveredHandle = null;
        this.localHoveredNodeId = null;
        this.ctx.callbacks.onHoverNode(null);
        this.ctx.callbacks.onHoverEdge(null);
        this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "default");
        break;
      case "none":
        this.hoveredHandle = null;
        this.localHoveredNodeId = null;
        this.ctx.callbacks.onHoverNode(null);
        this.ctx.callbacks.onHoverEdge(null);
        this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "default");
        break;
    }

    if (
      prevHandle?.nodeId !== this.hoveredHandle?.nodeId ||
      prevHandle?.side !== this.hoveredHandle?.side
    ) {
      this.ctx.onMarkDirty();
    }
  }

  public handlePointerDown(input: PointerInput): void {
    const screenPt: Point2D = { x: input.screenX, y: input.screenY };
    this.lastScreen = screenPt;
    this.pointerDownScreen = screenPt;
    const { worldPt, target } = this.resolveHitAtScreen(screenPt);
    this.pointerDownWorld = worldPt;
    this.pendingClickTarget = target;
    this.pendingAdditive = input.shiftKey || input.metaKey || input.ctrlKey;

    const isMiddleButton = input.button === 1;
    const isPrimaryButton = input.button === 0;
    if (isMiddleButton) {
      this.mode = "panning";
      this.panStartCamera = this.ctx.getCamera();
      this.ctx.onCursorChange("grabbing");
      return;
    }

    if (!isPrimaryButton) return;

    if (target.kind === "handle" && !this.ctx.getIsReadonly()) {
      const sourceNode = this.ctx.getScene().nodeById.get(target.nodeId);
      if (sourceNode && sourceNode.connectable) {
        this.mode = "connecting";
        this.connectionPreview = {
          sourceNodeId: sourceNode.id,
          sourceSide: target.side,
          sourcePoint: getNodeHandlePosition(sourceNode, target.side),
          pointerWorld: worldPt,
          targetNodeId: null,
          targetSide: null,
        };
        this.ctx.onCursorChange("crosshair");
        this.ctx.onMarkDirty();
      }
      return;
    }

    if (this.ctx.getIsPanTool()) {
      this.mode = "panning";
      this.panStartCamera = this.ctx.getCamera();
      this.ctx.onCursorChange("grabbing");
      return;
    }

    if (target.kind === "node-action") {
      this.ctx.callbacks.onNodeAction(target.nodeId, target.actionId);
      return;
    }

    if (target.kind === "node" || target.kind === "container") {
      const scene = this.ctx.getScene();
      const node = scene.nodeById.get(target.nodeId);
      if (!node) return;

      if (!this.ctx.getIsReadonly() && node.draggable) {
        const currentSel = this.ctx.getSelectedNodeIds();
        const movingIds = currentSel.has(node.id)
          ? [...currentSel].filter((id) => scene.nodeById.get(id)?.draggable)
          : [node.id];
        this.dragNodeIds = movingIds;
        this.dragStartPositions.clear();
        for (const id of movingIds) {
          const item = scene.nodeById.get(id);
          if (item) this.dragStartPositions.set(id, { x: item.x, y: item.y });
        }
        this.dragOffsets.clear();
        this.mode = "pending-drag";
      }
      return;
    }

    if (target.kind === "edge" || target.kind === "edge-label") {
      this.ctx.callbacks.onSelectEdge(target.edgeId);
      return;
    }

    this.mode = "marquee";
    this.marquee = {
      startWorld: worldPt,
      currentWorld: worldPt,
      rect: { x: worldPt.x, y: worldPt.y, width: 0, height: 0 },
    };
    this.ctx.onMarkDirty();
  }

  public handlePointerMove(input: PointerInput): void {
    const screenPt: Point2D = { x: input.screenX, y: input.screenY };
    this.lastScreen = screenPt;

    if (this.mode === "panning" && this.panStartCamera) {
      const dx = screenPt.x - this.pointerDownScreen.x;
      const dy = screenPt.y - this.pointerDownScreen.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        this.beginViewportMotion();
      }
      this.ctx.setCamera({
        x: this.panStartCamera.x + dx,
        y: this.panStartCamera.y + dy,
        zoom: this.panStartCamera.zoom,
      });
      this.ctx.onMarkDirty();
      return;
    }

    if (this.mode === "pending-drag") {
      const dist = Math.hypot(screenPt.x - this.pointerDownScreen.x, screenPt.y - this.pointerDownScreen.y);
      if (dist < DRAG_THRESHOLD_PX) return;
      this.mode = "dragging";
      this.hoveredHandle = null;
      this.ctx.callbacks.onHoverNode(null);
      this.ctx.callbacks.onHoverEdge(null);
      this.ctx.callbacks.onDragStart(this.dragNodeIds);
      this.ctx.onCursorChange("grabbing");
    }

    if (this.mode === "dragging") {
      const worldPt = screenToWorld(screenPt, this.ctx.getCamera());
      const dx = worldPt.x - this.pointerDownWorld.x;
      const dy = worldPt.y - this.pointerDownWorld.y;
      this.dragOffsets.clear();
      for (const id of this.dragNodeIds) {
        this.dragOffsets.set(id, { x: dx, y: dy });
      }
      this.ctx.callbacks.onDragMove?.(this.dragNodeIds, { x: dx, y: dy });
      this.ctx.onMarkDirty();
      return;
    }

    if (this.mode === "marquee" && this.marquee) {
      const worldPt = screenToWorld(screenPt, this.ctx.getCamera());
      const x = Math.min(this.marquee.startWorld.x, worldPt.x);
      const y = Math.min(this.marquee.startWorld.y, worldPt.y);
      this.marquee = {
        startWorld: this.marquee.startWorld,
        currentWorld: worldPt,
        rect: {
          x,
          y,
          width: Math.abs(worldPt.x - this.marquee.startWorld.x),
          height: Math.abs(worldPt.y - this.marquee.startWorld.y),
        },
      };
      this.ctx.onMarkDirty();
      return;
    }

    if (this.mode === "connecting" && this.connectionPreview) {
      const worldPt = screenToWorld(screenPt, this.ctx.getCamera());
      const targetMatch = this.findConnectTargetNode(worldPt, this.connectionPreview.sourceNodeId);
      this.connectionPreview = {
        ...this.connectionPreview,
        pointerWorld: worldPt,
        targetNodeId: targetMatch?.node.id ?? null,
        targetSide: targetMatch?.side ?? null,
      };
      this.ctx.onMarkDirty();
      return;
    }

    if (this.isViewportMoving) return;
    this.updateHoverAtScreen(screenPt);
  }

  public handlePointerUp(input: PointerInput): void {
    const screenPt: Point2D = { x: input.screenX, y: input.screenY };
    this.lastScreen = screenPt;
    const nowMs = input.nowMs ?? (typeof performance !== "undefined" ? performance.now() : Date.now());

    if (this.mode === "panning") {
      const dist = Math.hypot(screenPt.x - this.pointerDownScreen.x, screenPt.y - this.pointerDownScreen.y);
      this.mode = "idle";
      this.panStartCamera = null;
      this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "default");
      if (this.isViewportMoving) {
        this.scheduleViewportSettle();
      } else if (dist < DRAG_THRESHOLD_PX && input.button === 0) {
        this.dispatchClickTarget(this.pendingClickTarget, screenPt, nowMs);
      }
      return;
    }

    if (this.mode === "pending-drag") {
      this.mode = "idle";
      this.dragNodeIds = [];
      this.dragStartPositions.clear();
      this.dragOffsets.clear();
      this.dispatchClickTarget(this.pendingClickTarget, screenPt, nowMs);
      return;
    }

    if (this.mode === "dragging") {
      const worldPt = screenToWorld(screenPt, this.ctx.getCamera());
      const dx = worldPt.x - this.pointerDownWorld.x;
      const dy = worldPt.y - this.pointerDownWorld.y;
      const shouldSnap = this.ctx.getIsSnapToGrid();
      const gridSize = Math.max(1, this.ctx.getScene().gridSize);

      const finalPositions = new Map<string, Point2D>();
      const movedIds = new Set<string>();
      for (const id of this.dragNodeIds) {
        const start = this.dragStartPositions.get(id);
        if (!start) continue;
        const rawX = start.x + dx;
        const rawY = start.y + dy;
        const fx = shouldSnap ? Math.round(rawX / gridSize) * gridSize : Math.round(rawX);
        const fy = shouldSnap ? Math.round(rawY / gridSize) * gridSize : Math.round(rawY);
        finalPositions.set(id, { x: fx, y: fy });
        movedIds.add(id);
      }

      this.mode = "idle";
      this.dragNodeIds = [];
      this.dragStartPositions.clear();
      this.dragOffsets.clear();
      this.ctx.onCursorChange("default");
      this.ctx.callbacks.onDragEnd(finalPositions, movedIds);
      this.ctx.onMarkDirty();
      return;
    }

    if (this.mode === "marquee") {
      const box = this.marquee?.rect ?? null;
      this.mode = "idle";
      this.marquee = null;
      if (box && (box.width >= 4 || box.height >= 4)) {
        const hits: string[] = [];
        const scene = this.ctx.getScene();
        for (const node of scene.nodes) {
          if (!node.selectable || node.isContainer) continue;
          if (rectsIntersect(node, box)) {
            hits.push(node.id);
          }
        }
        if (hits.length > 0) {
          this.ctx.callbacks.onSelectNodes(hits, { additive: this.pendingAdditive });
        } else if (!this.pendingAdditive) {
          this.ctx.callbacks.onClearSelection();
        }
      } else {
        this.ctx.callbacks.onClearSelection();
      }
      this.ctx.onMarkDirty();
      return;
    }

    if (this.mode === "connecting") {
      const preview = this.connectionPreview;
      this.mode = "idle";
      this.connectionPreview = null;
      this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "default");
      if (
        preview &&
        preview.targetNodeId &&
        preview.targetSide &&
        preview.targetNodeId !== preview.sourceNodeId
      ) {
        this.ctx.callbacks.onConnect(
          preview.sourceNodeId,
          preview.targetNodeId,
          preview.sourceSide,
          preview.targetSide,
        );
      }
      this.ctx.onMarkDirty();
      return;
    }

    if (input.button === 0 && (this.pendingClickTarget.kind === "node" || this.pendingClickTarget.kind === "container")) {
      const dist = Math.hypot(screenPt.x - this.pointerDownScreen.x, screenPt.y - this.pointerDownScreen.y);
      if (dist < DRAG_THRESHOLD_PX) {
        this.dispatchClickTarget(this.pendingClickTarget, screenPt, nowMs);
      }
    }
  }

  private dispatchClickTarget(target: HitTarget, screenPt: Point2D, nowMs: number): void {
    if (target.kind === "node") {
      const isDoubleClick =
        this.lastClickNodeId === target.nodeId &&
        nowMs - this.lastClickTimeMs <= DOUBLE_CLICK_MAX_MS &&
        Math.hypot(screenPt.x - this.lastClickScreen.x, screenPt.y - this.lastClickScreen.y) <= DOUBLE_CLICK_MAX_DIST_PX;

      this.lastClickNodeId = target.nodeId;
      this.lastClickTimeMs = nowMs;
      this.lastClickScreen = screenPt;

      this.ctx.callbacks.onSelectNodes([target.nodeId], { additive: this.pendingAdditive });
      if (isDoubleClick) {
        this.lastClickNodeId = null;
        this.ctx.callbacks.onNodeDoubleClick(target.nodeId);
      }
      return;
    }
    if (target.kind === "container") {
      this.ctx.callbacks.onSelectNodes([target.nodeId], { additive: this.pendingAdditive });
      return;
    }
    if (target.kind === "edge" || target.kind === "edge-label") {
      this.ctx.callbacks.onSelectEdge(target.edgeId);
      return;
    }
    this.ctx.callbacks.onClearSelection();
  }

  public handlePointerLeave(): void {
    this.lastScreen = null;
    if (this.mode === "idle") {
      this.hoveredHandle = null;
      this.localHoveredNodeId = null;
      this.ctx.callbacks.onHoverNode(null);
      this.ctx.callbacks.onHoverEdge(null);
      this.ctx.onMarkDirty();
    }
  }

  public handleWheel(input: WheelInput): void {
    this.lastScreen = { x: input.screenX, y: input.screenY };
    const camera = this.ctx.getCamera();
    const minZoom = this.ctx.getMinZoom() ?? DEFAULT_MIN_ZOOM;
    const maxZoom = this.ctx.getMaxZoom() ?? DEFAULT_MAX_ZOOM;

    const lineScale = input.deltaMode === 1 ? 16 : input.deltaMode === 2 ? 120 : 1;
    const dy = input.deltaY * lineScale;
    const dx = input.deltaX * lineScale;

    this.beginViewportMotion();

    const isHorizontalPan = !input.ctrlKey && !input.metaKey && Math.abs(dx) > Math.abs(dy) * 1.35 && Math.abs(dx) > 2;
    if (isHorizontalPan) {
      this.ctx.setCamera({
        x: camera.x - dx,
        y: camera.y - dy,
        zoom: camera.zoom,
      });
    } else {
      const sensitivity = input.ctrlKey ? 0.0085 : 0.0022;
      const clampedDelta = Math.max(-240, Math.min(240, dy));
      const factor = Math.exp(-clampedDelta * sensitivity);
      const next = zoomAtPoint(camera, { x: input.screenX, y: input.screenY }, camera.zoom * factor, minZoom, maxZoom);
      this.ctx.setCamera(next);
    }

    this.scheduleViewportSettle();
    this.ctx.onMarkDirty();
  }

  public cancelActiveGesture(): void {
    const prevMode = this.mode;
    this.mode = "idle";
    this.panStartCamera = null;
    this.dragNodeIds = [];
    this.dragStartPositions.clear();
    this.dragOffsets.clear();
    this.marquee = null;
    this.connectionPreview = null;
    this.hoveredHandle = null;
    this.ctx.onCursorChange(this.ctx.getIsPanTool() ? "grab" : "default");

    if (prevMode === "dragging") {
      this.ctx.callbacks.onDragCancel();
    }
    this.ctx.onMarkDirty();
  }

  private findConnectTargetNode(
    worldPt: Point2D,
    sourceNodeId: string,
  ): { node: DiagramNodeEntry<TNodeData>; side: AnchorSide } | null {
    const scene = this.ctx.getScene();
    const pad = 10;
    for (let i = scene.nodes.length - 1; i >= 0; i--) {
      const node = scene.nodes[i]!;
      if (node.id === sourceNodeId || !node.connectable || node.isContainer) continue;
      if (
        worldPt.x >= node.x - pad &&
        worldPt.x <= node.x + node.width + pad &&
        worldPt.y >= node.y - pad &&
        worldPt.y <= node.y + node.height + pad
      ) {
        let bestSide: AnchorSide = "left";
        let bestDist = Number.POSITIVE_INFINITY;
        for (const side of HANDLE_SIDES) {
          const hp = getNodeHandlePosition(node, side);
          const d = Math.hypot(worldPt.x - hp.x, worldPt.y - hp.y);
          if (d < bestDist) {
            bestDist = d;
            bestSide = side;
          }
        }
        return { node, side: bestSide };
      }
    }
    return null;
  }
}
