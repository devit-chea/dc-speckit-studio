import { Theme } from "@astryxdesign/core/theme";
import type { ErdProjectSummary } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { StudioPanelShortcutsProvider } from "../../../panel-shortcuts/panel-registry-context";
import {
  ErdProjectsLanding,
  computeErdWorkspaceTotals,
  filterAndSortErdProjects,
  formatErdRelativeTime,
  pluralize,
} from "../erd-projects-landing";

const SAMPLE_PROJECTS: ErdProjectSummary[] = [
  {
    id: "keycloak-authz",
    name: "Keycloak-authz",
    description: "",
    revision: 9,
    tableCount: 49,
    relationshipCount: 82,
    domainCount: 4,
    diagramCount: 9,
    conversationCount: 2,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-13T10:00:00.000Z",
  },
  {
    id: "house-membership",
    name: "House Membership",
    description: "Home renting sharing by member",
    revision: 5,
    tableCount: 11,
    relationshipCount: 16,
    domainCount: 1,
    diagramCount: 2,
    conversationCount: 0,
    createdAt: "2026-12-02T10:00:00.000Z",
    updatedAt: "2026-12-12T10:00:00.000Z",
  },
  {
    id: "connect-agent",
    name: "Connect Agent",
    description: "",
    revision: 7,
    tableCount: 15,
    relationshipCount: 16,
    domainCount: 0,
    diagramCount: 1,
    conversationCount: 1,
    createdAt: "2026-12-03T10:00:00.000Z",
    updatedAt: "2026-12-13T12:00:00.000Z",
  },
];

function renderLanding(overrides: Partial<Parameters<typeof ErdProjectsLanding>[0]> = {}) {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      <StudioPanelShortcutsProvider>
        <ErdProjectsLanding
          projects={SAMPLE_PROJECTS}
          isReadonly={false}
          duplicatingProjectId={null}
          actionError={null}
          onDismissError={() => {}}
          onSelectProject={() => {}}
          onCreateProject={() => {}}
          onRenameProject={() => {}}
          onDuplicateProject={() => {}}
          onDeleteProject={() => {}}
          {...overrides}
        />
      </StudioPanelShortcutsProvider>
    </Theme>,
  );
}

describe("ErdProjectsLanding helpers & rendering", () => {
  it("should compute aggregate workspace totals across projects", () => {
    expect(computeErdWorkspaceTotals(SAMPLE_PROJECTS)).toEqual({
      projectCount: 3,
      tableCount: 75,
      relationshipCount: 114,
      diagramCount: 12,
    });
    expect(computeErdWorkspaceTotals([])).toEqual({
      projectCount: 0,
      tableCount: 0,
      relationshipCount: 0,
      diagramCount: 0,
    });
  });

  it("should pluralize singular and plural counts cleanly", () => {
    expect(pluralize(1, "view")).toBe("view");
    expect(pluralize(0, "view")).toBe("views");
    expect(pluralize(9, "view")).toBe("views");
    expect(pluralize(1, "domain")).toBe("domain");
    expect(pluralize(4, "domain")).toBe("domains");
  });

  it("should format relative timestamps gracefully", () => {
    const nowMs = Date.parse("2026-12-13T12:00:00.000Z");
    expect(formatErdRelativeTime("2026-12-13T11:59:30.000Z", nowMs)).toBe("Just now");
    expect(formatErdRelativeTime("2026-12-13T11:45:00.000Z", nowMs)).toBe("15m ago");
    expect(formatErdRelativeTime("2026-12-13T09:00:00.000Z", nowMs)).toBe("3h ago");
    expect(formatErdRelativeTime("2026-12-10T12:00:00.000Z", nowMs)).toBe("3d ago");
    expect(formatErdRelativeTime(null, nowMs)).toBe("Recently");
  });

  it("should filter by name or description and sort by each sort key", () => {
    expect(filterAndSortErdProjects(SAMPLE_PROJECTS, "renting", "updated").map((p) => p.id)).toEqual([
      "house-membership",
    ]);
    expect(filterAndSortErdProjects(SAMPLE_PROJECTS, "", "updated").map((p) => p.id)).toEqual([
      "connect-agent",
      "keycloak-authz",
      "house-membership",
    ]);
    expect(filterAndSortErdProjects(SAMPLE_PROJECTS, "", "tables").map((p) => p.id)).toEqual([
      "keycloak-authz",
      "connect-agent",
      "house-membership",
    ]);
    expect(filterAndSortErdProjects(SAMPLE_PROJECTS, "", "name").map((p) => p.id)).toEqual([
      "connect-agent",
      "house-membership",
      "keycloak-authz",
    ]);
    expect(filterAndSortErdProjects(SAMPLE_PROJECTS, "", "revision").map((p) => p.id)).toEqual([
      "keycloak-authz",
      "connect-agent",
      "house-membership",
    ]);
  });

  it("should render header, summary metrics, project cards with proper singular/plural labels, and overflow menus", () => {
    const html = renderLanding();

    expect(html).toContain("ERD &amp; Schema Designer");
    expect(html).toContain("New Schema Project");
    expect(html).toContain("75");
    expect(html).toContain("114");
    expect(html).toContain("Keycloak-authz");
    expect(html).toContain("House Membership");
    expect(html).toContain("Home renting sharing by member");
    expect(html).toContain("rev 9");
    expect(html).toContain("4 domains");
    expect(html).toContain("1 domain");
    expect(html).toContain('aria-label="Actions for Keycloak-authz"');
    expect(html).toContain("#/erd/keycloak-authz");
  });

  it("should render empty state when there are no schema projects", () => {
    const html = renderLanding({ projects: [] });
    expect(html).toContain("No ERD Schema Projects yet");
    expect(html).toContain("New Schema Project");
  });

  it("should render error banner when an action error is present", () => {
    const html = renderLanding({ actionError: "Duplicate name conflict" });
    expect(html).toContain("Could not complete project action");
    expect(html).toContain("Duplicate name conflict");
  });

  it("should render compact table view when defaultViewMode is table", () => {
    const html = renderLanding({ defaultViewMode: "table" });
    expect(html).toContain("<table");
    expect(html).toContain("Schema Project");
    expect(html).toContain("Keycloak-authz");
    expect(html).toContain("House Membership");
  });

  it("should render Import Project action in header and empty state and disable it when readonly", () => {
    const writableHtml = renderLanding({ onImportProject: () => {}, onExportProject: () => {} });
    expect(writableHtml).toContain("Import Project");

    const emptyHtml = renderLanding({ projects: [], onImportProject: () => {} });
    expect(emptyHtml).toContain("Import Project");
    expect(emptyHtml).toContain("New Schema Project");

    const readonlyHtml = renderLanding({
      isReadonly: true,
      onImportProject: () => {},
      onExportProject: () => {},
    });
    expect(readonlyHtml).toContain("Import Project");
    expect(readonlyHtml).toContain("disabled");
  });
});
