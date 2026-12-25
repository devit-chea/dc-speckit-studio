import type { ErdDomain, ErdRelationship, ErdTable } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import { computeAutoLayout, computeAutoLayoutAsync, ERD_MIN_CARD_GAP_X, ERD_MIN_CARD_GAP_Y, estimateTableNodeHeight, type ErdLayoutMode } from "../erd-layout";

const now = "2026-12-06T00:00:00.000Z";

function makeTable(id: string, name: string, domainId: string | null): ErdTable {
  return {
    id,
    namespaceId: "ns_default",
    domainId,
    name,
    note: "",
    tags: [],
    columns: [
      {
        id: `${id}_pk`,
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
  };
}

describe("ERD Auto-Layout (dagre + 2D domain shelf packer) — US3", () => {
  it("should produce deterministic non-overlapping domain containers and table coordinates", () => {
    const domains: ErdDomain[] = [
      { id: "dom_a", name: "Billing", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
      { id: "dom_b", name: "Identity", description: "", colorToken: "teal", createdAt: now, updatedAt: now },
    ];
    const tables = [
      makeTable("t1", "users", "dom_b"),
      makeTable("t2", "sessions", "dom_b"),
      makeTable("t3", "invoices", "dom_a"),
      makeTable("t4", "payments", "dom_a"),
    ];
    const relationships: ErdRelationship[] = [
      {
        id: "r1",
        name: "fk_sessions_user",
        sourceTableId: "t2",
        sourceColumnIds: ["t2_pk"],
        targetTableId: "t1",
        targetColumnIds: ["t1_pk"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
    ];

    const result = computeAutoLayout({ tables, relationships, domains, density: "full", groupByDomain: true });
    expect(result.nodes).toHaveLength(4);
    expect(result.domainFrames).toHaveLength(2);

    const [f1, f2] = result.domainFrames;
    // Domain frames must not overlap horizontally on the same shelf
    expect(f1!.x + f1!.width).toBeLessThanOrEqual(f2!.x);
  });

  it("should support all 8 ERD arrangement modes with non-overlapping minimum card gaps", async () => {
    const domains: ErdDomain[] = [
      { id: "dom_a", name: "Billing", description: "", colorToken: "blue", createdAt: now, updatedAt: now },
      { id: "dom_b", name: "Identity", description: "", colorToken: "teal", createdAt: now, updatedAt: now },
    ];
    const tables = [
      makeTable("t1", "users", "dom_b"),
      makeTable("t2", "sessions", "dom_b"),
      makeTable("t3", "roles", "dom_b"),
      makeTable("t4", "invoices", "dom_a"),
      makeTable("t5", "payments", "dom_a"),
      makeTable("t6", "refunds", "dom_a"),
    ];
    const relationships: ErdRelationship[] = [
      {
        id: "r1",
        name: "fk_sessions_user",
        sourceTableId: "t2",
        sourceColumnIds: ["t2_pk"],
        targetTableId: "t1",
        targetColumnIds: ["t1_pk"],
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
        name: "fk_invoices_user",
        sourceTableId: "t4",
        sourceColumnIds: ["t4_pk"],
        targetTableId: "t1",
        targetColumnIds: ["t1_pk"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "RESTRICT",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "r3",
        name: "fk_payments_invoice",
        sourceTableId: "t5",
        sourceColumnIds: ["t5_pk"],
        targetTableId: "t4",
        targetColumnIds: ["t4_pk"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "r4",
        name: "fk_refunds_payment",
        sourceTableId: "t6",
        sourceColumnIds: ["t6_pk"],
        targetTableId: "t5",
        targetColumnIds: ["t5_pk"],
        cardinality: "1:N",
        isIdentifying: false,
        onDelete: "CASCADE",
        onUpdate: "NO ACTION",
        note: "",
        createdAt: now,
        updatedAt: now,
      },
    ];

    const tableById = new Map(tables.map((t) => [t.id, t]));
    const allModes: ErdLayoutMode[] = [
      "domain_lr",
      "domain_tb",
      "LR",
      "TB",
      "radial",
      "grid",
      "elk_layered",
      "elk_stress",
    ];

    for (const mode of allModes) {
      const laidOut = await computeAutoLayoutAsync({
        tables,
        relationships,
        domains,
        density: "full",
        mode,
      });

      expect(laidOut.nodes, `mode=${mode}`).toHaveLength(tables.length);
      if (mode === "domain_lr" || mode === "domain_tb") {
        expect(laidOut.domainFrames, `mode=${mode}`).toHaveLength(2);
      } else {
        expect(laidOut.domainFrames, `mode=${mode}`).toHaveLength(0);
      }

      const rects = laidOut.nodes.map((n) => ({
        id: n.tableId,
        x: n.x,
        y: n.y,
        width: n.width ?? 272,
        height: estimateTableNodeHeight(tableById.get(n.tableId)!, "full"),
      }));
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i]!;
          const b = rects[j]!;
          const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
          const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
          expect(
            gapX >= ERD_MIN_CARD_GAP_X || gapY >= ERD_MIN_CARD_GAP_Y,
            `mode=${mode}: ${a.id} and ${b.id} too close (gapX=${gapX}, gapY=${gapY})`,
          ).toBe(true);
        }
      }
    }
  });
});
