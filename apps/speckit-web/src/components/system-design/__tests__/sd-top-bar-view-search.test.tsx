import { Theme } from "@astryxdesign/core/theme";
import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";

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

import { SdTopBar } from "../sd-top-bar";

const SAMPLE_MODEL: CanonicalSystemDesignDocument = {
  projectId: "speckit-studio",
  name: "Speckit Studio",
  description: "A studio UI for ACP to ai agentic harness",
  profiles: ["web_saas"],
  revision: 36,
  boundedContexts: [],
  trustBoundaries: [],
  elements: [],
  relationships: [],
  views: [
    {
      id: "view-container",
      key: "container_architecture",
      name: "Container Architecture",
      viewType: "container",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "default",
      nodeCount: 0,
      isGridVisible: true,
      isSnapToGrid: false,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
    },
    {
      id: "view-deploy",
      key: "deployment_prod",
      name: "Production Deployment",
      viewType: "deployment",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "default",
      nodeCount: 0,
      isGridVisible: true,
      isSnapToGrid: false,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-13T00:00:00.000Z",
    },
  ],
  runtimeFlows: [],
  deploymentNodes: [],
  deploymentPlacements: [],
  nfrs: [],
  capacityEstimates: [],
  adrs: [],
};

describe("SdTopBar architecture view selector search", () => {
  beforeEach(() => {
    capturedSelectorProps.length = 0;
  });

  it("should enable search on the Active Architecture View selector", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <SdTopBar
          model={SAMPLE_MODEL}
          activeView={SAMPLE_MODEL.views[0]!}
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
        />
      </Theme>,
    );

    const viewSelector = capturedSelectorProps.find((p) => p.label === "Active Architecture View");
    expect(viewSelector).toBeDefined();
    expect(viewSelector?.hasSearch).toBe(true);
    expect(viewSelector?.searchPlaceholder).toBe("Search views…");
    expect(viewSelector?.emptySearchText).toBe("No matching views");
    expect(viewSelector?.options).toEqual([
      { value: "view-container", label: "Container Architecture", description: "Container (L2)" },
      { value: "view-deploy", label: "Production Deployment", description: "Deployment" },
    ]);

    expect(html).toContain("Container Architecture");
    expect(html).toContain("astryx-selector");
  });
});
