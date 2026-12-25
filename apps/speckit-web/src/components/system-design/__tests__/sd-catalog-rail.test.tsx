import { Theme } from "@astryxdesign/core/theme";
import type {
  ArchitectureElementRecord,
  CanonicalSystemDesignDocument,
  SdDiagnostic,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import {
  SdCatalogRail,
  filterSdCatalogElements,
  formatSdElementSubtitle,
} from "../sd-catalog-rail";

function makeElement(
  overrides: Partial<ArchitectureElementRecord> & Pick<ArchitectureElementRecord, "id" | "name" | "kind">,
): ArchitectureElementRecord {
  return {
    key: overrides.id,
    subtype: "default",
    parentElementId: null,
    boundedContextId: null,
    trustBoundaryId: null,
    technology: "",
    responsibility: "",
    owner: "",
    criticality: "medium",
    tags: [],
    notes: "",
    createdAt: "",
    updatedAt: "",
    ...overrides,
  };
}

const SAMPLE_MODEL: CanonicalSystemDesignDocument = {
  projectId: "connect-agent",
  name: "Connect Agent Platform",
  description: "",
  revision: 22,
  boundedContexts: [
    {
      id: "bc_agency",
      key: "agency",
      name: "Agency Operations",
      description: "",
      owner: "",
      colorToken: "blue",
      createdAt: "",
      updatedAt: "",
    },
  ],
  trustBoundaries: [],
  elements: [
    makeElement({
      id: "sys_platform",
      name: "Connect Agent Platform",
      kind: "system",
      subtype: "default",
      technology: "Microservices",
    }),
    makeElement({
      id: "ctr_gw",
      name: "API & Webhook Gateway",
      kind: "container",
      subtype: "api_gateway",
      parentElementId: "sys_platform",
      boundedContextId: "bc_agency",
      technology: "Kong",
    }),
    makeElement({
      id: "ctr_db",
      name: "Agency PostgreSQL",
      kind: "container",
      subtype: "database",
      parentElementId: "sys_platform",
      boundedContextId: "bc_agency",
      technology: "PostgreSQL 16",
    }),
    makeElement({
      id: "cmp_auth",
      name: "Auth, OIDC & RBAC",
      kind: "component",
      subtype: "default",
      parentElementId: "ctr_gw",
      technology: "TypeScript",
    }),
    makeElement({
      id: "act_agency",
      name: "Business Agency",
      kind: "actor",
      subtype: "default",
    }),
    makeElement({
      id: "ext_kyc",
      name: "KYC / KYB Verification Provider",
      kind: "external_system",
      subtype: "default",
    }),
  ],
  relationships: [],
  deploymentNodes: [],
  deploymentPlacements: [],
  runtimeFlows: [],
  nfrs: [],
  capacityEstimates: [],
  adrs: [],
  views: [
    {
      id: "v_ctx",
      key: "context",
      name: "System Context",
      viewType: "context",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "default",
      nodeCount: 6,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [],
      frames: [],
      notes: [],
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "v_ctr",
      key: "containers",
      name: "Core Containers",
      viewType: "container",
      scopeElementId: "sys_platform",
      boundedContextId: null,
      flowId: null,
      density: "auto",
      activePerspective: "default",
      nodeCount: 4,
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

const SAMPLE_DIAGNOSTICS: SdDiagnostic[] = [
  {
    id: "d1",
    code: "ORPHAN_ELEMENT",
    severity: "warning",
    message: "No relationships",
    entityType: "element",
    entityId: "ctr_db",
    suggestion: "Link to a service",
  },
  {
    id: "d2",
    code: "MISSING_OWNER_CRITICAL",
    severity: "error",
    message: "Missing owner",
    entityType: "element",
    entityId: "ctr_gw",
    suggestion: "Set owner",
  },
];

function renderRail(overrides: Partial<Parameters<typeof SdCatalogRail>[0]> = {}) {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      <SdCatalogRail
        model={SAMPLE_MODEL}
        activeViewId="v_ctx"
        selectedElementId="ctr_gw"
        diagnostics={SAMPLE_DIAGNOSTICS}
        isReadonly={false}
        onSelectElement={() => {}}
        onSelectView={() => {}}
        onOpenNewView={() => {}}
        onOpenNewElement={() => {}}
        {...overrides}
      />
    </Theme>,
  );
}

describe("SdCatalogRail helpers & rendering", () => {
  it("should format human-readable subtitles with technology instead of raw snake_case enum tokens", () => {
    expect(formatSdElementSubtitle(SAMPLE_MODEL.elements[1]!)).toBe("API Gateway · Kong");
    expect(formatSdElementSubtitle(SAMPLE_MODEL.elements[2]!)).toBe("Database · PostgreSQL 16");
    expect(formatSdElementSubtitle(SAMPLE_MODEL.elements[5]!)).toBe("External System");
    expect(
      formatSdElementSubtitle(
        makeElement({ id: "s1", name: "Agency Server", kind: "container", subtype: "service", technology: "Go" }),
      ),
    ).toBe("Service · Go");
    expect(
      formatSdElementSubtitle(
        makeElement({
          id: "c1",
          name: "Custom",
          kind: "container",
          customStereotype: "Event Bus",
          technology: "Kafka",
        }),
      ),
    ).toBe("Event Bus · Kafka");
  });

  it("should filter elements by search query, kind, and bounded context", () => {
    expect(
      filterSdCatalogElements(SAMPLE_MODEL.elements, {
        query: "kong",
        kindFilter: "all",
        contextFilter: "all",
      }).map((e) => e.id),
    ).toEqual(["ctr_gw"]);

    expect(
      filterSdCatalogElements(SAMPLE_MODEL.elements, {
        query: "",
        kindFilter: "container",
        contextFilter: "bc_agency",
      }).map((e) => e.id),
    ).toEqual(["ctr_gw", "ctr_db"]);

    expect(
      filterSdCatalogElements(SAMPLE_MODEL.elements, {
        query: "",
        kindFilter: "all",
        contextFilter: "__none__",
      }).map((e) => e.id),
    ).toEqual(["sys_platform", "cmp_auth", "act_agency", "ext_kyc"]);
  });

  it("should render views section, search input, grouped TreeList, and diagnostics badges in hierarchy mode", () => {
    const html = renderRail({ defaultGroupMode: "hierarchy" });

    expect(html).toContain("Views");
    expect(html).toContain("System Context");
    expect(html).toContain("Context");
    expect(html).toContain("Core Containers");
    expect(html).toContain("Elements");
    expect(html).toContain("API &amp; Webhook Gateway");
    expect(html).toContain("API Gateway · Kong");
    expect(html).toContain("Agency PostgreSQL");
    expect(html).toContain("Business Agency");
    expect(html).toContain("External Systems");
    expect(html).toContain('role="tree"');
    expect(html).not.toContain(">api_gateway<");
    expect(html).not.toContain(">external_system<");
  });

  it("should render C4 kind groups cleanly in kind mode", () => {
    const html = renderRail({ defaultGroupMode: "kind" });

    expect(html).toContain("Systems");
    expect(html).toContain("Containers");
    expect(html).toContain("Components");
    expect(html).toContain("Actors");
    expect(html).toContain("External Systems");
    expect(html).toContain("sk-erd-entity-tree");
  });

  it("should render compact empty state when no elements match search", () => {
    const html = renderRail({ searchQuery: "nonexistent-service" });
    expect(html).toContain("No matching elements");
    expect(html).toContain("Clear filters");
  });
});
