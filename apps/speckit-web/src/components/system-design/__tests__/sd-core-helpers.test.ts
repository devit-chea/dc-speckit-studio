import { describe, expect, it } from "vitest";
import { AnchorPosition, type AnchorSide } from "@speckit-studio/canvas-graph";

const Position = AnchorPosition;
type Position = AnchorSide;
import { buildSystemDesignHash, parseHashRoute, resolveAuthRedirectHash } from "../../../routes";
import {
  buildDrilldownBreadcrumbs,
  computeFocusNeighborhood,
  isCanvasShortcutEventAllowed,
  pickSdFacingHandles,
  pickSdSmartHandles,
  resolveEffectiveDensity,
  resolveFlowHighlight,
  resolvePerspectiveBadge,
  resolveSpotlightState,
} from "../sd-canvas-state";
import { buildCodeOutline, buildScopedDownloadFilename, countCodeMatches } from "../sd-code-utils";
import {
  buildObstacleAwareEdgePath,
  buildRoundedOrthogonalPath,
  findCollinearEdgeOverlaps,
  findEdgeCardIntersections,
  routeAllSdEdges,
  routeFastDragEdge,
  type NodeBox,
} from "../sd-edge-routing";
import {
  SD_CARD_HEIGHT,
  SD_CARD_WIDTH,
  computeAutoLayout,
  computeAutoLayoutAsync,
  type SdLayoutMode,
} from "../sd-layout";
import {
  SD_EDGE_DASH_LOOP_PERIOD,
  SD_EDGE_DASH_PATTERNS,
  shouldShowSdEdgeLabelPill,
} from "../sd-visual-tokens";
import { computeAdaptiveExportScale, computeSdCanvasExportBounds } from "../sd-png-export";
import { extractFencedSdProposals, extractSdCitations } from "../sd-agent-panel";
import { renderSystemDesignSvg } from "../sd-svg-export";
import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";

const SAMPLE_MODEL: CanonicalSystemDesignDocument = {
  projectId: "payments",
  name: "Global Payments",
  description: "Checkout platform",
  revision: 3,
  boundedContexts: [
    { id: "bc_1", key: "checkout", name: "Checkout", description: "", owner: "Payments", colorToken: "blue", createdAt: "", updatedAt: "" },
  ],
  trustBoundaries: [
    { id: "tb_1", key: "private", name: "Private VPC", securityTier: "internal", description: "", colorToken: "amber", createdAt: "", updatedAt: "" },
  ],
  elements: [
    { id: "el_sys", key: "pay_sys", name: "Payments System", kind: "system", subtype: "default", parentElementId: null, boundedContextId: "bc_1", trustBoundaryId: null, technology: "", responsibility: "Core payments", owner: "Core", criticality: "critical", tags: ["pci"], notes: "", createdAt: "", updatedAt: "" },
    { id: "el_gw", key: "api_gw", name: "API Gateway", kind: "container", subtype: "api_gateway", parentElementId: "el_sys", boundedContextId: "bc_1", trustBoundaryId: "tb_1", technology: "Envoy", responsibility: "Edge routing", owner: "Platform", criticality: "critical", tags: ["edge"], notes: "", createdAt: "", updatedAt: "" },
    { id: "el_ord", key: "order_svc", name: "Order Service", kind: "container", subtype: "service", parentElementId: "el_sys", boundedContextId: "bc_1", trustBoundaryId: "tb_1", technology: "Go", responsibility: "Manages orders", owner: "Orders", criticality: "high", tags: ["core"], notes: "", createdAt: "", updatedAt: "" },
    { id: "el_db", key: "order_db", name: "Orders DB", kind: "container", subtype: "database", parentElementId: "el_sys", boundedContextId: "bc_1", trustBoundaryId: "tb_1", technology: "PostgreSQL", responsibility: "Persists orders", owner: "Orders", criticality: "critical", tags: ["pci"], notes: "", createdAt: "", updatedAt: "" },
  ],
  relationships: [
    { id: "rel_1", key: "gw_ord", sourceElementId: "el_gw", targetElementId: "el_ord", label: "Routes", communicationMode: "sync", protocol: "gRPC", authMechanism: "mTLS", encryptionNote: "TLS 1.3", dataClassification: "internal", latencyBudgetMs: 40, throughputNote: "", notes: "", createdAt: "", updatedAt: "" },
    { id: "rel_2", key: "ord_db", sourceElementId: "el_ord", targetElementId: "el_db", label: "Writes", communicationMode: "sync", protocol: "SQL", authMechanism: "IAM", encryptionNote: "TLS", dataClassification: "pci", latencyBudgetMs: 10, throughputNote: "", notes: "", createdAt: "", updatedAt: "" },
  ],
  deploymentNodes: [],
  deploymentPlacements: [],
  runtimeFlows: [
    {
      id: "fl_1",
      key: "place_order",
      name: "Place Order",
      description: "Primary checkout path",
      boundedContextId: "bc_1",
      steps: [
        { id: "st_1", flowId: "fl_1", stepOrder: 1, stepLabel: "1", stepType: "sequential", sourceElementId: "el_gw", targetElementId: "el_ord", relationshipId: "rel_1", description: "Create order", conditionLabel: "", payloadSummary: "", failureModeNote: "", createdAt: "", updatedAt: "" },
        { id: "st_2", flowId: "fl_1", stepOrder: 2, stepLabel: "2", stepType: "sequential", sourceElementId: "el_ord", targetElementId: "el_db", relationshipId: "rel_2", description: "Persist row", conditionLabel: "", payloadSummary: "", failureModeNote: "", createdAt: "", updatedAt: "" },
      ],
      createdAt: "",
      updatedAt: "",
    },
  ],
  nfrs: [],
  capacityEstimates: [],
  adrs: [{ id: "adr_1", adrNumber: 1, title: "Use PostgreSQL", status: "accepted", context: "", decision: "Postgres", consequences: "", supersededByAdrId: null, linkedElementIds: ["el_db"], createdAt: "", updatedAt: "" }],
  views: [
    {
      id: "v_1",
      key: "containers",
      name: "Container View",
      viewType: "container",
      scopeElementId: "el_sys",
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "none",
      nodeCount: 3,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: "",
      updatedAt: "",
    },
  ],
};

describe("System Design Web Routing, Canvas State, Code View & Agent Helpers", () => {
  it("should parse and build #/system-design routes and preserve auth redirect next path", () => {
    const hash = buildSystemDesignHash("payments", {
      view: "code",
      diagramId: "v_1",
      elementId: "el_ord",
      inspector: "diagnostics",
      sessionId: "conv_1",
    });
    expect(hash).toBe("#/system-design/payments?view=code&diagram=v_1&element=el_ord&inspector=diagnostics&session=conv_1");

    const parsed = parseHashRoute(hash);
    expect(parsed).toEqual({
      page: "system-design",
      projectId: "payments",
      view: "code",
      diagramId: "v_1",
      elementId: "el_ord",
      inspector: "diagnostics",
      sessionId: "conv_1",
    });

    const redirect = resolveAuthRedirectHash(parsed, hash, false);
    expect(redirect).toContain("#/login?next=");
    expect(decodeURIComponent(redirect!)).toContain("/system-design/payments");
  });

  it("should compute semantic zoom density, 1/2-hop Focus Mode, perspectives, breadcrumbs, flow highlights, and Dagre layout", () => {
    expect(resolveEffectiveDensity("auto", 0.3, 10)).toBe("minimal");
    expect(resolveEffectiveDensity("auto", 0.6, 10)).toBe("compact");
    expect(resolveEffectiveDensity("auto", 1.0, 10)).toBe("full");
    expect(resolveEffectiveDensity("full", 0.2, 200)).toBe("full");

    const hop1 = computeFocusNeighborhood("el_gw", SAMPLE_MODEL.relationships, 1);
    expect([...hop1.elementIds].sort()).toEqual(["el_gw", "el_ord"]);
    const hop2 = computeFocusNeighborhood("el_gw", SAMPLE_MODEL.relationships, 2);
    expect([...hop2.elementIds].sort()).toEqual(["el_db", "el_gw", "el_ord"]);

    expect(resolvePerspectiveBadge(SAMPLE_MODEL.elements[1]!, "security", "Private VPC")).toBe("Zone: Private VPC");
    expect(resolvePerspectiveBadge(SAMPLE_MODEL.elements[1]!, "criticality")).toBe("Criticality: CRITICAL");
    expect(buildDrilldownBreadcrumbs(SAMPLE_MODEL, SAMPLE_MODEL.views[0]!)).toEqual([
      { id: "el_sys", name: "Payments System", kind: "system" },
    ]);

    const hl = resolveFlowHighlight(SAMPLE_MODEL.runtimeFlows[0]!, 0);
    expect(hl.activeStep?.stepOrder).toBe(1);
    expect([...hl.highlightedElementIds].sort()).toEqual(["el_gw", "el_ord"]);

    const layout = computeAutoLayout(SAMPLE_MODEL.elements, SAMPLE_MODEL.relationships, "LR");
    expect(layout.size).toBe(4);
    const svg = renderSystemDesignSvg("Test", SAMPLE_MODEL.elements, SAMPLE_MODEL.relationships, layout);
    expect(svg).toContain("<svg");
    expect(svg).toContain("Order Service");
  });

  it("should compute scoped code outline, Find-in-file count, download filename, fenced proposals, and clickable citations", () => {
    const sampleDsl = 'element api_gw "API Gateway"\nelement order_svc "Order Service"\nadr 1 "Use PostgreSQL"\n';
    const outline = buildCodeOutline(sampleDsl, SAMPLE_MODEL, new Set(["el_gw", "el_ord"]));
    expect(outline.filter((s) => s.kind === "element").map((s) => s.key)).toEqual(["api_gw", "order_svc"]);
    expect(countCodeMatches(sampleDsl, "element")).toBe(2);
    expect(buildScopedDownloadFilename("payments", "sdsl", "view", SAMPLE_MODEL.views[0]!)).toBe("payments-containers.sdsl");
    expect(buildScopedDownloadFilename("payments", "markdown", "full", SAMPLE_MODEL.views[0]!)).toBe("payments.md");

    const reply = [
      "Audit complete for [[element:api_gw]], [[flow:place_order]], and [[adr:1]].",
      "```system-design-proposal",
      JSON.stringify({ title: "Add Cache", rationale: "Reduce DB load", operations: [{ op: "create_element", key: "redis", name: "Redis", kind: "container", subtype: "cache" }] }),
      "```",
    ].join("\n");
    const citations = extractSdCitations(reply);
    expect(citations).toEqual([
      { kind: "element", ref: "api_gw" },
      { kind: "flow", ref: "place_order" },
      { kind: "adr", ref: "1" },
    ]);
    const fenced = extractFencedSdProposals(reply);
    expect(fenced.parseError).toBeNull();
    expect(fenced.proposals).toHaveLength(1);
    expect(fenced.proposals[0]?.operations).toHaveLength(1);
  });

  it("should pick facing handles without card overlap across all layout modes", () => {
    expect(pickSdFacingHandles({ x: 0, y: 0 }, { x: 400, y: 20 })).toEqual({
      sourceHandle: "out-right",
      targetHandle: "in-left",
    });
    expect(pickSdFacingHandles({ x: 400, y: 0 }, { x: 0, y: 20 })).toEqual({
      sourceHandle: "out-left",
      targetHandle: "in-right",
    });
    expect(pickSdFacingHandles({ x: 0, y: 0 }, { x: 10, y: 300 })).toEqual({
      sourceHandle: "out-bottom",
      targetHandle: "in-top",
    });

    for (const mode of ["LR", "TB", "tiered"] as const) {
      const layout = computeAutoLayout(SAMPLE_MODEL.elements, SAMPLE_MODEL.relationships, mode);
      const coords = [...layout.values()];
      for (let i = 0; i < coords.length; i++) {
        for (let j = i + 1; j < coords.length; j++) {
          const dx = Math.abs(coords[i]!.x - coords[j]!.x);
          const dy = Math.abs(coords[i]!.y - coords[j]!.y);
          expect(dx >= 272 || dy >= 156).toBe(true);
        }
      }
    }

    // Obstacle-aware edge routing: skip edge passing through a middle card must detour around it
    const routed = buildObstacleAwareEdgePath({
      sourceId: "edge",
      targetId: "identity",
      sourceX: 336,
      sourceY: 480,
      targetX: 1024,
      targetY: 480,
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      obstacles: [
        { id: "edge", x: 64, y: 400, width: 272, height: 160 },
        { id: "api", x: 544, y: 400, width: 272, height: 160 },
        { id: "identity", x: 1024, y: 400, width: 272, height: 160 },
      ],
    });
    expect(routed.wasDetoured).toBe(true);
    expect(routed.labelY < 400 || routed.labelY > 560).toBe(true);
  });

  it("should distribute card ports, separate shared detour lanes, and prevent label-to-label or arrowhead collisions", () => {
    // Reproduces the 2x2 dense service grid + cross-column skip connectors from real diagrams
    const obstacles: NodeBox[] = [
      { id: "identity", x: 64, y: 64, width: 272, height: 160 },
      { id: "platform", x: 64, y: 344, width: 272, height: 160 },
      { id: "queue", x: 560, y: 64, width: 272, height: 160 },
      { id: "redis", x: 560, y: 344, width: 272, height: 160 },
      { id: "db", x: 1056, y: 64, width: 272, height: 160 },
      { id: "kyc", x: 1056, y: 344, width: 272, height: 160 },
    ];

    const routed = routeAllSdEdges(
      [
        { id: "e_id_q", sourceId: "identity", targetId: "queue", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
        { id: "e_id_redis", sourceId: "identity", targetId: "redis", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
        { id: "e_id_db", sourceId: "identity", targetId: "db", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
        { id: "e_plat_q", sourceId: "platform", targetId: "queue", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
        { id: "e_plat_redis", sourceId: "platform", targetId: "redis", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
        { id: "e_plat_kyc", sourceId: "platform", targetId: "kyc", sourceSide: Position.Right, targetSide: Position.Left, labelWidth: 160 },
      ],
      obstacles,
    );

    expect(routed.size).toBe(6);

    // 1. Multiple edges leaving Identity Server's right side get distinct distributed Y ports ordered by target Y
    const idQ = routed.get("e_id_q")!;
    const idDb = routed.get("e_id_db")!;
    const idRedis = routed.get("e_id_redis")!;
    expect(idQ.sourceY).not.toBe(idRedis.sourceY);
    expect(idQ.sourceY).toBeLessThan(idRedis.sourceY);
    expect(Math.abs(idDb.sourceY - idQ.sourceY)).toBeGreaterThanOrEqual(16);

    // 2. Multiple skip edges detouring past middle cards must not share identical horizontal corridor Y
    const platKyc = routed.get("e_plat_kyc")!;
    expect(idDb.wasDetoured).toBe(true);
    expect(platKyc.wasDetoured).toBe(true);
    expect(idDb.labelY).not.toBe(platKyc.labelY);

    // 3. No two label pills should overlap each other, and no label pill should overlap a card
    const entries = [...routed.values()];
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i]!;
      for (const box of obstacles) {
        const overlapsCard =
          a.labelX - 80 < box.x + box.width &&
          a.labelX + 80 > box.x &&
          a.labelY - 13 < box.y + box.height &&
          a.labelY + 13 > box.y;
        expect(overlapsCard).toBe(false);
      }
      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j]!;
        const overlapsPill =
          Math.abs(a.labelX - b.labelX) < 160 && Math.abs(a.labelY - b.labelY) < 26;
        expect(overlapsPill).toBe(false);
      }
    }
  });

  it("should resolve automatic Spotlight state for card hover, connector hover, connector selection, and Focus Mode", () => {
    const resting = resolveSpotlightState({
      hoveredElementId: null,
      selectedElementId: null,
      hoveredEdgeId: null,
      selectedEdgeId: null,
      relationships: SAMPLE_MODEL.relationships,
    });
    expect(resting.isActive).toBe(false);

    // Hovering a specific edge takes priority over a selected card so you can trace that exact wire
    const edgeHover = resolveSpotlightState({
      hoveredElementId: null,
      selectedElementId: "el_gw",
      hoveredEdgeId: "rel_2",
      selectedEdgeId: null,
      relationships: SAMPLE_MODEL.relationships,
    });
    expect(edgeHover.isActive).toBe(true);
    expect([...edgeHover.relationshipIds]).toEqual(["rel_2"]);
    expect([...edgeHover.elementIds].sort()).toEqual(["el_db", "el_ord"]);

    // Hovering a card spotlights its 1-hop neighborhood and incident edges
    const nodeHover = resolveSpotlightState({
      hoveredElementId: "el_gw",
      selectedElementId: null,
      hoveredEdgeId: null,
      selectedEdgeId: null,
      relationships: SAMPLE_MODEL.relationships,
    });
    expect(nodeHover.isActive).toBe(true);
    expect([...nodeHover.relationshipIds]).toEqual(["rel_1"]);
    expect([...nodeHover.elementIds].sort()).toEqual(["el_gw", "el_ord"]);

    // 2-hop Focus Mode is preserved when nothing else is hovered
    const hop2 = computeFocusNeighborhood("el_gw", SAMPLE_MODEL.relationships, 2);
    const focusSpotlight = resolveSpotlightState({
      hoveredElementId: null,
      selectedElementId: "el_gw",
      hoveredEdgeId: null,
      selectedEdgeId: null,
      relationships: SAMPLE_MODEL.relationships,
      focusSet: hop2,
    });
    expect([...focusSpotlight.elementIds].sort()).toEqual(["el_db", "el_gw", "el_ord"]);
  });

  it("should allow fullscreen canvas shortcut only outside editable inputs and modifier chords", () => {
    expect(
      isCanvasShortcutEventAllowed({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        defaultPrevented: false,
        target: { tagName: "DIV" } as unknown as EventTarget,
      }),
    ).toBe(true);

    expect(
      isCanvasShortcutEventAllowed({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        defaultPrevented: false,
        target: { tagName: "INPUT" } as unknown as EventTarget,
      }),
    ).toBe(false);

    expect(
      isCanvasShortcutEventAllowed({
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        defaultPrevented: false,
        target: { tagName: "DIV", isContentEditable: true } as unknown as EventTarget,
      }),
    ).toBe(false);

    expect(
      isCanvasShortcutEventAllowed({
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        defaultPrevented: false,
        target: { tagName: "DIV" } as unknown as EventTarget,
      }),
    ).toBe(false);
  });

  it("should route wide TB hub fan-outs through bottom-to-top corridors without card overlap and filter by direction", () => {
    // Reproduces the exact hub-over-6-card row geometry from complex architectures
    const hub: NodeBox = { id: "hub", x: 740, y: 120, width: 272, height: 170 };
    const bottomRow: NodeBox[] = [
      { id: "payout", x: 40, y: 440, width: 272, height: 170 },
      { id: "pg", x: 380, y: 440, width: 272, height: 170 },
      { id: "search", x: 720, y: 440, width: 272, height: 170 },
      { id: "seq", x: 1060, y: 440, width: 272, height: 170 },
      { id: "notif", x: 1400, y: 440, width: 272, height: 170 },
      { id: "storage", x: 1740, y: 440, width: 272, height: 170 },
    ];
    const allBoxes: NodeBox[] = [hub, ...bottomRow];

    // Every bottom-row card should connect cleanly via out-bottom -> in-top
    for (const target of bottomRow) {
      expect(pickSdSmartHandles(hub, target, allBoxes)).toEqual({
        sourceHandle: "out-bottom",
        targetHandle: "in-top",
      });
    }

    // Route all 6 hub fan-out edges and verify ports are monotonic left-to-right & zero label overlaps
    const routed = routeAllSdEdges(
      bottomRow.map((t) => ({
        id: `hub_${t.id}`,
        sourceId: "hub",
        targetId: t.id,
        sourceSide: Position.Bottom,
        targetSide: Position.Top,
        labelWidth: 168,
        labelHeight: 26,
      })),
      allBoxes,
    );

    const xs = bottomRow.map((t) => routed.get(`hub_${t.id}`)!.sourceX);
    for (let i = 1; i < xs.length; i++) {
      expect(xs[i]!).toBeGreaterThan(xs[i - 1]!);
    }

    const entries = [...routed.values()];
    for (let i = 0; i < entries.length; i++) {
      const a = entries[i]!;
      for (const box of allBoxes) {
        const overlapsCard =
          a.labelX - 84 < box.x + box.width &&
          a.labelX + 84 > box.x &&
          a.labelY - 13 < box.y + box.height &&
          a.labelY + 13 > box.y;
        expect(overlapsCard).toBe(false);
      }
    }

    // Inbound vs Outbound direction filtering
    const inbound = computeFocusNeighborhood("el_ord", SAMPLE_MODEL.relationships, 1, "inbound");
    expect([...inbound.elementIds].sort()).toEqual(["el_gw", "el_ord"]);
    expect([...inbound.relationshipIds]).toEqual(["rel_1"]);

    const outbound = computeFocusNeighborhood("el_ord", SAMPLE_MODEL.relationships, 1, "outbound");
    expect([...outbound.elementIds].sort()).toEqual(["el_db", "el_ord"]);
    expect([...outbound.relationshipIds]).toEqual(["rel_2"]);
  });

  it("should compute PNG export bounds covering nodes, detour waypoints, and edge pills with safe adaptive scaling", () => {
    expect(computeSdCanvasExportBounds([], [])).toBeNull();

    const bounds = computeSdCanvasExportBounds(
      [
        { id: "n1", type: "sdElement", position: { x: 100, y: 120 }, measured: { width: 268, height: 150 }, data: {} },
        { id: "n2", type: "sdElement", position: { x: 520, y: 120 }, measured: { width: 268, height: 150 }, data: {} },
      ],
      [
        {
          routed: {
            path: "M 234 270 L 234 340 L 654 340 L 654 270",
            labelX: 444,
            labelY: 340,
            sourceX: 234,
            sourceY: 270,
            targetX: 654,
            targetY: 270,
            wasDetoured: true,
            points: [
              { x: 234, y: 270 },
              { x: 234, y: 340 },
              { x: 654, y: 340 },
              { x: 654, y: 270 },
            ],
          },
          labelWidth: 180,
          labelHeight: 28,
        },
      ],
      64,
    );

    expect(bounds).not.toBeNull();
    // Bottom extends to cover the detour wire at y=340 + pill/margin, not just card bottom at y=270
    expect(bounds!.minX).toBe(100);
    expect(bounds!.minY).toBe(120);
    expect(bounds!.maxX).toBe(788);
    expect(bounds!.maxY).toBeGreaterThanOrEqual(354);
    expect(bounds!.offsetX).toBe(-36);
    expect(bounds!.offsetY).toBe(-56);

    // Normal canvases use full 3x Retina/print DPI
    expect(computeAdaptiveExportScale(1400, 900, 3)).toBe(3);
    // Huge canvases clamp safely below max side (12k) and max area (64MP)
    const clamped = computeAdaptiveExportScale(8000, 6000, 3);
    expect(clamped).toBeLessThan(3);
    expect(clamped * 8000).toBeLessThanOrEqual(12_000);
    expect(clamped * 8000 * clamped * 6000).toBeLessThanOrEqual(64_000_000);
  });

  it("should insert upward semicircular SVG bridge hops where orthogonal edges cross", () => {
    // Left-to-right horizontal wire crossing a vertical wire at x=200
    const lrPath = buildRoundedOrthogonalPath(
      [
        { x: 100, y: 150 },
        { x: 300, y: 150 },
      ],
      12,
      [{ x: 200, minY: 50, maxY: 250 }],
    );
    expect(lrPath).toContain("L 195.5 150 A 4.5 4.5 0 0 1 204.5 150");

    // Right-to-left horizontal wire crossing a vertical wire at x=200 (still arches upward via sweep=0)
    const rlPath = buildRoundedOrthogonalPath(
      [
        { x: 300, y: 150 },
        { x: 100, y: 150 },
      ],
      12,
      [{ x: 200, minY: 50, maxY: 250 }],
    );
    expect(rlPath).toContain("L 204.5 150 A 4.5 4.5 0 0 0 195.5 150");

    // End-to-end batch routing with crossing edges emits a bridge arc on the horizontal crossing
    const boxes: NodeBox[] = [
      { id: "left", x: 0, y: 200, width: 200, height: 100 },
      { id: "right", x: 500, y: 200, width: 200, height: 100 },
      { id: "top", x: 250, y: 0, width: 200, height: 100 },
      { id: "bottom", x: 250, y: 400, width: 200, height: 100 },
    ];
    const routed = routeAllSdEdges(
      [
        { id: "horiz", sourceId: "left", targetId: "right", sourceSide: Position.Right, targetSide: Position.Left },
        { id: "vert", sourceId: "top", targetId: "bottom", sourceSide: Position.Bottom, targetSide: Position.Top },
      ],
      boxes,
    );
    expect(routed.get("horiz")!.path).toMatch(/A \d+(?:\.\d+)? \d+(?:\.\d+)? 0 0 [01]/);
    expect(routed.get("horiz")!.bridgesPath).toMatch(/^M \d+(?:\.\d+)? \d+(?:\.\d+)? A 4\.5 4\.5 0 0 1/);
    expect(routed.get("vert")!.path).not.toContain(" A ");
    expect(routed.get("vert")!.bridgesPath).toBeUndefined();
  });

  it("should clamp bend radius locally so adjacent-lane crossings near corners still emit bridge hops", () => {
    // Adjacent 16px vertical lane crossing right before a left-to-right -> upward bend
    const arcsLr: string[] = [];
    const lrBendPath = buildRoundedOrthogonalPath(
      [
        { x: 0, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 0 },
      ],
      12,
      [{ x: 184, minY: 0, maxY: 166 }],
      arcsLr,
    );
    expect(lrBendPath).toContain("L 179.5 150 A 4.5 4.5 0 0 1 188.5 150");
    expect(lrBendPath).toContain("L 190.5 150 Q 200 150 200 140.5");
    expect(arcsLr).toEqual(["M 179.5 150 A 4.5 4.5 0 0 1 188.5 150"]);

    // Right-to-left port stub bending down with a crossing vertical 16px from the bend
    const arcsRl: string[] = [];
    const rlStubPath = buildRoundedOrthogonalPath(
      [
        { x: 242, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 300 },
      ],
      12,
      [{ x: 216, minY: 128, maxY: 316 }],
      arcsRl,
    );
    expect(rlStubPath).toContain("L 220.5 150 A 4.5 4.5 0 0 0 211.5 150");
    expect(rlStubPath).toContain("L 209.5 150 Q 200 150 200 159.5");
    expect(arcsRl).toEqual(["M 211.5 150 A 4.5 4.5 0 0 1 220.5 150"]);

    // Compressed 10px corridor (MIN_WIRE_GAP) still emits a 4px hop while keeping a 4px rounded bend
    const arcsTight: string[] = [];
    const tightPath = buildRoundedOrthogonalPath(
      [
        { x: 0, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 0 },
      ],
      12,
      [{ x: 190, minY: 0, maxY: 166 }],
      arcsTight,
    );
    expect(tightPath).toContain("L 186 150 A 4 4 0 0 1 194 150");
    expect(tightPath).toContain("L 196 150 Q 200 150 200 146");
    expect(arcsTight).toEqual(["M 186 150 A 4 4 0 0 1 194 150"]);

    // Unrelated bend with no nearby crossing preserves full 12px corner radius
    const clearPath = buildRoundedOrthogonalPath(
      [
        { x: 0, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 0 },
      ],
      12,
      [{ x: 100, minY: 0, maxY: 166 }],
    );
    expect(clearPath).toContain("L 188 150 Q 200 150 200 138");

    // Crossing too close (< 9.5px) to fit even a minimum hop + bend leaves the 12px bend intact
    const tooClosePath = buildRoundedOrthogonalPath(
      [
        { x: 0, y: 150 },
        { x: 200, y: 150 },
        { x: 200, y: 0 },
      ],
      12,
      [{ x: 194, minY: 0, maxY: 166 }],
    );
    expect(tooClosePath).not.toContain(" A ");
    expect(tooClosePath).toContain("L 188 150 Q 200 150 200 138");
  });

  it("should produce zero-overlap coordinates across all sync and ELK arrangement modes", async () => {
    const modes: SdLayoutMode[] = [
      "LR",
      "TB",
      "tiered",
      "tiered_tb",
      "trust_zone",
      "bounded_context",
      "radial",
      "grid",
      "elk_layered",
      "elk_stress",
    ];
    const context = {
      trustBoundaries: SAMPLE_MODEL.trustBoundaries,
      boundedContexts: SAMPLE_MODEL.boundedContexts,
    };

    for (const mode of modes) {
      const positions = await computeAutoLayoutAsync(
        SAMPLE_MODEL.elements,
        SAMPLE_MODEL.relationships,
        mode,
        context,
      );
      expect(positions.size).toBe(SAMPLE_MODEL.elements.length);

      const rects = [...positions.values()].map((p) => ({
        x: p.x,
        y: p.y,
        w: SD_CARD_WIDTH,
        h: SD_CARD_HEIGHT,
      }));
      for (const r of rects) {
        expect(Number.isFinite(r.x)).toBe(true);
        expect(Number.isFinite(r.y)).toBe(true);
      }
      // Verify zero card-to-card overlap in every single layout mode
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i]!;
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j]!;
          const overlaps =
            a.x < b.x + b.w &&
            a.x + a.w > b.x &&
            a.y < b.y + b.h &&
            a.y + a.h > b.y;
          expect(overlaps, `overlap detected in mode ${mode}`).toBe(false);
        }
      }
    }

    // Horizontal Architecture Tiers places Edge Gateway above Order Service above Orders DB
    const tieredTb = computeAutoLayout(SAMPLE_MODEL.elements, SAMPLE_MODEL.relationships, "tiered_tb");
    expect(tieredTb.get("el_gw")!.y).toBeLessThan(tieredTb.get("el_ord")!.y);
    expect(tieredTb.get("el_ord")!.y).toBeLessThan(tieredTb.get("el_db")!.y);
  });

  it("should hide connector label pills completely in none mode and show only on hover/focus in hover mode", () => {
    // "none" always hides pills even when focused, active, badged, or crossing a trust boundary
    expect(
      shouldShowSdEdgeLabelPill({
        labelMode: "none",
        hasLabelContent: true,
        isFocusedEdge: true,
        isActive: true,
        isDimmed: false,
        hasBadges: true,
        crossesTrustBoundary: true,
      }),
    ).toBe(false);

    // "hover" hides at rest, shows when active/hovered or focused
    expect(
      shouldShowSdEdgeLabelPill({
        labelMode: "hover",
        hasLabelContent: true,
        isFocusedEdge: false,
        isActive: false,
        isDimmed: false,
        hasBadges: false,
        crossesTrustBoundary: false,
      }),
    ).toBe(false);
    expect(
      shouldShowSdEdgeLabelPill({
        labelMode: "hover",
        hasLabelContent: true,
        isFocusedEdge: false,
        isActive: true,
        isDimmed: false,
        hasBadges: false,
        crossesTrustBoundary: false,
      }),
    ).toBe(true);

    // "compact" shows at rest when not dimmed
    expect(
      shouldShowSdEdgeLabelPill({
        labelMode: "compact",
        hasLabelContent: true,
        isFocusedEdge: false,
        isActive: false,
        isDimmed: false,
        hasBadges: false,
        crossesTrustBoundary: false,
      }),
    ).toBe(true);
  });

  it("should guarantee zero collinear connector collapses across all 10 layout arrangements on a dense hub-and-spoke graph", async () => {
    const mkEl = (
      id: string,
      name: string,
      kind: "actor" | "container" | "external_system",
      subtype: "default" | "web_app" | "api_gateway" | "service" | "worker" | "queue" | "cache" | "database" | "object_storage",
      trustBoundaryId: string | null,
      boundedContextId: string | null,
    ) => ({
      id,
      key: id,
      name,
      kind,
      subtype,
      parentElementId: null,
      technology: "",
      responsibility: "",
      notes: "",
      owner: "",
      criticality: "high" as const,
      trustBoundaryId,
      boundedContextId,
      tags: [],
      createdAt: "",
      updatedAt: "",
    });

    const denseElements = [
      mkEl("actor_merch", "Merchant", "actor", "default", null, null),
      mkEl("actor_ops", "Platform Ops", "actor", "default", null, null),
      mkEl("web_app", "Web App", "container", "web_app", "tb_dmz", "bc_portal"),
      mkEl("api_gw", "API Gateway", "container", "api_gateway", "tb_dmz", "bc_portal"),
      mkEl("core_srv", "Core Platform Server", "container", "service", "tb_core", "bc_core"),
      mkEl("pay_srv", "Payments Server", "container", "service", "tb_core", "bc_pay"),
      mkEl("kyc_worker", "KYC Worker", "container", "worker", "tb_core", "bc_core"),
      mkEl("notif_worker", "Notification Worker", "container", "worker", "tb_core", "bc_notify"),
      mkEl("redis", "Redis Cache", "container", "cache", "tb_data", "bc_core"),
      mkEl("sqs", "Event Queue", "container", "queue", "tb_core", "bc_notify"),
      mkEl("core_db", "Core Postgres", "container", "database", "tb_data", "bc_core"),
      mkEl("pay_db", "Payments Postgres", "container", "database", "tb_data", "bc_pay"),
      mkEl("s3", "Document Storage", "container", "object_storage", "tb_data", "bc_core"),
      mkEl("ext_kyc", "External KYC Provider", "external_system", "default", "tb_ext", null),
    ];

    const pairs: Array<[string, string]> = [
      ["actor_merch", "web_app"],
      ["actor_ops", "web_app"],
      ["actor_ops", "api_gw"],
      ["web_app", "api_gw"],
      ["api_gw", "core_srv"],
      ["api_gw", "pay_srv"],
      ["core_srv", "pay_srv"],
      ["pay_srv", "core_srv"],
      ["core_srv", "redis"],
      ["core_srv", "core_db"],
      ["core_srv", "s3"],
      ["core_srv", "sqs"],
      ["core_srv", "kyc_worker"],
      ["pay_srv", "pay_db"],
      ["pay_srv", "redis"],
      ["pay_srv", "sqs"],
      ["kyc_worker", "core_db"],
      ["kyc_worker", "s3"],
      ["kyc_worker", "ext_kyc"],
      ["kyc_worker", "sqs"],
      ["sqs", "notif_worker"],
      ["notif_worker", "core_db"],
      ["web_app", "s3"],
      ["api_gw", "redis"],
    ];

    const denseRels = pairs.map(([src, tgt], idx) => ({
      id: `rel_${idx}`,
      key: `rel_${idx}`,
      sourceElementId: src,
      targetElementId: tgt,
      label: `Calls ${idx}`,
      protocol: "HTTPS",
      communicationMode: idx % 3 === 0 ? ("async" as const) : ("sync" as const),
      authMechanism: "",
      encryptionNote: "",
      dataClassification: "internal" as const,
      latencyBudgetMs: null,
      throughputNote: "",
      notes: "",
      createdAt: "",
      updatedAt: "",
    }));

    const context = {
      trustBoundaries: [
        { id: "tb_dmz", key: "dmz", name: "DMZ", securityTier: "dmz" as const, description: "", colorToken: "amber", createdAt: "", updatedAt: "" },
        { id: "tb_core", key: "core", name: "Core VPC", securityTier: "internal" as const, description: "", colorToken: "blue", createdAt: "", updatedAt: "" },
        { id: "tb_data", key: "data", name: "Data Tier", securityTier: "restricted" as const, description: "", colorToken: "red", createdAt: "", updatedAt: "" },
        { id: "tb_ext", key: "ext", name: "External", securityTier: "external" as const, description: "", colorToken: "slate", createdAt: "", updatedAt: "" },
      ],
      boundedContexts: [
        { id: "bc_portal", key: "portal", name: "Portal", description: "", owner: "", colorToken: "blue", createdAt: "", updatedAt: "" },
        { id: "bc_core", key: "core", name: "Core", description: "", owner: "", colorToken: "teal", createdAt: "", updatedAt: "" },
        { id: "bc_pay", key: "pay", name: "Payments", description: "", owner: "", colorToken: "purple", createdAt: "", updatedAt: "" },
        { id: "bc_notify", key: "notify", name: "Notifications", description: "", owner: "", colorToken: "amber", createdAt: "", updatedAt: "" },
      ],
    };

    const handleToPos = (h: string): Position =>
      h.endsWith("left") ? Position.Left : h.endsWith("right") ? Position.Right : h.endsWith("top") ? Position.Top : Position.Bottom;

    const modes: SdLayoutMode[] = [
      "LR",
      "TB",
      "tiered",
      "tiered_tb",
      "trust_zone",
      "bounded_context",
      "radial",
      "grid",
      "elk_layered",
      "elk_stress",
    ];

    for (const mode of modes) {
      const positions = await computeAutoLayoutAsync(denseElements, denseRels, mode, context);
      const boxes: NodeBox[] = denseElements.map((el) => {
        const pos = positions.get(el.id)!;
        return { id: el.id, x: pos.x, y: pos.y, width: SD_CARD_WIDTH, height: SD_CARD_HEIGHT };
      });
      const boxById = new Map(boxes.map((b) => [b.id, b]));
      const inputs = denseRels.map((rel) => {
        const handles = pickSdSmartHandles(boxById.get(rel.sourceElementId)!, boxById.get(rel.targetElementId)!, boxes);
        return {
          id: rel.id,
          sourceId: rel.sourceElementId,
          targetId: rel.targetElementId,
          sourceSide: handleToPos(handles.sourceHandle),
          targetSide: handleToPos(handles.targetHandle),
          hasLabel: false,
        };
      });

      const routed = routeAllSdEdges(inputs, boxes);
      const collapses = findCollinearEdgeOverlaps(routed, 6);
      expect(collapses, `collinear connector overlap in mode ${mode}: ${JSON.stringify(collapses)}`).toEqual([]);
      const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
      expect(cardHits, `connector crossed a card in mode ${mode}: ${JSON.stringify(cardHits)}`).toEqual([]);
    }
  });

  it("should never route connector lines across any architecture card body in tight corridors or widened detours", () => {
    // 1. Tight vertical corridor (42px gap < 2 * CHANNEL_CLEARANCE) between two stacked cards + widened horizontal detour
    const tightBoxes: NodeBox[] = [
      { id: "src", x: 0, y: 120, width: 268, height: 150 },
      { id: "db_top", x: 360, y: 80, width: 268, height: 180 }, // tall card with perspective badge
      { id: "db_bot", x: 360, y: 302, width: 268, height: 160 }, // only 42px below db_top
      { id: "tgt_r", x: 720, y: 140, width: 268, height: 150 },
      { id: "tgt_b", x: 720, y: 320, width: 268, height: 150 },
    ];
    const tightInputs = [
      { id: "e1", sourceId: "src", targetId: "tgt_r", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "e2", sourceId: "src", targetId: "tgt_b", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "e3", sourceId: "src", targetId: "db_top", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "e4", sourceId: "tgt_r", targetId: "src", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "e5", sourceId: "tgt_b", targetId: "db_top", sourceSide: Position.Left, targetSide: Position.Right, hasLabel: false },
    ];
    const tightRouted = routeAllSdEdges(tightInputs, tightBoxes);
    expect(findEdgeCardIntersections(tightRouted, tightInputs, tightBoxes, 0)).toEqual([]);

    // 2. Crowded multi-lane fan-out + backward wrap-around past obstacle cards
    const crowdedBoxes: NodeBox[] = [
      { id: "hub", x: 0, y: 240, width: 268, height: 160 },
      { id: "mid_1", x: 360, y: 40, width: 268, height: 180 },
      { id: "mid_2", x: 360, y: 256, width: 268, height: 180 },
      { id: "mid_3", x: 360, y: 472, width: 268, height: 180 },
      { id: "far_1", x: 720, y: 120, width: 268, height: 160 },
      { id: "far_2", x: 720, y: 360, width: 268, height: 160 },
    ];
    const crowdedInputs = [
      { id: "c1", sourceId: "hub", targetId: "far_1", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "c2", sourceId: "hub", targetId: "far_2", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "c3", sourceId: "far_1", targetId: "hub", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "c4", sourceId: "far_2", targetId: "hub", sourceSide: Position.Right, targetSide: Position.Left, hasLabel: false },
      { id: "c5", sourceId: "mid_1", targetId: "mid_3", sourceSide: Position.Bottom, targetSide: Position.Top, hasLabel: false },
      { id: "c6", sourceId: "mid_3", targetId: "mid_1", sourceSide: Position.Bottom, targetSide: Position.Top, hasLabel: false },
    ];
    const crowdedRouted = routeAllSdEdges(crowdedInputs, crowdedBoxes);
    expect(findEdgeCardIntersections(crowdedRouted, crowdedInputs, crowdedBoxes, 0)).toEqual([]);
  });

  it("should align every connector dash pattern cycle with SD_EDGE_DASH_LOOP_PERIOD for seamless infinite animation", () => {
    for (const [mode, pattern] of Object.entries(SD_EDGE_DASH_PATTERNS)) {
      const cycleSum = pattern
        .trim()
        .split(/\s+/)
        .map(Number)
        .reduce((acc, n) => acc + n, 0);
      expect(cycleSum, `${mode} dash cycle sum`).toBeGreaterThan(0);
      expect(
        SD_EDGE_DASH_LOOP_PERIOD % cycleSum,
        `${mode} pattern "${pattern}" (cycle ${cycleSum}) must divide loop offset ${SD_EDGE_DASH_LOOP_PERIOD}`,
      ).toBe(0);
    }
  });

  it("should produce valid orthogonal SVG paths in O(1) via routeFastDragEdge for smooth 60fps card dragging", () => {
    const src: NodeBox = { id: "a", x: 100, y: 100, width: SD_CARD_WIDTH, height: SD_CARD_HEIGHT };
    const tgt: NodeBox = { id: "b", x: 520, y: 260, width: SD_CARD_WIDTH, height: SD_CARD_HEIGHT };
    const fast = routeFastDragEdge({
      sourceBox: src,
      targetBox: tgt,
      sourceSide: Position.Right,
      targetSide: Position.Left,
    });
    expect(fast.path.startsWith("M ")).toBe(true);
    expect(fast.sourceX).toBe(src.x + src.width);
    expect(fast.targetX).toBe(tgt.x);
    expect(fast.points.length).toBe(4);

    // Self-loop & backward wrap also return valid SVG paths
    const wrap = routeFastDragEdge({
      sourceBox: tgt,
      targetBox: src,
      sourceSide: Position.Right,
      targetSide: Position.Left,
    });
    expect(wrap.path.startsWith("M ")).toBe(true);
    expect(wrap.wasDetoured).toBe(true);
  });
});
