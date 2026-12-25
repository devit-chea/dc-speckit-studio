import { Theme } from "@astryxdesign/core/theme";
import type {
  CanonicalSchemaDocument,
  ErdDomain,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdCanvasToolbar } from "../erd-canvas";
import {
  UNASSIGNED_DOMAIN_KEY,
  buildCombinedDomainLayout,
  classifySubDiagrams,
  formatDiagramSubtitle,
  resolveDiagramDomains,
  suggestDiagramName,
} from "../erd-diagram-utils";
import { ErdSubDiagramsSection } from "../erd-sub-diagrams-section";

const now = "2026-12-07T00:00:00.000Z";

const DOMAINS: ErdDomain[] = [
  { id: "dom_identity", name: "Identity", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
  { id: "dom_roles", name: "Roles (RBAC)", description: "", colorToken: "purple", createdAt: now, updatedAt: now },
  { id: "dom_clients", name: "Clients", description: "", colorToken: "teal", createdAt: now, updatedAt: now },
];

const SCHEMA: CanonicalSchemaDocument = {
  schemaVersion: 1,
  projectId: "iam",
  revision: 3,
  namespaces: [{ id: "ns_pub", name: "public", description: "", createdAt: now, updatedAt: now }],
  domains: DOMAINS,
  enums: [],
  tables: [
    {
      id: "t_users",
      namespaceId: "ns_pub",
      domainId: "dom_identity",
      name: "users",
      note: "",
      tags: [],
      columns: [
        {
          id: "c1",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: true,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "t_roles",
      namespaceId: "ns_pub",
      domainId: "dom_roles",
      name: "roles",
      note: "",
      tags: [],
      columns: [
        {
          id: "c2",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: true,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "t_clients",
      namespaceId: "ns_pub",
      domainId: "dom_clients",
      name: "oauth_clients",
      note: "",
      tags: [],
      columns: [
        {
          id: "c3",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: true,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "t_audit",
      namespaceId: "ns_pub",
      domainId: null,
      name: "audit_logs",
      note: "",
      tags: [],
      columns: [
        {
          id: "c4",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: true,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
  ],
  relationships: [],
  createdAt: now,
  updatedAt: now,
};

describe("erd-diagram-utils", () => {
  it("should resolve explicit domainIds, all-mode domains, and case-insensitive name fallbacks", () => {
    expect(
      resolveDiagramDomains({ name: "Overview", mode: "all", domainIds: [] }, DOMAINS).map((d) => d.id),
    ).toEqual(["dom_identity", "dom_roles", "dom_clients"]);

    expect(
      resolveDiagramDomains(
        { name: "Auth Core", mode: "domain", domainIds: ["dom_identity", "dom_roles"] },
        DOMAINS,
      ).map((d) => d.id),
    ).toEqual(["dom_identity", "dom_roles"]);

    // Legacy / AI sub-diagram with empty domainIds still resolves by name
    expect(
      resolveDiagramDomains({ name: "roles (rbac)", mode: "custom", domainIds: [] }, DOMAINS).map(
        (d) => d.id,
      ),
    ).toEqual(["dom_roles"]);
  });

  it("should classify sub-diagrams into pinned overview, domain views, and custom views", () => {
    const diagrams: SubDiagramSummary[] = [
      { id: "d1", name: "Overview", description: "", mode: "all", domainIds: [], tableCount: 4, updatedAt: now },
      { id: "d2", name: "Identity", description: "", mode: "domain", domainIds: ["dom_identity"], tableCount: 1, updatedAt: now },
      { id: "d3", name: "Clients", description: "", mode: "custom", domainIds: [], tableCount: 1, updatedAt: now },
      { id: "d4", name: "Scratchpad", description: "", mode: "custom", domainIds: [], tableCount: 0, updatedAt: now },
    ];

    const grouped = classifySubDiagrams(diagrams, DOMAINS);
    expect(grouped.overview.map((d) => d.id)).toEqual(["d1"]);
    expect(grouped.domainViews.map((d) => d.id)).toEqual(["d2", "d3"]);
    expect(grouped.customViews.map((d) => d.id)).toEqual(["d4"]);
  });

  it("should format concise non-redundant subtitles and smart default names", () => {
    expect(
      formatDiagramSubtitle({ name: "Overview", mode: "all", domainIds: [] }, DOMAINS),
    ).toBe("All 3 domains");
    expect(
      formatDiagramSubtitle({ name: "Identity", mode: "domain", domainIds: ["dom_identity"] }, DOMAINS),
    ).toBeUndefined();
    expect(
      formatDiagramSubtitle({ name: "User Accounts", mode: "domain", domainIds: ["dom_identity"] }, DOMAINS),
    ).toBe("Identity");
    expect(
      formatDiagramSubtitle(
        { name: "Auth Stack", mode: "domain", domainIds: ["dom_identity", "dom_roles", "dom_clients"] },
        DOMAINS,
      ),
    ).toBe("Identity + Roles (RBAC) +1");

    expect(suggestDiagramName("all", [], DOMAINS)).toBe("All Domains");
    expect(suggestDiagramName("domain", ["dom_identity", "dom_roles"], DOMAINS)).toBe(
      "Identity + Roles (RBAC)",
    );
    expect(
      suggestDiagramName("domain", ["dom_identity", "dom_roles", "dom_clients"], DOMAINS),
    ).toBe("Identity + Roles (RBAC) (+1)");
  });

  it("should build domain-grouped combined canvas layouts for all domains or selected subsets", () => {
    const allLayout = buildCombinedDomainLayout({
      schema: SCHEMA,
      density: "auto",
      selection: "__all__",
    });
    expect(allLayout.nodes).toHaveLength(4);
    expect(allLayout.domainFrames).toHaveLength(3);

    const subsetLayout = buildCombinedDomainLayout({
      schema: SCHEMA,
      density: "auto",
      selection: ["dom_identity", "dom_roles"],
    });
    expect(subsetLayout.nodes.map((n) => n.tableId).sort()).toEqual(["t_roles", "t_users"]);
    expect(subsetLayout.domainFrames.map((f) => f.domainId).sort()).toEqual([
      "dom_identity",
      "dom_roles",
    ]);

    const unassignedLayout = buildCombinedDomainLayout({
      schema: SCHEMA,
      density: "auto",
      selection: [UNASSIGNED_DOMAIN_KEY],
    });
    expect(unassignedLayout.nodes.map((n) => n.tableId)).toEqual(["t_audit"]);
    expect(unassignedLayout.domainFrames).toHaveLength(0);
  });
});

describe("ErdSubDiagramsSection", () => {
  it("should render pinned Overview with all-domains cue, grouped views, and filter input when more than 6 diagrams exist", () => {
    const diagrams: SubDiagramSummary[] = [
      { id: "d_all", name: "Overview", description: "", mode: "all", domainIds: [], tableCount: 49, updatedAt: now },
      { id: "d_1", name: "Identity", description: "", mode: "domain", domainIds: ["dom_identity"], tableCount: 8, updatedAt: now },
      { id: "d_2", name: "Roles (RBAC)", description: "", mode: "domain", domainIds: ["dom_roles"], tableCount: 3, updatedAt: now },
      { id: "d_3", name: "Clients", description: "", mode: "domain", domainIds: ["dom_clients"], tableCount: 6, updatedAt: now },
      { id: "d_4", name: "IAM Core", description: "", mode: "domain", domainIds: ["dom_identity", "dom_roles"], tableCount: 11, updatedAt: now },
      { id: "d_5", name: "Scratch 1", description: "", mode: "custom", domainIds: [], tableCount: 2, updatedAt: now },
      { id: "d_6", name: "Scratch 2", description: "", mode: "custom", domainIds: [], tableCount: 2, updatedAt: now },
    ];

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdSubDiagramsSection
          schema={SCHEMA}
          diagrams={diagrams}
          activeDiagramId="d_all"
          activeDomainId={null}
          isReadonly={false}
          onSelectDiagram={vi.fn()}
          onCreateDiagram={vi.fn()}
          onOpenCreateDiagram={vi.fn()}
          onEditDiagram={vi.fn()}
          onRenameDiagram={vi.fn()}
          onDuplicateDiagram={vi.fn()}
          onDeleteDiagram={vi.fn()}
          onCombineAllDomains={vi.fn()}
        />
      </Theme>,
    );

    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("Sub-Diagrams");
    expect(text).toContain("Overview");
    expect(text).toContain("All 3 domains");
    expect(text).toContain("Domain views");
    expect(text).toContain("Custom views");
    expect(text).toContain("Identity + Roles (RBAC)");
    expect(html).toContain('placeholder="Filter views…"');
    expect(html).toContain("sk-erd-diagram-list");
    expect(html).toContain("sk-erd-diagram-row-actions");
    expect(html).toContain('aria-label="Collapse sub-diagrams"');
    expect(html).toContain('aria-label="New sub-diagram"');
  });

  it("should render Combine All Domains shortcut when no all-mode overview diagram exists", () => {
    const diagrams: SubDiagramSummary[] = [
      { id: "d_1", name: "Identity", description: "", mode: "domain", domainIds: ["dom_identity"], tableCount: 8, updatedAt: now },
    ];

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdSubDiagramsSection
          schema={SCHEMA}
          diagrams={diagrams}
          activeDiagramId="d_1"
          activeDomainId={null}
          isReadonly={false}
          onSelectDiagram={vi.fn()}
          onCreateDiagram={vi.fn()}
          onCombineAllDomains={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain("Combine All Domains");
    expect(html).not.toContain('placeholder="Filter views…"');
  });
});

describe("ErdCanvasToolbar domain combiner", () => {
  it("should display All Domains trigger in overview mode and selected domain count in live preview mode", () => {
    const allHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCanvasToolbar
          isReadonly={false}
          isSnapToGrid={true}
          routingStyle="bezier"
          density="auto"
          focusHops={0}
          hasSelectedTable={false}
          canvasTableCount={4}
          totalTableCount={4}
          domains={DOMAINS}
          diagramMode="all"
          liveDomainSelection={null}
          onChangeLiveDomainSelection={vi.fn()}
          onCombineAllDomains={vi.fn()}
          onAddTable={vi.fn()}
          onAddNote={vi.fn()}
          onAutoLayout={vi.fn()}
          onToggleSnapToGrid={vi.fn()}
          onChangeRoutingStyle={vi.fn()}
          onChangeDensity={vi.fn()}
          onChangeFocusHops={vi.fn()}
          onFitView={vi.fn()}
        />
      </Theme>,
    );
    expect(allHtml).toContain("All Domains");

    const subsetHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCanvasToolbar
          isReadonly={false}
          isSnapToGrid={true}
          routingStyle="bezier"
          density="auto"
          focusHops={0}
          hasSelectedTable={false}
          canvasTableCount={2}
          totalTableCount={4}
          domains={DOMAINS}
          diagramMode="domain"
          liveDomainSelection={["dom_identity", "dom_roles"]}
          onChangeLiveDomainSelection={vi.fn()}
          onCombineAllDomains={vi.fn()}
          onAddTable={vi.fn()}
          onAddNote={vi.fn()}
          onAutoLayout={vi.fn()}
          onToggleSnapToGrid={vi.fn()}
          onChangeRoutingStyle={vi.fn()}
          onChangeDensity={vi.fn()}
          onChangeFocusHops={vi.fn()}
          onFitView={vi.fn()}
        />
      </Theme>,
    );
    expect(subsetHtml).toContain("2 Domains");
  });
});
