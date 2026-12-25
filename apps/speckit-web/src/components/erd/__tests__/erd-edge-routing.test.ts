import type { ErdDomain, ErdRelationship, ErdTable } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import {
  buildErdNodeGeometrySnapshot,
  buildObstacleSafeCurvedPath,
  findCollinearEdgeOverlaps,
  findEdgeCardIntersections,
  handleIdToPosition,
  routeAllErdEdges,
  type BatchEdgeRouteInput,
  type NodeBox,
  type RoutedEdgePath,
} from "../erd-edge-routing";
import {
  computeAutoLayout,
  computeAutoLayoutAsync,
  ERD_MIN_CARD_GAP_X,
  ERD_MIN_CARD_GAP_Y,
  estimateTableNodeHeight,
  type ErdLayoutMode,
} from "../erd-layout";

const now = "2026-12-13T00:00:00.000Z";

function makeTable(id: string, name: string, domainId: string | null, columnCount: number): ErdTable {
  const columns = Array.from({ length: columnCount }, (_, i) => ({
    id: `${id}_c${i}`,
    name: i === 0 ? "id" : `col_${i}`,
    dataType: i === 0 ? "uuid" : "varchar(255)",
    length: null,
    precision: null,
    scale: null,
    isPrimaryKey: i === 0,
    pkOrder: i === 0 ? 1 : null,
    isNullable: i > 2,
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

function assertStrictlyOrthogonal(points: readonly { x: number; y: number }[], edgeId: string): void {
  expect(points.length, `${edgeId} must have at least 2 points`).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const isH = Math.abs(a.y - b.y) < 0.5;
    const isV = Math.abs(a.x - b.x) < 0.5;
    expect(isH || isV, `${edgeId} segment ${i} (${a.x},${a.y})->(${b.x},${b.y}) must be orthogonal`).toBe(true);
  }
}

describe("ERD Edge Routing — Zero Card Crossings", () => {
  it("should route the Authorization multi-fanout ERD topology without crossing any table card", () => {
    // Reproduces the exact Authorization domain layout from user screenshot
    const boxes: NodeBox[] = [
      { id: "resource_servers", x: 60, y: 740, width: 272, height: 220 },
      { id: "policies", x: 460, y: 200, width: 272, height: 280 },
      { id: "resources", x: 460, y: 580, width: 272, height: 320 },
      { id: "authz_scopes", x: 460, y: 980, width: 272, height: 220 },
      { id: "policy_groups", x: 880, y: -40, width: 272, height: 140 },
      { id: "policy_users", x: 880, y: 140, width: 272, height: 140 },
      { id: "policy_roles", x: 880, y: 340, width: 272, height: 160 },
      { id: "policy_associations", x: 880, y: 560, width: 272, height: 140 },
      { id: "policy_resources", x: 880, y: 760, width: 272, height: 140 },
      { id: "policy_scopes", x: 880, y: 960, width: 272, height: 140 },
      { id: "resource_scopes", x: 880, y: 1160, width: 272, height: 140 },
      { id: "client_scopes", x: 1280, y: 240, width: 272, height: 220 },
    ];
    const boxById = new Map(boxes.map((b) => [b.id, b]));

    const specs = [
      { id: "r_rs_pol", parentId: "resource_servers", childId: "policies" },
      { id: "r_rs_res", parentId: "resource_servers", childId: "resources" },
      { id: "r_rs_sc", parentId: "resource_servers", childId: "authz_scopes" },
      { id: "r_pol_pg", parentId: "policies", childId: "policy_groups" },
      { id: "r_pol_pu", parentId: "policies", childId: "policy_users" },
      { id: "r_pol_pr", parentId: "policies", childId: "policy_roles" },
      { id: "r_pol_pa1", parentId: "policies", childId: "policy_associations" },
      { id: "r_pol_pa2", parentId: "policies", childId: "policy_associations" },
      { id: "r_pol_pres", parentId: "policies", childId: "policy_resources" },
      { id: "r_pol_psc", parentId: "policies", childId: "policy_scopes" },
      { id: "r_res_pres", parentId: "resources", childId: "policy_resources" },
      { id: "r_res_rsc", parentId: "resources", childId: "resource_scopes" },
      { id: "r_sc_psc", parentId: "authz_scopes", childId: "policy_scopes" },
      { id: "r_sc_rsc", parentId: "authz_scopes", childId: "resource_scopes" },
      { id: "r_pr_cs", parentId: "policy_roles", childId: "client_scopes" },
    ];

    const routedEntries = routeAllErdEdges(specs, boxById, boxes);
    expect(routedEntries.size).toBe(specs.length);

    const routedMap = new Map<string, RoutedEdgePath>();
    const routeInputs: BatchEdgeRouteInput[] = [];
    for (const s of specs) {
      const entry = routedEntries.get(s.id)!;
      routedMap.set(s.id, entry.routed);
      routeInputs.push({
        id: s.id,
        sourceId: s.parentId,
        targetId: s.childId,
        sourceSide: handleIdToPosition(entry.handles.sourceHandle),
        targetSide: handleIdToPosition(entry.handles.targetHandle),
        hasLabel: false,
      });
      assertStrictlyOrthogonal(entry.routed.points, s.id);
    }

    const cardHits = findEdgeCardIntersections(routedMap, routeInputs, boxes, 0);
    expect(cardHits, `ERD connector crossed a table card: ${JSON.stringify(cardHits)}`).toEqual([]);

    const overlaps = findCollinearEdgeOverlaps(routedMap);
    expect(overlaps, `ERD connectors collapsed collinearly: ${JSON.stringify(overlaps)}`).toEqual([]);
  });

  it("should route auto-laid-out multi-domain schemas with minimum card gaps and zero card crossings", () => {
    const domains: ErdDomain[] = [
      { id: "dom_auth", name: "Authorization", description: "", colorToken: "coral", createdAt: now, updatedAt: now },
      { id: "dom_iam", name: "Identity", description: "", colorToken: "teal", createdAt: now, updatedAt: now },
    ];
    const tables: ErdTable[] = [
      makeTable("t_rs", "resource_servers", "dom_auth", 8),
      makeTable("t_pol", "policies", "dom_auth", 11),
      makeTable("t_res", "resources", "dom_auth", 12),
      makeTable("t_sc", "authz_scopes", "dom_auth", 7),
      makeTable("t_pu", "policy_users", "dom_auth", 4),
      makeTable("t_pr", "policy_roles", "dom_auth", 5),
      makeTable("t_pres", "policy_resources", "dom_auth", 4),
      makeTable("t_psc", "policy_scopes", "dom_auth", 4),
      makeTable("t_users", "users", "dom_iam", 9),
      makeTable("t_roles", "roles", "dom_iam", 6),
      makeTable("t_clients", "clients", "dom_iam", 8),
    ];
    const relPairs: Array<[string, string]> = [
      ["t_rs", "t_pol"],
      ["t_rs", "t_res"],
      ["t_rs", "t_sc"],
      ["t_pol", "t_pu"],
      ["t_pol", "t_pr"],
      ["t_pol", "t_pres"],
      ["t_pol", "t_psc"],
      ["t_res", "t_pres"],
      ["t_sc", "t_psc"],
      ["t_users", "t_pu"],
      ["t_roles", "t_pr"],
      ["t_clients", "t_rs"],
    ];
    const relationships: ErdRelationship[] = relPairs.map(([parentId, childId], idx) => ({
      id: `rel_${idx}`,
      name: `fk_${childId}_${parentId}`,
      sourceTableId: childId,
      sourceColumnIds: [`${childId}_c1`],
      targetTableId: parentId,
      targetColumnIds: [`${parentId}_c0`],
      cardinality: "1:N",
      isIdentifying: false,
      onDelete: "CASCADE",
      onUpdate: "NO ACTION",
      note: "",
      createdAt: now,
      updatedAt: now,
    }));

    const laidOut = computeAutoLayout({
      tables,
      relationships,
      domains,
      density: "full",
      groupByDomain: true,
    });

    const tableById = new Map(tables.map((t) => [t.id, t]));
    const boxes: NodeBox[] = laidOut.nodes.map((n) => ({
      id: n.tableId,
      x: n.x,
      y: n.y,
      width: n.width ?? 272,
      height: estimateTableNodeHeight(tableById.get(n.tableId)!, "full"),
    }));

    // Verify minimum spacing between every pair of tables in the same domain
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        expect(gapX >= ERD_MIN_CARD_GAP_X || gapY >= ERD_MIN_CARD_GAP_Y).toBe(true);
      }
    }

    const boxById = new Map(boxes.map((b) => [b.id, b]));
    const specs = relationships.map((r) => ({ id: r.id, parentId: r.targetTableId, childId: r.sourceTableId }));
    const routedEntries = routeAllErdEdges(specs, boxById, boxes);

    const routedMap = new Map(Array.from(routedEntries.entries()).map(([k, v]) => [k, v.routed]));
    const routeInputs: BatchEdgeRouteInput[] = specs.map((s) => {
      const entry = routedEntries.get(s.id)!;
      return {
        id: s.id,
        sourceId: s.parentId,
        targetId: s.childId,
        sourceSide: handleIdToPosition(entry.handles.sourceHandle),
        targetSide: handleIdToPosition(entry.handles.targetHandle),
        hasLabel: false,
      };
    });

    const cardHits = findEdgeCardIntersections(routedMap, routeInputs, boxes, 0);
    expect(cardHits, `Auto-layout ERD edge crossed a table card: ${JSON.stringify(cardHits)}`).toEqual([]);
  });

  it("should exclude erdDomain frames from obstacles while respecting erdTable and erdNote obstacles", () => {
    const snapshot = buildErdNodeGeometrySnapshot([
      {
        id: "frame_auth",
        type: "erdDomain",
        x: 0,
        y: 0,
        width: 900,
        height: 600,
      },
      {
        id: "t1",
        type: "erdTable",
        x: 40,
        y: 80,
        width: 260,
        height: 140,
      },
      {
        id: "note_1",
        type: "erdNote",
        x: 360,
        y: 80,
        width: 200,
        height: 140,
      },
      {
        id: "t2",
        type: "erdTable",
        x: 640,
        y: 80,
        width: 260,
        height: 140,
      },
    ]);

    expect(snapshot.obstacles.map((o) => o.id)).toEqual(["t1", "note_1", "t2"]);
    expect(snapshot.boxById.has("frame_auth")).toBe(false);
    expect(snapshot.boxById.has("note_1")).toBe(false);

    const routed = routeAllErdEdges(
      [{ id: "r1", parentId: "t1", childId: "t2" }],
      snapshot.boxById,
      snapshot.obstacles,
    );
    const entry = routed.get("r1")!;
    const hits = findEdgeCardIntersections(
      new Map([["r1", entry.routed]]),
      [
        {
          id: "r1",
          sourceId: "t1",
          targetId: "t2",
        },
      ],
      snapshot.obstacles,
      0,
    );
    expect(hits).toEqual([]);
  });

  it("should generate obstacle-safe smooth curved SVG paths preserving perpendicular Crow's Foot stubs", () => {
    const pts = [
      { x: 100, y: 100 },
      { x: 180, y: 100 },
      { x: 180, y: 260 },
      { x: 300, y: 260 },
    ];
    const curved = buildObstacleSafeCurvedPath(pts, 22);
    expect(curved).toContain("M 100 100");
    expect(curved).toContain("Q 180 100");
    expect(curved).toContain("Q 180 260");
    expect(curved).toContain("L 300 260");
  });

  it("should produce zero card crossings across all 8 ERD arrangement modes", async () => {
    const domains: ErdDomain[] = [
      { id: "dom_auth", name: "Authorization", description: "", colorToken: "coral", createdAt: now, updatedAt: now },
      { id: "dom_iam", name: "Identity", description: "", colorToken: "teal", createdAt: now, updatedAt: now },
    ];
    const tables: ErdTable[] = [
      makeTable("t_rs", "resource_servers", "dom_auth", 8),
      makeTable("t_pol", "policies", "dom_auth", 11),
      makeTable("t_res", "resources", "dom_auth", 10),
      makeTable("t_sc", "authz_scopes", "dom_auth", 7),
      makeTable("t_pu", "policy_users", "dom_auth", 4),
      makeTable("t_pr", "policy_roles", "dom_auth", 5),
      makeTable("t_users", "users", "dom_iam", 9),
      makeTable("t_roles", "roles", "dom_iam", 6),
    ];
    const relPairs: Array<[string, string]> = [
      ["t_rs", "t_pol"],
      ["t_rs", "t_res"],
      ["t_rs", "t_sc"],
      ["t_pol", "t_pu"],
      ["t_pol", "t_pr"],
      ["t_users", "t_pu"],
      ["t_roles", "t_pr"],
    ];
    const relationships: ErdRelationship[] = relPairs.map(([parentId, childId], idx) => ({
      id: `rel_${idx}`,
      name: `fk_${childId}_${parentId}`,
      sourceTableId: childId,
      sourceColumnIds: [`${childId}_c1`],
      targetTableId: parentId,
      targetColumnIds: [`${parentId}_c0`],
      cardinality: "1:N",
      isIdentifying: false,
      onDelete: "CASCADE",
      onUpdate: "NO ACTION",
      note: "",
      createdAt: now,
      updatedAt: now,
    }));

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
      const boxes: NodeBox[] = laidOut.nodes.map((n) => ({
        id: n.tableId,
        x: n.x,
        y: n.y,
        width: n.width ?? 272,
        height: estimateTableNodeHeight(tableById.get(n.tableId)!, "full"),
      }));
      const boxById = new Map(boxes.map((b) => [b.id, b]));
      const specs = relationships.map((r) => ({ id: r.id, parentId: r.targetTableId, childId: r.sourceTableId }));
      const routedEntries = routeAllErdEdges(specs, boxById, boxes);
      const routedMap = new Map(Array.from(routedEntries.entries()).map(([k, v]) => [k, v.routed]));
      const cardHits = findEdgeCardIntersections(
        routedMap,
        specs.map((s) => ({ id: s.id, sourceId: s.parentId, targetId: s.childId })),
        boxes,
        0,
      );
      expect(cardHits, `mode=${mode} crossed a table card: ${JSON.stringify(cardHits)}`).toEqual([]);
    }
  });
});
