import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
} from "@speckit-studio/client/browser";
import { describe, expect, it, vi } from "vitest";
import {
  resolveThemeTokens,
  type DiagramEdgeEntry,
  type DiagramNodeEntry,
  type DrawFrameContext,
} from "@speckit-studio/canvas-graph";
import { createSdCanvasPainter, type SdVisualEmphasisSnapshot } from "../sd-canvas-painter";
import type { SdSceneEdgeData, SdSceneNodeData } from "../sd-canvas-scene";
import { EMPTY_SCENARIO_HIGHLIGHT } from "../sd-scenario-presentation";

function createMockCanvasContext(): CanvasRenderingContext2D {
  const noop = vi.fn();
  return {
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    arc: noop,
    rect: noop,
    roundRect: noop,
    fillRect: noop,
    strokeRect: noop,
    clearRect: noop,
    clip: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    setTransform: noop,
    setLineDash: noop,
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    lineDashOffset: 0,
    globalAlpha: 1,
    font: "",
    textBaseline: "alphabetic",
    textAlign: "left",
  } as unknown as CanvasRenderingContext2D;
}

describe("System Design Canvas 2D Painter", () => {
  const baseEl: ArchitectureElementRecord = {
    id: "el_1",
    key: "svc_1",
    name: "Checkout API",
    kind: "container",
    subtype: "api_gateway",
    parentElementId: null,
    boundedContextId: null,
    trustBoundaryId: null,
    technology: "Envoy / Go",
    responsibility: "Terminates TLS, authenticates requests, and routes to downstream checkout services.",
    owner: "Core",
    criticality: "critical",
    tags: [],
    notes: "",
    createdAt: "",
    updatedAt: "",
  };

  const rel: ArchitectureRelationshipRecord = {
    id: "rel_1",
    key: "r1",
    sourceElementId: "el_1",
    targetElementId: "el_2",
    label: "Dispatches event",
    communicationMode: "async",
    protocol: "Kafka",
    authMechanism: "",
    encryptionNote: "",
    dataClassification: "internal",
    latencyBudgetMs: null,
    throughputNote: "",
    notes: "",
    createdAt: "",
    updatedAt: "",
  };

  it("should paint all 4 node kinds, density variants, connectors, labels, and connection previews cleanly", () => {
    const emphasis: SdVisualEmphasisSnapshot = {
      selectedNodeIds: new Set(["el_1"]),
      selectedEdgeId: "rel_1",
      hoveredElementId: "el_1",
      hoveredEdgeId: null,
      spotlight: {
        isActive: true,
        isSingleEdge: true,
        focusedEdgeId: "rel_1",
        anchorElementId: null,
        elementIds: new Set(["el_1", "el_2"]),
        relationshipIds: new Set(["rel_1"]),
      },
      scenarioHighlight: EMPTY_SCENARIO_HIGHLIGHT,
      labelMode: "full",
      isFlowAnimated: true,
      isReadonly: false,
      isPanTool: false,
    };

    const painter = createSdCanvasPainter({
      getEmphasis: () => emphasis,
      getNodeBoxById: () =>
        new Map([
          ["el_1", { id: "el_1", x: 100, y: 100, width: 268, height: 140 }],
          ["el_2", { id: "el_2", x: 500, y: 100, width: 268, height: 110 }],
        ]),
    });

    const ctx = createMockCanvasContext();
    const theme = resolveThemeTokens();
    const frame: DrawFrameContext = {
      ctx,
      camera: { x: 0, y: 0, zoom: 1 },
      viewport: { width: 1200, height: 800, dpr: 2 },
      theme,
      animationClockMs: 500,
      prefersReducedMotion: false,
      isExport: false,
      isViewportMoving: false,
      dragOffsets: new Map(),
      hoveredHandle: { nodeId: "el_1", side: "right" },
      connectionPreview: null,
    };

    const boundaryNode: DiagramNodeEntry<SdSceneNodeData> = {
      id: "fr_1",
      kind: "sdBoundary",
      x: 50,
      y: 50,
      width: 400,
      height: 300,
      zIndex: -10,
      isContainer: true,
      selectable: true,
      draggable: true,
      connectable: false,
      data: {
        type: "sdBoundary",
        frame: { id: "fr_1", frameKind: "trust_boundary", boundedContextId: null, trustBoundaryId: null, label: "DMZ", x: 50, y: 50, width: 400, height: 300, colorToken: "red", isCollapsed: false },
        isTrust: true,
      },
    };
    const elementNode: DiagramNodeEntry<SdSceneNodeData> = {
      id: "el_1",
      kind: "sdElement",
      x: 100,
      y: 100,
      width: 268,
      height: 140,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: {
        type: "sdElement",
        element: baseEl,
        density: "full",
        accentKey: "blue",
        iconKey: "router",
        kindLabel: "API Gateway",
        perspectiveBadge: "Owner: Core",
        diagnosticCount: 2,
        hasChildren: true,
      },
    };
    const deploymentNode: DiagramNodeEntry<SdSceneNodeData> = {
      id: "dn_1",
      kind: "sdDeployment",
      x: 100,
      y: 300,
      width: 260,
      height: 160,
      zIndex: 10,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: true,
      data: {
        type: "sdDeployment",
        node: { id: "dn_1", key: "eks", name: "EKS Cluster", nodeKind: "cluster", environment: "prod", technology: "AWS", parentNodeId: null, trustBoundaryId: null, notes: "", createdAt: "", updatedAt: "" },
        iconKey: "cloud",
        kindLabel: "CLUSTER",
        hostedServices: [{ name: "Checkout API", replicas: 3, scalingMode: "hpa" }],
      },
    };
    const noteNode: DiagramNodeEntry<SdSceneNodeData> = {
      id: "nt_1",
      kind: "sdNote",
      x: 500,
      y: 300,
      width: 220,
      height: 100,
      zIndex: 12,
      isContainer: false,
      selectable: true,
      draggable: true,
      connectable: false,
      data: {
        type: "sdNote",
        note: { id: "nt_1", text: "Multi-region failover note", colorToken: "amber", x: 500, y: 300, width: 220, height: 100 },
      },
    };
    const edge: DiagramEdgeEntry<SdSceneEdgeData> = {
      id: "rel_1",
      sourceId: "el_1",
      targetId: "el_2",
      points: [
        { x: 368, y: 170 },
        { x: 500, y: 170 },
      ],
      path: "M 368 170 L 500 170",
      bbox: { x: 356, y: 158, width: 156, height: 24 },
      labelRect: { x: 390, y: 158, width: 88, height: 24 },
      zIndex: 5,
      interactive: true,
      data: {
        relationship: rel,
        routedPath: {
          path: "M 368 170 L 500 170",
          sourceX: 368,
          sourceY: 170,
          targetX: 500,
          targetY: 170,
          labelX: 434,
          labelY: 170,
          wasDetoured: false,
          points: [
            { x: 368, y: 170 },
            { x: 500, y: 170 },
          ],
        },
        crossesTrustBoundary: true,
        sourceAccentKey: "blue",
        targetAccentKey: "teal",
        sourceName: "Checkout API",
        targetName: "Order Worker",
      },
    };

    painter.drawContainer(frame, boundaryNode);
    painter.drawNode(frame, elementNode);
    painter.drawNode(frame, deploymentNode);
    painter.drawNode(frame, noteNode);
    painter.drawEdge(frame, edge);
    painter.drawEdgeLabel(frame, edge);
    painter.drawConnectionPreview?.(frame, {
      sourceNodeId: "el_1",
      sourceSide: "right",
      sourcePoint: { x: 368, y: 170 },
      pointerWorld: { x: 500, y: 170 },
      targetNodeId: "el_2",
      targetSide: "left",
    });
    painter.drawMinimapNode(ctx, elementNode, theme);

    expect(painter.isEdgeFocused(edge)).toBe(true);
    expect(painter.isEdgeDimmed(edge)).toBe(false);
    expect(painter.isEdgeLabelVisible(edge)).toBe(true);
    expect(painter.getNodeActionRects?.(elementNode)).toHaveLength(1);
    expect(vi.mocked(ctx.fillText)).toHaveBeenCalled();
    expect(vi.mocked(ctx.stroke)).toHaveBeenCalled();
  });
});
