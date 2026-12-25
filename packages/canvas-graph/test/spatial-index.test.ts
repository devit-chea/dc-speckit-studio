import { describe, expect, it } from "vitest";
import {
  createSpatialGrid,
  type DiagramEdgeEntry,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
  type Point2D,
} from "../src/index.js";

function makeDelegate(opts: {
  dimmedEdgeIds?: Set<string>;
  focusedEdgeIds?: Set<string>;
  visibleLabelIds?: Set<string>;
  actionNodeId?: string;
} = {}): DiagramRendererDelegate {
  return {
    drawContainer: () => {},
    drawEdge: () => {},
    drawNode: () => {},
    drawEdgeLabel: () => {},
    drawMinimapNode: () => {},
    isEdgeDimmed: (e) => Boolean(opts.dimmedEdgeIds?.has(e.id)),
    isEdgeFocused: (e) => Boolean(opts.focusedEdgeIds?.has(e.id)),
    isEdgeLabelVisible: (e) => Boolean(opts.visibleLabelIds?.has(e.id)),
    getNodeActionRects: (node) =>
      opts.actionNodeId === node.id
        ? [{ actionId: "inspect", rect: { x: node.x + node.width - 28, y: node.y + 4, width: 22, height: 22 }, cursor: "pointer" }]
        : [],
  };
}

function makeEdge(id: string, points: Point2D[], extra: Partial<DiagramEdgeEntry> = {}): DiagramEdgeEntry {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return {
    id,
    sourceId: "s",
    targetId: "t",
    points,
    path: "",
    bbox: { x: minX - 12, y: minY - 12, width: maxX - minX + 24, height: maxY - minY + 24 },
    labelRect: null,
    zIndex: 5,
    interactive: true,
    data: null,
    ...extra,
  };
}

function makeScene(nodes: DiagramNodeEntry[], edges: DiagramEdgeEntry[]): DiagramScene {
  return {
    nodes,
    edges,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    edgeById: new Map(edges.map((e) => [e.id, e])),
    contentBounds: null,
    showGrid: true,
    gridSize: 16,
  };
}

describe("@speckit-studio/canvas-graph SpatialGrid culling & hit-testing", () => {
  it("should keep detoured connectors visible when both endpoints are far off-screen", () => {
    const leftNode: DiagramNodeEntry = {
      id: "left",
      kind: "box",
      x: -2000,
      y: 0,
      width: 268,
      height: 110,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: null,
    };
    const rightNode: DiagramNodeEntry = {
      id: "right",
      kind: "box",
      x: 4000,
      y: 0,
      width: 268,
      height: 110,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: null,
    };
    const detouredEdge = makeEdge("detour", [
      { x: -1732, y: 55 },
      { x: -1732, y: 500 },
      { x: 4000, y: 500 },
      { x: 4000, y: 55 },
    ]);

    const grid = createSpatialGrid(makeScene([leftNode, rightNode], [detouredEdge]));
    const visible = grid.queryVisible({ x: 800, y: 400, width: 400, height: 200 });
    expect(visible.nodeIndices).toEqual([]);
    expect(visible.edgeIndices).toEqual([0]);
  });

  it("should enforce deterministic hit-test priority (handle > node-action > node > edge-label > edge > container)", () => {
    const container: DiagramNodeEntry = {
      id: "frame-1",
      kind: "group",
      x: 0,
      y: 0,
      width: 500,
      height: 400,
      zIndex: -10,
      isContainer: true,
      selectable: true,
      draggable: true,
      connectable: false,
      data: null,
    };
    const card: DiagramNodeEntry = {
      id: "card-1",
      kind: "card",
      x: 100,
      y: 100,
      width: 268,
      height: 110,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: null,
    };
    const edge = makeEdge(
      "edge-1",
      [
        { x: 100, y: 300 },
        { x: 400, y: 300 },
      ],
      { labelRect: { x: 200, y: 288, width: 80, height: 24 } },
    );

    const grid = createSpatialGrid(makeScene([container, card], [edge]));
    const delegate = makeDelegate({ visibleLabelIds: new Set(["edge-1"]), actionNodeId: "card-1" });

    const hHit = grid.hitTest({ x: 368, y: 155 }, 1, {
      hoveredNodeId: "card-1",
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(hHit).toEqual({ kind: "handle", nodeId: "card-1", side: "right" });

    const aHit = grid.hitTest({ x: 350, y: 115 }, 1, {
      hoveredNodeId: "card-1",
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(aHit).toEqual({ kind: "node-action", nodeId: "card-1", actionId: "inspect", cursor: "pointer" });

    const nHit = grid.hitTest({ x: 200, y: 150 }, 1, {
      hoveredNodeId: null,
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(nHit).toEqual({ kind: "node", nodeId: "card-1" });

    const lHit = grid.hitTest({ x: 240, y: 300 }, 1, {
      hoveredNodeId: null,
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(lHit).toEqual({ kind: "edge-label", edgeId: "edge-1" });

    const eHit = grid.hitTest({ x: 140, y: 305 }, 1, {
      hoveredNodeId: null,
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(eHit).toEqual({ kind: "edge", edgeId: "edge-1" });

    const cHit = grid.hitTest({ x: 30, y: 30 }, 1, {
      hoveredNodeId: null,
      selectedNodeIds: new Set(),
      allowHandles: true,
      delegate,
    });
    expect(cHit).toEqual({ kind: "container", nodeId: "frame-1" });
  });

  it("should handle empty scenes, duplicate node IDs (last-wins), and zero/negative/non-finite dimensions safely", () => {
    const emptyGrid = createSpatialGrid(makeScene([], []));
    expect(emptyGrid.queryVisible({ x: 0, y: 0, width: 1000, height: 1000 })).toEqual({
      nodeIndices: [],
      edgeIndices: [],
    });
    expect(
      emptyGrid.hitTest({ x: 50, y: 50 }, 1, {
        hoveredNodeId: null,
        selectedNodeIds: new Set(),
        allowHandles: true,
        delegate: makeDelegate(),
      }),
    ).toEqual({ kind: "none" });

    const dupFirst: DiagramNodeEntry = {
      id: "dup",
      kind: "box",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      zIndex: 1,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: "first",
    };
    const dupLast: DiagramNodeEntry = {
      ...dupFirst,
      x: 500,
      y: 500,
      data: "last",
    };
    const zeroSize: DiagramNodeEntry = {
      ...dupFirst,
      id: "zero",
      x: 200,
      y: 200,
      width: 0,
      height: -10,
    };
    const nonFinite: DiagramNodeEntry = {
      ...dupFirst,
      id: "nan",
      x: Number.NaN,
      y: 0,
      width: 100,
      height: 100,
    };

    const grid = createSpatialGrid(makeScene([dupFirst, dupLast, zeroSize, nonFinite], []));
    // Stale first copy at (0,0) must not be indexed
    expect(grid.queryVisible({ x: 0, y: 0, width: 120, height: 120 }).nodeIndices).toEqual([]);
    // Last copy at (500,500) is indexed
    expect(grid.queryVisible({ x: 480, y: 480, width: 150, height: 150 }).nodeIndices).toEqual([1]);
    // Zero-sized node does not throw
    expect(grid.queryVisible({ x: 190, y: 190, width: 30, height: 30 }).nodeIndices).toEqual([2]);
  });

  it("should accurately target every line in a dense 50-connector bundle and meet 150-node/300-edge performance budgets", () => {
    const nodes: DiagramNodeEntry[] = [];
    for (let i = 0; i < 150; i++) {
      const col = i % 15;
      const row = Math.floor(i / 15);
      nodes.push({
        id: `n-${i}`,
        kind: "box",
        x: col * 380,
        y: row * 240,
        width: 268,
        height: 110,
        zIndex: 10,
        isContainer: false,
        selectable: true,
        draggable: true,
        connectable: true,
        data: null,
      });
    }

    const edges: DiagramEdgeEntry[] = [];
    for (let i = 0; i < 50; i++) {
      const y = 2600 + i * 12;
      edges.push(
        makeEdge(`bundle-${i}`, [
          { x: 100, y },
          { x: 1200, y },
        ]),
      );
    }
    for (let i = 0; i < 250; i++) {
      const src = nodes[i % 150]!;
      const tgt = nodes[(i * 7 + 13) % 150]!;
      const midX = (src.x + tgt.x) / 2;
      edges.push(
        makeEdge(`e-${i}`, [
          { x: src.x + src.width, y: src.y + 55 },
          { x: midX, y: src.y + 55 },
          { x: midX, y: tgt.y + 55 },
          { x: tgt.x, y: tgt.y + 55 },
        ]),
      );
    }

    const scene = makeScene(nodes, edges);
    const buildStart = performance.now();
    const grid = createSpatialGrid(scene);
    const buildMs = performance.now() - buildStart;
    expect(buildMs).toBeLessThan(25);

    const zoomedVisible = grid.queryVisible({ x: 350, y: 200, width: 450, height: 300 });
    expect(zoomedVisible.nodeIndices.length).toBeLessThan(nodes.length * 0.3);

    const delegate = makeDelegate();
    const hitStart = performance.now();
    for (let i = 0; i < 50; i++) {
      const y = 2600 + i * 12;
      const hit = grid.hitTest({ x: 600, y }, 2.0, {
        hoveredNodeId: null,
        selectedNodeIds: new Set(),
        allowHandles: false,
        delegate,
      });
      expect(hit).toEqual({ kind: "edge", edgeId: `bundle-${i}` });
    }
    const hitAvgMs = (performance.now() - hitStart) / 50;
    expect(hitAvgMs).toBeLessThan(2);
  });

  it("should hit dimmed edges only when includeDimmedEdges is enabled and still prefer non-dimmed edges", () => {
    const dimmedEdge = makeEdge("dimmed-edge", [
      { x: 100, y: 200 },
      { x: 400, y: 200 },
    ]);
    const activeEdge = makeEdge("active-edge", [
      { x: 250, y: 100 },
      { x: 250, y: 300 },
    ]);
    const grid = createSpatialGrid(makeScene([], [dimmedEdge, activeEdge]));
    const delegate = makeDelegate({ dimmedEdgeIds: new Set(["dimmed-edge"]) });

    // Default hover/click skips dimmed edges
    expect(
      grid.hitTest({ x: 150, y: 200 }, 1, {
        hoveredNodeId: null,
        selectedNodeIds: new Set(),
        allowHandles: false,
        delegate,
      }),
    ).toEqual({ kind: "none" });

    // Context-menu hit-test with includeDimmedEdges hits the dimmed connector
    expect(
      grid.hitTest({ x: 150, y: 200 }, 1, {
        hoveredNodeId: null,
        selectedNodeIds: new Set(),
        allowHandles: false,
        delegate,
        includeDimmedEdges: true,
      }),
    ).toEqual({ kind: "edge", edgeId: "dimmed-edge" });

    // At the intersection of an active edge and a dimmed edge, the non-dimmed edge still wins
    expect(
      grid.hitTest({ x: 250, y: 200 }, 1, {
        hoveredNodeId: null,
        selectedNodeIds: new Set(),
        allowHandles: false,
        delegate,
        includeDimmedEdges: true,
      }),
    ).toEqual({ kind: "edge", edgeId: "active-edge" });
  });
});
