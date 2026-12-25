import { afterEach, describe, expect, it, vi } from "vitest";
import {
  InteractionController,
  createSpatialGrid,
  type CameraTransform,
  type DiagramEdgeEntry,
  type DiagramInteractionCallbacks,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
} from "../src/index.js";

function makeTestHarness(opts: { isPanTool?: boolean; isReadonly?: boolean; isSnapToGrid?: boolean } = {}) {
  const nodes: DiagramNodeEntry[] = [
    {
      id: "n1",
      kind: "box",
      x: 100,
      y: 100,
      width: 200,
      height: 100,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: !opts.isReadonly,
      connectable: !opts.isReadonly,
      data: null,
    },
    {
      id: "n2",
      kind: "box",
      x: 420,
      y: 100,
      width: 200,
      height: 100,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: !opts.isReadonly,
      connectable: !opts.isReadonly,
      data: null,
    },
  ];
  const edges: DiagramEdgeEntry[] = [
    {
      id: "e1",
      sourceId: "n1",
      targetId: "n2",
      points: [
        { x: 300, y: 150 },
        { x: 420, y: 150 },
      ],
      path: "M 300 150 L 420 150",
      bbox: { x: 288, y: 138, width: 144, height: 24 },
      labelRect: null,
      zIndex: 5,
      interactive: true,
      data: null,
    },
  ];
  const scene: DiagramScene = {
    nodes,
    edges,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    edgeById: new Map(edges.map((e) => [e.id, e])),
    contentBounds: { x: 100, y: 100, width: 520, height: 100 },
    showGrid: true,
    gridSize: 16,
  };
  const grid = createSpatialGrid(scene);
  const delegate: DiagramRendererDelegate = {
    drawContainer: () => {},
    drawEdge: () => {},
    drawNode: () => {},
    drawEdgeLabel: () => {},
    drawMinimapNode: () => {},
    isEdgeDimmed: () => false,
    isEdgeFocused: () => false,
    isEdgeLabelVisible: () => false,
  };

  let camera: CameraTransform = { x: 0, y: 0, zoom: 1 };
  let hoveredNodeId: string | null = null;
  let hoveredEdgeId: string | null = null;
  let selectedNodeIds = new Set<string>();
  let isPanTool = opts.isPanTool ?? false;
  const isReadonly = opts.isReadonly ?? false;
  const isSnapToGrid = opts.isSnapToGrid ?? true;

  const callbacks: DiagramInteractionCallbacks = {
    onHoverNode: vi.fn((id) => {
      hoveredNodeId = id;
    }),
    onHoverEdge: vi.fn((id) => {
      hoveredEdgeId = id;
    }),
    onSelectNodes: vi.fn((ids, { additive }) => {
      if (!additive) selectedNodeIds = new Set(ids);
      else for (const id of ids) selectedNodeIds.add(id);
    }),
    onSelectEdge: vi.fn(),
    onClearSelection: vi.fn(() => {
      selectedNodeIds = new Set();
    }),
    onNodeAction: vi.fn(),
    onNodeDoubleClick: vi.fn(),
    onDragStart: vi.fn(),
    onDragMove: vi.fn(),
    onDragEnd: vi.fn(),
    onDragCancel: vi.fn(),
    onConnect: vi.fn(),
    onMoveStart: vi.fn(),
    onMoveEnd: vi.fn(),
  };

  const controller = new InteractionController({
    getScene: () => scene,
    getSpatialGrid: () => grid,
    getDelegate: () => delegate,
    getCamera: () => camera,
    setCamera: (next) => {
      camera = next;
    },
    getMinZoom: () => 0.1,
    getMaxZoom: () => 4,
    getIsPanTool: () => isPanTool,
    getIsReadonly: () => isReadonly,
    getIsSnapToGrid: () => isSnapToGrid,
    getSelectedNodeIds: () => selectedNodeIds,
    getHoveredNodeId: () => hoveredNodeId,
    getHoveredEdgeId: () => hoveredEdgeId,
    callbacks,
    onMarkDirty: vi.fn(),
    onCursorChange: vi.fn(),
    onCancelCameraAnimation: vi.fn(),
  });

  return {
    controller,
    callbacks,
    getCamera: () => camera,
    setPanTool: (v: boolean) => {
      isPanTool = v;
    },
    setSelected: (ids: string[]) => {
      selectedNodeIds = new Set(ids);
    },
  };
}

describe("@speckit-studio/canvas-graph InteractionController", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should clear hover on rapid wheel zoom and re-hit-test accurately after settle", () => {
    vi.useFakeTimers();
    const { controller, callbacks, getCamera } = makeTestHarness();

    controller.handlePointerMove({ screenX: 360, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(callbacks.onHoverEdge).toHaveBeenLastCalledWith("e1");

    controller.handleWheel({ screenX: 360, screenY: 150, deltaX: 0, deltaY: -180, deltaMode: 0, ctrlKey: false, metaKey: false });
    expect(controller.getIsViewportMoving()).toBe(true);
    expect(callbacks.onHoverEdge).toHaveBeenLastCalledWith(null);
    expect(getCamera().zoom).toBeGreaterThan(1);

    const edgeCallsDuringMove = vi.mocked(callbacks.onHoverEdge).mock.calls.length;
    controller.handlePointerMove({ screenX: 360, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(vi.mocked(callbacks.onHoverEdge).mock.calls.length).toBe(edgeCallsDuringMove);

    vi.advanceTimersByTime(160);
    expect(controller.getIsViewportMoving()).toBe(false);
    expect(callbacks.onMoveEnd).toHaveBeenCalledTimes(1);
    expect(callbacks.onHoverEdge).toHaveBeenLastCalledWith("e1");
  });

  it("should drag nodes smoothly and snap cleanly to 16px grid once on drop", () => {
    const { controller, callbacks } = makeTestHarness({ isSnapToGrid: true });

    controller.handlePointerDown({ screenX: 150, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    controller.handlePointerMove({ screenX: 175, screenY: 169, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("dragging");
    expect(callbacks.onDragStart).toHaveBeenCalledWith(["n1"]);
    expect(controller.dragOffsets.get("n1")).toEqual({ x: 25, y: 19 });

    controller.handlePointerUp({ screenX: 175, screenY: 169, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("idle");
    expect(callbacks.onDragEnd).toHaveBeenCalledTimes(1);
    const [positions, movedIds] = vi.mocked(callbacks.onDragEnd).mock.calls[0]!;
    expect(movedIds.has("n1")).toBe(true);
    expect(positions.get("n1")).toEqual({ x: 128, y: 112 });
  });

  it("should support marquee box multi-selection in Select mode", () => {
    const { controller, callbacks } = makeTestHarness({ isPanTool: false });

    controller.handlePointerDown({ screenX: 20, screenY: 20, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    controller.handlePointerMove({ screenX: 650, screenY: 250, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("marquee");
    expect(controller.getMarquee()?.rect.width).toBe(630);

    controller.handlePointerUp({ screenX: 650, screenY: 250, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(callbacks.onSelectNodes).toHaveBeenCalledWith(["n1", "n2"], { additive: false });
  });

  it("should support anchor-to-anchor connection creation and drop onto valid target node", () => {
    const { controller, callbacks } = makeTestHarness();

    controller.handlePointerMove({ screenX: 200, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    controller.handlePointerDown({ screenX: 300, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("connecting");

    controller.handlePointerMove({ screenX: 430, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getConnectionPreview()?.targetNodeId).toBe("n2");

    controller.handlePointerUp({ screenX: 430, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(callbacks.onConnect).toHaveBeenCalledWith("n1", "n2", "right", "left");
  });

  it("should allow creating connections from anchor handles while Hand (pan) tool is active and still pan elsewhere", () => {
    const { controller, callbacks, getCamera } = makeTestHarness({ isPanTool: true });

    // Hover n1 so its right handle at (300, 150) is active, then drag from handle to n2
    controller.handlePointerMove({ screenX: 200, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    controller.handlePointerDown({ screenX: 300, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("connecting");

    controller.handlePointerMove({ screenX: 430, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getConnectionPreview()?.targetNodeId).toBe("n2");

    controller.handlePointerUp({ screenX: 430, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(callbacks.onConnect).toHaveBeenCalledWith("n1", "n2", "right", "left");

    // Dragging on empty canvas in Hand mode still pans the camera
    const startCamera = getCamera();
    controller.handlePointerDown({ screenX: 40, screenY: 40, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("panning");
    controller.handlePointerMove({ screenX: 100, screenY: 80, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(getCamera().x).toBe(startCamera.x + 60);
    expect(getCamera().y).toBe(startCamera.y + 40);
    controller.handlePointerUp({ screenX: 100, screenY: 80, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });
  });

  it("should fire onNodeDoubleClick on double-click and block drag/connect in read-only mode", () => {
    const { controller, callbacks } = makeTestHarness({ isReadonly: true });

    controller.handlePointerDown({ screenX: 150, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 100 });
    controller.handlePointerMove({ screenX: 200, screenY: 180, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 120 });
    expect(controller.getMode()).toBe("idle");
    expect(callbacks.onDragStart).not.toHaveBeenCalled();

    controller.handlePointerDown({ screenX: 150, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 500 });
    controller.handlePointerUp({ screenX: 150, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 510 });
    controller.handlePointerDown({ screenX: 151, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 650 });
    controller.handlePointerUp({ screenX: 151, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false, nowMs: 660 });
    expect(callbacks.onNodeDoubleClick).toHaveBeenCalledWith("n1");
  });

  it("should cleanly cancel active drag on Escape/blur via cancelActiveGesture", () => {
    const { controller, callbacks } = makeTestHarness();
    controller.handlePointerDown({ screenX: 150, screenY: 150, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    controller.handlePointerMove({ screenX: 180, screenY: 170, button: 0, buttons: 1, shiftKey: false, metaKey: false, ctrlKey: false });
    expect(controller.getMode()).toBe("dragging");

    controller.cancelActiveGesture();
    expect(controller.getMode()).toBe("idle");
    expect(controller.dragOffsets.size).toBe(0);
    expect(callbacks.onDragCancel).toHaveBeenCalledTimes(1);
  });

  it("should expose hitTestAtScreen for context-menu edge targeting and bypass handles when allowHandles is false", () => {
    const { controller } = makeTestHarness();

    // Hover n1 so its right handle at (300, 150) is active
    controller.handlePointerMove({ screenX: 200, screenY: 150, button: 0, buttons: 0, shiftKey: false, metaKey: false, ctrlKey: false });

    // Right at the handle tip on the connector endpoint (305, 150):
    // with handles enabled, handle wins; with allowHandles: false (context menu), the edge wins
    expect(controller.hitTestAtScreen({ x: 305, y: 150 })).toEqual({
      kind: "handle",
      nodeId: "n1",
      side: "right",
    });
    expect(
      controller.hitTestAtScreen({ x: 305, y: 150 }, { allowHandles: false, includeDimmedEdges: true }),
    ).toEqual({
      kind: "edge",
      edgeId: "e1",
    });

    // Mid-connector hits the edge; empty background hits none
    expect(controller.hitTestAtScreen({ x: 360, y: 150 }, { allowHandles: false })).toEqual({
      kind: "edge",
      edgeId: "e1",
    });
    expect(controller.hitTestAtScreen({ x: 50, y: 50 }, { allowHandles: false })).toEqual({
      kind: "none",
    });
  });
});
