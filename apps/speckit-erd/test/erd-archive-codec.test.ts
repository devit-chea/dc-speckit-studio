import { describe, expect, it } from "vitest";
import {
  buildErdArchiveFilename,
  buildErdProjectArchive,
  computeErdArchiveInventory,
  mergeErdArchiveIntoSchema,
  parseAndValidateErdArchive,
  remapErdArchiveForProject,
} from "../src/modules/erd/codecs/erd-archive-codec.js";
import {
  ERD_ARCHIVE_FORMAT,
  MAX_ERD_ARCHIVE_BYTES,
  type CanonicalSchemaDocument,
  type ChangeProposalDocument,
  type SchemaSnapshotDocument,
  type SubDiagramDocument,
} from "../src/modules/erd/erd.types.js";

function createSampleSchema(projectId = "commerce"): CanonicalSchemaDocument {
  const now = "2026-12-14T00:00:00.000Z";
  return {
    schemaVersion: 1,
    projectId,
    revision: 4,
    namespaces: [
      { id: "ns_pub", name: "public", description: "Default", createdAt: now, updatedAt: now },
      { id: "ns_bill", name: "billing", description: "Billing", createdAt: now, updatedAt: now },
    ],
    domains: [
      { id: "dom_core", name: "Core", description: "Core entities", colorToken: "blue", createdAt: now, updatedAt: now },
      { id: "dom_pay", name: "Payments", description: "Invoices", colorToken: "teal", createdAt: now, updatedAt: now },
    ],
    enums: [
      {
        id: "enum_status",
        namespaceId: "ns_bill",
        name: "invoice_status",
        values: ["draft", "paid", "void"],
        note: "Lifecycle",
        createdAt: now,
        updatedAt: now,
      },
    ],
    tables: [
      {
        id: "tbl_users",
        namespaceId: "ns_pub",
        domainId: "dom_core",
        name: "users",
        note: "Customer accounts",
        tags: ["pii", "core"],
        columns: [
          {
            id: "col_u_tenant",
            name: "tenant_id",
            dataType: "uuid",
            length: null,
            precision: null,
            scale: null,
            isPrimaryKey: true,
            pkOrder: 1,
            isNullable: false,
            isUnique: false,
            isAutoIncrement: false,
            defaultValue: null,
            note: "Partition key",
            order: 0,
          },
          {
            id: "col_u_id",
            name: "id",
            dataType: "uuid",
            length: null,
            precision: null,
            scale: null,
            isPrimaryKey: true,
            pkOrder: 2,
            isNullable: false,
            isUnique: false,
            isAutoIncrement: false,
            defaultValue: null,
            note: "User ID",
            order: 1,
          },
          {
            id: "col_u_mgr",
            name: "manager_id",
            dataType: "uuid",
            length: null,
            precision: null,
            scale: null,
            isPrimaryKey: false,
            pkOrder: null,
            isNullable: true,
            isUnique: false,
            isAutoIncrement: false,
            defaultValue: null,
            note: "Self-ref",
            order: 2,
          },
        ],
        indexes: [
          {
            id: "idx_u_mgr",
            name: "idx_users_manager",
            columnIds: ["col_u_tenant", "col_u_mgr"],
            isUnique: false,
            filterNote: "manager_id IS NOT NULL",
            note: "",
          },
        ],
        constraints: [
          {
            id: "chk_u_self",
            name: "chk_users_not_self_mgr",
            kind: "check",
            columnIds: ["col_u_id", "col_u_mgr"],
            expression: "manager_id <> id",
            note: "",
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "tbl_invoices",
        namespaceId: "ns_bill",
        domainId: "dom_pay",
        name: "invoices",
        note: "Customer invoices",
        tags: ["finance"],
        columns: [
          {
            id: "col_inv_id",
            name: "id",
            dataType: "bigint",
            length: null,
            precision: null,
            scale: null,
            isPrimaryKey: true,
            pkOrder: 1,
            isNullable: false,
            isUnique: false,
            isAutoIncrement: true,
            defaultValue: null,
            note: "",
            order: 0,
          },
          {
            id: "col_inv_tenant",
            name: "tenant_id",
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
            id: "col_inv_user",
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
            order: 2,
          },
          {
            id: "col_inv_amount",
            name: "amount",
            dataType: "decimal",
            length: null,
            precision: 12,
            scale: 2,
            isPrimaryKey: false,
            pkOrder: null,
            isNullable: false,
            isUnique: false,
            isAutoIncrement: false,
            defaultValue: "0.00",
            note: "",
            order: 3,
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
        id: "rel_inv_user",
        name: "fk_invoices_users",
        sourceTableId: "tbl_invoices",
        sourceColumnIds: ["col_inv_tenant", "col_inv_user"],
        targetTableId: "tbl_users",
        targetColumnIds: ["col_u_tenant", "col_u_id"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "Composite FK",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rel_user_mgr",
        name: "fk_users_manager",
        sourceTableId: "tbl_users",
        sourceColumnIds: ["col_u_tenant", "col_u_mgr"],
        targetTableId: "tbl_users",
        targetColumnIds: ["col_u_tenant", "col_u_id"],
        cardinality: "0..1:N",
        isIdentifying: false,
        onDelete: "SET NULL",
        onUpdate: "NO ACTION",
        note: "Self-referencing FK",
        createdAt: now,
        updatedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function createSampleDiagrams(projectId = "commerce"): SubDiagramDocument[] {
  const now = "2026-12-14T00:00:00.000Z";
  return [
    {
      id: "diag_ov",
      projectId,
      name: "Overview",
      description: "",
      mode: "all",
      domainIds: [],
      density: "full",
      isGridVisible: false,
      isSnapToGrid: false,
      nodes: [
        { tableId: "tbl_users", x: 140, y: 220, collapsed: false },
        { tableId: "tbl_invoices", x: 580, y: 240, collapsed: true },
      ],
      domainFrames: [
        {
          id: "frm_pay",
          domainId: "dom_pay",
          label: "Payments Zone",
          colorToken: "teal",
          x: 520,
          y: 160,
          width: 420,
          height: 340,
          collapsed: false,
        },
      ],
      notes: [
        {
          id: "note_1",
          text: "Composite PKs for tenant isolation",
          colorToken: "amber",
          x: 120,
          y: 40,
          width: 260,
          height: 110,
        },
      ],
      edgeWaypoints: {},
      viewport: { x: -45, y: 12, zoom: 1.15 },
      createdAt: now,
      updatedAt: now,
    },
  ];
}

describe("ERD Archive Codec", () => {
  it("should build a hygienic archive excluding workspacePath and AI session identifiers", () => {
    const schema = createSampleSchema();
    const diagrams = createSampleDiagrams();
    const proposals: ChangeProposalDocument[] = [
      {
        id: "prop_1",
        projectId: "commerce",
        conversationId: "conv_local_123",
        sessionId: "sess_harness_abc",
        source: "mcp_agent",
        title: "Add audit log table",
        rationale: "Track changes",
        status: "approved",
        baseRevision: 2,
        operations: [{ op: "update_table", id: "tbl_users", note: "Updated" }],
        validation: { isValid: true, errors: [], warnings: [] },
        blastRadius: {
          affectedTables: [{ id: "tbl_users", name: "users" }],
          affectedRelationships: [],
          affectedIndexes: [],
          affectedSubDiagrams: [{ id: "diag_ov", name: "Overview" }],
          destructiveCount: 0,
        },
        appliedRevision: 3,
        createdAt: "2026-12-12T00:00:00.000Z",
        updatedAt: "2026-12-12T00:00:00.000Z",
      },
    ];

    const archive = buildErdProjectArchive({
      project: {
        id: "commerce",
        name: "Commerce Core",
        description: "Multi-tenant commerce",
        revision: 4,
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-14T00:00:00.000Z",
      },
      schema,
      diagrams,
      snapshots: [],
      proposals,
      exportedAt: "2026-12-14T10:00:00.000Z",
    });

    const serialized = JSON.stringify(archive);
    expect(archive.format).toBe(ERD_ARCHIVE_FORMAT);
    expect(archive.archiveVersion).toBe(1);
    expect(archive.proposals[0]!.conversationId).toBeNull();
    expect(archive.proposals[0]!.sessionId).toBeNull();
    expect(serialized).not.toContain("conv_local_123");
    expect(serialized).not.toContain("sess_harness_abc");
    expect(serialized).not.toContain("workspacePath");
    expect(archive.exclusions.map((e) => e.category)).toEqual(["conversations", "workspace_path"]);
    expect(archive.inventory).toEqual(computeErdArchiveInventory(schema, diagrams, [], proposals));
    expect(buildErdArchiveFilename("Commerce Core", "2026-12-14T10:00:00.000Z")).toBe(
      "commerce-core-20261214.erdproj.json",
    );
  });

  it("should remap all IDs including composite FKs, self-refs, snapshot-local deleted tables, and proposals", () => {
    const schema = createSampleSchema();
    const diagrams = createSampleDiagrams();

    // Historical snapshot includes a table later deleted from current schema
    const histSchema = structuredClone(schema);
    histSchema.tables.push({
      id: "tbl_legacy_deleted",
      namespaceId: "ns_pub",
      domainId: null,
      name: "legacy_coupons",
      note: "",
      tags: [],
      columns: [
        {
          id: "col_leg_id",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: false,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:00.000Z",
    });

    const snapshots: SchemaSnapshotDocument[] = [
      {
        id: "snap_1",
        projectId: "commerce",
        name: "Before coupon cleanup",
        description: "v2",
        source: "manual",
        baseRevision: 2,
        tableCount: histSchema.tables.length,
        relationshipCount: histSchema.relationships.length,
        schema: histSchema,
        createdAt: "2026-12-11T00:00:00.000Z",
      },
    ];

    const archive = buildErdProjectArchive({
      project: {
        id: "commerce",
        name: "Commerce Core",
        description: "",
        revision: 4,
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-14T00:00:00.000Z",
      },
      schema,
      diagrams,
      snapshots,
      proposals: [
        {
          id: "prop_1",
          projectId: "commerce",
          conversationId: "conv_1",
          sessionId: "sess_1",
          source: "mcp_agent",
          title: "Update users",
          rationale: "",
          status: "pending",
          baseRevision: 4,
          operations: [{ op: "update_table", id: "tbl_users", domainId: "dom_core", note: "New note" }],
          validation: { isValid: true, errors: [], warnings: [] },
          blastRadius: {
            affectedTables: [{ id: "tbl_users", name: "users" }],
            affectedRelationships: [],
            affectedIndexes: [],
            affectedSubDiagrams: [{ id: "diag_ov", name: "Overview" }],
            destructiveCount: 0,
          },
          appliedRevision: null,
          createdAt: "2026-12-14T00:00:00.000Z",
          updatedAt: "2026-12-14T00:00:00.000Z",
        },
      ],
    });

    const remapped = remapErdArchiveForProject(archive, "commerce-imported");

    // All canonical IDs are fresh
    expect(remapped.schema.projectId).toBe("commerce-imported");
    const newUsers = remapped.schema.tables.find((t) => t.name === "users")!;
    const newInvoices = remapped.schema.tables.find((t) => t.name === "invoices")!;
    expect(newUsers.id).not.toBe("tbl_users");
    expect(newInvoices.id).not.toBe("tbl_invoices");

    // Composite relationship points to remapped table & column IDs in exact order
    const compRel = remapped.schema.relationships.find((r) => r.name === "fk_invoices_users")!;
    expect(compRel.sourceTableId).toBe(newInvoices.id);
    expect(compRel.targetTableId).toBe(newUsers.id);
    expect(compRel.sourceColumnIds).toEqual([
      newInvoices.columns.find((c) => c.name === "tenant_id")!.id,
      newInvoices.columns.find((c) => c.name === "user_id")!.id,
    ]);
    expect(compRel.targetColumnIds).toEqual([
      newUsers.columns.find((c) => c.name === "tenant_id")!.id,
      newUsers.columns.find((c) => c.name === "id")!.id,
    ]);

    // Self-referencing relationship points to remapped users table
    const selfRel = remapped.schema.relationships.find((r) => r.name === "fk_users_manager")!;
    expect(selfRel.sourceTableId).toBe(newUsers.id);
    expect(selfRel.targetTableId).toBe(newUsers.id);

    // Sub-diagram coordinates, frames, notes, viewport preserved with remapped table & domain IDs
    const diag = remapped.diagrams[0]!;
    expect(diag.id).not.toBe("diag_ov");
    expect(diag.nodes).toEqual([
      { tableId: newUsers.id, x: 140, y: 220, collapsed: false },
      { tableId: newInvoices.id, x: 580, y: 240, collapsed: true },
    ]);
    expect(diag.domainFrames[0]!.domainId).toBe(remapped.schema.domains.find((d) => d.name === "Payments")!.id);
    expect(diag.viewport).toEqual({ x: -45, y: 12, zoom: 1.15 });

    // Snapshot shares remapped ID for still-existing 'users' AND gives fresh ID to deleted 'legacy_coupons'
    const snap = remapped.snapshots[0]!;
    expect(snap.id).not.toBe("snap_1");
    expect(snap.schema.tables.find((t) => t.name === "users")!.id).toBe(newUsers.id);
    const snapLegacy = snap.schema.tables.find((t) => t.name === "legacy_coupons")!;
    expect(snapLegacy.id).not.toBe("tbl_legacy_deleted");

    // Proposal operations & blast radius remapped and sanitized
    const prop = remapped.proposals[0]!;
    expect(prop.conversationId).toBeNull();
    expect(prop.sessionId).toBeNull();
    expect(prop.operations[0]).toMatchObject({ op: "update_table", id: newUsers.id });
    expect(prop.blastRadius.affectedTables[0]!.id).toBe(newUsers.id);
    expect(prop.blastRadius.affectedSubDiagrams[0]!.id).toBe(diag.id);
  });

  it("should upgrade legacy schema-only JSON backups cleanly and synthesize an Overview sub-diagram", () => {
    const legacySchema = createSampleSchema("legacy_billing");
    const res = parseAndValidateErdArchive(JSON.stringify(legacySchema));

    expect(res.valid).toBe(true);
    expect(res.isLegacyFormat).toBe(true);
    expect(res.detectedFormat).toBe("legacy-erd-schema");
    expect(res.archive).not.toBeNull();
    expect(res.archive!.project.name).toBe("Legacy Billing");
    expect(res.archive!.diagrams).toHaveLength(1);
    expect(res.archive!.diagrams[0]!.name).toBe("Overview");
    expect(res.archive!.diagrams[0]!.nodes).toHaveLength(2);
    expect(res.warnings.some((w) => w.includes("Legacy ERD schema-only backup"))).toBe(true);
  });

  it("should reject oversized, malformed, foreign-format, future-version, duplicate, and referentially invalid files", () => {
    // Oversized whitespace must trigger archive_too_large (checked BEFORE empty check)
    const huge = " ".repeat(MAX_ERD_ARCHIVE_BYTES + 16);
    const tooLarge = parseAndValidateErdArchive(huge);
    expect(tooLarge.valid).toBe(false);
    expect(tooLarge.errors[0]!.code).toBe("archive_too_large");

    // Empty & malformed JSON
    expect(parseAndValidateErdArchive("   ").errors[0]!.code).toBe("empty_archive");
    expect(parseAndValidateErdArchive("{not json").errors[0]!.code).toBe("invalid_json");

    // Foreign System Design archive rejected cleanly
    const foreign = parseAndValidateErdArchive(
      JSON.stringify({ format: "speckit-system-design-project-archive", archiveVersion: 1 }),
    );
    expect(foreign.valid).toBe(false);
    expect(foreign.errors[0]!.code).toBe("unsupported_archive_format");

    // Unsupported future archive version
    const future = parseAndValidateErdArchive(
      JSON.stringify({ format: ERD_ARCHIVE_FORMAT, archiveVersion: 99, project: { name: "Future" }, schema: { tables: [] } }),
    );
    expect(future.valid).toBe(false);
    expect(future.errors[0]!.code).toBe("unsupported_archive_version");

    // Referential errors, nullable PK, mismatched FK counts, duplicate columns
    const badSchema = createSampleSchema();
    badSchema.tables[0]!.columns[0]!.isNullable = true; // nullable PK
    badSchema.tables[0]!.columns.push({ ...badSchema.tables[0]!.columns[1]!, id: "col_dup" }); // duplicate name 'id'
    badSchema.relationships[0]!.targetColumnIds = ["col_u_tenant"]; // column count mismatch
    badSchema.relationships.push({
      ...badSchema.relationships[0]!,
      id: "rel_broken",
      targetTableId: "tbl_missing",
    });

    const badArchive = buildErdProjectArchive({
      project: { id: "bad", name: "Bad", description: "", revision: 1, createdAt: "", updatedAt: "" },
      schema: badSchema,
      diagrams: createSampleDiagrams(),
      snapshots: [],
      proposals: [],
    });

    const parsedBad = parseAndValidateErdArchive(JSON.stringify(badArchive));
    expect(parsedBad.valid).toBe(false);
    const codes = new Set(parsedBad.errors.map((e) => e.code));
    expect(codes.has("nullable_primary_key")).toBe(true);
    expect(codes.has("duplicate_column")).toBe(true);
    expect(codes.has("column_count_mismatch")).toBe(true);
    expect(codes.has("invalid_reference")).toBe(true);

    // Stale diagram node / domain frame references prune gracefully with warnings
    const goodSchema = createSampleSchema();
    const staleDiagrams = createSampleDiagrams();
    staleDiagrams[0]!.nodes.push({ tableId: "tbl_deleted_long_ago", x: 10, y: 10, collapsed: false });
    staleDiagrams[0]!.domainFrames[0]!.domainId = "dom_deleted";
    const staleArchive = buildErdProjectArchive({
      project: { id: "ok", name: "Stale Refs", description: "", revision: 1, createdAt: "", updatedAt: "" },
      schema: goodSchema,
      diagrams: staleDiagrams,
      snapshots: [],
      proposals: [],
    });
    const parsedStale = parseAndValidateErdArchive(JSON.stringify(staleArchive));
    expect(parsedStale.valid).toBe(true);
    expect(parsedStale.archive!.diagrams[0]!.nodes).toHaveLength(2);
    expect(parsedStale.archive!.diagrams[0]!.domainFrames[0]!.domainId).toBeNull();
    expect(parsedStale.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it("should merge archives non-destructively while preserving unrelated tables and adding non-colliding sub-diagrams", () => {
    const existing = createSampleSchema("target");
    const existingDiagrams = createSampleDiagrams("target");

    const incomingSchema = createSampleSchema("incoming");
    // Add an extra column to 'users' + brand-new table 'audit_events'
    incomingSchema.tables[0]!.columns.push({
      id: "col_u_email",
      name: "email",
      dataType: "varchar",
      length: 255,
      precision: null,
      scale: null,
      isPrimaryKey: false,
      pkOrder: null,
      isNullable: false,
      isUnique: true,
      isAutoIncrement: false,
      defaultValue: null,
      note: "Added by merge",
      order: 3,
    });
    incomingSchema.tables.push({
      id: "tbl_audit",
      namespaceId: "ns_pub",
      domainId: "dom_core",
      name: "audit_events",
      note: "Audit trail",
      tags: ["security"],
      columns: [
        {
          id: "col_aud_id",
          name: "id",
          dataType: "uuid",
          length: null,
          precision: null,
          scale: null,
          isPrimaryKey: true,
          pkOrder: 1,
          isNullable: false,
          isUnique: false,
          isAutoIncrement: false,
          defaultValue: null,
          note: "",
          order: 0,
        },
      ],
      indexes: [],
      constraints: [],
      createdAt: "2026-12-14T00:00:00.000Z",
      updatedAt: "2026-12-14T00:00:00.000Z",
    });

    const incomingDiagrams: SubDiagramDocument[] = [
      ...createSampleDiagrams("incoming"),
      {
        ...createSampleDiagrams("incoming")[0]!,
        id: "diag_sec",
        name: "Security Audit",
        mode: "custom",
        nodes: [{ tableId: "tbl_audit", x: 400, y: 300, collapsed: false }],
        domainFrames: [],
        notes: [],
      },
    ];

    const incomingArchive = buildErdProjectArchive({
      project: { id: "incoming", name: "Incoming", description: "", revision: 2, createdAt: "", updatedAt: "" },
      schema: incomingSchema,
      diagrams: incomingDiagrams,
      snapshots: [],
      proposals: [],
    });

    const merged = mergeErdArchiveIntoSchema({
      existingSchema: existing,
      existingDiagrams,
      incomingArchive,
      projectId: "target",
    });

    // Existing tables kept + audit_events added
    expect(merged.mergedSchema.tables.map((t) => t.name).sort()).toEqual(["audit_events", "invoices", "users"]);
    expect(merged.addedTableIds).toHaveLength(1);
    // Existing 'users' kept original columns AND gained 'email'
    const mergedUsers = merged.mergedSchema.tables.find((t) => t.name === "users")!;
    expect(mergedUsers.columns.map((c) => c.name)).toContain("email");
    expect(mergedUsers.columns.map((c) => c.name)).toContain("manager_id");
    // Colliding 'Overview' skipped with warning; non-colliding 'Security Audit' added with exact coords
    expect(merged.addedDiagrams).toHaveLength(1);
    expect(merged.addedDiagrams[0]!.name).toBe("Security Audit");
    expect(merged.addedDiagrams[0]!.nodes[0]!.x).toBe(400);
    expect(merged.warnings.some((w) => w.includes("Overview"))).toBe(true);
    expect(merged.conflicts.length).toBeGreaterThanOrEqual(1);
  });
});
