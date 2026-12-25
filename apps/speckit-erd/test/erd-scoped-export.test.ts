import { afterEach, describe, expect, it } from "vitest";
import { buildErdApp, type ErdApp } from "../src/bootstrap.js";
import {
  projectSchemaDocument,
  sanitizeScopeSlug,
} from "../src/modules/erd/codecs/schema-projection.js";
import type {
  CanonicalSchemaDocument,
  SubDiagramDocument,
} from "../src/modules/erd/erd.types.js";

const NOW = "2026-12-11T00:00:00.000Z";

function makeMultiDomainSchema(): CanonicalSchemaDocument {
  return {
    schemaVersion: 1,
    projectId: "commerce",
    revision: 5,
    namespaces: [
      { id: "ns_public", name: "public", description: "", createdAt: NOW, updatedAt: NOW },
      { id: "ns_billing", name: "billing", description: "", createdAt: NOW, updatedAt: NOW },
      { id: "ns_analytics", name: "analytics", description: "", createdAt: NOW, updatedAt: NOW },
    ],
    domains: [
      { id: "dom_identity", name: "Identity", description: "", colorToken: "blue", createdAt: NOW, updatedAt: NOW },
      { id: "dom_billing", name: "Billing", description: "", colorToken: "green", createdAt: NOW, updatedAt: NOW },
      { id: "dom_empty", name: "Empty Domain", description: "", colorToken: "slate", createdAt: NOW, updatedAt: NOW },
    ],
    enums: [
      {
        id: "en_role",
        namespaceId: "ns_public",
        name: "user_role",
        values: ["admin", "member"],
        note: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "en_inv_status",
        namespaceId: "ns_billing",
        name: "invoice_status",
        values: ["draft", "paid"],
        note: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "en_tags",
        namespaceId: "ns_billing",
        name: "billing_tag",
        values: ["vip", "recurring"],
        note: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "en_unused",
        namespaceId: "ns_analytics",
        name: "event_kind",
        values: ["click", "view"],
        note: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    tables: [
      {
        id: "t_users",
        namespaceId: "ns_public",
        domainId: "dom_identity",
        name: "users",
        note: "",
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
        indexes: [],
        constraints: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "t_invoices",
        namespaceId: "ns_billing",
        domainId: "dom_billing",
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
          {
            id: "c_i_status",
            name: "status",
            dataType: "billing.invoice_status",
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
          {
            id: "c_i_tags",
            name: "tags",
            dataType: "billing_tag[]",
            length: null,
            precision: null,
            scale: null,
            isPrimaryKey: false,
            pkOrder: null,
            isNullable: true,
            isUnique: false,
            isAutoIncrement: false,
            defaultValue: null,
            note: "",
            order: 3,
          },
        ],
        indexes: [],
        constraints: [],
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "t_payments",
        namespaceId: "ns_billing",
        domainId: "dom_billing",
        name: "payments",
        note: "",
        tags: [],
        columns: [
          {
            id: "c_p_id",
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
            id: "c_p_iid",
            name: "invoice_id",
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
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    relationships: [
      {
        id: "rel_cross",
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
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "rel_intra_billing",
        name: "fk_payments_invoices",
        sourceTableId: "t_payments",
        sourceColumnIds: ["c_p_iid"],
        targetTableId: "t_invoices",
        targetColumnIds: ["c_i_id"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeDiagram(overrides: Partial<SubDiagramDocument>): SubDiagramDocument {
  return {
    id: "diag_test",
    projectId: "commerce",
    name: "Test View",
    description: "",
    mode: "domain",
    domainIds: [],
    density: "auto",
    isGridVisible: true,
    isSnapToGrid: true,
    nodes: [],
    domainFrames: [],
    notes: [],
    edgeWaypoints: {},
    viewport: { x: 0, y: 0, zoom: 1 },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe("schema-projection unit tests (Foundational T002)", () => {
  it("should return the full schema untouched for all-mode diagrams without domainId", () => {
    const schema = makeMultiDomainSchema();
    const allDiag = makeDiagram({ id: "diag_all", name: "All Domains", mode: "all" });

    const projected = projectSchemaDocument(schema, { diagram: allDiag });
    expect(projected.tables.map((t) => t.id)).toEqual(["t_users", "t_invoices", "t_payments"]);
    expect(projected.relationships.map((r) => r.id)).toEqual(["rel_cross", "rel_intra_billing"]);
    expect(projected.enums.map((e) => e.id)).toEqual(["en_role", "en_inv_status", "en_tags", "en_unused"]);
    expect(projected.domains.map((d) => d.id)).toEqual(["dom_identity", "dom_billing", "dom_empty"]);
  });

  it("should project single-domain diagram with intra-domain FKs, referenced enums (qualified & array), and relevant domains/namespaces only", () => {
    const schema = makeMultiDomainSchema();
    const billingDiag = makeDiagram({
      id: "diag_billing",
      name: "Billing",
      mode: "domain",
      domainIds: ["dom_billing"],
      nodes: [
        { tableId: "t_invoices", x: 0, y: 0 },
        { tableId: "t_payments", x: 300, y: 0 },
      ],
    });

    const projected = projectSchemaDocument(schema, { diagram: billingDiag });
    expect(projected.tables.map((t) => t.id)).toEqual(["t_invoices", "t_payments"]);
    expect(projected.relationships.map((r) => r.id)).toEqual(["rel_intra_billing"]);
    expect(projected.enums.map((e) => e.id)).toEqual(["en_inv_status", "en_tags"]);
    expect(projected.domains.map((d) => d.id)).toEqual(["dom_billing"]);
    expect(projected.namespaces.map((n) => n.id)).toEqual(["ns_billing"]);
  });

  it("should project combined multi-domain diagram including cross-domain FKs when both endpoints are present", () => {
    const schema = makeMultiDomainSchema();
    const combinedDiag = makeDiagram({
      id: "diag_combined",
      name: "Identity + Billing",
      mode: "domain",
      domainIds: ["dom_identity", "dom_billing"],
      nodes: [
        { tableId: "t_users", x: 0, y: 0 },
        { tableId: "t_invoices", x: 300, y: 0 },
      ],
    });

    const projected = projectSchemaDocument(schema, { diagram: combinedDiag });
    expect(projected.tables.map((t) => t.id)).toEqual(["t_users", "t_invoices"]);
    expect(projected.relationships.map((r) => r.id)).toEqual(["rel_cross"]);
    expect(projected.enums.map((e) => e.id)).toEqual(["en_role", "en_inv_status", "en_tags"]);
    expect(projected.domains.map((d) => d.id)).toEqual(["dom_identity", "dom_billing"]);
    expect(projected.namespaces.map((n) => n.id)).toEqual(["ns_public", "ns_billing"]);
  });

  it("should project custom sub-diagram strictly by placed nodes without leaking unselected domains", () => {
    const schema = makeMultiDomainSchema();
    const customDiag = makeDiagram({
      id: "diag_custom",
      name: "Checkout Slice",
      mode: "custom",
      domainIds: [],
      nodes: [{ tableId: "t_users", x: 0, y: 0 }],
    });

    const projected = projectSchemaDocument(schema, { diagram: customDiag });
    expect(projected.tables.map((t) => t.id)).toEqual(["t_users"]);
    expect(projected.relationships).toEqual([]);
    expect(projected.enums.map((e) => e.id)).toEqual(["en_role"]);
    expect(projected.domains.map((d) => d.id)).toEqual(["dom_identity"]);
    expect(projected.namespaces.map((n) => n.id)).toEqual(["ns_public"]);
  });

  it("should preserve 0 tables for an empty subset diagram without falling back to full project", () => {
    const schema = makeMultiDomainSchema();
    const emptyDiag = makeDiagram({
      id: "diag_empty",
      name: "Empty Domain",
      mode: "domain",
      domainIds: ["dom_empty"],
      nodes: [],
    });

    const projected = projectSchemaDocument(schema, { diagram: emptyDiag });
    expect(projected.tables).toEqual([]);
    expect(projected.relationships).toEqual([]);
    expect(projected.enums).toEqual([]);
    expect(projected.domains.map((d) => d.id)).toEqual(["dom_empty"]);
    expect(projected.namespaces).toEqual([]);
  });

  it("should support domainId filtering and intersection with a subset diagram", () => {
    const schema = makeMultiDomainSchema();
    const byDomain = projectSchemaDocument(schema, { domainId: "dom_identity" });
    expect(byDomain.tables.map((t) => t.id)).toEqual(["t_users"]);
    expect(byDomain.enums.map((e) => e.id)).toEqual(["en_role"]);

    const combinedDiag = makeDiagram({
      id: "diag_combined",
      name: "Identity + Billing",
      mode: "domain",
      domainIds: ["dom_identity", "dom_billing"],
      nodes: [
        { tableId: "t_users", x: 0, y: 0 },
        { tableId: "t_invoices", x: 300, y: 0 },
      ],
    });
    const intersected = projectSchemaDocument(schema, { diagram: combinedDiag, domainId: "dom_billing" });
    expect(intersected.tables.map((t) => t.id)).toEqual(["t_invoices"]);
  });

  it("should sanitize scope slugs to safe bounded [a-z0-9-] identifiers with fallback", () => {
    expect(sanitizeScopeSlug("Identity + Billing (Core)", "diag_1")).toBe("identity-billing-core");
    expect(sanitizeScopeSlug("../../../etc/passwd", "diag_2")).toBe("etc-passwd");
    expect(sanitizeScopeSlug("日本語 / !!!", "diag_fallback")).toBe("diag-fallback");
    expect(sanitizeScopeSlug("a".repeat(80), "diag_long").length).toBeLessThanOrEqual(48);
  });
});

describe("GET /v1/erd/projects/:projectId/export scoped integration tests (US1 T007)", () => {
  const API_KEY = "test-erd-scoped-key";
  const AUTH = { authorization: `Bearer ${API_KEY}` };
  let app: ErdApp | null = null;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }
  });

  async function seedMultiDomainProject() {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    const createRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects",
      headers: AUTH,
      payload: { name: "Commerce" },
    });
    expect(createRes.statusCode).toBe(201);

    const batchRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/schema/batch",
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [
          { op: "create_domain", id: "dom_identity", name: "Identity", colorToken: "blue" },
          { op: "create_domain", id: "dom_billing", name: "Billing", colorToken: "green" },
          { op: "create_domain", id: "dom_empty", name: "Empty Domain", colorToken: "slate" },
          { op: "create_enum", id: "en_role", name: "user_role", values: ["admin", "member"] },
          { op: "create_enum", id: "en_inv_status", name: "invoice_status", values: ["draft", "paid"] },
          {
            op: "create_table",
            id: "tbl_users",
            domainId: "dom_identity",
            name: "users",
            columns: [
              { id: "c_u_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
              { id: "c_u_role", name: "role", dataType: "user_role", isNullable: false },
            ],
          },
          {
            op: "create_table",
            id: "tbl_invoices",
            domainId: "dom_billing",
            name: "invoices",
            columns: [
              { id: "c_i_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
              { id: "c_i_uid", name: "user_id", dataType: "uuid", isNullable: false },
              { id: "c_i_status", name: "status", dataType: "invoice_status", isNullable: false },
            ],
          },
          {
            op: "create_table",
            id: "tbl_payments",
            domainId: "dom_billing",
            name: "payments",
            columns: [
              { id: "c_p_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
              { id: "c_p_iid", name: "invoice_id", dataType: "uuid", isNullable: false },
            ],
          },
          {
            op: "create_relationship",
            id: "rel_cross",
            name: "fk_invoices_users",
            sourceTableId: "tbl_invoices",
            sourceColumnIds: ["c_i_uid"],
            targetTableId: "tbl_users",
            targetColumnIds: ["c_u_id"],
            cardinality: "1:N",
          },
          {
            op: "create_relationship",
            id: "rel_intra",
            name: "fk_payments_invoices",
            sourceTableId: "tbl_payments",
            sourceColumnIds: ["c_p_iid"],
            targetTableId: "tbl_invoices",
            targetColumnIds: ["c_i_id"],
            cardinality: "1:N",
          },
        ],
      },
    });
    expect(batchRes.statusCode).toBe(200);

    const listDiagRes = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/commerce/diagrams",
      headers: AUTH,
    });
    const allDiagramId = listDiagRes.json().diagrams[0].id as string;

    const billingDiagRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/diagrams",
      headers: AUTH,
      payload: { name: "Billing", mode: "domain", domainIds: ["dom_billing"] },
    });
    const billingDiagramId = billingDiagRes.json().diagram.id as string;

    const emptyDiagRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/diagrams",
      headers: AUTH,
      payload: { name: "Empty Domain", mode: "domain", domainIds: ["dom_empty"] },
    });
    const emptyDiagramId = emptyDiagRes.json().diagram.id as string;

    const customDiagRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/diagrams",
      headers: AUTH,
      payload: { name: "Users Only", mode: "custom", tableIds: ["tbl_users"] },
    });
    const customDiagramId = customDiagRes.json().diagram.id as string;

    return { server, allDiagramId, billingDiagramId, emptyDiagramId, customDiagramId };
  }

  it("should scope SQL, DBML, Markdown, JSON, and Draw.io exports strictly to diagramId across single-domain, custom, empty, and all-mode views", async () => {
    const { server, allDiagramId, billingDiagramId, emptyDiagramId, customDiagramId } =
      await seedMultiDomainProject();

    // 1. SQL scoped to Billing
    const sqlBilling = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${billingDiagramId}`,
      headers: AUTH,
    });
    expect(sqlBilling.statusCode).toBe(200);
    const sqlText = sqlBilling.json().content as string;
    expect(sqlText).toContain("CREATE TABLE invoices");
    expect(sqlText).toContain("CREATE TABLE payments");
    expect(sqlText).toContain("CREATE TYPE invoice_status AS ENUM");
    expect(sqlText).toContain("fk_payments_invoices");
    expect(sqlText).not.toContain("CREATE TABLE users");
    expect(sqlText).not.toContain("user_role");
    expect(sqlText).not.toContain("fk_invoices_users");

    // 2. DBML scoped to Billing
    const dbmlBilling = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=dbml&diagramId=${billingDiagramId}`,
      headers: AUTH,
    });
    expect(dbmlBilling.statusCode).toBe(200);
    const dbmlText = dbmlBilling.json().content as string;
    expect(dbmlText).toContain("Table invoices");
    expect(dbmlText).toContain("Table payments");
    expect(dbmlText).toContain("Enum invoice_status");
    expect(dbmlText).toContain("TableGroup Billing");
    expect(dbmlText).not.toContain("Table users");
    expect(dbmlText).not.toContain("Enum user_role");
    expect(dbmlText).not.toContain("fk_invoices_users");

    // 3. Markdown scoped to Billing
    const mdBilling = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=markdown&diagramId=${billingDiagramId}`,
      headers: AUTH,
    });
    expect(mdBilling.statusCode).toBe(200);
    const mdText = mdBilling.json().content as string;
    expect(mdText).toContain("**Tables**: 2");
    expect(mdText).toContain("`public.invoices`");
    expect(mdText).not.toContain("`public.users`");

    // 4. JSON scoped to Billing
    const jsonBilling = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=json&diagramId=${billingDiagramId}`,
      headers: AUTH,
    });
    expect(jsonBilling.statusCode).toBe(200);
    const parsedJson = JSON.parse(jsonBilling.json().content as string);
    expect(parsedJson.tables.map((t: { name: string }) => t.name)).toEqual(["invoices", "payments"]);
    expect(parsedJson.enums.map((e: { name: string }) => e.name)).toEqual(["invoice_status"]);
    expect(parsedJson.relationships.map((r: { name: string }) => r.name)).toEqual(["fk_payments_invoices"]);

    // 5. Custom diagram scoped to Users Only
    const sqlCustom = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${customDiagramId}`,
      headers: AUTH,
    });
    expect(sqlCustom.statusCode).toBe(200);
    expect(sqlCustom.json().content).toContain("CREATE TABLE users");
    expect(sqlCustom.json().content).toContain("user_role");
    expect(sqlCustom.json().content).not.toContain("CREATE TABLE invoices");

    // 6. Empty diagram MUST NOT fall back to full project in SQL, JSON, or Draw.io XML
    const sqlEmpty = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${emptyDiagramId}`,
      headers: AUTH,
    });
    expect(sqlEmpty.statusCode).toBe(200);
    expect(sqlEmpty.json().content).not.toContain("CREATE TABLE");

    const drawioEmpty = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=drawio&diagramId=${emptyDiagramId}`,
      headers: AUTH,
    });
    expect(drawioEmpty.statusCode).toBe(200);
    expect(drawioEmpty.json().content).not.toContain("shape=table");
    expect(drawioEmpty.json().content).not.toContain("users");
    expect(drawioEmpty.json().content).not.toContain("invoices");

    // 7. All-mode diagram returns full project including cross-domain FK
    const sqlAll = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${allDiagramId}`,
      headers: AUTH,
    });
    expect(sqlAll.statusCode).toBe(200);
    expect(sqlAll.json().content).toContain("CREATE TABLE users");
    expect(sqlAll.json().content).toContain("CREATE TABLE invoices");
    expect(sqlAll.json().content).toContain("fk_invoices_users");

    // 8. Unknown diagramId returns 404
    const missingDiag = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=diag_nonexistent`,
      headers: AUTH,
    });
    expect(missingDiag.statusCode).toBe(404);
  });

  it("should return domain-scoped filenames across all 5 formats and sanitized fallback slugs for non-ASCII diagram names (US2 T013)", async () => {
    const { server, allDiagramId, billingDiagramId } = await seedMultiDomainProject();

    // Scoped filenames for Billing across all 5 formats
    const expectations: Array<[string, string]> = [
      ["sql", "commerce-billing.sql"],
      ["dbml", "commerce-billing.dbml"],
      ["markdown", "commerce-billing.md"],
      ["json", "commerce-billing.schema.json"],
      ["drawio", "commerce-billing.drawio"],
    ];
    for (const [fmt, expectedFilename] of expectations) {
      const res = await server.inject({
        method: "GET",
        url: `/v1/erd/projects/commerce/export?format=${fmt}&diagramId=${billingDiagramId}`,
        headers: AUTH,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().filename).toBe(expectedFilename);
    }

    // All-mode diagram preserves full-project filenames
    const fullSql = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${allDiagramId}`,
      headers: AUTH,
    });
    expect(fullSql.statusCode).toBe(200);
    expect(fullSql.json().filename).toBe("commerce.sql");

    // Non-ASCII diagram name falls back safely to sanitized diagramId
    const nonAsciiDiagRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/diagrams",
      headers: AUTH,
      payload: { name: "課金ドメイン!!!", mode: "domain", domainIds: ["dom_billing"] },
    });
    const nonAsciiId = nonAsciiDiagRes.json().diagram.id as string;
    const nonAsciiExport = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/commerce/export?format=sql&diagramId=${nonAsciiId}`,
      headers: AUTH,
    });
    expect(nonAsciiExport.statusCode).toBe(200);
    expect(nonAsciiExport.json().filename).toBe(
      `commerce-${sanitizeScopeSlug("課金ドメイン!!!", nonAsciiId)}.sql`,
    );
  });
});
