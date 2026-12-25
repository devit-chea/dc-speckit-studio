import { Theme } from "@astryxdesign/core/theme";
import type {
  BrowserSystemDesignClient,
  CanonicalSystemDesignDocument,
  SdCanvasShareInfo,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { SdShareDialog } from "../sd-share-dialog";
import { SdTopBar } from "../sd-top-bar";

const mockClient = {
  listSystemDesignShares: vi.fn(),
  createSystemDesignShare: vi.fn(),
  revokeSystemDesignShare: vi.fn(),
} as unknown as BrowserSystemDesignClient;

const sampleModel: CanonicalSystemDesignDocument = {
  projectId: "sdp_demo",
  name: "Payments Platform",
  description: "",
  profiles: [],
  revision: 4,
  boundedContexts: [],
  trustBoundaries: [],
  elements: [],
  relationships: [],
  deploymentNodes: [],
  deploymentPlacements: [],
  runtimeFlows: [],
  nfrs: [],
  capacityEstimates: [],
  adrs: [],
  diagnosticWaivers: [],
  views: [
    {
      id: "sdv_ctx",
      key: "context",
      name: "System Context",
      viewType: "context",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "none",
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 0.9 },
      nodeCount: 0,
      createdAt: "2026-12-14T00:00:00.000Z",
      updatedAt: "2026-12-14T00:00:00.000Z",
      nodes: [],
      frames: [],
      notes: [],
    },
  ],
};

const activeProtectedShare: SdCanvasShareInfo = {
  id: "sdsh_0123456789abcdef",
  projectId: "sdp_demo",
  defaultViewId: "sdv_ctx",
  defaultViewName: "System Context",
  label: "Client Architecture Review",
  status: "active",
  isPasswordProtected: true,
  token: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  createdBy: "api-key",
  createdAt: "2026-12-14T10:00:00.000Z",
  updatedAt: "2026-12-14T10:00:00.000Z",
  expiresAt: "2026-12-21T10:00:00.000Z",
  revokedAt: null,
};

const revokedShare: SdCanvasShareInfo = {
  ...activeProtectedShare,
  id: "sdsh_fedcba9876543210",
  label: "Old Link",
  status: "revoked",
  isPasswordProtected: false,
  token: null,
  revokedAt: "2026-12-14T12:00:00.000Z",
};

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

describe("SdShareDialog & SdTopBar Share trigger (US1, US4)", () => {
  it("renders Share read-only canvas link button in SdTopBar when onOpenShare is provided", () => {
    const html = renderWithTheme(
      <SdTopBar
        model={sampleModel}
        activeView={sampleModel.views[0]!}
        viewMode="canvas"
        diagnosticsSummary={{ errors: 0, warnings: 0 }}
        pendingProposalCount={0}
        canUndo={false}
        canRedo={false}
        isReadonly={false}
        isCatalogVisible
        onToggleCatalog={() => {}}
        isInspectorVisible
        onToggleInspector={() => {}}
        onSelectView={() => {}}
        onSelectViewMode={() => {}}
        onUndo={() => {}}
        onRedo={() => {}}
        onOpenNewElement={() => {}}
        onOpenNewView={() => {}}
        onOpenImport={() => {}}
        onOpenExport={() => {}}
        onOpenShare={() => {}}
        onSelectElement={() => {}}
        onResetDrilldown={() => {}}
      />,
    );
    expect(html).toContain("Share read-only canvas link");
  });

  it("renders creation controls including expiration, optional password input, custom expiry, and created share URL", () => {
    const html = renderWithTheme(
      <SdShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="sdp_demo"
        projectName="Payments Platform"
        defaultViewId="sdv_ctx"
        defaultViewName="System Context"
        isReadonly={false}
        initialPasswordEnabled
        initialExpiryOption="custom"
        initialCreatedShare={activeProtectedShare}
        initialShares={[activeProtectedShare, revokedShare]}
        origin="https://studio.example.com"
        pathname="/"
      />,
    );

    expect(html).toContain("Share System Design canvas");
    expect(html).toContain("Require password to open link");
    expect(html).toContain("Share password");
    expect(html).toContain("Custom expiration date and time");
    expect(html).toContain("https://studio.example.com/#/share/system-design/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(html).toContain("Password-protected share link created");
    expect(html).toContain("Client Architecture Review");
    expect(html).toContain("Password protected");
    expect(html).toContain("Active");
    expect(html).toContain("Revoked");
    expect(html).toContain("Default view: System Context");
  });

  it("renders inline revoke confirmation and global read-only mode banner appropriately", () => {
    const confirmHtml = renderWithTheme(
      <SdShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="sdp_demo"
        projectName="Payments Platform"
        defaultViewId="sdv_ctx"
        isReadonly={false}
        initialShares={[activeProtectedShare]}
        initialConfirmRevokeId={activeProtectedShare.id}
      />,
    );
    expect(confirmHtml).toContain("Confirm revoke");
    expect(confirmHtml).toContain("immediately disconnects active viewers");

    const readonlyHtml = renderWithTheme(
      <SdShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="sdp_demo"
        projectName="Payments Platform"
        defaultViewId="sdv_ctx"
        isReadonly
        initialShares={[activeProtectedShare]}
      />,
    );
    expect(readonlyHtml).toContain("Workspace is in read-only mode");
  });
});
