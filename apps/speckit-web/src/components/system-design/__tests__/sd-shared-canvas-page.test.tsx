import { Theme } from "@astryxdesign/core/theme";
import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SdCanvasStoreProvider } from "../canvas-store/sd-canvas-provider";
import { SdCanvasToolbar } from "../sd-canvas-toolbar";
import {
  SdSharedCanvasTopBar,
  resolveSharedHeaderLayoutMode,
} from "../sd-shared-canvas-top-bar";
import {
  SdSharedCanvasPage,
  applyLocalLayoutPayload,
  mergeLocalViewOverride,
  resolveInitialSharedView,
  shouldSyncExternalViewId,
} from "../sd-shared-canvas-page";

const TS = "2026-12-14T00:00:00.000Z";

const sampleModel: CanonicalSystemDesignDocument = {
  projectId: "sdp_payments",
  name: "Payments Platform",
  description: "Distributed checkout architecture",
  profiles: [],
  revision: 7,
  boundedContexts: [
    { id: "bc_core", key: "core", name: "Core Ledger", description: "", owner: "Core", colorToken: "blue", createdAt: TS, updatedAt: TS },
  ],
  trustBoundaries: [
    { id: "tb_dmz", key: "dmz", name: "Edge DMZ", securityTier: "dmz", description: "", colorToken: "amber", createdAt: TS, updatedAt: TS },
  ],
  elements: [
    {
      id: "el_gw",
      key: "api_gateway",
      name: "API Gateway",
      kind: "container",
      subtype: "api_gateway",
      customStereotype: "",
      parentElementId: null,
      boundedContextId: "bc_core",
      trustBoundaryId: "tb_dmz",
      technology: "Envoy",
      responsibility: "Routes incoming client traffic",
      owner: "Platform",
      criticality: "critical",
      tags: ["edge", "public"],
      notes: "TLS terminated here",
      createdAt: TS,
      updatedAt: TS,
    },
    {
      id: "el_ledger",
      key: "ledger_svc",
      name: "Ledger Service",
      kind: "container",
      subtype: "service",
      customStereotype: "",
      parentElementId: null,
      boundedContextId: "bc_core",
      trustBoundaryId: null,
      technology: "Go",
      responsibility: "Posts double-entry ledger records",
      owner: "Core",
      criticality: "high",
      tags: ["ledger"],
      notes: "",
      createdAt: TS,
      updatedAt: TS,
    },
  ],
  relationships: [
    {
      id: "rel_1",
      key: "gw_to_ledger",
      sourceElementId: "el_gw",
      targetElementId: "el_ledger",
      label: "Posts transaction",
      communicationMode: "sync",
      protocol: "gRPC",
      authMechanism: "mTLS",
      encryptionNote: "TLS 1.3",
      dataClassification: "confidential",
      latencyBudgetMs: 40,
      throughputNote: "",
      notes: "",
      createdAt: TS,
      updatedAt: TS,
    },
  ],
  deploymentNodes: [],
  deploymentPlacements: [],
  runtimeFlows: [
    {
      id: "fl_checkout",
      key: "checkout_flow",
      name: "Checkout Flow",
      description: "Primary payment execution",
      boundedContextId: "bc_core",
      createdAt: TS,
      updatedAt: TS,
      steps: [
        {
          id: "st_1",
          flowId: "fl_checkout",
          stepOrder: 1,
          stepLabel: "1",
          stepType: "sequential",
          sourceElementId: "el_gw",
          targetElementId: "el_ledger",
          relationshipId: "rel_1",
          description: "Forward payment entry",
          conditionLabel: "",
          payloadSummary: "",
          failureModeNote: "",
          createdAt: TS,
          updatedAt: TS,
        },
      ],
    },
  ],
  nfrs: [],
  capacityEstimates: [],
  adrs: [],
  diagnosticWaivers: [],
  views: [
    {
      id: "sdv_ctx",
      key: "system-context",
      name: "System Context",
      viewType: "context",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "ownership",
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodeCount: 1,
      createdAt: TS,
      updatedAt: TS,
      nodes: [
        { id: "vn_1", targetKind: "element", elementId: "el_gw", deploymentNodeId: null, x: 100, y: 100, width: null, height: null, isCollapsed: false },
      ],
      frames: [],
      notes: [],
    },
    {
      id: "sdv_containers",
      key: "containers",
      name: "Container Architecture",
      viewType: "container",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "compact",
      activePerspective: "none",
      isGridVisible: false,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodeCount: 0,
      createdAt: TS,
      updatedAt: TS,
      nodes: [],
      frames: [],
      notes: [],
    },
  ],
};

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

describe("SdSharedCanvasPage & Local Interactive Exploration (US2, US3, US5)", () => {
  it("US2: enables Arrange, Present, Display, and Perspective dismiss in read-only explore mode while hiding mutating actions", () => {
    const html = renderWithTheme(
      <SdCanvasStoreProvider>
        <SdCanvasToolbar
          model={sampleModel}
          activeView={sampleModel.views[0]!}
          activeFlow={null}
          selectedElementId="el_gw"
          isReadonly
          allowLocalExploration
          hasInteractiveNodes
          mermaidElementCount={2}
          effectiveMermaidSyntax="flowchart"
          effectiveMermaidGroupBy="none"
          mermaidSyntaxOptions={[{ value: "flowchart", label: "Flowchart" }]}
          mermaidGroupOptions={[{ value: "none", label: "Group: None" }]}
          isDisplayMenuDefaultOpen
          onSaveViewLayout={async () => undefined}
          onRunAutoLayout={() => {}}
          onFitView={() => {}}
          onExportPng={() => {}}
          onAddNote={() => {}}
          onRemoveSelectedFromView={() => {}}
          onCopyMermaidSource={() => {}}
          onDownloadMermaidSvg={() => {}}
        />
      </SdCanvasStoreProvider>,
    );

    expect(html).toContain("Canvas");
    expect(html).toContain("Mermaid");
    expect(html).toContain("Arrange");
    expect(html).toContain("Present");
    expect(html).toContain("Ownership");
    expect(html).toContain("Display");
    expect(html).toContain("Export high-res PNG");
    expect(html).not.toContain("Add annotation note");
    expect(html).not.toContain("Hide from View");

    // Contrast: strict readonly without allowLocalExploration hides Arrange
    const strictReadonlyHtml = renderWithTheme(
      <SdCanvasStoreProvider>
        <SdCanvasToolbar
          model={sampleModel}
          activeView={sampleModel.views[0]!}
          activeFlow={null}
          selectedElementId="el_gw"
          isReadonly
          hasInteractiveNodes
          mermaidElementCount={2}
          effectiveMermaidSyntax="flowchart"
          effectiveMermaidGroupBy="none"
          mermaidSyntaxOptions={[{ value: "flowchart", label: "Flowchart" }]}
          mermaidGroupOptions={[{ value: "none", label: "Group: None" }]}
          onSaveViewLayout={async () => undefined}
          onRunAutoLayout={() => {}}
          onFitView={() => {}}
          onExportPng={() => {}}
          onAddNote={() => {}}
          onRemoveSelectedFromView={() => {}}
          onCopyMermaidSource={() => {}}
          onDownloadMermaidSvg={() => {}}
        />
      </SdCanvasStoreProvider>,
    );
    expect(strictReadonlyHtml).not.toContain("Arrange");
  });

  it("US2: renders granted shared canvas with view switcher, read-only badge, Arrange, and read-only element details drawer", () => {
    const html = renderWithTheme(
      <SdSharedCanvasPage
        shareToken="tok_valid_12345678901234567890123456789012"
        systemDesignUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialState="granted"
        initialShare={{
          id: "sdsh_1",
          label: "Q4 Architecture Review",
          defaultViewId: "sdv_ctx",
          expiresAt: null,
          isPasswordProtected: false,
        }}
        initialModel={sampleModel}
        initialDiagnostics={[]}
        initialSelectedElementId="el_gw"
      />,
    );

    expect(html).toContain("Payments Platform");
    expect(html).toContain("Shared · Read-Only");
    expect(html).toContain("System Context");
    expect(html).toContain("Arrange");
    expect(html).toContain("Present");
    expect(html).toContain("Q4 Architecture Review");
    // Read-only element drawer displays element details & outbound connections
    expect(html).toContain("Read-only element details");
    expect(html).toContain("API Gateway");
    expect(html).toContain("Envoy");
    expect(html).toContain("Ledger Service");
    expect(html).toContain("Posts transaction · gRPC");
    // No workspace editing controls
    expect(html).not.toContain("Add annotation note");
    expect(html).not.toContain("Project settings");
  });

  it("US2: applies local Arrange and Display overrides immutably without mutating the source ArchitectureViewDocument", () => {
    const baseView = sampleModel.views[0]!;
    const override = applyLocalLayoutPayload(baseView, undefined, {
      density: "minimal",
      activePerspective: "security",
      isGridVisible: false,
      nodes: [
        {
          id: "vn_1",
          targetKind: "element",
          elementId: "el_gw",
          deploymentNodeId: null,
          x: 420,
          y: 260,
          width: null,
          height: null,
          isCollapsed: false,
        },
      ],
    });
    const merged = mergeLocalViewOverride(baseView, override);

    expect(merged?.density).toBe("minimal");
    expect(merged?.activePerspective).toBe("security");
    expect(merged?.isGridVisible).toBe(false);
    expect(merged?.nodes[0]?.x).toBe(420);
    // Original saved view remains completely untouched
    expect(baseView.density).toBe("auto");
    expect(baseView.activePerspective).toBe("ownership");
    expect(baseView.isGridVisible).toBe(true);
    expect(baseView.nodes[0]?.x).toBe(100);
  });

  it("US3: renders dedicated password gate without leaking any project or view metadata", () => {
    const html = renderWithTheme(
      <SdSharedCanvasPage
        shareToken="tok_protected_1234567890123456789012345678"
        systemDesignUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialState="password_required"
        initialPasswordError="Incorrect password. Please try again."
      />,
    );

    expect(html).toContain("Password required");
    expect(html).toContain("Unlock canvas");
    expect(html).toContain("Incorrect password. Please try again.");
    expect(html).not.toContain("Payments Platform");
    expect(html).not.toContain("System Context");
  });

  it("US2/US3: renders uniform unavailable screen for invalid, expired, or revoked share links", () => {
    const html = renderWithTheme(
      <SdSharedCanvasPage
        shareToken="tok_expired"
        systemDesignUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialState="unavailable"
      />,
    );

    expect(html).toContain("This shared canvas is unavailable or has expired");
    expect(html).not.toContain("Password required");
    expect(html).not.toContain("Payments Platform");
  });

  it("US5: resolves deep-linked view by id or key and falls back safely on invalid view parameters", () => {
    expect(resolveInitialSharedView(sampleModel, "sdv_ctx", "sdv_containers")?.id).toBe("sdv_containers");
    expect(resolveInitialSharedView(sampleModel, "sdv_ctx", "containers")?.id).toBe("sdv_containers");
    expect(resolveInitialSharedView(sampleModel, "sdv_containers", "nonexistent-view")?.id).toBe("sdv_containers");
    expect(resolveInitialSharedView(sampleModel, "deleted-default-view", undefined)?.id).toBe("sdv_ctx");
  });

  it("US2/US5 regression: ignores unchanged initialViewId so local view switches never snap back until refresh", () => {
    // Same external initialViewId must NOT override a user's local view selection
    expect(shouldSyncExternalViewId("sdv_ctx", "sdv_ctx")).toBe(false);
    expect(shouldSyncExternalViewId(undefined, undefined)).toBe(false);
    expect(shouldSyncExternalViewId("sdv_ctx", undefined)).toBe(false);
    // Genuine external navigation (e.g. browser back/forward) syncs to the new view ID
    expect(shouldSyncExternalViewId("sdv_ctx", "sdv_containers")).toBe(true);
    expect(shouldSyncExternalViewId(undefined, "sdv_containers")).toBe(true);
  });

  it("US2 regression: assigns unique deterministic node IDs when local Arrange updates sparsely saved views", () => {
    const emptyNodesView = sampleModel.views[1]!;
    const override = applyLocalLayoutPayload(emptyNodesView, undefined, {
      nodes: [
        { targetKind: "element", elementId: "el_gw", deploymentNodeId: null, x: 50, y: 120, width: null, height: null, isCollapsed: false },
        { targetKind: "element", elementId: "el_ledger", deploymentNodeId: null, x: 450, y: 120, width: null, height: null, isCollapsed: false },
      ],
    });
    expect(override.nodes?.map((n) => n.id)).toEqual(["local_node_el_gw", "local_node_el_ledger"]);
    const merged = mergeLocalViewOverride(emptyNodesView, override);
    expect(merged?.nodes).toHaveLength(2);
    expect(merged?.nodes[1]?.x).toBe(450);
  });

  it("renders responsive stacked mobile header and compact badge on small screen widths without clipping", () => {
    expect(resolveSharedHeaderLayoutMode(null)).toBe("wide");
    expect(resolveSharedHeaderLayoutMode(960)).toBe("wide");
    expect(resolveSharedHeaderLayoutMode(720)).toBe("compact");
    expect(resolveSharedHeaderLayoutMode(420)).toBe("mobile");

    const mobileHtml = renderWithTheme(
      <SdSharedCanvasTopBar
        model={sampleModel}
        activeView={sampleModel.views[1]!}
        shareLabel="Q4 Architecture Review"
        colorMode="light"
        isDetailsOpen={false}
        hasSelectedElement={false}
        initialBarWidth={390}
        onSelectView={() => {}}
        onSelectElement={() => {}}
        onResetDrilldown={() => {}}
        onToggleDetails={() => {}}
        onRefresh={() => {}}
        onToggleColorMode={() => {}}
      />,
    );

    expect(mobileHtml).toContain("Payments Platform");
    expect(mobileHtml).toContain("Read-Only");
    expect(mobileHtml).toContain("Container Architecture");
    expect(mobileHtml).toContain("Refresh live architecture");
    expect(mobileHtml).not.toContain("rev 7");
    expect(mobileHtml).not.toContain("Q4 Architecture Review");
  });
});
