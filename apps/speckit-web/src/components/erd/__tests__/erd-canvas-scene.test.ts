import type {
  CanonicalSchemaDocument,
  ErdRelationship,
  ErdTable,
} from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import {
  buildErdDiagramScene,
  computeErdTableCardSize,
  ERD_COLUMN_ROW_HEIGHT,
  ERD_DOMAIN_COLLAPSED_HEIGHT,
  ERD_TABLE_HEADER_HEIGHT,
  ERD_TABLE_WIDTH,
} from "../erd-canvas-scene";
import { applyErdNodePositionsToLayout } from "../erd-canvas-state";
import { routeAllErdEdges, type NodeBox } from "../erd-edge-routing";

const now = "2026-12-14T00:00:00.000Z";

function makeTable(id: string, name: string, domainId: string | null, colCount: number): ErdTable {
  const columns = Array.from({ length: colCount }, (_, i) => ({
    id: `${id}_c${i}`,
    name: i === 0 ? "id" : i === 1 ? "parent_id" : `col_${i}`,
    dataType: i === 0 ? "uuid" : i === 2 ? "varchar" : "integer",
    length: i === 2 ? 255 : null,
    precision: null,
    scale: null,
    isPrimaryKey: i === 0,
    pkOrder: i === 0 ? 1 : null,
    isNullable: i > 1,
    isUnique: i === 0,
    isAutoIncrement: false,
    defaultValue: null,
    note: "",
    order: i,
  }));
  return {
    id,
    namespaceId: "ns_default",
    domainId,
    name,
    note: "",
    tags: [],
    columns,
    indexes: [],
    constraints: [],
    createdAt: now,
    updatedAt: now,
  };
}

describe("ERD Canvas Scene Builder & Deterministic Sizing", () => {
  it("should compute deterministic table card dimensions across full, keys, and header densities", () => {
    const table = makeTable("t_orders", "orders", "dom_sales", 6);
    const fkIds = ["t_orders_c1"];

    const full = computeErdTableCardSize(table, "full", fkIds);
    expect(full.width).toBe(ERD_TABLE_WIDTH);
    expect(full.visibleColumns).toHaveLength(6);
    expect(full.hiddenColumnCount).toBe(0);
    expect(full.visibleColumns[2]!.typeText).toBe("varchar(255)");
    expect(full.height).toBe(ERD_TABLE_HEADER_HEIGHT + 8 + 6 * ERD_COLUMN_ROW_HEIGHT);

    const keys = computeErdTableCardSize(table, "keys", fkIds);
    expect(keys.visibleColumns.map((c) => c.columnId)).toEqual(["t_orders_c0", "t_orders_c1"]);
    expect(keys.hiddenColumnCount).toBe(4);
    expect(keys.height).toBe(ERD_TABLE_HEADER_HEIGHT + 8 + 2 * ERD_COLUMN_ROW_HEIGHT + ERD_COLUMN_ROW_HEIGHT);

    const header = computeErdTableCardSize(table, "header", fkIds);
    expect(header.visibleColumns).toHaveLength(0);
    expect(header.hiddenColumnCount).toBe(6);
    expect(header.height).toBe(ERD_TABLE_HEADER_HEIGHT + 26);
  });

  it("should build empty scenes safely with null contentBounds", () => {
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "p1",
      revision: 1,
      namespaces: [],
      domains: [],
      enums: [],
      tables: [],
      relationships: [],
      createdAt: now,
      updatedAt: now,
    };
    const scene = buildErdDiagramScene({
      layout: { nodes: [], domainFrames: [], notes: [] },
      schema,
      density: "full",
      zoomBand: "full",
      diagCounts: new Map(),
      fkColsByTable: new Map(),
      routedById: new Map(),
      visibleRelationships: [],
      isReadonly: false,
      showGrid: true,
      gridSize: 16,
    });
    expect(scene.nodes).toEqual([]);
    expect(scene.edges).toEqual([]);
    expect(scene.contentBounds).toBeNull();
  });

  it("should build domain frames, tables, notes, parallel Crow's Foot edges, and self-referencing loops cleanly", () => {
    const tUsers = makeTable("t_users", "users", "dom_iam", 4);
    const tOrders = makeTable("t_orders", "orders", "dom_iam", 4);
    const rels: ErdRelationship[] = [
      {
        id: "r1",
        name: "fk_orders_buyer",
        sourceTableId: "t_orders",
        sourceColumnIds: ["t_orders_c1"],
        targetTableId: "t_users",
        targetColumnIds: ["t_users_c0"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "r2",
        name: "fk_orders_approver",
        sourceTableId: "t_orders",
        sourceColumnIds: ["t_orders_c2"],
        targetTableId: "t_users",
        targetColumnIds: ["t_users_c0"],
        cardinality: "0..1:N",
        isIdentifying: false,
        onDelete: "SET NULL",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "r_self",
        name: "fk_users_manager",
        sourceTableId: "t_users",
        sourceColumnIds: ["t_users_c1"],
        targetTableId: "t_users",
        targetColumnIds: ["t_users_c0"],
        cardinality: "0..1:N",
        isIdentifying: false,
        onDelete: "SET NULL",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
    ];
    const schema: CanonicalSchemaDocument = {
      schemaVersion: 1,
      projectId: "p1",
      revision: 1,
      namespaces: [{ id: "ns_default", name: "public", description: "", createdAt: now, updatedAt: now }],
      domains: [{ id: "dom_iam", name: "Identity", description: "", colorToken: "teal", createdAt: now, updatedAt: now }],
      enums: [],
      tables: [tUsers, tOrders],
      relationships: rels,
      createdAt: now,
      updatedAt: now,
    };

    const boxes: NodeBox[] = [
      { id: "t_users", x: 60, y: 100, width: 272, height: 140 },
      { id: "t_orders", x: 480, y: 100, width: 272, height: 140 },
    ];
    const routedById = routeAllErdEdges(
      rels.map((r) => ({ id: r.id, parentId: r.targetTableId, childId: r.sourceTableId })),
      new Map(boxes.map((b) => [b.id, b])),
      boxes,
    );

    const scene = buildErdDiagramScene({
      layout: {
        nodes: [
          { tableId: "t_users", x: 60, y: 100 },
          { tableId: "t_orders", x: 480, y: 100 },
        ],
        domainFrames: [
          {
            id: "frame_iam",
            domainId: "dom_iam",
            label: "Identity",
            colorToken: "teal",
            x: 20,
            y: 40,
            width: 780,
            height: 260,
            collapsed: true,
          },
        ],
        notes: [
          { id: "note_1", text: "Core identity note", colorToken: "amber", x: 60, y: 340, width: 210, height: 100 },
        ],
      },
      schema,
      density: "auto",
      zoomBand: "full",
      diagCounts: new Map([["t_users", { errors: 1, warnings: 2 }]]),
      fkColsByTable: new Map([
        ["t_orders", ["t_orders_c1", "t_orders_c2"]],
        ["t_users", ["t_users_c1"]],
      ]),
      routedById,
      visibleRelationships: rels,
      isReadonly: false,
      showGrid: true,
      gridSize: 16,
    });

    const frameNode = scene.nodeById.get("frame_iam")!;
    expect(frameNode.isContainer).toBe(true);
    expect(frameNode.height).toBe(ERD_DOMAIN_COLLAPSED_HEIGHT);

    const userNode = scene.nodeById.get("t_users")!;
    expect(userNode.data.type).toBe("erdTable");
    if (userNode.data.type === "erdTable") {
      expect(userNode.data.errorCount).toBe(1);
      expect(userNode.data.warningCount).toBe(2);
    }

    const e1 = scene.edgeById.get("r1")!;
    const e2 = scene.edgeById.get("r2")!;
    const eSelf = scene.edgeById.get("r_self")!;
    expect(e1.data.sourceMarker).toBe("one");
    expect(e1.data.targetMarker).toBe("many");
    expect(e2.data.sourceMarker).toBe("zero-one");
    expect(e2.data.targetMarker).toBe("zero-many");
    expect(e2.data.isOptional).toBe(true);
    expect(Math.abs(e2.data.labelAnchor.y - e1.data.labelAnchor.y)).toBeGreaterThanOrEqual(24);
    expect(eSelf.points.length).toBeGreaterThanOrEqual(2);
    expect(scene.contentBounds).not.toBeNull();
  });

  it("should translate member tables when dragging a domain frame via applyErdNodePositionsToLayout", () => {
    const next = applyErdNodePositionsToLayout(
      {
        nodes: [
          { tableId: "t1", x: 100, y: 120 },
          { tableId: "t2", x: 500, y: 120 },
        ],
        domainFrames: [
          {
            id: "frame_iam",
            domainId: "dom_iam",
            label: "IAM",
            colorToken: "blue",
            x: 48,
            y: 48,
            width: 320,
            height: 240,
            collapsed: false,
          },
        ],
        notes: [{ id: "n1", text: "Note", colorToken: "amber", x: 32, y: 32, width: 200, height: 100 }],
      },
      new Map([
        ["frame_iam", { x: 144, y: 96 }], // +96, +48
        ["n1", { x: 256, y: 160 }],
      ]),
      {
        tableDomainById: new Map([
          ["t1", "dom_iam"],
          ["t2", "dom_other"],
        ]),
        snapGrid: 16,
      },
    );

    expect(next.domainFrames[0]).toMatchObject({ x: 144, y: 96 });
    // 100 + 96 = 196 -> snaps to 192 (12*16); 120 + 48 = 168 -> snaps to 176 (11*16)
    expect(next.nodes.find((n) => n.tableId === "t1")).toMatchObject({ x: 192, y: 176 });
    expect(next.nodes.find((n) => n.tableId === "t2")).toMatchObject({ x: 500, y: 120 });
    expect(next.notes[0]).toMatchObject({ x: 256, y: 160 });
  });
});
