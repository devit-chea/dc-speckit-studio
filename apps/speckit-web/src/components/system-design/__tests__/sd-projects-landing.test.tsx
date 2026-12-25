import { Theme } from "@astryxdesign/core/theme";
import type { SdProjectSummary } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { StudioPanelShortcutsProvider } from "../../../panel-shortcuts/panel-registry-context";
import {
  SdProjectsLanding,
  computeArchitectureReadiness,
  computeSdWorkspaceTotals,
  filterAndSortSdProjects,
  formatSdRelativeTime,
  getSystemProfileLabel,
  pluralize,
} from "../sd-projects-landing";

const SAMPLE_PROJECTS: SdProjectSummary[] = [
  {
    id: "speckit-studio",
    name: "Speckit Studio",
    description: "A studio UI for ACP to ai agentic harness",
    profiles: ["web_saas", "ai_ml_agentic"],
    revision: 36,
    workspaceId: "ws-1",
    workspacePath: "/tmp/ws-1",
    counts: {
      elements: 113,
      relationships: 184,
      views: 22,
      flows: 12,
      nfrs: 9,
      capacityEstimates: 4,
      adrs: 31,
      conversations: 14,
    },
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-13T11:30:00.000Z",
  },
  {
    id: "hom-membership",
    name: "Hom Membership living",
    description: "",
    profiles: ["modular_monolith"],
    revision: 3,
    workspaceId: "ws-2",
    workspacePath: "/tmp/ws-2",
    counts: {
      elements: 14,
      relationships: 19,
      views: 5,
      flows: 0,
      nfrs: 0,
      capacityEstimates: 0,
      adrs: 4,
      conversations: 0,
    },
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-10T10:00:00.000Z",
  },
  {
    id: "connect-agent",
    name: "Connect Agent Platform",
    description: "A platform and connect merchant and agency together",
    profiles: ["data_streaming"],
    revision: 22,
    workspaceId: "ws-3",
    workspacePath: "/tmp/ws-3",
    counts: {
      elements: 36,
      relationships: 52,
      views: 9,
      flows: 3,
      nfrs: 2,
      capacityEstimates: 1,
      adrs: 11,
      conversations: 4,
    },
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-13T12:00:00.000Z",
  },
  {
    id: "draft-edge",
    name: "Edge Sensor Draft",
    description: "Early topology sketch",
    profiles: [],
    revision: 1,
    workspaceId: "ws-4",
    workspacePath: "/tmp/ws-4",
    counts: {
      elements: 1,
      relationships: 0,
      views: 1,
      flows: 0,
      nfrs: 0,
      capacityEstimates: 0,
      adrs: 0,
      conversations: 0,
    },
    createdAt: "2026-12-04T10:00:00.000Z",
    updatedAt: "2026-12-09T10:00:00.000Z",
  },
];

function renderLanding(overrides: Partial<Parameters<typeof SdProjectsLanding>[0]> = {}) {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      <StudioPanelShortcutsProvider>
        <SdProjectsLanding
          projects={SAMPLE_PROJECTS}
          isReadonly={false}
          duplicatingProjectId={null}
          actionError={null}
          onDismissError={() => {}}
          onOpenProject={() => {}}
          onCreateProject={() => {}}
          onEditProjectSettings={() => {}}
          onDuplicateProject={() => {}}
          onDeleteProject={() => {}}
          {...overrides}
        />
      </StudioPanelShortcutsProvider>
    </Theme>,
  );
}

describe("SdProjectsLanding helpers & rendering", () => {
  it("should compute aggregate totals across system design projects", () => {
    expect(computeSdWorkspaceTotals(SAMPLE_PROJECTS)).toEqual({
      projectCount: 4,
      elementCount: 164,
      relationshipCount: 255,
      viewCount: 37,
      flowCount: 15,
      adrCount: 46,
      nfrCount: 11,
      capacityCount: 5,
      conversationCount: 18,
    });
    expect(computeSdWorkspaceTotals([])).toEqual({
      projectCount: 0,
      elementCount: 0,
      relationshipCount: 0,
      viewCount: 0,
      flowCount: 0,
      adrCount: 0,
      nfrCount: 0,
      capacityCount: 0,
      conversationCount: 0,
    });
  });

  it("should evaluate four-pillar architecture readiness accurately", () => {
    expect(computeArchitectureReadiness(SAMPLE_PROJECTS[0]!)).toEqual({
      hasTopology: true,
      hasFlows: true,
      hasGovernance: true,
      hasAiCoDesign: true,
      completedPillars: 4,
      totalPillars: 4,
    });
    expect(computeArchitectureReadiness(SAMPLE_PROJECTS[1]!)).toEqual({
      hasTopology: true,
      hasFlows: false,
      hasGovernance: true,
      hasAiCoDesign: false,
      completedPillars: 2,
      totalPillars: 4,
    });
    expect(computeArchitectureReadiness(SAMPLE_PROJECTS[3]!)).toEqual({
      hasTopology: true,
      hasFlows: false,
      hasGovernance: false,
      hasAiCoDesign: false,
      completedPillars: 1,
      totalPillars: 4,
    });
  });

  it("should pluralize counts and map system profile labels cleanly", () => {
    expect(pluralize(1, "element")).toBe("element");
    expect(pluralize(0, "element")).toBe("elements");
    expect(pluralize(1, "ADR")).toBe("ADR");
    expect(pluralize(4, "ADR")).toBe("ADRs");
    expect(getSystemProfileLabel("web_saas")).toBe("Web / SaaS Platform");
    expect(getSystemProfileLabel("modular_monolith")).toBe("Modular Monolith");
  });

  it("should format relative timestamps gracefully", () => {
    const nowMs = Date.parse("2026-12-13T12:00:00.000Z");
    expect(formatSdRelativeTime("2026-12-13T11:59:30.000Z", nowMs)).toBe("Just now");
    expect(formatSdRelativeTime("2026-12-13T11:30:00.000Z", nowMs)).toBe("30m ago");
    expect(formatSdRelativeTime("2026-12-13T08:00:00.000Z", nowMs)).toBe("4h ago");
    expect(formatSdRelativeTime("2026-12-10T12:00:00.000Z", nowMs)).toBe("3d ago");
    expect(formatSdRelativeTime(null, nowMs)).toBe("Recently");
  });

  it("should filter by query, focus tab, profile, and sort by all keys", () => {
    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "merchant",
        focus: "all",
        profile: "all",
        sortBy: "updated",
      }).map((p) => p.id),
    ).toEqual(["connect-agent"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "monolith",
        focus: "all",
        profile: "all",
        sortBy: "updated",
      }).map((p) => p.id),
    ).toEqual(["hom-membership"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "flows",
        profile: "all",
        sortBy: "updated",
      }).map((p) => p.id),
    ).toEqual(["connect-agent", "speckit-studio"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "governed",
        profile: "all",
        sortBy: "adrs",
      }).map((p) => p.id),
    ).toEqual(["speckit-studio", "connect-agent", "hom-membership"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "ai",
        profile: "all",
        sortBy: "flows",
      }).map((p) => p.id),
    ).toEqual(["speckit-studio", "connect-agent"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "all",
        profile: "data_streaming",
        sortBy: "updated",
      }).map((p) => p.id),
    ).toEqual(["connect-agent"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "all",
        profile: "all",
        sortBy: "elements",
      }).map((p) => p.id),
    ).toEqual(["speckit-studio", "connect-agent", "hom-membership", "draft-edge"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "all",
        profile: "all",
        sortBy: "revision",
      }).map((p) => p.id),
    ).toEqual(["speckit-studio", "connect-agent", "hom-membership", "draft-edge"]);

    expect(
      filterAndSortSdProjects(SAMPLE_PROJECTS, {
        query: "",
        focus: "all",
        profile: "all",
        sortBy: "name",
      }).map((p) => p.id),
    ).toEqual(["connect-agent", "draft-edge", "hom-membership", "speckit-studio"]);
  });

  it("should render architecture ledger rows and selected project brief inspector with direct surface links", () => {
    const html = renderLanding({ defaultSelectedProjectId: "speckit-studio" });

    expect(html).toContain("System Design Studio");
    expect(html).toContain("New System Design Project");
    expect(html).toContain("All Systems");
    expect(html).toContain("Runtime Flows");
    expect(html).toContain("Governed");
    expect(html).toContain("AI Co-Design");
    expect(html).toContain("Speckit Studio");
    expect(html).toContain("rev 36");
    expect(html).toContain("Web / SaaS Platform");
    expect(html).toContain("ARCHITECTURE BRIEF");
    expect(html).toContain("4/4 pillars");
    expect(html).toContain("Specification Inventory");
    expect(html).toContain("184");
    expect(html).toContain("#/system-design/speckit-studio?view=canvas");
    expect(html).toContain("#/system-design/speckit-studio?view=flows");
    expect(html).toContain("#/system-design/speckit-studio?view=governance");
    expect(html).toContain("#/system-design/speckit-studio?view=catalog");
    expect(html).toContain("#/system-design/speckit-studio?view=code");
    expect(html).toContain("#/system-design/speckit-studio?view=agent");
    expect(html).toContain('aria-label="Actions for Speckit Studio"');
  });

  it("should render empty state when there are no system design projects", () => {
    const html = renderLanding({ projects: [] });
    expect(html).toContain("No System Design projects yet");
    expect(html).toContain("New System Design Project");
    expect(html).not.toContain("ARCHITECTURE BRIEF");
  });

  it("should render error banner when an action error is present", () => {
    const html = renderLanding({ actionError: "Project name already exists" });
    expect(html).toContain("Could not complete project action");
    expect(html).toContain("Project name already exists");
  });

  it("should omit mutating inspector actions in readonly mode", () => {
    const html = renderLanding({ isReadonly: true, defaultSelectedProjectId: "speckit-studio" });
    expect(html).toContain("Open Architecture Studio");
    expect(html).not.toContain(">Settings<");
    expect(html).not.toContain(">Duplicate<");
    expect(html).not.toContain(">Delete<");
  });
});
