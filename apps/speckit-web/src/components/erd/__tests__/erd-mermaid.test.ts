import type { CanonicalSchemaDocument } from "@speckit-studio/client/browser";
import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import {
  buildErdMermaid,
  formatMermaidColumnType,
  mermaidCardinalityConnector,
  resolveTableIdFromMermaidTarget,
  sanitizeMermaidColumnName,
  sanitizeMermaidEntityId,
} from "../erd-mermaid";

const now = "2026-12-06T00:00:00.000Z";

function makeSampleSchema(): CanonicalSchemaDocument {
  return {
    schemaVersion: 1,
    projectId: "commerce",
    revision: 3,
    namespaces: [
      { id: "ns_pub", name: "public", description: "", createdAt: now, updatedAt: now },
      { id: "ns_auth", name: "auth", description: "", createdAt: now, updatedAt: now },
    ],
    domains: [
      { id: "dom_core", name: "Core", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
    ],
    enums: [],
    tables: [
      {
        id: "t_users",
        namespaceId: "ns_auth",
        domainId: "dom_core",
        name: "users",
        note: "Registered accounts",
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
            note: "Primary user id",
            order: 0,
          },
          {
            id: "c_u_email",
            name: "email",
            dataType: "character varying",
            length: 255,
            precision: null,
            scale: null,
            isPrimaryKey: false,
            pkOrder: null,
            isNullable: false,
            isUnique: true,
            isAutoIncrement: false,
            defaultValue: null,
            note: 'User "primary" email\nline 2',
            order: 1,
          },
          {
            id: "c_u_created",
            name: "created_at",
            dataType: "timestamp with time zone",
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
        indexes: [],
        constraints: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "t_orders",
        namespaceId: "ns_pub",
        domainId: "dom_core",
        name: "orders",
        note: "",
        tags: [],
        columns: [
          {
            id: "c_o_id",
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
          {
            id: "c_o_uid",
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
            id: "c_o_total",
            name: "total_amount",
            dataType: "numeric",
            length: null,
            precision: 12,
            scale: 2,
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
        indexes: [],
        constraints: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "t_audit",
        namespaceId: "ns_pub",
        domainId: null,
        name: "direction",
        note: "",
        tags: [],
        columns: [
          {
            id: "c_a_1",
            name: "123_code",
            dataType: "varchar",
            length: 32,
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
        createdAt: now,
        updatedAt: now,
      },
    ],
    relationships: [
      {
        id: "rel_orders_users",
        name: "fk_orders_user",
        sourceTableId: "t_orders",
        sourceColumnIds: ["c_o_uid"],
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
}

describe("ERD to Mermaid generator", () => {
  it("should generate valid parseable Mermaid v12 erDiagram syntax with namespaces, keys, types, and relationships", async () => {
    mermaid.initialize({ startOnLoad: false });
    const schema = makeSampleSchema();
    const res = buildErdMermaid(schema, {
      direction: "LR",
      density: "full",
      selectedTableId: "t_orders",
    });

    expect(res.tableCount).toBe(3);
    expect(res.relationshipCount).toBe(1);
    expect(res.code).toContain("erDiagram");
    expect(res.code).toContain("direction LR");
    expect(res.code).toContain('auth_users["auth.users"] {');
    expect(res.code).toContain("character_varying(255) email UK");
    expect(res.code).toContain("timestamp_with_time_zone created_at");
    expect(res.code).toContain("uuid user_id FK");
    expect(res.code).toContain("numeric(12,2) total_amount");
    expect(res.code).toContain('direction_tbl["direction"] {');
    expect(res.code).toContain("varchar(32) _123_code PK");
    expect(res.code).toContain('auth_users ||..|{ orders : "fk_orders_user"');
    expect(res.code).toContain("class orders erdSelected");

    const parsed = await mermaid.parse(res.code);
    expect(Boolean(parsed)).toBe(true);
  });

  it("should respect density modes (header, keys, full) and TB direction", async () => {
    mermaid.initialize({ startOnLoad: false });
    const schema = makeSampleSchema();

    const headerRes = buildErdMermaid(schema, {
      tableIds: ["t_users", "t_orders"],
      density: "header",
      direction: "TB",
    });
    expect(headerRes.code).toContain("direction TB");
    expect(headerRes.code).not.toContain("total_amount");
    expect(headerRes.code).not.toContain("email");
    expect(Boolean(await mermaid.parse(headerRes.code))).toBe(true);

    const keysRes = buildErdMermaid(schema, {
      tableIds: ["t_users", "t_orders"],
      density: "keys",
    });
    expect(keysRes.code).toContain("uuid id PK");
    expect(keysRes.code).toContain("uuid user_id FK");
    expect(keysRes.code).toContain("email UK");
    expect(keysRes.code).not.toContain("total_amount");
    expect(keysRes.code).not.toContain("created_at");
    expect(Boolean(await mermaid.parse(keysRes.code))).toBe(true);
  });

  it("should scope entities and relationships to diagram tableIds and focus neighborhood", () => {
    const schema = makeSampleSchema();
    const res = buildErdMermaid(schema, {
      tableIds: ["t_users", "t_orders", "t_audit"],
      focusedTableIds: new Set(["t_orders"]),
    });

    expect(res.tableCount).toBe(1);
    expect(res.relationshipCount).toBe(0);
    expect(res.code).toContain("orders {");
    expect(res.code).not.toContain("auth_users");
    expect(res.code).not.toContain("fk_orders_user");
  });

  it("should return empty code when no tables are visible", () => {
    const schema = makeSampleSchema();
    const res = buildErdMermaid(schema, { tableIds: [] });
    expect(res.code).toBe("");
    expect(res.tableCount).toBe(0);
    expect(res.relationshipCount).toBe(0);
  });

  it("should sanitize reserved keywords, leading digits, and whitespace in types and names", () => {
    expect(sanitizeMermaidEntityId("direction")).toBe("direction_tbl");
    expect(sanitizeMermaidEntityId("123 items")).toBe("t_123_items");
    expect(sanitizeMermaidColumnName("2nd_address")).toBe("_2nd_address");
    expect(
      formatMermaidColumnType({
        id: "c1",
        name: "price",
        dataType: "numeric",
        length: null,
        precision: 10,
        scale: 2,
        isPrimaryKey: false,
        pkOrder: null,
        isNullable: false,
        isUnique: false,
        isAutoIncrement: false,
        defaultValue: null,
        note: "",
        order: 0,
      }),
    ).toBe("numeric(10,2)");
  });

  it("should map cardinalities and identifying/optional flags to Mermaid Crow's Foot connectors", () => {
    expect(mermaidCardinalityConnector({ cardinality: "1:1", isIdentifying: true }, false)).toBe("||--||");
    expect(mermaidCardinalityConnector({ cardinality: "1:1", isIdentifying: false }, true)).toBe("|o..||");
    expect(mermaidCardinalityConnector({ cardinality: "1:N", isIdentifying: true }, false)).toBe("||--|{");
    expect(mermaidCardinalityConnector({ cardinality: "1:N", isIdentifying: false }, true)).toBe("||..o{");
    expect(mermaidCardinalityConnector({ cardinality: "0..1:N", isIdentifying: false }, true)).toBe("|o..o{");
    expect(mermaidCardinalityConnector({ cardinality: "M:N", isIdentifying: true }, false)).toBe("}o--o{");
  });

  it("should resolve table IDs from Mermaid entity DOM targets including prefix collisions", () => {
    const map = {
      order: "t_order",
      order_item: "t_order_item",
    };

    const makeEl = (attrs: Record<string, string>, parent: Element | null = null) =>
      ({
        tagName: "g",
        parentElement: parent,
        getAttribute: (k: string) => attrs[k] ?? null,
      }) as unknown as Element;

    const groupEl = makeEl({ id: "entity-order_item-1" });
    const textChild = makeEl({}, groupEl);
    expect(resolveTableIdFromMermaidTarget(textChild, map)).toBe("t_order_item");

    const dataIdGroup = makeEl({ "data-id": "order" });
    expect(resolveTableIdFromMermaidTarget(dataIdGroup, map)).toBe("t_order");

    const unrelated = makeEl({ id: "background-layer" });
    expect(resolveTableIdFromMermaidTarget(unrelated, map)).toBeNull();
  });
});
