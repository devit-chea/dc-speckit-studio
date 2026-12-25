import type {
  ArchitectureElementRecord,
  ArchitectureRelationshipRecord,
  ArchitectureViewDocument,
  CanonicalSystemDesignDocument,
} from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import { buildSdDiagramScene, computeSdElementCardSize } from "../sd-canvas-scene";
import { routeAllSdEdges, routeFastDragEdge, type NodeBox } from "../sd-edge-routing";
import { computeSdCanvasExportBounds } from "../sd-png-export";

function makeElement(id: string, overrides: Partial<ArchitectureElementRecord> = {}): ArchitectureElementRecord {
  return {
    id,
    key: id,
    name: `Service ${id}`,
    kind: "container",
    subtype: "service",
    parentElementId: null,
    boundedContextId: null,
    trustBoundaryId: null,
    technology: "Node.js",
    responsibility: "Handles core workflow logic and coordinates downstream calls cleanly.",
    owner: "Platform",
    criticality: "high",
    tags: [],
    notes: "",
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

describe("System Design Canvas 2D Scene Compiler", () => {
  it("should compute deterministic card dimensions per density without DOM measurement", () => {
    const el = makeElement("el_1");
    const min = computeSdElementCardSize(el, "minimal", null);
    const compact = computeSdElementCardSize(el, "compact", null);
    const full = computeSdElementCardSize(el, "full", "Owner: Platform");

    expect(min.width).toBe(204);
    expect(compact.width).toBe(268);
    expect(full.width).toBe(268);
    expect(min.height).toBeLessThan(compact.height);
    expect(compact.height).toBeLessThan(full.height);
  });

  it("should compile boundaries, elements, deployments, notes, routed edges, and tight content bounds", () => {
    const el1 = makeElement("el_1", { trustBoundaryId: "tb_1" });
    const el2 = makeElement("el_2", { trustBoundaryId: null });
    const rel: ArchitectureRelationshipRecord = {
      id: "rel_1",
      key: "r1",
      sourceElementId: "el_1",
      targetElementId: "el_2",
      label: "Calls",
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
    const view: ArchitectureViewDocument = {
      id: "v1",
      key: "main",
      name: "Main",
      viewType: "deployment",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "full",
      activePerspective: "none",
      nodeCount: 2,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [{ id: "fr_1", frameKind: "trust_boundary", boundedContextId: null, trustBoundaryId: "tb_1", label: "VPC", x: 20, y: 20, width: 320, height: 240, colorToken: "red", isCollapsed: false }],
      notes: [{ id: "nt_1", text: "Key design note", colorToken: "amber", x: 500, y: 300, width: 220, height: 100 }],
      createdAt: "",
      updatedAt: "",
    };
    const model: CanonicalSystemDesignDocument = {
      projectId: "p1",
      name: "Demo",
      description: "",
      revision: 1,
      boundedContexts: [],
      trustBoundaries: [{ id: "tb_1", key: "vpc", name: "VPC", securityTier: "internal", description: "", colorToken: "red", createdAt: "", updatedAt: "" }],
      elements: [el1, el2],
      relationships: [rel],
      deploymentNodes: [{ id: "dn_1", key: "k8s", name: "EKS", nodeKind: "cluster", environment: "prod", technology: "AWS EKS", parentNodeId: null, trustBoundaryId: null, notes: "", createdAt: "", updatedAt: "" }],
      deploymentPlacements: [{ id: "pl_1", deploymentNodeId: "dn_1", elementId: "el_1", replicas: 3, scalingMode: "horizontal_auto", redundancyNote: "", createdAt: "", updatedAt: "" }],
      runtimeFlows: [],
      nfrs: [],
      capacityEstimates: [],
      adrs: [],
      views: [view],
    };

    const positions = new Map([
      ["fr_1", { x: 20, y: 20 }],
      ["el_1", { x: 40, y: 60 }],
      ["el_2", { x: 460, y: 60 }],
      ["dn_1", { x: 40, y: 320 }],
      ["nt_1", { x: 500, y: 300 }],
    ]);
    const box1: NodeBox = { id: "el_1", x: 40, y: 60, ...computeSdElementCardSize(el1, "full", null) };
    const box2: NodeBox = { id: "el_2", x: 460, y: 60, ...computeSdElementCardSize(el2, "full", null) };
    const routed = routeAllSdEdges(
      [{ id: "rel_1", sourceId: "el_1", targetId: "el_2", sourceSide: "right", targetSide: "left", hasLabel: true }],
      [box1, box2],
    );

    const scene = buildSdDiagramScene({
      model,
      activeView: view,
      visibleElements: [el1, el2],
      visibleRelationships: [rel],
      elMap: new Map([
        ["el_1", el1],
        ["el_2", el2],
      ]),
      positionsById: positions,
      routedById: routed,
      density: "full",
      labelMode: "compact",
      diagCountByElement: new Map([["el_1", 2]]),
      childParentSet: new Set(["el_1"]),
      perspectiveBadgeByElement: new Map(),
      isReadonly: false,
    });

    expect(scene.nodes.map((n) => n.kind)).toEqual(["sdBoundary", "sdElement", "sdElement", "sdDeployment", "sdNote"]);
    expect(scene.nodes[0]?.isContainer).toBe(true);
    expect(scene.edges).toHaveLength(1);
    expect(scene.edges[0]?.data.crossesTrustBoundary).toBe(true);
    expect(scene.edges[0]?.points.length).toBeGreaterThanOrEqual(2);
    expect(scene.contentBounds).not.toBeNull();

    const exportBounds = computeSdCanvasExportBounds(
      scene.nodes,
      scene.edges.map((e) => ({ routed: e.data.routedPath })),
    );
    expect(exportBounds).not.toBeNull();
    expect(exportBounds!.width).toBeGreaterThan(600);
  });

  it("should produce exact orthogonal waypoints in routeFastDragEdge without @xyflow/react", () => {
    const fast = routeFastDragEdge({
      sourceBox: { id: "a", x: 0, y: 0, width: 268, height: 110 },
      targetBox: { id: "b", x: 420, y: 180, width: 268, height: 110 },
      sourceSide: "right",
      targetSide: "left",
    });
    expect(fast.points.length).toBeGreaterThanOrEqual(3);
    expect(fast.path.startsWith("M ")).toBe(true);
    for (let i = 1; i < fast.points.length; i++) {
      const a = fast.points[i - 1]!;
      const b = fast.points[i]!;
      expect(Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5).toBe(true);
    }
  });
});
