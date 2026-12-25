import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import type { FeatureSummary } from "../../../utils/sdd-status";

const capturedSelectorProps: Array<Record<string, unknown>> = [];

vi.mock("@astryxdesign/core/Selector", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@astryxdesign/core/Selector")>();
  return {
    ...actual,
    Selector: (props: Record<string, unknown>) => {
      capturedSelectorProps.push(props);
      return actual.Selector(props as never);
    },
  };
});

import { NewFileDialog } from "../new-file-dialog";
import { SpacesTopBar } from "../spaces-top-bar";

const FEATURES: FeatureSummary[] = [
  { id: "021-erd-canvas", directory: "specs/021-erd-canvas", active: false, files: ["spec.md"], tasks: null },
  {
    id: "022-agent-landing-transition",
    directory: "specs/022-agent-landing-transition",
    active: true,
    files: ["spec.md", "plan.md"],
    tasks: null,
  },
];

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      {node}
    </Theme>,
  );
}

describe("Specs feature list searchable dropdown", () => {
  beforeEach(() => {
    capturedSelectorProps.length = 0;
  });

  it("should enable search on the SpacesTopBar feature Selector and render cleanly", () => {
    const html = renderWithTheme(
      <SpacesTopBar
        projectName="speckit-studio"
        features={FEATURES}
        featureId="022-agent-landing-transition"
        onFeatureChange={vi.fn()}
        activeSlot="spec.md"
        onSlotSelect={vi.fn()}
        viewMode="render"
        onViewModeChange={vi.fn()}
        isDirty={false}
        isSaving={false}
        canSave={false}
        onSave={vi.fn()}
        canReload
        onReload={vi.fn()}
        isZen={false}
        onToggleZen={vi.fn()}
        isNavigatorOpen
        onToggleNavigator={vi.fn()}
        isAssistantOpen={false}
        onToggleAssistant={vi.fn()}
        colorMode="dark"
        onToggleColorMode={vi.fn()}
        onOpenPalette={vi.fn()}
        onBack={vi.fn()}
        onCreateFeature={vi.fn()}
        isReadonly={false}
      />,
    );

    const featureSelector = capturedSelectorProps.find((p) => p.label === "Feature in Spaces");
    expect(featureSelector).toBeDefined();
    expect(featureSelector?.hasSearch).toBe(true);
    expect(featureSelector?.searchPlaceholder).toBe("Search features…");
    expect(featureSelector?.emptySearchText).toBe("No matching features");
    expect(featureSelector?.options).toEqual([
      { value: "021-erd-canvas", label: "021-erd-canvas" },
      { value: "022-agent-landing-transition", label: "022-agent-landing-transition" },
    ]);

    expect(html).toContain("speckit-studio");
    expect(html).toContain("022-agent-landing-transition");
    expect(html).toContain("astryx-selector");
  });

  it("should enable search on the NewFileDialog feature Selector", () => {
    const html = renderWithTheme(
      <NewFileDialog
        isOpen
        onOpenChange={vi.fn()}
        features={FEATURES}
        defaultFeatureId="022-agent-landing-transition"
        onCreate={vi.fn()}
      />,
    );

    const featureSelector = capturedSelectorProps.find((p) => p.label === "Feature");
    expect(featureSelector).toBeDefined();
    expect(featureSelector?.hasSearch).toBe(true);
    expect(featureSelector?.searchPlaceholder).toBe("Search features…");
    expect(featureSelector?.emptySearchText).toBe("No matching features");
    expect(html).toContain("New feature file");
    expect(html).toContain("022-agent-landing-transition");
  });
});
