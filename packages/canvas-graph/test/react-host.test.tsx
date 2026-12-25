import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  FALLBACK_DARK_THEME,
  FALLBACK_LIGHT_THEME,
  type DiagramCanvasHostHandle,
  type DiagramEdgeEntry,
  type DiagramInteractionCallbacks,
  type DiagramNodeEntry,
  type DiagramRendererDelegate,
  type DiagramScene,
} from "../src/index.js";
import {
  DiagramCanvasHost,
  DiagramMinimap,
  type DiagramMinimapHandle,
} from "../src/react/index.js";

interface WorkflowNodeData {
  readonly title: string;
  readonly status: "ready" | "running";
}

interface WorkflowEdgeData {
  readonly label: string;
}

function createWorkflowScene(prefix: string): DiagramScene<WorkflowNodeData, WorkflowEdgeData> {
  const nodes: DiagramNodeEntry<WorkflowNodeData>[] = [
    {
      id: `${prefix}-start`,
      kind: "workflowStep",
      x: 40,
      y: 60,
      width: 180,
      height: 80,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: { title: `${prefix} Start`, status: "ready" },
    },
    {
      id: `${prefix}-end`,
      kind: "workflowStep",
      x: 320,
      y: 60,
      width: 180,
      height: 80,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: { title: `${prefix} End`, status: "running" },
    },
  ];
  const edges: DiagramEdgeEntry<WorkflowEdgeData>[] = [
    {
      id: `${prefix}-edge-1`,
      sourceId: `${prefix}-start`,
      targetId: `${prefix}-end`,
      points: [
        { x: 220, y: 100 },
        { x: 320, y: 100 },
      ],
      path: "M 220 100 L 320 100",
      bbox: { x: 208, y: 88, width: 124, height: 24 },
      labelRect: { x: 240, y: 88, width: 60, height: 20 },
      zIndex: 5,
      interactive: true,
      data: { label: "next" },
    },
  ];
  return {
    nodes,
    edges,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    edgeById: new Map(edges.map((e) => [e.id, e])),
    contentBounds: { x: 40, y: 60, width: 460, height: 80 },
    showGrid: true,
    gridSize: 16,
  };
}

function createWorkflowDelegate(): DiagramRendererDelegate<WorkflowNodeData, WorkflowEdgeData> {
  return {
    drawContainer: () => {},
    drawEdge: () => {},
    drawNode: () => {},
    drawEdgeLabel: () => {},
    drawMinimapNode: () => {},
    isEdgeDimmed: () => false,
    isEdgeFocused: () => false,
    isEdgeLabelVisible: () => true,
  };
}

function createNoopCallbacks(): DiagramInteractionCallbacks {
  return {
    onHoverNode: vi.fn(),
    onHoverEdge: vi.fn(),
    onSelectNodes: vi.fn(),
    onSelectEdge: vi.fn(),
    onClearSelection: vi.fn(),
    onNodeAction: vi.fn(),
    onNodeDoubleClick: vi.fn(),
    onDragStart: vi.fn(),
    onDragEnd: vi.fn(),
    onDragCancel: vi.fn(),
    onConnect: vi.fn(),
    onMoveStart: vi.fn(),
    onMoveEnd: vi.fn(),
  };
}

describe("@speckit-studio/canvas-graph/react custom domain & multi-instance host", () => {
  it("should render two independent custom-domain diagram instances side by side with isolated theme and ARIA metadata", () => {
    const sceneA = createWorkflowScene("pipeline-a");
    const sceneB = createWorkflowScene("pipeline-b");
    const delegateA = createWorkflowDelegate();
    const delegateB = createWorkflowDelegate();
    const hostRefA = createRef<DiagramCanvasHostHandle | null>();
    const hostRefB = createRef<DiagramCanvasHostHandle | null>();
    const minimapRefA = createRef<DiagramMinimapHandle | null>();
    const minimapRefB = createRef<DiagramMinimapHandle | null>();

    const html = renderToStaticMarkup(
      <div>
        <DiagramCanvasHost
          scene={sceneA}
          delegate={delegateA}
          hostRef={hostRefA}
          ariaLabel="Workflow canvas A"
          liveAnnouncement="2 steps loaded in A"
          isPanTool={false}
          isReadonly={false}
          isSnapToGrid
          selectedNodeIds={new Set(["pipeline-a-start"])}
          selectedEdgeId={null}
          hoveredNodeId={null}
          hoveredEdgeId={null}
          hasActiveAnimation={() => false}
          themeOptions={{ colorScheme: "light" }}
          callbacks={createNoopCallbacks()}
        >
          <DiagramMinimap
            scene={sceneA}
            delegate={delegateA}
            minimapRef={minimapRefA}
            initialCamera={{ x: 0, y: 0, zoom: 1 }}
            initialViewport={{ width: 800, height: 600, dpr: 1 }}
            initialTheme={FALLBACK_LIGHT_THEME}
            onNavigateCamera={vi.fn()}
          />
        </DiagramCanvasHost>
        <DiagramCanvasHost
          scene={sceneB}
          delegate={delegateB}
          hostRef={hostRefB}
          ariaLabel="Workflow canvas B"
          liveAnnouncement="2 steps loaded in B"
          isPanTool
          isReadonly
          isSnapToGrid={false}
          selectedNodeIds={new Set()}
          selectedEdgeId="pipeline-b-edge-1"
          hoveredNodeId={null}
          hoveredEdgeId={null}
          hasActiveAnimation={() => false}
          themeOptions={{ colorScheme: "dark" }}
          callbacks={createNoopCallbacks()}
        >
          <DiagramMinimap
            scene={sceneB}
            delegate={delegateB}
            minimapRef={minimapRefB}
            initialCamera={{ x: 0, y: 0, zoom: 1 }}
            initialViewport={{ width: 800, height: 600, dpr: 1 }}
            initialTheme={FALLBACK_DARK_THEME}
            onNavigateCamera={vi.fn()}
          />
        </DiagramCanvasHost>
      </div>,
    );

    expect(html.match(/data-canvas-graph="true"/g)?.length).toBe(2);
    expect(html.match(/data-diagram-engine="canvas-2d"/g)?.length).toBe(2);
    expect(html.match(/data-diagram-minimap="true"/g)?.length).toBe(2);
    expect(html).toContain('aria-label="Workflow canvas A"');
    expect(html).toContain('aria-label="Workflow canvas B"');
    expect(html).toContain("2 steps loaded in A");
    expect(html).toContain("2 steps loaded in B");
    // Minimap A uses light card surface and Minimap B uses dark card surface independently
    expect(html).toContain(FALLBACK_LIGHT_THEME.backgroundCard);
    expect(html).toContain(FALLBACK_DARK_THEME.backgroundCard);
  });
});
