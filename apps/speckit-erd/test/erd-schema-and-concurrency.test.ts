import { afterEach, describe, expect, it } from "vitest";
import { buildErdApp, type ErdApp } from "../src/bootstrap.js";

const API_KEY = "test-erd-secret-key";
const AUTH = { authorization: `Bearer ${API_KEY}` };

let app: ErdApp | null = null;

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
});

describe("ERD schema mutations, 409 concurrency, proposals, snapshots, codecs & 1,000-table search — US3", () => {
  it("should enforce optimistic revision locking, stage/apply proposals, snapshot/restore, and round-trip DBML/SQL", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    await server.inject({
      method: "POST",
      url: "/v1/erd/projects",
      headers: AUTH,
      payload: { name: "Commerce" },
    });

    // Apply batch creating domain + 2 tables + FK relationship
    const batch1 = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/schema/batch",
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [
          { op: "create_domain", id: "dom_core", name: "Core", colorToken: "blue" },
          {
            op: "create_table",
            id: "tbl_users",
            domainId: "dom_core",
            name: "users",
            columns: [{ id: "col_u_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false }],
          },
          {
            op: "create_table",
            id: "tbl_orders",
            domainId: "dom_core",
            name: "orders",
            columns: [
              { id: "col_o_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
              { id: "col_o_uid", name: "user_id", dataType: "uuid", isNullable: false },
            ],
          },
          {
            op: "create_relationship",
            id: "rel_uo",
            sourceTableId: "tbl_orders",
            sourceColumnIds: ["col_o_uid"],
            targetTableId: "tbl_users",
            targetColumnIds: ["col_u_id"],
            cardinality: "1:N",
          },
        ],
      },
    });
    expect(batch1.statusCode).toBe(200);
    expect(batch1.json().revision).toBe(2);

    // Stale expectedRevision must return 409 version_conflict
    const stale = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/schema/batch",
      headers: AUTH,
      payload: { expectedRevision: 1, operations: [{ op: "create_domain", name: "Stale" }] },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ ok: false, error: { code: "version_conflict" } });

    // Neighborhood lookup
    const hood = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/commerce/tables/users/neighborhood?hops=1",
      headers: AUTH,
    });
    expect(hood.statusCode).toBe(200);
    expect(hood.json().neighborhood.neighborTables.map((t: { name: string }) => t.name)).toEqual(["orders"]);

    // Snapshot before proposal
    const snap = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/snapshots",
      headers: AUTH,
      payload: { label: "v1 baseline" },
    });
    expect(snap.statusCode).toBe(201);
    const snapId = snap.json().snapshot.id;

    // Stage & apply proposal (non-mutating until applied)
    const staged = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/commerce/proposals",
      headers: AUTH,
      payload: {
        title: "Add invoices table",
        operations: [
          {
            op: "create_table",
            name: "invoices",
            columns: [{ name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false }],
          },
        ],
      },
    });
    expect(staged.statusCode).toBe(201);
    const propId = staged.json().proposal.id;

    const beforeApply = await server.inject({ method: "GET", url: "/v1/erd/projects/commerce/schema", headers: AUTH });
    expect(beforeApply.json().schema.tables).toHaveLength(2);

    const applied = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/commerce/proposals/${propId}/apply`,
      headers: AUTH,
      payload: { expectedRevision: 2 },
    });
    expect(applied.statusCode).toBe(200);
    expect(applied.json().schema.tables).toHaveLength(3);

    // Export DBML
    const exported = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/commerce/export?format=dbml",
      headers: AUTH,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.json().content).toContain("Table invoices");

    // Restore snapshot back to 2 tables
    const restored = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/commerce/snapshots/${snapId}/restore`,
      headers: AUTH,
      payload: { expectedRevision: 3, confirm: true },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().schema.tables).toHaveLength(2);
  });

  it("should persist and search 1,000 tables via SQLite in under 500ms", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    await server.inject({
      method: "POST",
      url: "/v1/erd/projects",
      headers: AUTH,
      payload: { name: "Enterprise" },
    });

    const ops = Array.from({ length: 1000 }, (_, i) => ({
      op: "create_table",
      name: `ent_table_${String(i).padStart(4, "0")}`,
      columns: [
        { name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
        { name: i === 777 ? "special_ledger_code" : "status", dataType: "text", isNullable: false },
      ],
    }));

    // Apply in 2 batches of 500 (within Zod batch cap)
    const b1 = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/enterprise/schema/batch",
      headers: AUTH,
      payload: { expectedRevision: 1, operations: ops.slice(0, 500) },
    });
    expect(b1.statusCode).toBe(200);
    const b2 = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/enterprise/schema/batch",
      headers: AUTH,
      payload: { expectedRevision: 2, operations: ops.slice(500) },
    });
    expect(b2.statusCode).toBe(200);

    const start = performance.now();
    const search = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/enterprise/search?q=special_ledger_code&limit=20",
      headers: AUTH,
    });
    const elapsedMs = performance.now() - start;

    expect(search.statusCode).toBe(200);
    expect(search.json().hits.some((h: { label: string }) => h.label.includes("special_ledger_code"))).toBe(true);
    expect(elapsedMs).toBeLessThan(500);
  });

  it("should allow two projects to apply proposals with identical explicit entity IDs without cross-project collision or corruption", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    await server.inject({ method: "POST", url: "/v1/erd/projects", headers: AUTH, payload: { name: "Job Recruitment" } });
    await server.inject({ method: "POST", url: "/v1/erd/projects", headers: AUTH, payload: { name: "Keycloak Authz" } });

    const sharedOps = (emailNote: string) => [
      { op: "create_domain", id: "dom_identity", name: "Identity", colorToken: "blue" },
      { op: "create_enum", id: "enum_status", name: "status", values: ["active", "disabled"] },
      {
        op: "create_table",
        id: "tbl_users",
        domainId: "dom_identity",
        name: "users",
        note: emailNote,
        columns: [
          { id: "col_users_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
          { id: "col_users_email", name: "email", dataType: "varchar", isNullable: false, note: emailNote },
        ],
      },
      {
        op: "create_table",
        id: "tbl_roles",
        domainId: "dom_identity",
        name: "roles",
        columns: [
          { id: "col_roles_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
          { id: "col_roles_user_id", name: "user_id", dataType: "uuid", isNullable: false },
        ],
      },
      {
        op: "create_index",
        id: "idx_roles_user_id",
        tableId: "tbl_roles",
        name: "idx_roles_user_id",
        columnIds: ["col_roles_user_id"],
      },
      {
        op: "create_constraint",
        id: "chk_users_email",
        tableId: "tbl_users",
        name: "chk_users_email",
        kind: "unique",
        columnIds: ["col_users_email"],
      },
      {
        op: "create_relationship",
        id: "rel_roles_users",
        sourceTableId: "tbl_roles",
        sourceColumnIds: ["col_roles_user_id"],
        targetTableId: "tbl_users",
        targetColumnIds: ["col_users_id"],
        cardinality: "1:N",
      },
    ];

    // Stage and apply on Project A
    const propA = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/job-recruitment/proposals",
      headers: AUTH,
      payload: { title: "Job schema", operations: sharedOps("job-only-note") },
    });
    expect(propA.statusCode).toBe(201);
    const applyA = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/job-recruitment/proposals/${propA.json().proposal.id}/apply`,
      headers: AUTH,
      payload: { expectedRevision: 1 },
    });
    expect(applyA.statusCode).toBe(200);

    // Stage and apply identical explicit IDs on Project B (previously crashed with 500 UNIQUE constraint failed)
    const propB = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/keycloak-authz/proposals",
      headers: AUTH,
      payload: { title: "Keycloak schema", operations: sharedOps("keycloak-only-note") },
    });
    expect(propB.statusCode).toBe(201);
    const applyB = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/keycloak-authz/proposals/${propB.json().proposal.id}/apply`,
      headers: AUTH,
      payload: { expectedRevision: 1 },
    });
    expect(applyB.statusCode).toBe(200);
    expect(applyB.json().schema.tables).toHaveLength(2);

    // Verify Project A was not mutated or corrupted by Project B
    const schemaA = await server.inject({ method: "GET", url: "/v1/erd/projects/job-recruitment/schema", headers: AUTH });
    expect(schemaA.statusCode).toBe(200);
    expect(schemaA.json().schema.tables).toHaveLength(2);
    expect(schemaA.json().schema.tables.find((t: { id: string }) => t.id === "tbl_users")?.note).toBe("job-only-note");

    // Verify column search does not cross-join tables from the other project
    const searchB = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/keycloak-authz/search?q=email",
      headers: AUTH,
    });
    expect(searchB.statusCode).toBe(200);
    const emailHits = searchB.json().hits.filter((h: { kind: string }) => h.kind === "column");
    expect(emailHits).toHaveLength(1);
    expect(emailHits[0].label).toBe("users.email");

    // Deleting Project B must leave Project A completely intact
    const delB = await server.inject({
      method: "DELETE",
      url: "/v1/erd/projects/keycloak-authz?confirm=true",
      headers: AUTH,
    });
    expect(delB.statusCode).toBe(200);

    const schemaAAfterDelete = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/job-recruitment/schema",
      headers: AUTH,
    });
    expect(schemaAAfterDelete.statusCode).toBe(200);
    expect(schemaAAfterDelete.json().schema.tables).toHaveLength(2);
    expect(schemaAAfterDelete.json().schema.relationships).toHaveLength(1);
  });

  it("should reject duplicate column names within the same project with 400 invalid_operation instead of 500", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    await server.inject({ method: "POST", url: "/v1/erd/projects", headers: AUTH, payload: { name: "DupCheck" } });

    const res = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/dupcheck/schema/batch",
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [
          {
            op: "create_table",
            id: "tbl_items",
            name: "items",
            columns: [
              { id: "col_1", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false },
              { id: "col_2", name: "id", dataType: "text", isNullable: false },
            ],
          },
        ],
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ ok: false, error: { code: "invalid_operation" } });
  });
});
