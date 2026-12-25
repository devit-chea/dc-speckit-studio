import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Theme } from "@astryxdesign/core/theme";
import type {
  BrowserErdClient,
  CanonicalSchemaDocument,
  ErdProjectSummary,
  SubDiagramDocument,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { dbmlLanguage, tokenizeDbml } from "../dbml-language";
import {
  buildClientSchemaCode,
  describeCodeScope,
  extractCodeSymbols,
  findMatchingLines,
  formatScopedExportFilename,
  projectSchemaForDiagram,
  sanitizeScopeSlug,
} from "../erd-code-utils";
import {
  ErdCodeView,
  isMatchingCodeServerOutput,
  resolveCodeApplyMode,
  resolveNextCodeScopeOnDiagramChange,
} from "../erd-code-view";

const now = "2026-12-06T00:00:00.000Z";

const SAMPLE_PROJECT: ErdProjectSummary = {
  id: "billing-core",
  name: "Billing Core",
  description: "",
  revision: 4,
  tableCount: 2,
  relationshipCount: 1,
  domainCount: 1,
  diagramCount: 1,
  conversationCount: 0,
  createdAt: now,
  updatedAt: now,
};

const SAMPLE_SCHEMA: CanonicalSchemaDocument = {
  schemaVersion: 1,
  projectId: "billing-core",
  revision: 4,
  namespaces: [
    { id: "ns_public", name: "public", description: "", createdAt: now, updatedAt: now },
  ],
  domains: [
    { id: "dom_core", name: "Core", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
  ],
  enums: [
    {
      id: "en_status",
      namespaceId: "ns_public",
      name: "invoice_status",
      values: ["draft", "paid"],
      note: "",
      createdAt: now,
      updatedAt: now,
    },
  ],
  tables: [
    {
      id: "t_users",
      namespaceId: "ns_public",
      domainId: "dom_core",
      name: "users",
      note: "User accounts",
      tags: [],
      columns: [
        {
          id: "c_u_id",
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
      id: "t_invoices",
      namespaceId: "ns_public",
      domainId: "dom_core",
      name: "invoices",
      note: "",
      tags: [],
      columns: [
        {
          id: "c_i_id",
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
        {
          id: "c_i_uid",
          name: "user_id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: false,
          pkOrder: null,
          isNullable: false,
          isUnique: false,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 1,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
  ],
  relationships: [
    {
      id: "rel_1",
      name: "fk_invoices_users",
      sourceTableId: "t_invoices",
      sourceColumnIds: ["c_i_uid"],
      targetTableId: "t_users",
      targetColumnIds: ["c_u_id"],
      cardinality: "1:N",
      isIdentifying: false,
      onDelete: "CASCADE",
      onUpdate: "NO ACTION",
      note: "",
      createdAt: now,
      updatedAt: now,
    },
  ],
  createdAt: now,
  updatedAt: now,
};

describe("ErdCodeView & code utilities", () => {
  it("should extract enum, table, and relationship symbols with line ranges across SQL and DBML", () => {
    const sql = buildClientSchemaCode(SAMPLE_SCHEMA, SAMPLE_PROJECT.name, "sql");
    const sqlSymbols = extractCodeSymbols(sql, "sql", SAMPLE_SCHEMA);

    expect(sqlSymbols.find((s) => s.kind === "enum")?.name).toBe("invoice_status");
    const usersSym = sqlSymbols.find((s) => s.kind === "table" && s.name === "users");
    expect(usersSym?.tableId).toBe("t_users");
    expect(usersSym!.endLine).toBeGreaterThan(usersSym!.startLine);
    expect(sqlSymbols.find((s) => s.kind === "relationship")?.name).toBe("fk_invoices_users");

    const dbml = buildClientSchemaCode(SAMPLE_SCHEMA, SAMPLE_PROJECT.name, "dbml");
    const dbmlSymbols = extractCodeSymbols(dbml, "dbml", SAMPLE_SCHEMA);
    expect(dbmlSymbols.find((s) => s.kind === "enum")?.name).toBe("invoice_status");
    expect(dbmlSymbols.find((s) => s.kind === "table" && s.name === "invoices")?.tableId).toBe("t_invoices");
    expect(dbmlSymbols.find((s) => s.kind === "relationship")?.name).toBe("fk_invoices_users");
  });

  it("should find case-insensitive matching line numbers in code", () => {
    const sql = buildClientSchemaCode(SAMPLE_SCHEMA, SAMPLE_PROJECT.name, "sql");
    const matches = findMatchingLines(sql, "INVOICES");
    expect(matches.length).toBeGreaterThanOrEqual(2);
  });

  it("should render IDE file tabs, symbol outline, highlighted selected table lines, and status bar", () => {
    const client = {
      exportErdSchema: vi.fn().mockResolvedValue({
        ok: true,
        filename: "billing-core.sql",
        mimeType: "application/sql",
        content: "",
      }),
    } as unknown as BrowserErdClient;

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={SAMPLE_SCHEMA}
          activeDiagram={null}
          diagnostics={[]}
          selectedTableId="t_invoices"
          isReadonly={false}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
        />
      </Theme>,
    );

    const text = html.replace(/<[^>]+>/g, "");
    expect(html).toContain("schema.sql");
    expect(html).toContain("schema.dbml");
    expect(html).toContain("schema.json");
    expect(html).toContain("schema.md");
    expect(html).toContain("diagram.drawio");
    expect(html).toContain("Outline");
    expect(html).toContain("TABLES (2)");
    expect(html).toContain("ENUMS (1)");
    expect(html).toContain("RELATIONS (1)");
    expect(text).toContain("CREATE TABLE users");
    expect(text).toContain("CREATE TABLE invoices");
    expect(html).toContain('placeholder="Find in file…"');
    expect(html).toContain("SQL DDL");
    expect(html).toContain("rev 4");
    expect(html).toContain("UTF-8 · LF · Spaces: 2");
    expect(html).toContain('aria-label="Resize code symbol outline"');
    expect(html).toContain('placeholder="Filter outline…"');
    expect(html).toContain("File properties");
    expect(html).toContain("Properties");
    expect(html).toContain("Activity");
    expect(html).toContain("Inspect Table");
  });

  it("should tokenize DBML comments, keywords, declarations, types, attributes, strings, and ref operators", () => {
    const dbml = buildClientSchemaCode(SAMPLE_SCHEMA, SAMPLE_PROJECT.name, "dbml");
    const tokens = tokenizeDbml(dbml);
    const byText = (snippet: string) =>
      tokens.find((t) => dbml.slice(t.start, t.end) === snippet);

    expect(tokens.some((t) => t.type === "comment")).toBe(true);
    expect(byText("Enum")?.type).toBe("keyword");
    expect(byText("invoice_status")?.type).toBe("function");
    expect(byText("Table")?.type).toBe("keyword");
    expect(byText("users")?.type).toBe("function");
    expect(byText("uuid")?.type).toBe("type");
    expect(byText("pk")?.type).toBe("attribute");
    expect(byText("Ref")?.type).toBe("keyword");
    expect(byText("cascade")?.type).toBe("constant");
    expect(byText(">")?.type).toBe("operator");

    const rendered = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <CodeBlock code={dbml} language={dbmlLanguage} hasLineNumbers />
      </Theme>,
    );
    expect(rendered).toContain('data-language="dbml"');
    expect(rendered).toContain("astryx-token-keyword");
    expect(rendered).toContain("astryx-token-type");
    expect(rendered).toContain("astryx-token-attribute");
    expect(rendered).toContain("astryx-token-constant");
  });

  it("should project client schema for single-domain, all-mode, custom, and empty diagrams without leaking enums or cross-domain FKs (Foundational T003)", () => {
    const multiSchema: CanonicalSchemaDocument = {
      ...SAMPLE_SCHEMA,
      domains: [
        { id: "dom_identity", name: "Identity", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
        { id: "dom_billing", name: "Billing", description: "", colorToken: "green", createdAt: now, updatedAt: now },
        { id: "dom_empty", name: "Empty Domain", description: "", colorToken: "slate", createdAt: now, updatedAt: now },
      ],
      enums: [
        {
          id: "en_role",
          namespaceId: "ns_public",
          name: "user_role",
          values: ["admin", "member"],
          note: "",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "en_status",
          namespaceId: "ns_public",
          name: "invoice_status",
          values: ["draft", "paid"],
          note: "",
          createdAt: now,
          updatedAt: now,
        },
      ],
      tables: [
        {
          ...SAMPLE_SCHEMA.tables[0]!,
          domainId: "dom_identity",
          columns: [
            ...SAMPLE_SCHEMA.tables[0]!.columns,
            {
              id: "c_u_role",
              name: "role",
              dataType: "user_role",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: false,
              pkOrder: null,
              isNullable: false,
              isUnique: false,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 1,
            },
          ],
        },
        {
          ...SAMPLE_SCHEMA.tables[1]!,
          domainId: "dom_billing",
          columns: [
            ...SAMPLE_SCHEMA.tables[1]!.columns,
            {
              id: "c_i_status",
              name: "status",
              dataType: "invoice_status[]",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: false,
              pkOrder: null,
              isNullable: false,
              isUnique: false,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 2,
            },
          ],
        },
      ],
    };

    const billingDiagram: SubDiagramDocument = {
      id: "diag_billing",
      projectId: "billing-core",
      name: "Billing",
      description: "",
      mode: "domain",
      domainIds: ["dom_billing"],
      density: "auto",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: [{ tableId: "t_invoices", x: 0, y: 0 }],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };

    const billingProjected = projectSchemaForDiagram(multiSchema, billingDiagram, "diagram");
    expect(billingProjected.tables.map((t) => t.id)).toEqual(["t_invoices"]);
    expect(billingProjected.relationships).toEqual([]);
    expect(billingProjected.enums.map((e) => e.name)).toEqual(["invoice_status"]);
    expect(billingProjected.domains.map((d) => d.id)).toEqual(["dom_billing"]);

    const allDiagram: SubDiagramDocument = {
      ...billingDiagram,
      id: "diag_all",
      name: "All Domains",
      mode: "all",
      domainIds: [],
      nodes: [
        { tableId: "t_users", x: 0, y: 0 },
        { tableId: "t_invoices", x: 300, y: 0 },
      ],
    };
    const allProjected = projectSchemaForDiagram(multiSchema, allDiagram, "diagram");
    expect(allProjected.tables.map((t) => t.id)).toEqual(["t_users", "t_invoices"]);
    expect(allProjected.relationships.map((r) => r.id)).toEqual(["rel_1"]);
    expect(allProjected.enums.map((e) => e.name)).toEqual(["user_role", "invoice_status"]);

    const emptyDiagram: SubDiagramDocument = {
      ...billingDiagram,
      id: "diag_empty",
      name: "Empty Domain",
      mode: "domain",
      domainIds: ["dom_empty"],
      nodes: [],
    };
    const emptyProjected = projectSchemaForDiagram(multiSchema, emptyDiagram, "diagram");
    expect(emptyProjected.tables).toEqual([]);
    expect(emptyProjected.enums).toEqual([]);

    const projectOverride = projectSchemaForDiagram(multiSchema, billingDiagram, "project");
    expect(projectOverride.tables.map((t) => t.id)).toEqual(["t_users", "t_invoices"]);

    expect(sanitizeScopeSlug("Identity + Billing!", "diag_1")).toBe("identity-billing");
    expect(formatScopedExportFilename("billing-core", "sql", billingDiagram, "diagram")).toBe("billing-core-billing.sql");
    expect(formatScopedExportFilename("billing-core", "json", billingDiagram, "diagram")).toBe("billing-core-billing.schema.json");
    expect(formatScopedExportFilename("billing-core", "sql", billingDiagram, "project")).toBe("billing-core.sql");
    expect(formatScopedExportFilename("billing-core", "sql", allDiagram, "diagram")).toBe("billing-core.sql");

    expect(describeCodeScope(multiSchema, billingProjected, billingDiagram, "diagram")).toEqual({
      label: "Billing",
      tableCount: 1,
      isSubset: true,
    });
    expect(describeCodeScope(multiSchema, allProjected, allDiagram, "diagram")).toEqual({
      label: "All Domains",
      tableCount: 2,
      isSubset: false,
    });
    expect(describeCodeScope(multiSchema, projectOverride, billingDiagram, "project")).toEqual({
      label: "Full Project",
      tableCount: 2,
      isSubset: false,
    });
  });

  it("should default ErdCodeView to the active header-top domain diagram, show empty state for 0-table domains, guard stale server outputs, and work in read-only mode (US1 T008)", () => {
    const multiSchema: CanonicalSchemaDocument = {
      ...SAMPLE_SCHEMA,
      domains: [
        { id: "dom_identity", name: "Identity", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
        { id: "dom_billing", name: "Billing", description: "", colorToken: "green", createdAt: now, updatedAt: now },
        { id: "dom_empty", name: "Empty Domain", description: "", colorToken: "slate", createdAt: now, updatedAt: now },
      ],
      enums: [
        {
          id: "en_role",
          namespaceId: "ns_public",
          name: "user_role",
          values: ["admin", "member"],
          note: "",
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "en_status",
          namespaceId: "ns_public",
          name: "invoice_status",
          values: ["draft", "paid"],
          note: "",
          createdAt: now,
          updatedAt: now,
        },
      ],
      tables: [
        {
          ...SAMPLE_SCHEMA.tables[0]!,
          domainId: "dom_identity",
          columns: [
            ...SAMPLE_SCHEMA.tables[0]!.columns,
            {
              id: "c_u_role",
              name: "role",
              dataType: "user_role",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: false,
              pkOrder: null,
              isNullable: false,
              isUnique: false,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 1,
            },
          ],
        },
        {
          ...SAMPLE_SCHEMA.tables[1]!,
          domainId: "dom_billing",
          columns: [
            ...SAMPLE_SCHEMA.tables[1]!.columns,
            {
              id: "c_i_status",
              name: "status",
              dataType: "invoice_status",
              length: null,
              precision: null,
              scale: null,
              isPrimaryKey: false,
              pkOrder: null,
              isNullable: false,
              isUnique: false,
              isAutoIncrement: false,
              defaultValue: null,
              note: "",
              order: 2,
            },
          ],
        },
      ],
    };

    const billingDiagram: SubDiagramDocument = {
      id: "diag_billing",
      projectId: "billing-core",
      name: "Billing",
      description: "",
      mode: "domain",
      domainIds: ["dom_billing"],
      density: "auto",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: [{ tableId: "t_invoices", x: 0, y: 0 }],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };

    const emptyDiagram: SubDiagramDocument = {
      ...billingDiagram,
      id: "diag_empty",
      name: "Empty Domain",
      domainIds: ["dom_empty"],
      nodes: [],
    };

    const client = {
      exportErdSchema: vi.fn().mockResolvedValue({
        ok: true,
        filename: "billing-core-billing.sql",
        mimeType: "application/sql",
        content: "",
      }),
    } as unknown as BrowserErdClient;

    // 1. Default render with Billing activeDiagram scopes code & outline strictly to Billing
    const billingHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={multiSchema}
          activeDiagram={billingDiagram}
          diagnostics={[]}
          selectedTableId={null}
          isReadonly={false}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
        />
      </Theme>,
    );
    const billingText = billingHtml.replace(/<[^>]+>/g, "");
    expect(billingText).toContain("CREATE TABLE invoices");
    expect(billingText).toContain("invoice_status");
    expect(billingText).not.toContain("CREATE TABLE users");
    expect(billingText).not.toContain("user_role");
    expect(billingText).not.toContain("fk_invoices_users");
    expect(billingHtml).toContain("TABLES (1)");
    expect(billingHtml).toContain("ENUMS (1)");

    // 2. Empty domain diagram renders explicit empty state and never leaks full project tables
    const emptyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={multiSchema}
          activeDiagram={emptyDiagram}
          diagnostics={[]}
          selectedTableId={null}
          isReadonly={false}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
        />
      </Theme>,
    );
    const emptyText = emptyHtml.replace(/<[^>]+>/g, "");
    expect(emptyText).toContain("No tables in");
    expect(emptyText).toContain("Empty Domain");
    expect(emptyText).not.toContain("CREATE TABLE users");
    expect(emptyText).not.toContain("CREATE TABLE invoices");

    // 3. Read-only mode still renders scoped Billing code without Edit mode toggle
    const readonlyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={multiSchema}
          activeDiagram={billingDiagram}
          diagnostics={[]}
          selectedTableId={null}
          isReadonly={true}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
        />
      </Theme>,
    );
    const readonlyText = readonlyHtml.replace(/<[^>]+>/g, "");
    expect(readonlyText).toContain("CREATE TABLE invoices");
    expect(readonlyText).not.toContain("CREATE TABLE users");
    expect(readonlyHtml).not.toContain('aria-label="Code editor mode"');

    // 4. Switching header-top diagram resets temporary Full Project override back to diagram scope
    expect(resolveNextCodeScopeOnDiagramChange("diag_billing", "diag_identity")).toBe("diagram");
    expect(resolveNextCodeScopeOnDiagramChange("diag_billing", "diag_billing")).toBeNull();

    // 5. Stale server output matching requires diagramId + diagramUpdatedAt + format + scope + revision
    const staleOutput = {
      format: "sql" as const,
      scope: "diagram" as const,
      diagramId: "diag_billing",
      diagramUpdatedAt: now,
      revision: 4,
      filename: "billing-core-billing.sql",
      mimeType: "application/sql",
      content: "CREATE TABLE invoices ();",
    };
    expect(
      isMatchingCodeServerOutput(staleOutput, {
        format: "sql",
        scope: "diagram",
        diagramId: "diag_billing",
        diagramUpdatedAt: now,
        revision: 4,
      }),
    ).toBe(true);
    expect(
      isMatchingCodeServerOutput(staleOutput, {
        format: "sql",
        scope: "diagram",
        diagramId: "diag_identity",
        diagramUpdatedAt: now,
        revision: 4,
      }),
    ).toBe(false);
    expect(
      isMatchingCodeServerOutput(staleOutput, {
        format: "sql",
        scope: "diagram",
        diagramId: "diag_billing",
        diagramUpdatedAt: "2026-12-11T01:00:00.000Z",
        revision: 4,
      }),
    ).toBe(false);
  });

  it("should render scoped breadcrumb badge, scoped download filename, scoped outline symbols, and scoped find-in-file matches (US2 T014)", () => {
    const billingDiagram: SubDiagramDocument = {
      id: "diag_billing",
      projectId: "billing-core",
      name: "Billing",
      description: "",
      mode: "domain",
      domainIds: ["dom_core"],
      density: "auto",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: [{ tableId: "t_invoices", x: 0, y: 0 }],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };

    const client = {
      exportErdSchema: vi.fn().mockResolvedValue({
        ok: true,
        filename: "billing-core-billing.sql",
        mimeType: "application/sql",
        content: "",
      }),
    } as unknown as BrowserErdClient;

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={SAMPLE_SCHEMA}
          activeDiagram={billingDiagram}
          diagnostics={[]}
          selectedTableId="t_invoices"
          isReadonly={false}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
        />
      </Theme>,
    );

    // Breadcrumb shows active scope badge and scoped filename
    expect(html).toContain("Billing · 1 table");
    expect(html).toContain("billing-core-billing.sql");
    expect(html).toContain('aria-label="Download billing-core-billing.sql"');

    // Scoped search only matches scoped code (users is excluded)
    const scoped = projectSchemaForDiagram(SAMPLE_SCHEMA, billingDiagram, "diagram");
    const scopedSql = buildClientSchemaCode(scoped, SAMPLE_PROJECT.name, "sql");
    expect(findMatchingLines(scopedSql, "invoices").length).toBeGreaterThanOrEqual(1);
    expect(findMatchingLines(scopedSql, "CREATE TABLE users")).toEqual([]);
    const scopedSymbols = extractCodeSymbols(scopedSql, "sql", scoped);
    expect(scopedSymbols.filter((s) => s.kind === "table").map((s) => s.name)).toEqual(["invoices"]);
  });

  it("should enforce non-destructive merge applyMode while scoped to a subset and allow replace only on full project (US3 T016)", () => {
    // Subset scope always forces merge regardless of requested mode
    expect(resolveCodeApplyMode("replace", true)).toBe("merge");
    expect(resolveCodeApplyMode("merge", true)).toBe("merge");

    // Full project scope honors user choice
    expect(resolveCodeApplyMode("replace", false)).toBe("replace");
    expect(resolveCodeApplyMode("merge", false)).toBe("merge");

    const billingDiagram: SubDiagramDocument = {
      id: "diag_billing",
      projectId: "billing-core",
      name: "Billing",
      description: "",
      mode: "domain",
      domainIds: ["dom_core"],
      density: "auto",
      isGridVisible: true,
      isSnapToGrid: true,
      nodes: [{ tableId: "t_invoices", x: 0, y: 0 }],
      domainFrames: [],
      notes: [],
      edgeWaypoints: {},
      viewport: { x: 0, y: 0, zoom: 1 },
      createdAt: now,
      updatedAt: now,
    };

    const client = {
      exportErdSchema: vi.fn().mockResolvedValue({
        ok: true,
        filename: "billing-core-billing.sql",
        mimeType: "application/sql",
        content: "",
      }),
    } as unknown as BrowserErdClient;

    const onDirtyChange = vi.fn();
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCodeView
          client={client}
          project={SAMPLE_PROJECT}
          schema={SAMPLE_SCHEMA}
          activeDiagram={billingDiagram}
          diagnostics={[]}
          selectedTableId={null}
          isReadonly={false}
          onSelectTable={vi.fn()}
          onOpenDiagnostics={vi.fn()}
          onSchemaApplied={vi.fn()}
          onDirtyChange={onDirtyChange}
        />
      </Theme>,
    );
    expect(html).toContain("billing-core-billing.sql");
  });
});
