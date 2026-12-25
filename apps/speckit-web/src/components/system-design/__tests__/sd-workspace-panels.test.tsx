import { Theme } from "@astryxdesign/core/theme";
import type { BrowserSystemDesignClient, CanonicalSystemDesignDocument, SdDiagnostic, SdProposalDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SettingsDialog } from "../../settings/settings-dialog";
import { SdAgentPanel } from "../sd-agent-panel";
import { SdCanvas } from "../sd-canvas";
import { SdCatalogTable } from "../sd-catalog-table";
import { SdDiagnosticsPanel } from "../sd-diagnostics-panel";
import { SdElementInspector } from "../sd-element-inspector";
import { SdFlowsPanel } from "../sd-flows-panel";
import { SdGovernancePanel } from "../sd-governance-panel";
import { SdMermaidCanvas } from "../sd-mermaid-canvas";
import { SdPage } from "../sd-page";
import { SdProposalReview } from "../sd-proposal-review";
import { SdTopBar } from "../sd-top-bar";
import { createViewSaveSequencer } from "../use-sd-workspace";

const wrap = (node: React.ReactNode) =>
  renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );

const MODEL: CanonicalSystemDesignDocument = {
  projectId: "demo",
  name: "Demo Platform",
  description: "",
  revision: 2,
  boundedContexts: [],
  trustBoundaries: [],
  elements: [
    {
      id: "el_1",
      key: "order_svc",
      name: "Order Service",
      kind: "container",
      subtype: "service",
      parentElementId: null,
      boundedContextId: null,
      trustBoundaryId: null,
      technology: "Go",
      responsibility: "Handles orders",
      owner: "Orders Team",
      criticality: "critical",
      tags: ["core"],
      notes: "",
      createdAt: "",
      updatedAt: "",
    },
  ],
  relationships: [],
  deploymentNodes: [],
  deploymentPlacements: [],
  runtimeFlows: [],
  nfrs: [
    {
      id: "nfr_1",
      key: "nfr_lat",
      category: "latency",
      title: "Checkout P99",
      targetMetric: "< 250ms",
      priority: "must",
      rationale: "UX SLA",
      verificationApproach: "k6",
      linkedElementIds: ["el_1"],
      createdAt: "",
      updatedAt: "",
    },
  ],
  capacityEstimates: [
    {
      id: "cap_1",
      key: "cap_1",
      name: "Orders Traffic",
      dau: 1_000_000,
      requestsPerUserPerDay: 10,
      readWriteRatio: "10:1",
      peakMultiplier: 3,
      avgRequestKb: 2,
      avgResponseKb: 10,
      avgRecordKb: 4,
      retentionYears: 5,
      cacheHotRatio: 0.2,
      computedAvgRps: 115.74,
      computedPeakRps: 347.22,
      computedIngressMbps: 5.56,
      computedEgressMbps: 27.78,
      computedDailyStorageGb: 3.47,
      computedTotalStorageGb: 6332.75,
      computedCacheGb: 0.69,
      notes: "",
      createdAt: "",
      updatedAt: "",
    },
  ],
  adrs: [
    {
      id: "adr_1",
      adrNumber: 1,
      title: "Adopt Go for Order Service",
      status: "accepted",
      context: "High throughput",
      decision: "Use Go",
      consequences: "Fast GC",
      supersededByAdrId: null,
      linkedElementIds: ["el_1"],
      createdAt: "",
      updatedAt: "",
    },
  ],
  views: [],
};

describe("System Design UI Components (SSR Accessibility & Parity)", () => {
  it("should render System Design Service URL field inside Studio Settings Connection panel", () => {
    const html = wrap(
      <SettingsDialog
        isOpen
        onOpenChange={vi.fn()}
        colorMode="light"
        onColorModeChange={vi.fn()}
        chatWidth="default"
        onChatWidthChange={vi.fn()}
        isAutoTitleEnabled
        onAutoTitleEnabledChange={vi.fn()}
        serverUrl=""
        gatewayUrl=""
        sandboxUrl=""
        erdUrl=""
        systemDesignUrl="http://localhost:8769"
        token="tok"
        onSaveConnection={vi.fn()}
        initialSection="connection"
      />,
    );
    expect(html).toContain("System Design service");
    expect(html).toContain('value="http://localhost:8769"');
  });

  it("should render Catalog, Detail Inspector, Governance, Diagnostics, and Human-Gated Proposal Review panels", () => {
    const catalogHtml = wrap(
      <SdCatalogTable model={MODEL} searchQuery="" selectedElementId="el_1" onSelectElement={vi.fn()} />,
    );
    expect(catalogHtml).toContain("Order Service");
    expect(catalogHtml).toContain("critical");

    const inspectorHtml = wrap(
      <SdElementInspector
        model={MODEL}
        selectedElementId="el_1"
        diagnostics={[]}
        isReadonly={false}
        onSelectElement={vi.fn()}
        onApplyOperations={vi.fn()}
        onRequestDeleteElement={vi.fn()}
      />,
    );
    expect(inspectorHtml).toContain("Order Service");
    expect(inspectorHtml).toContain("Architecture DSL Preview");

    const govHtml = wrap(
      <SdGovernancePanel
        model={MODEL}
        isReadonly={false}
        onApplyOperations={vi.fn()}
        onSelectElement={vi.fn()}
      />,
    );
    expect(govHtml).toContain("Checkout P99");
    expect(govHtml).toContain("ADRs (1)");

    const diags: SdDiagnostic[] = [
      {
        id: "d1",
        code: "CRITICAL_SPOF",
        severity: "warning",
        message: "Order Service lacks redundancy.",
        entityType: "element",
        entityId: "el_1",
        suggestion: "Add 2+ replicas.",
      },
    ];
    const diagHtml = wrap(
      <SdDiagnosticsPanel diagnostics={diags} summary={{ errors: 0, warnings: 1 }} onJumpToElement={vi.fn()} />,
    );
    expect(diagHtml).toContain("CRITICAL_SPOF");
    expect(diagHtml).toContain("Inspect");

    const proposals: SdProposalDocument[] = [
      {
        id: "prop_1",
        projectId: "demo",
        conversationId: null,
        sessionId: null,
        title: "Add Redis Cache",
        rationale: "Reduce DB read latency",
        source: "mcp_agent",
        baseRevision: 2,
        status: "pending",
        operations: [{ op: "create_element", key: "redis", name: "Redis Cache", kind: "container", subtype: "cache" }],
        validation: {
          valid: true,
          errors: [],
          warnings: [],
          postApplyDiagnosticsSummary: { errors: 0, warnings: 0 },
          diagnosticsDelta: { errorsDelta: 0, warningsDelta: 0 },
        },
        blastRadius: {
          isDestructive: false,
          affectedElementKeys: [],
          affectedRelationshipKeys: [],
          affectedViewKeys: [],
          affectedFlowKeys: [],
          affectedDeploymentNodeKeys: [],
          affectedNfrKeys: [],
          affectedAdrNumbers: [],
          summary: "Non-destructive",
        },
        appliedRevision: null,
        createdAt: "",
        updatedAt: "",
      },
    ];
    const propHtml = wrap(
      <SdProposalReview proposals={proposals} isReadonly={false} onApply={vi.fn()} onReject={vi.fn()} />,
    );
    expect(propHtml).toContain("Add Redis Cache");
    expect(propHtml).toContain("Approve &amp; Apply (1)");
  });

  it("should render left catalog and right inspector show/hide toggles in SdTopBar", () => {
    const shownHtml = wrap(
      <SdTopBar
        model={MODEL}
        activeView={null}
        viewMode="canvas"
        diagnosticsSummary={{ errors: 0, warnings: 0 }}
        pendingProposalCount={0}
        canUndo={false}
        canRedo={false}
        isReadonly={false}
        isCatalogVisible
        onToggleCatalog={vi.fn()}
        isInspectorVisible
        onToggleInspector={vi.fn()}
        onSelectView={vi.fn()}
        onSelectViewMode={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onOpenNewElement={vi.fn()}
        onOpenNewView={vi.fn()}
        onOpenImport={vi.fn()}
        onOpenExport={vi.fn()}
        onSelectElement={vi.fn()}
        onResetDrilldown={vi.fn()}
      />,
    );
    expect(shownHtml).toContain("Hide catalog panel");
    expect(shownHtml).toContain("Hide inspector panel");

    const hiddenHtml = wrap(
      <SdTopBar
        model={MODEL}
        activeView={null}
        viewMode="canvas"
        diagnosticsSummary={{ errors: 0, warnings: 0 }}
        pendingProposalCount={0}
        canUndo={false}
        canRedo={false}
        isReadonly={false}
        isCatalogVisible={false}
        onToggleCatalog={vi.fn()}
        isInspectorVisible={false}
        onToggleInspector={vi.fn()}
        onSelectView={vi.fn()}
        onSelectViewMode={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onOpenNewElement={vi.fn()}
        onOpenNewView={vi.fn()}
        onOpenImport={vi.fn()}
        onOpenExport={vi.fn()}
        onSelectElement={vi.fn()}
        onResetDrilldown={vi.fn()}
      />,
    );
    expect(hiddenHtml).toContain("Show catalog panel");
    expect(hiddenHtml).toContain("Show inspector panel");
  });

  it("should render loading spinner instead of flashing error banner on initial System Design page load", () => {
    const mockClient = {
      getSystemDesignModel: vi.fn(),
      getSystemDesignDiagnostics: vi.fn(),
      listSystemDesignProposals: vi.fn(),
      listSystemDesignSnapshots: vi.fn(),
    } as unknown as BrowserSystemDesignClient;

    const initialHtml = wrap(
      <SdPage
        client={mockClient}
        gateway={null}
        projects={[]}
        projectId="demo"
        isReadonly={false}
        onProjectsChanged={vi.fn()}
      />,
    );

    expect(initialHtml).toContain("Loading System Design project");
    expect(initialHtml).not.toContain("Unable to load System Design project");
  });

  it("should wrap pending proposals inside a max-height Astryx ScrollableArea in the composer drawer", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    });
    try {
      const mockClient = {
        listSystemDesignConversations: vi.fn(async () => ({ ok: true, conversations: [] })),
      } as unknown as BrowserSystemDesignClient;
      const pendingProposal: SdProposalDocument = {
        id: "prop_scroll",
        projectId: "demo",
        conversationId: null,
        sessionId: null,
        source: "mcp_agent",
        title: "Consolidate Commission Ledger",
        rationale: "Single DB per server",
        status: "pending",
        baseRevision: 2,
        operations: [{ op: "delete_element", keyOrId: "ledger_db" }],
        validation: {
          valid: true,
          errors: [],
          warnings: [],
          postApplyDiagnosticsSummary: { errors: 0, warnings: 0 },
          diagnosticsDelta: { errorsDelta: 0, warningsDelta: 0 },
        },
        blastRadius: {
          isDestructive: true,
          affectedElementKeys: ["ledger_db"],
          affectedRelationshipKeys: [],
          affectedViewKeys: [],
          affectedFlowKeys: [],
          affectedDeploymentNodeKeys: [],
          affectedNfrKeys: [],
          affectedAdrNumbers: [],
          summary: "Destructive change affecting 1 element(s).",
        },
        appliedRevision: null,
        createdAt: "",
        updatedAt: "",
      };

      const html = wrap(
        <SdAgentPanel
          client={mockClient}
          gateway={null}
          projectId="demo"
          model={MODEL}
          activeView={null}
          selectedElementId={null}
          proposals={[pendingProposal]}
          layout="sidebar"
          isReadonly={false}
          onProposalsChanged={vi.fn(async () => {})}
          onApplyProposal={vi.fn(async () => {})}
          onRejectProposal={vi.fn(async () => {})}
          onJumpToElement={vi.fn()}
          onJumpToFlow={vi.fn()}
          onJumpToAdr={vi.fn()}
        />,
      );

      expect(html).toContain("astryx-scrollable-area");
      expect(html).toContain("Pending architecture proposals");
      expect(html).toContain("max-height:min(360px, 42vh)");
      expect(html).toContain("Consolidate Commission Ledger");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("should render SdCanvas Mermaid view mode switcher and SdMermaidCanvas viewport", () => {
    const mermaidCanvasHtml = wrap(
      <SdMermaidCanvas
        code={'flowchart LR\n  order_svc("Order Service")\n'}
        structureKey="v1:2:flowchart:LR"
        nodeIdToElementId={{ order_svc: "el_1" }}
        elementCount={1}
        isSourceVisible={false}
        fitRequestVersion={0}
        onSelectElement={vi.fn()}
      />,
    );
    expect(mermaidCanvasHtml).toContain("sk-mermaid-viewport--fill");
    expect(mermaidCanvasHtml).toContain('aria-label="Mermaid diagram zoom controls"');

    const sourceHtml = wrap(
      <SdMermaidCanvas
        code={'flowchart LR\n  order_svc("Order Service")\n'}
        structureKey="v1:2:flowchart:LR"
        nodeIdToElementId={{ order_svc: "el_1" }}
        elementCount={1}
        isSourceVisible={true}
        fitRequestVersion={0}
        onSelectElement={vi.fn()}
      />,
    );
    expect(sourceHtml).toContain("flowchart LR");
    expect(sourceHtml).toContain("order_svc");

    const canvasInMermaidModeHtml = wrap(
      <SdCanvas
        model={MODEL}
        activeView={MODEL.views[0] ?? null}
        diagnostics={[]}
        selectedElementId={null}
        isReadonly={false}
        initialRenderer="mermaid"
        onSelectElement={vi.fn()}
        onDrillDown={vi.fn()}
        onSaveViewLayout={vi.fn(async () => {})}
        onApplyOperations={vi.fn(async () => {})}
      />,
    );
    expect(canvasInMermaidModeHtml).toContain("Canvas");
    expect(canvasInMermaidModeHtml).toContain("Mermaid");
    expect(canvasInMermaidModeHtml).toContain("sk-mermaid-viewport--fill");
    expect(canvasInMermaidModeHtml).toContain("View Mermaid source");
    expect(canvasInMermaidModeHtml).toContain("Copy Mermaid source");
    expect(canvasInMermaidModeHtml).toContain("Download Mermaid SVG");
    expect(canvasInMermaidModeHtml).toContain("Export high-res PNG");

    const canvasInteractiveHtml = wrap(
      <SdCanvas
        model={MODEL}
        activeView={MODEL.views[0] ?? null}
        diagnostics={[]}
        selectedElementId={null}
        isReadonly={false}
        onSelectElement={vi.fn()}
        onDrillDown={vi.fn()}
        onSaveViewLayout={vi.fn(async () => {})}
        onApplyOperations={vi.fn(async () => {})}
      />,
    );
    expect(canvasInteractiveHtml).toContain('role="toolbar"');
    expect(canvasInteractiveHtml).toContain('aria-label="System Design canvas controls"');
    expect(canvasInteractiveHtml).toContain("Export high-res PNG");
    expect(canvasInteractiveHtml).toContain("Display");
    expect(canvasInteractiveHtml).toContain("Arrange");
    expect(canvasInteractiveHtml).toContain('data-diagram-engine="canvas-2d"');
    expect(canvasInteractiveHtml).toContain('data-sd-canvas-controls="true"');
    expect(canvasInteractiveHtml).toContain('aria-label="Hand tool (H)"');
    expect(canvasInteractiveHtml).toContain('aria-label="Selection tool (V)"');
    expect(canvasInteractiveHtml).not.toContain("Labels: None");
    expect(canvasInteractiveHtml).not.toContain("data-diagram-minimap");
    expect(canvasInteractiveHtml).not.toContain("react-flow");

    // Active perspective surfaces as a clearable token on the toolbar
    const viewWithPerspective = {
      id: "view_ownership",
      key: "container_l2",
      name: "Container Architecture (L2)",
      viewType: "container" as const,
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "full" as const,
      activePerspective: "ownership",
      nodeCount: 1,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: "",
      updatedAt: "",
    };
    const canvasWithPerspectiveHtml = wrap(
      <SdCanvas
        model={{ ...MODEL, views: [viewWithPerspective] }}
        activeView={viewWithPerspective}
        diagnostics={[]}
        selectedElementId={null}
        isReadonly={false}
        onSelectElement={vi.fn()}
        onDrillDown={vi.fn()}
        onSaveViewLayout={vi.fn(async () => {})}
        onApplyOperations={vi.fn(async () => {})}
      />,
    );
    expect(canvasWithPerspectiveHtml).toContain("Ownership");
    expect(canvasWithPerspectiveHtml).toContain("Display");

    // Flows studio renders Play/Present on Canvas (including in read-only mode) and full explainer step authoring inputs
    const modelWithFlow: CanonicalSystemDesignDocument = {
      ...MODEL,
      elements: [
        ...MODEL.elements,
        {
          ...MODEL.elements[0]!,
          id: "el_2",
          key: "pay_svc",
          name: "Payment Service",
        },
      ],
      runtimeFlows: [
        {
          id: "flow_1",
          key: "checkout",
          name: "Checkout Flow",
          description: "Customer checkout walkthrough",
          boundedContextId: null,
          steps: [
            {
              id: "st_1",
              flowId: "flow_1",
              stepOrder: 1,
              stepLabel: "1",
              stepType: "sequential",
              sourceElementId: "el_1",
              targetElementId: "el_2",
              relationshipId: null,
              description: "Submit order",
              conditionLabel: "Cart valid",
              payloadSummary: "{ orderId }",
              failureModeNote: "Retry 3x",
              createdAt: "",
              updatedAt: "",
            },
          ],
          createdAt: "",
          updatedAt: "",
        },
      ],
    };

    const flowsEditableHtml = wrap(
      <SdFlowsPanel
        model={modelWithFlow}
        isReadonly={false}
        onApplyOperations={vi.fn(async () => {})}
        onOpenFlowOnCanvas={vi.fn()}
      />,
    );
    expect(flowsEditableHtml).toContain("Play on Canvas");
    expect(flowsEditableHtml).toContain("Present on Canvas");
    expect(flowsEditableHtml).toContain("Branch Condition");
    expect(flowsEditableHtml).toContain("Payload Summary");
    expect(flowsEditableHtml).toContain("Failure / Fallback Note");
    expect(flowsEditableHtml).toContain("New Flow");
    expect(flowsEditableHtml).toContain("Filter flows or elements");
    expect(flowsEditableHtml).toContain("Execution Sequence");
    expect(flowsEditableHtml).toContain("Edit flow details");
    expect(flowsEditableHtml).toContain("Delete flow");
    expect(flowsEditableHtml).toContain("If: Cart valid");
    expect(flowsEditableHtml).toContain("{ orderId }");
    expect(flowsEditableHtml).toContain("Retry 3x");

    const flowsReadonlyHtml = wrap(
      <SdFlowsPanel
        model={modelWithFlow}
        isReadonly={true}
        onApplyOperations={vi.fn(async () => {})}
        onOpenFlowOnCanvas={vi.fn()}
      />,
    );
    expect(flowsReadonlyHtml).toContain("Play on Canvas");
    expect(flowsReadonlyHtml).toContain("Present on Canvas");
    expect(flowsReadonlyHtml).not.toContain("Add Step");
    expect(flowsReadonlyHtml).not.toContain("New Flow");
    expect(flowsReadonlyHtml).not.toContain("Edit flow details");
    expect(flowsReadonlyHtml).not.toContain("Delete flow");

    const flowsEmptyHtml = wrap(
      <SdFlowsPanel
        model={{ ...modelWithFlow, runtimeFlows: [] }}
        isReadonly={false}
        onApplyOperations={vi.fn(async () => {})}
        onOpenFlowOnCanvas={vi.fn()}
      />,
    );
    expect(flowsEmptyHtml).toContain("No runtime flows defined");
    expect(flowsEmptyHtml).toContain("Create Flow");
  });

  it("ignores stale out-of-order saveViewLayout completions via per-view monotonic sequencer", async () => {
    const sequencer = createViewSaveSequencer();
    const committed: string[] = [];

    let resolveFirst!: (val: string) => void;
    let resolveSecond!: (val: string) => void;
    const req1 = new Promise<string>((r) => {
      resolveFirst = r;
    });
    const req2 = new Promise<string>((r) => {
      resolveSecond = r;
    });

    const save = async (viewKey: string, pending: Promise<string>) => {
      const seq = sequencer.next(viewKey);
      const result = await pending;
      if (sequencer.isLatest(viewKey, seq)) {
        committed.push(result);
      }
    };

    const p1 = save("proj1:view1", req1);
    const p2 = save("proj1:view1", req2);

    // Second save resolves first, first (stale) save resolves later -> stale save MUST be ignored
    resolveSecond("pos_new");
    await p2;
    resolveFirst("pos_stale");
    await p1;

    expect(committed).toEqual(["pos_new"]);
  });
});
