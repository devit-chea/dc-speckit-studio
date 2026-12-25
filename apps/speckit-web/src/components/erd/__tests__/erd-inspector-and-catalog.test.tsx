import { Theme } from "@astryxdesign/core/theme";
import type { CanonicalSchemaDocument } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ErdCatalogRail } from "../erd-catalog-rail";
import { ErdCatalogTable } from "../erd-catalog-table";
import { ErdTableInspector } from "../erd-table-inspector";

const now = "2026-12-06T00:00:00.000Z";

const SAMPLE_SCHEMA: CanonicalSchemaDocument = {
  schemaVersion: 1,
  projectId: "demo",
  revision: 1,
  namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
  domains: [{ id: "dom_billing", name: "Billing", description: "", colorToken: "blue", createdAt: now, updatedAt: now }],
  enums: [],
  tables: [
    {
      id: "t_users",
      namespaceId: "ns_default",
      domainId: "dom_billing",
      name: "users",
      note: "Core account entity",
      tags: ["core"],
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
      namespaceId: "ns_default",
      domainId: "dom_billing",
      name: "invoices",
      note: "Billing invoices",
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
      indexes: [
        { id: "idx_i_uid", name: "idx_invoices_user_id", columnIds: ["c_i_uid"], isUnique: false, filterNote: null, note: "" },
      ],
      constraints: [],
      createdAt: now,
      updatedAt: now,
    },
  ],
  relationships: [
    {
      id: "rel_1",
      name: "fk_invoices_user",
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

describe("ErdTableInspector & ErdCatalogTable — US2", () => {
  it("should render table columns, PK badge, indexes, outgoing relationship, and SQL DDL preview in Detail View", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdTableInspector
          schema={SAMPLE_SCHEMA}
          table={SAMPLE_SCHEMA.tables[1]!}
          diagnostics={[]}
          isReadonly={false}
          onApplyOps={vi.fn(async () => true)}
          onSelectTable={vi.fn()}
        />
      </Theme>,
    );

    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("invoices");
    expect(text).toContain("user_id");
    expect(text).toContain("idx_invoices_user_id");
    expect(text).toContain("users (1:N)");
    expect(text).toContain("CREATE TABLE invoices");
    // Redesigned inspector collapses inline creators behind + triggers and uses per-column menus
    expect(html).toContain('aria-label="Add column"');
    expect(html).toContain('aria-label="Add index"');
    expect(html).toContain('aria-label="Add relationship"');
    expect(html).toContain('aria-label="Actions for column user_id"');
    expect(html).not.toContain('placeholder="column_name"');
    expect(text).toContain("FK");
    expect(text).toContain("user_id → id");
  });

  it("should render entities and relation counts in ErdCatalogTable", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdCatalogTable
          schema={SAMPLE_SCHEMA}
          diagnostics={[]}
          selectedTableId="t_invoices"
          onSelectTable={vi.fn()}
          onFocusOnCanvas={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain("users");
    expect(html).toContain("invoices");
    expect(html).toContain("Showing 2 of 2 entities");
    expect(html).toContain('aria-label="Catalog table pagination"');
    expect(html).toContain('aria-selected="true"');
  });

  it("should paginate ErdCatalogTable rows and expose sortable headers and page controls for larger schemas", () => {
    const manyTables = Array.from({ length: 15 }, (_, idx) => ({
      ...SAMPLE_SCHEMA.tables[0]!,
      id: `t_${idx + 1}`,
      name: `entity_${String(idx + 1).padStart(2, "0")}`,
    }));
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCatalogTable
          schema={{ ...SAMPLE_SCHEMA, tables: manyTables }}
          diagnostics={[]}
          selectedTableId={null}
          onSelectTable={vi.fn()}
          onFocusOnCanvas={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain("Showing 1–10 of 15 entities");
    expect(html).toContain("entity_01");
    expect(html).toContain("entity_10");
    expect(html).not.toContain("entity_11");
    expect(html).toContain('aria-label="Catalog table pagination"');
    expect(html).toContain('aria-label="Go to page 1"');
    expect(html).toContain('aria-label="Go to page 2"');
    expect(html).toContain("lucide-arrow-up-down");
    expect(html).toContain('aria-rowcount="15"');
  });

  it("should render EmptyState in ErdCatalogTable when schema has no tables", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <ErdCatalogTable
          schema={{ ...SAMPLE_SCHEMA, tables: [], relationships: [] }}
          diagnostics={[]}
          selectedTableId={null}
          onSelectTable={vi.fn()}
          onFocusOnCanvas={vi.fn()}
        />
      </Theme>,
    );

    expect(html).toContain("No tables in schema yet");
    expect(html).not.toContain('aria-label="Catalog table pagination"');
  });

  it("should render Sub-Diagrams, Domains selector, and Entity rows without permanently open creator inputs in ErdCatalogRail", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdCatalogRail
          schema={SAMPLE_SCHEMA}
          diagrams={[
            {
              id: "diag_overview",
              name: "Overview",
              description: "",
              mode: "all",
              domainIds: [],
              tableCount: 2,
              updatedAt: now,
            },
          ]}
          activeDiagramId="diag_overview"
          selectedTableId="t_invoices"
          diagnostics={[
            {
              id: "d1",
              code: "missing_fk_index",
              severity: "warning",
              message: "Unindexed FK",
              tableId: "t_invoices",
            },
          ]}
          isReadonly={false}
          onSelectDiagram={vi.fn()}
          onCreateDiagram={vi.fn()}
          onRenameDiagram={vi.fn()}
          onDeleteDiagram={vi.fn()}
          onCreateDomain={vi.fn()}
          onCreateTable={vi.fn()}
          onSelectTable={vi.fn()}
          onAddTableToDiagram={vi.fn()}
        />
      </Theme>,
    );

    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("Sub-Diagrams");
    expect(text).toContain("Overview");
    expect(text).toContain("Domains");
    expect(text).toContain("All Domains");
    expect(text).toContain("Entities");
    expect(text).toContain("Billing");
    expect(text).toContain("users");
    expect(text).toContain("1 col");
    expect(text).toContain("invoices");
    expect(text).toContain("2 cols");
    expect(html).toContain('data-variant="lineGuides"');
    expect(html).toContain("sk-erd-entity-tree");
    expect(html).toContain('aria-label="New sub-diagram"');
    expect(html).toContain('aria-label="Actions for Overview"');
    expect(html).toContain('aria-label="New domain"');
    expect(html).toContain('aria-label="Quick add table"');
    expect(html).not.toContain('placeholder="Diagram name..."');
    expect(html).not.toContain('placeholder="Domain name..."');
    expect(html).not.toContain('placeholder="Table name..."');
  });

  it("should omit create, diagram actions, and add-to-diagram controls in readonly ErdCatalogRail", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdCatalogRail
          schema={SAMPLE_SCHEMA}
          diagrams={[
            {
              id: "diag_overview",
              name: "Overview",
              description: "",
              mode: "all",
              domainIds: [],
              tableCount: 2,
              updatedAt: now,
            },
          ]}
          activeDiagramId="diag_overview"
          selectedTableId={null}
          diagnostics={[]}
          isReadonly={true}
          onSelectDiagram={vi.fn()}
          onCreateDiagram={vi.fn()}
          onRenameDiagram={vi.fn()}
          onDeleteDiagram={vi.fn()}
          onCreateDomain={vi.fn()}
          onCreateTable={vi.fn()}
          onSelectTable={vi.fn()}
          onAddTableToDiagram={vi.fn()}
        />
      </Theme>,
    );

    expect(html).not.toContain('aria-label="New sub-diagram"');
    expect(html).not.toContain('aria-label="Actions for Overview"');
    expect(html).not.toContain('aria-label="New domain"');
    expect(html).not.toContain('aria-label="Quick add table"');
    expect(html).not.toContain('aria-label="Add users to diagram"');
  });
});
