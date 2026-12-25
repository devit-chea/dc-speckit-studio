import { Theme } from "@astryxdesign/core/theme";
import type { BrowserSpecKitRestClient, FeatureShareInfo } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { FeatureShareDialog } from "../feature-share-dialog";
import { SpacesTopBar } from "../spaces-top-bar";

const mockClient = {
  listFeatureShares: vi.fn(),
  createFeatureShare: vi.fn(),
  revokeFeatureShare: vi.fn(),
} as unknown as BrowserSpecKitRestClient;

const sampleActiveShare: FeatureShareInfo = {
  id: "shr_0123456789abcdef",
  projectId: "demo-project",
  feature: "018-focus-feature-share",
  label: "Stakeholder review",
  status: "active",
  token: "fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  createdBy: { keyId: "k1", name: "default" },
  createdAt: "2026-12-07T10:00:00.000Z",
  updatedAt: "2026-12-07T10:00:00.000Z",
  expiresAt: "2026-12-14T10:00:00.000Z",
  revokedAt: null,
};

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

describe("FeatureShareDialog & SpacesTopBar Share trigger — US1", () => {
  it("should render Spaces accessible labels and Share button enabled when a feature is active, disabled when no feature is selected, and omitted in group-spaces", () => {
    const baseProps = {
      projectName: "demo-project",
      features: [{ id: "018-focus-feature-share", directory: "specs/018-focus-feature-share", active: true, files: ["spec.md"], tasks: null }],
      featureId: "018-focus-feature-share",
      onFeatureChange: () => {},
      activeSlot: "spec.md" as const,
      onSlotSelect: () => {},
      viewMode: "render" as const,
      onViewModeChange: () => {},
      isDirty: false,
      isSaving: false,
      canSave: false,
      onSave: () => {},
      canReload: true,
      onReload: () => {},
      isZen: false,
      onToggleZen: () => {},
      isNavigatorOpen: true,
      onToggleNavigator: () => {},
      isAssistantOpen: true,
      onToggleAssistant: () => {},
      colorMode: "light" as const,
      onToggleColorMode: () => {},
      onOpenPalette: () => {},
      onBack: () => {},
      onCreateFeature: () => {},
      isReadonly: false,
    };

    const enabledHtml = renderWithTheme(<SpacesTopBar {...baseProps} onOpenShare={() => {}} />);
    expect(enabledHtml).toContain("Share");
    expect(enabledHtml).toContain("Spaces toolbar");
    expect(enabledHtml).toContain("Spaces workspace");
    expect(enabledHtml).toContain("Feature in Spaces");
    expect(enabledHtml).not.toContain("Focus toolbar");
    expect(enabledHtml).not.toContain("Focus workspace");
    expect(enabledHtml).not.toContain("Feature in focus");

    const disabledHtml = renderWithTheme(<SpacesTopBar {...baseProps} features={[]} featureId="" onOpenShare={() => {}} />);
    expect(disabledHtml).toContain("Share");
    expect(disabledHtml).toContain("disabled");

    // In group-spaces mode, onOpenShare is not passed, so Share button is omitted
    const groupHtml = renderWithTheme(<SpacesTopBar {...baseProps} />);
    expect(groupHtml).not.toContain("Share feature");
  });

  it("should render creation form and newly created copyable link inside FeatureShareDialog", () => {
    const html = renderWithTheme(
      <FeatureShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="demo-project"
        featureId="018-focus-feature-share"
        isReadonly={false}
        initialShares={[sampleActiveShare]}
        initialCreatedShare={sampleActiveShare}
        origin="http://127.0.0.1:5173"
        pathname="/"
      />,
    );
    expect(html).toContain("Share feature");
    expect(html).toContain("Create share link");
    expect(html).toContain("http://127.0.0.1:5173/#/share/fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    expect(html).toContain("Copy link");
  });
});

describe("FeatureShareDialog management & revocation — US3", () => {
  const expiredShare: FeatureShareInfo = {
    ...sampleActiveShare,
    id: "shr_1111111111111111",
    label: "Old sprint",
    status: "expired",
    token: null,
    expiresAt: "2026-11-01T00:00:00.000Z",
  };
  const revokedShare: FeatureShareInfo = {
    ...sampleActiveShare,
    id: "shr_2222222222222222",
    label: null,
    status: "revoked",
    token: null,
    revokedAt: "2026-12-07T11:00:00.000Z",
  };

  it("should list active, expired, and revoked share links with status badges and inline two-step revoke confirmation", () => {
    const html = renderWithTheme(
      <FeatureShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="demo-project"
        featureId="018-focus-feature-share"
        isReadonly={false}
        initialShares={[sampleActiveShare, expiredShare, revokedShare]}
        initialConfirmRevokeId={sampleActiveShare.id}
        origin="http://127.0.0.1:5173"
        pathname="/"
      />,
    );

    expect(html).toContain("Existing share links");
    expect(html).toContain("Stakeholder review");
    expect(html).toContain("Old sprint");
    expect(html).toContain("Untitled share link");
    expect(html).toContain("Active");
    expect(html).toContain("Expired");
    expect(html).toContain("Revoked");
    expect(html).toContain("Confirm revoke");
    expect(html).toContain("Cancel");
  });

  it("should disable creation and revocation controls when server is in read-only mode while still listing links", () => {
    const html = renderWithTheme(
      <FeatureShareDialog
        isOpen
        onOpenChange={() => {}}
        client={mockClient}
        projectId="demo-project"
        featureId="018-focus-feature-share"
        isReadonly
        initialShares={[sampleActiveShare]}
        origin="http://127.0.0.1:5173"
        pathname="/"
      />,
    );

    expect(html).toContain("Read-only server mode");
    expect(html).toContain("Stakeholder review");
    expect(html).toContain("Copy link");
    expect(html).not.toContain("Confirm revoke");
  });
});
