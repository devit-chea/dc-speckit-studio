import { afterEach, describe, expect, it } from "vitest";
import { buildErdApp, type ErdApp } from "../src/bootstrap.js";
import { ERD_ARCHIVE_FORMAT } from "../src/modules/erd/erd.types.js";

const API_KEY = "test-erd-archive-secret";
const AUTH = { authorization: `Bearer ${API_KEY}` };

let app: ErdApp | null = null;

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
});

type TestServer = ReturnType<ReturnType<ErdApp["getHttpAdapter"]>["getInstance"]>;

async function seedRichErdProject(server: TestServer) {
  // 1. Create project
  const created = await server.inject({
    method: "POST",
    url: "/v1/erd/projects",
    headers: AUTH,
    payload: { name: "Commerce Platform", description: "Orders, customers, and billing" },
  });
  expect(created.statusCode).toBe(201);
  const { project, schema, defaultDiagram } = created.json();
  const publicNsId = schema.namespaces[0].id as string;

  // 2. Populate namespaces, domains, enums, tables (with composite PKs, indexes, check constraints), composite FK + self-ref FK
  const batch1 = await server.inject({
    method: "PATCH",
    url: `/v1/erd/projects/${project.id}/schema/batch`,
    headers: AUTH,
    payload: {
      expectedRevision: 1,
      operations: [
        { op: "create_namespace", id: "ns_bill", name: "billing", description: "Billing schema" },
        { op: "create_domain", id: "dom_ident", name: "Identity", description: "Users & orgs", colorToken: "blue" },
        { op: "create_domain", id: "dom_bill", name: "Billing", description: "Invoices", colorToken: "teal" },
        {
          op: "create_enum",
          id: "enum_inv",
          namespaceId: "ns_bill",
          name: "invoice_state",
          values: ["draft", "issued", "paid"],
          note: "Invoice lifecycle",
        },
        {
          op: "create_table",
          id: "tbl_users",
          namespaceId: publicNsId,
          domainId: "dom_ident",
          name: "users",
          note: "Tenant users",
          tags: ["core", "pii"],
          columns: [
            { id: "col_u_t", name: "tenant_id", dataType: "uuid", isPrimaryKey: true, pkOrder: 1, isNullable: false },
            { id: "col_u_id", name: "id", dataType: "uuid", isPrimaryKey: true, pkOrder: 2, isNullable: false },
            { id: "col_u_email", name: "email", dataType: "varchar", length: 255, isNullable: false, isUnique: true },
            { id: "col_u_mgr", name: "manager_id", dataType: "uuid", isNullable: true },
          ],
        },
        {
          op: "create_table",
          id: "tbl_invoices",
          namespaceId: "ns_bill",
          domainId: "dom_bill",
          name: "invoices",
          note: "Invoices table",
          tags: ["finance"],
          columns: [
            { id: "col_i_id", name: "id", dataType: "bigint", isPrimaryKey: true, pkOrder: 1, isNullable: false, isAutoIncrement: true },
            { id: "col_i_t", name: "tenant_id", dataType: "uuid", isNullable: false },
            { id: "col_i_u", name: "user_id", dataType: "uuid", isNullable: false },
            { id: "col_i_amt", name: "total_amount", dataType: "decimal", precision: 12, scale: 2, isNullable: false, defaultValue: "0.00" },
          ],
        },
        {
          op: "create_index",
          id: "idx_inv_user",
          tableId: "tbl_invoices",
          name: "idx_invoices_tenant_user",
          columnIds: ["col_i_t", "col_i_u"],
          isUnique: false,
          filterNote: "total_amount > 0",
        },
        {
          op: "create_constraint",
          id: "chk_inv_amt",
          tableId: "tbl_invoices",
          name: "chk_invoices_positive",
          kind: "check",
          columnIds: ["col_i_amt"],
          expression: "total_amount >= 0",
        },
        {
          op: "create_relationship",
          id: "rel_inv_u",
          name: "fk_invoices_users",
          sourceTableId: "tbl_invoices",
          sourceColumnIds: ["col_i_t", "col_i_u"],
          targetTableId: "tbl_users",
          targetColumnIds: ["col_u_t", "col_u_id"],
          cardinality: "1:N",
          isIdentifying: false,
          onDelete: "CASCADE",
          onUpdate: "NO ACTION",
          note: "Tenant-scoped FK",
        },
        {
          op: "create_relationship",
          id: "rel_u_mgr",
          name: "fk_users_manager",
          sourceTableId: "tbl_users",
          sourceColumnIds: ["col_u_t", "col_u_mgr"],
          targetTableId: "tbl_users",
          targetColumnIds: ["col_u_t", "col_u_id"],
          cardinality: "0..1:N",
          onDelete: "SET NULL",
          onUpdate: "NO ACTION",
        },
      ],
    },
  });
  expect(batch1.statusCode).toBe(200);

  // 3. Save Snapshot 1 at rev 2
  const snap1 = await server.inject({
    method: "POST",
    url: `/v1/erd/projects/${project.id}/snapshots`,
    headers: AUTH,
    payload: { name: "Baseline v1", description: "Before line items" },
  });
  expect(snap1.statusCode).toBe(201);

  // 4. Add another table & save Snapshot 2 at rev 3
  const batch2 = await server.inject({
    method: "PATCH",
    url: `/v1/erd/projects/${project.id}/schema/batch`,
    headers: AUTH,
    payload: {
      expectedRevision: 2,
      operations: [
        {
          op: "create_table",
          id: "tbl_items",
          namespaceId: "ns_bill",
          domainId: "dom_bill",
          name: "invoice_items",
          columns: [
            { id: "col_it_id", name: "id", dataType: "uuid", isPrimaryKey: true, pkOrder: 1, isNullable: false },
            { id: "col_it_inv", name: "invoice_id", dataType: "bigint", isNullable: false },
          ],
        },
        {
          op: "create_relationship",
          id: "rel_it_inv",
          name: "fk_items_invoices",
          sourceTableId: "tbl_items",
          sourceColumnIds: ["col_it_inv"],
          targetTableId: "tbl_invoices",
          targetColumnIds: ["col_i_id"],
          cardinality: "1:N",
          onDelete: "CASCADE",
        },
      ],
    },
  });
  expect(batch2.statusCode).toBe(200);

  const snap2 = await server.inject({
    method: "POST",
    url: `/v1/erd/projects/${project.id}/snapshots`,
    headers: AUTH,
    payload: { name: "With line items", description: "Added invoice_items" },
  });
  expect(snap2.statusCode).toBe(201);

  // 5. Customize Overview diagram + create 2 additional sub-diagrams (domain & custom) with frames, notes, viewports
  const saveOv = await server.inject({
    method: "PUT",
    url: `/v1/erd/projects/${project.id}/diagrams/${defaultDiagram.id}`,
    headers: AUTH,
    payload: {
      name: "Overview",
      description: "",
      mode: "all",
      domainIds: [],
      density: "full",
      isGridVisible: false,
      isSnapToGrid: false,
      nodes: [
        { tableId: "tbl_users", x: 111, y: 222, collapsed: false },
        { tableId: "tbl_invoices", x: 444, y: 333, collapsed: true },
        { tableId: "tbl_items", x: 777, y: 444, collapsed: false },
      ],
      domainFrames: [
        {
          id: "frm_billing",
          domainId: "dom_bill",
          label: "Billing Context",
          colorToken: "teal",
          x: 400,
          y: 280,
          width: 620,
          height: 360,
          collapsed: false,
        },
      ],
      notes: [
        {
          id: "note_arch",
          text: "Composite keys guarantee tenant isolation",
          colorToken: "amber",
          x: 90,
          y: 40,
          width: 280,
          height: 110,
        },
      ],
      edgeWaypoints: {},
      viewport: { x: -120, y: 48, zoom: 1.25 },
    },
  });
  expect(saveOv.statusCode).toBe(200);

  const billDiag = await server.inject({
    method: "POST",
    url: `/v1/erd/projects/${project.id}/diagrams`,
    headers: AUTH,
    payload: { name: "Billing Domain", mode: "domain", domainIds: ["dom_bill"] },
  });
  expect(billDiag.statusCode).toBe(201);

  // 6. Create a local AI conversation + stage a Change Proposal bound to it (must be sanitized on export!)
  const conv = await server.inject({
    method: "POST",
    url: `/v1/erd/projects/${project.id}/conversations`,
    headers: AUTH,
    payload: {
      title: "Billing Review",
      gatewaySessionId: "gw_local_secret_999",
      harnessSessionId: "harness_local_secret_888",
    },
  });
  expect(conv.statusCode).toBe(201);
  const convId = conv.json().conversation.id as string;

  const prop = await server.inject({
    method: "POST",
    url: `/v1/erd/projects/${project.id}/proposals`,
    headers: AUTH,
    payload: {
      title: "Add invoice currency column",
      rationale: "Support multi-currency",
      conversationId: convId,
      sessionId: "sess_local_777",
      source: "mcp_agent",
      operations: [
        {
          op: "add_column",
          tableId: "tbl_invoices",
          column: { name: "currency", dataType: "char", length: 3, isNullable: false, defaultValue: "'USD'" },
        },
      ],
    },
  });
  expect(prop.statusCode).toBe(201);

  return { projectId: project.id as string };
}

describe("ERD Whole-Project Export & Import — Integration (US1–US5)", () => {
  it("US1 + US2: should export a complete hygienic archive and round-trip into an isolated standalone project with 100% fidelity", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();
    const { projectId } = await seedRichErdProject(server);

    // Export entire project archive
    const exported = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/${projectId}/archive`,
      headers: AUTH,
    });
    expect(exported.statusCode).toBe(200);
    const exportBody = exported.json();
    expect(exportBody.filename).toMatch(/^commerce-platform-\d{8}\.erdproj\.json$/);
    expect(exportBody.archive.format).toBe(ERD_ARCHIVE_FORMAT);
    expect(exportBody.archive.inventory).toMatchObject({
      namespaces: 2,
      domains: 2,
      enums: 1,
      tables: 3,
      columns: 10,
      indexes: 1,
      constraints: 1,
      relationships: 3,
      diagrams: 2,
      domainFrames: 1,
      notes: 1,
      snapshots: 2,
      proposals: 1,
    });

    // Hygiene check: zero machine-local paths or session bindings
    const rawArchiveText = JSON.stringify(exportBody.archive);
    expect(rawArchiveText).not.toContain("workspacePath");
    expect(rawArchiveText).not.toContain("gw_local_secret_999");
    expect(rawArchiveText).not.toContain("harness_local_secret_888");
    expect(rawArchiveText).not.toContain("sess_local_777");
    expect(exportBody.archive.proposals[0].conversationId).toBeNull();
    expect(exportBody.archive.proposals[0].sessionId).toBeNull();

    // Preview standalone import (detects name collision with existing project)
    const preview = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import/preview",
      headers: AUTH,
      payload: { content: rawArchiveText },
    });
    expect(preview.statusCode).toBe(200);
    expect(preview.json().preview).toMatchObject({
      valid: true,
      detectedFormat: "erd-archive-v1",
      isLegacyFormat: false,
      hasNameCollision: true,
      suggestedProjectName: "Commerce Platform (Imported)",
      suggestedProjectId: "commerce-platform-2",
    });

    // Import as brand-new isolated project
    const imported = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: rawArchiveText },
    });
    expect(imported.statusCode).toBe(201);
    const impBody = imported.json();
    const newId = impBody.project.id as string;
    expect(newId).toBe("commerce-platform-2");
    expect(impBody.project.name).toBe("Commerce Platform (Imported)");
    expect(impBody.project.description).toBe("Orders, customers, and billing");
    expect(impBody.imported).toMatchObject({
      namespaces: 2,
      domains: 2,
      enums: 1,
      tables: 3,
      columns: 10,
      indexes: 1,
      constraints: 1,
      relationships: 3,
      diagrams: 2,
      snapshots: 2,
      proposals: 1,
    });

    // Verify all sub-diagrams, canvas coordinates, frames, notes, and viewport match identically
    const impDiagList = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/${newId}/diagrams`,
      headers: AUTH,
    });
    const impOverviewSummary = impDiagList.json().diagrams.find((d: { name: string }) => d.name === "Overview");
    const impOverview = (
      await server.inject({
        method: "GET",
        url: `/v1/erd/projects/${newId}/diagrams/${impOverviewSummary.id}`,
        headers: AUTH,
      })
    ).json().diagram;

    const impSchema = impBody.schema;
    const impUsers = impSchema.tables.find((t: { name: string }) => t.name === "users");
    const impInvoices = impSchema.tables.find((t: { name: string }) => t.name === "invoices");
    expect(impOverview.density).toBe("full");
    expect(impOverview.isGridVisible).toBe(false);
    expect(impOverview.viewport).toEqual({ x: -120, y: 48, zoom: 1.25 });
    expect(impOverview.nodes.find((n: { tableId: string }) => n.tableId === impUsers.id)).toMatchObject({
      x: 111,
      y: 222,
      collapsed: false,
    });
    expect(impOverview.nodes.find((n: { tableId: string }) => n.tableId === impInvoices.id)).toMatchObject({
      x: 444,
      y: 333,
      collapsed: true,
    });
    expect(impOverview.domainFrames[0]).toMatchObject({
      label: "Billing Context",
      colorToken: "teal",
      x: 400,
      y: 280,
      width: 620,
      height: 360,
    });
    expect(impOverview.notes[0]).toMatchObject({
      text: "Composite keys guarantee tenant isolation",
      x: 90,
      y: 40,
    });

    // Verify saved snapshots are immediately diffable in the new project
    const impSnaps = (
      await server.inject({ method: "GET", url: `/v1/erd/projects/${newId}/snapshots`, headers: AUTH })
    ).json().snapshots;
    expect(impSnaps).toHaveLength(2);
    const baselineSnap = impSnaps.find((s: { name: string }) => s.name === "Baseline v1");
    const diffRes = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/${newId}/snapshots/diff?from=${baselineSnap.id}&to=current`,
      headers: AUTH,
    });
    expect(diffRes.statusCode).toBe(200);
    expect(diffRes.json().diff.tables.some((t: { name: string; change: string }) => t.name === "invoice_items" && t.change === "added")).toBe(true);

    // Verify pending proposal preserved WITHOUT mutating canonical model (currency column NOT added)
    expect(impInvoices.columns.some((c: { name: string }) => c.name === "currency")).toBe(false);
    const impProposals = (
      await server.inject({ method: "GET", url: `/v1/erd/projects/${newId}/proposals`, headers: AUTH })
    ).json().proposals;
    expect(impProposals).toHaveLength(1);
    expect(impProposals[0].status).toBe("pending");
    expect(impProposals[0].conversationId).toBeNull();
    expect(impProposals[0].operations[0].tableId).toBe(impInvoices.id);

    // Verify cross-project isolation: deleting imported project leaves original untouched
    const delRes = await server.inject({
      method: "DELETE",
      url: `/v1/erd/projects/${newId}?confirm=true`,
      headers: AUTH,
    });
    expect(delRes.statusCode).toBe(200);
    const origCheck = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/${projectId}/schema`,
      headers: AUTH,
    });
    expect(origCheck.statusCode).toBe(200);
    expect(origCheck.json().schema.tables).toHaveLength(3);
  });

  it("US3: should enforce replace confirmation & revision conflict, save reversible checkpoint, and support lossless merge", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();
    const { projectId } = await seedRichErdProject(server);

    const exported = (
      await server.inject({ method: "GET", url: `/v1/erd/projects/${projectId}/archive`, headers: AUTH })
    ).json().archive;

    // Create target project with its own table and conversation
    const target = (
      await server.inject({
        method: "POST",
        url: "/v1/erd/projects",
        headers: AUTH,
        payload: { name: "Target Workspace", description: "Original target" },
      })
    ).json();
    const targetId = target.project.id as string;
    const targetNsId = target.schema.namespaces[0].id as string;

    await server.inject({
      method: "PATCH",
      url: `/v1/erd/projects/${targetId}/schema/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [
          {
            op: "create_table",
            name: "existing_settings",
            namespaceId: targetNsId,
            columns: [{ name: "key", dataType: "varchar", length: 120, isPrimaryKey: true, pkOrder: 1, isNullable: false }],
          },
        ],
      },
    });
    await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/conversations`,
      headers: AUTH,
      payload: { title: "Keep My Chat" },
    });

    // 1. Replace without confirmation is blocked (400)
    const noConfirm = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: JSON.stringify(exported), mode: "replace", expectedRevision: 2, confirmDestructive: false },
    });
    expect(noConfirm.statusCode).toBe(400);
    expect(noConfirm.json().error.code).toBe("confirmation_required");

    // 2. Replace with stale revision is rejected (409)
    const staleRev = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: JSON.stringify(exported), mode: "replace", expectedRevision: 1, confirmDestructive: true },
    });
    expect(staleRev.statusCode).toBe(409);
    expect(staleRev.json().error.code).toBe("revision_conflict");

    // 3. Confirmed Replace succeeds, saves automatic pre-import safety checkpoint, and keeps existing conversations
    const replaced = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: JSON.stringify(exported), mode: "replace", expectedRevision: 2, confirmDestructive: true },
    });
    expect(replaced.statusCode).toBe(200);
    const repBody = replaced.json();
    expect(repBody.revision).toBe(3);
    expect(repBody.schema.tables.map((t: { name: string }) => t.name).sort()).toEqual([
      "invoice_items",
      "invoices",
      "users",
    ]);
    expect(repBody.checkpointSnapshotId).toBeTruthy();

    // Existing conversation still intact
    const convs = (
      await server.inject({ method: "GET", url: `/v1/erd/projects/${targetId}/conversations`, headers: AUTH })
    ).json().conversations;
    expect(convs.map((c: { title: string }) => c.title)).toContain("Keep My Chat");

    // Revert via pre-import safety checkpoint restores 'existing_settings' cleanly
    const restored = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/snapshots/${repBody.checkpointSnapshotId}/restore`,
      headers: AUTH,
      payload: { expectedRevision: 3, confirm: true },
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json().schema.tables.map((t: { name: string }) => t.name)).toEqual(["existing_settings"]);

    // 4. Non-destructive Merge via legacy /import/apply JSON delegation preserves existing_settings AND adds archive tables + non-colliding sub-diagram
    const merged = await server.inject({
      method: "POST",
      url: `/v1/erd/projects/${targetId}/import/apply`,
      headers: AUTH,
      payload: {
        format: "json",
        mode: "merge",
        content: JSON.stringify(exported),
        expectedRevision: 4,
      },
    });
    expect(merged.statusCode).toBe(200);
    const mergeBody = merged.json();
    expect(mergeBody.schema.tables.map((t: { name: string }) => t.name).sort()).toEqual([
      "existing_settings",
      "invoice_items",
      "invoices",
      "users",
    ]);
    expect(mergeBody.diagrams.some((d: { name: string }) => d.name === "Billing Domain")).toBe(true);
  });

  it("US4: should upgrade legacy schema-only JSON backups and reject invalid/foreign archives with zero partial rows", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();
    const { projectId } = await seedRichErdProject(server);

    // Export legacy schema-only JSON via existing ?format=json endpoint
    const legacyExport = await server.inject({
      method: "GET",
      url: `/v1/erd/projects/${projectId}/export?format=json`,
      headers: AUTH,
    });
    expect(legacyExport.statusCode).toBe(200);
    const legacyJson = legacyExport.json().content as string;

    // Import legacy backup as a new standalone project
    const legacyImport = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: legacyJson, name: "Restored Legacy Schema" },
    });
    expect(legacyImport.statusCode).toBe(201);
    expect(legacyImport.json().schema.tables).toHaveLength(3);
    expect(legacyImport.json().diagrams).toHaveLength(1);
    expect(legacyImport.json().diagrams[0].name).toBe("Overview");

    const countBefore = (
      await server.inject({ method: "GET", url: "/v1/erd/projects", headers: AUTH })
    ).json().projects.length;

    // Foreign System Design archive rejected with zero DB changes
    const badForeign = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: {
        content: JSON.stringify({
          format: "speckit-system-design-project-archive",
          archiveVersion: 1,
          workspacePath: "/etc/passwd",
        }),
      },
    });
    expect(badForeign.statusCode).toBe(400);
    expect(badForeign.json().error.code).toBe("unsupported_archive_format");

    // Corrupt JSON rejected with zero DB changes
    const badCorrupt = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: "{corrupted" },
    });
    expect(badCorrupt.statusCode).toBe(400);
    expect(badCorrupt.json().error.code).toBe("invalid_json");

    // External path injection ignored on valid import
    const exported = (
      await server.inject({ method: "GET", url: `/v1/erd/projects/${projectId}/archive`, headers: AUTH })
    ).json().archive;
    const tampered = { ...exported, project: { ...exported.project, workspacePath: "/tmp/evil-host-path" } };
    const safeImp = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: JSON.stringify(tampered), name: "Sanitized Host Path" },
    });
    expect(safeImp.statusCode).toBe(201);
    expect(safeImp.json().project.workspacePath).not.toContain("evil-host-path");

    const countAfter = (
      await server.inject({ method: "GET", url: "/v1/erd/projects", headers: AUTH })
    ).json().projects.length;
    expect(countAfter).toBe(countBefore + 1); // Only the valid sanitized import was persisted
  });

  it("US5: should enforce read-only mode (allow export & preview, block mutating imports) and handle 150-table/1000-column scale under 5s", async () => {
    // 1. Scale benchmark: 150 tables, 1,050 columns, 100 relationships, 5 sub-diagrams, 5 snapshots
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    const created = (
      await server.inject({
        method: "POST",
        url: "/v1/erd/projects",
        headers: AUTH,
        payload: { name: "Enterprise Scale ERD" },
      })
    ).json();
    const pid = created.project.id as string;
    const nsId = created.schema.namespaces[0].id as string;

    const ops: unknown[] = [];
    for (let d = 0; d < 5; d++) {
      ops.push({ op: "create_domain", id: `dom_${d}`, name: `Domain ${d}`, colorToken: "blue" });
    }
    for (let i = 0; i < 150; i++) {
      ops.push({
        op: "create_table",
        id: `tbl_${i}`,
        namespaceId: nsId,
        domainId: `dom_${i % 5}`,
        name: `entity_${String(i).padStart(3, "0")}`,
        columns: [
          { id: `col_${i}_0`, name: "id", dataType: "uuid", isPrimaryKey: true, pkOrder: 1, isNullable: false },
          { id: `col_${i}_1`, name: "parent_id", dataType: "uuid", isNullable: true },
          { id: `col_${i}_2`, name: "code", dataType: "varchar", length: 64, isNullable: false },
          { id: `col_${i}_3`, name: "title", dataType: "varchar", length: 200, isNullable: false },
          { id: `col_${i}_4`, name: "status", dataType: "varchar", length: 32, isNullable: false },
          { id: `col_${i}_5`, name: "created_at", dataType: "timestamptz", isNullable: false },
          { id: `col_${i}_6`, name: "updated_at", dataType: "timestamptz", isNullable: false },
        ],
      });
    }
    for (let i = 1; i <= 100; i++) {
      ops.push({
        op: "create_relationship",
        id: `rel_${i}`,
        name: `fk_${i}`,
        sourceTableId: `tbl_${i}`,
        sourceColumnIds: [`col_${i}_1`],
        targetTableId: `tbl_${i - 1}`,
        targetColumnIds: [`col_${i - 1}_0`],
        cardinality: "1:N",
      });
    }

    const seedRes = await server.inject({
      method: "PATCH",
      url: `/v1/erd/projects/${pid}/schema/batch`,
      headers: AUTH,
      payload: { expectedRevision: 1, operations: ops },
    });
    expect(seedRes.statusCode).toBe(200);

    for (let d = 1; d < 5; d++) {
      const diagRes = await server.inject({
        method: "POST",
        url: `/v1/erd/projects/${pid}/diagrams`,
        headers: AUTH,
        payload: { name: `View ${d}`, mode: "domain", domainIds: [`dom_${d}`] },
      });
      expect(diagRes.statusCode).toBe(201);
    }
    for (let s = 0; s < 5; s++) {
      const snapRes = await server.inject({
        method: "POST",
        url: `/v1/erd/projects/${pid}/snapshots`,
        headers: AUTH,
        payload: { name: `Release ${s + 1}` },
      });
      expect(snapRes.statusCode).toBe(201);
    }

    const t0 = performance.now();
    const expRes = await server.inject({ method: "GET", url: `/v1/erd/projects/${pid}/archive`, headers: AUTH });
    expect(expRes.statusCode).toBe(200);
    const archiveStr = JSON.stringify(expRes.json().archive);

    const impRes = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: archiveStr, name: "Enterprise Clone" },
    });
    const elapsedMs = performance.now() - t0;

    expect(impRes.statusCode).toBe(201);
    expect(impRes.json().imported).toMatchObject({
      tables: 150,
      columns: 1050,
      relationships: 100,
      diagrams: 5,
      snapshots: 5,
    });
    expect(elapsedMs).toBeLessThan(5000);

    await app.close();
    app = null;

    // 2. Read-only mode boundary
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY, readonly: true });
    const roServer = app.getHttpAdapter().getInstance();

    // Preview (non-mutating) is allowed in read-only mode
    const roPreview = await roServer.inject({
      method: "POST",
      url: "/v1/erd/projects/import/preview",
      headers: AUTH,
      payload: { content: archiveStr },
    });
    expect(roPreview.statusCode).toBe(200);
    expect(roPreview.json().preview.valid).toBe(true);

    // Mutating standalone & in-place imports are rejected with 403 readonly_mode
    const roStandalone = await roServer.inject({
      method: "POST",
      url: "/v1/erd/projects/import",
      headers: AUTH,
      payload: { content: archiveStr },
    });
    expect(roStandalone.statusCode).toBe(403);
    expect(roStandalone.json().error.code).toBe("readonly_mode");

    const roInPlace = await roServer.inject({
      method: "POST",
      url: "/v1/erd/projects/any/archive/import",
      headers: AUTH,
      payload: { content: archiveStr, mode: "replace", expectedRevision: 1, confirmDestructive: true },
    });
    expect(roInPlace.statusCode).toBe(403);
    expect(roInPlace.json().error.code).toBe("readonly_mode");
  });
});
