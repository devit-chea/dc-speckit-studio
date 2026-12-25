import { Theme } from "@astryxdesign/core/theme";
import type { BrowserSystemDesignClient, CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { PageFrame } from "../../components/shell/page-frame";
import { SdCodeView } from "../../components/system-design/sd-code-view";
import { StudioPanelShortcutsProvider } from "../panel-registry-context";

function renderInStudio(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <StudioPanelShortcutsProvider>{node}</StudioPanelShortcutsProvider>
    </Theme>,
  );
}

describe("Previously non-collapsible Studio sub-sidebar panels (US2)", () => {
  it("should render a collapsible inspector toggle button with right-panel shortcut hint on PageFrame when inspector is provided", () => {
    const withInspector = renderInStudio(
      <PageFrame
        title="Specs"
        inspector={<div>Spec inspector body</div>}
        inspectorLabel="Spec files"
        inspectorAutoSaveId="specs-inspector"
      >
        <div>Editor content</div>
      </PageFrame>,
    );

    expect(withInspector).toContain("Hide Spec files (⌥⌘B)");
    expect(withInspector).toContain("Resize Spec files");
    expect(withInspector).toContain("Spec inspector body");

    const withoutInspector = renderInStudio(
      <PageFrame title="Network Policy">
        <div>Policy content</div>
      </PageFrame>,
    );
    expect(withoutInspector).not.toContain("⌥⌘B");
    expect(withoutInspector).not.toContain("Resize ");
  });

  it("should render System Design SdCodeView with a collapsible Symbol Outline panel and toolbar toggle button", () => {
    const stubSdClient = {
      exportSystemDesign: async () => ({
        export: { format: "sdsl", filename: "demo.sdsl", content: "system api {}" },
        scope: { elementCount: 1 },
      }),
    } as unknown as BrowserSystemDesignClient;

    const sampleModel: CanonicalSystemDesignDocument = {
      id: "sd-1",
      name: "Demo Architecture",
      description: "",
      revision: 1,
      profileIds: [],
      elements: [],
      relationships: [],
      boundaries: [],
      views: [],
      runtimeFlows: [],
      adrs: [],
      nfrs: [],
      updatedAt: "2026-12-13T00:00:00.000Z",
    } as unknown as CanonicalSystemDesignDocument;

    const html = renderInStudio(
      <SdCodeView
        client={stubSdClient}
        projectId="sd-1"
        model={sampleModel}
        activeView={null}
        isReadonly={false}
        onSelectElement={() => {}}
        onModelUpdated={async () => {}}
      />,
    );

    expect(html).toContain("Hide symbol outline");
    expect(html).toContain("Resize symbol outline");
    expect(html).toContain("Symbol outline");
    expect(html).toContain("architecture.sdsl");
    expect(html).toContain("architecture.mmd");
    expect(html).toContain("architecture.json");
    expect(html).toContain("File properties");
    expect(html).toContain("Code IDE status bar");
    expect(html).toContain("UTF-8 · LF · Spaces: 2");
  });
});
