import { describe, expect, it } from "vitest";
import { AnchorPosition, type AnchorSide } from "@speckit-studio/canvas-graph";

const Position = AnchorPosition;
type Position = AnchorSide;
import { pickSdSmartHandles } from "../sd-canvas-state";
import {
  findCollinearEdgeOverlaps,
  findEdgeCardIntersections,
  routeAllSdEdges,
  routeFastDragEdge,
  type BatchEdgeRouteInput,
  type NodeBox,
} from "../sd-edge-routing";
import {
  SD_CARD_WIDTH,
  SD_MIN_CARD_GAP_X,
  SD_MIN_CARD_GAP_Y,
  computeAutoLayoutAsync,
  ensureMinimumCardGaps,
  type SdLayoutMode,
} from "../sd-layout";

function handleToPos(h: string): Position {
  if (h.endsWith("left")) return Position.Left;
  if (h.endsWith("right")) return Position.Right;
  if (h.endsWith("top")) return Position.Top;
  return Position.Bottom;
}

function assertStrictlyOrthogonal(points: readonly { x: number; y: number }[], edgeId: string): void {
  expect(points.length, `${edgeId} should have at least 2 points`).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const isH = Math.abs(a.y - b.y) < 0.5;
    const isV = Math.abs(a.x - b.x) < 0.5;
    expect(isH || isV, `${edgeId} segment ${i} (${a.x},${a.y})->(${b.x},${b.y}) must be orthogonal`).toBe(true);
  }
}

describe("System Design Edge Routing — Card Crossing Prevention", () => {
  it("should never route connector lines across tightly stacked cards (screenshot reproduction)", () => {
    // Reproduces the exact stacked layout where `acp` sits 8px directly below `conv`
    const boxes: NodeBox[] = [
      { id: "top_card", x: 520, y: -120, width: 268, height: 180 },
      { id: "conv", x: 520, y: 120, width: 268, height: 204 },
      { id: "acp", x: 520, y: 332, width: 268, height: 196 }, // 8px below conv!
      { id: "sddb", x: 520, y: 616, width: 268, height: 196 },
      { id: "gateway", x: 80, y: 200, width: 268, height: 204 },
      { id: "sqlite", x: 80, y: 540, width: 268, height: 196 },
      { id: "lower_left", x: 80, y: 780, width: 268, height: 196 },
    ];
    const boxById = new Map(boxes.map((b) => [b.id, b]));

    const pairs: Array<[string, string]> = [
      ["lower_left", "conv"],
      ["sddb", "conv"],
      ["sqlite", "conv"],
      ["gateway", "conv"],
      ["gateway", "acp"],
      ["sqlite", "sddb"],
      ["conv", "sddb"],
      ["top_card", "acp"],
    ];

    const inputs: BatchEdgeRouteInput[] = pairs.map(([src, tgt], idx) => {
      const handles = pickSdSmartHandles(boxById.get(src)!, boxById.get(tgt)!, boxes);
      // Occluded faces (conv's bottom & acp's top, separated by only 8px) must never be selected
      if (tgt === "conv") {
        expect(handles.targetHandle, `${src}->conv must not pick occluded bottom face`).not.toBe("in-bottom");
      }
      if (src === "conv") {
        expect(handles.sourceHandle, `conv->${tgt} must not pick occluded bottom face`).not.toBe("out-bottom");
      }
      if (tgt === "acp") {
        expect(handles.targetHandle, `${src}->acp must not pick occluded top face`).not.toBe("in-top");
      }
      return {
        id: `e_${idx}_${src}_${tgt}`,
        sourceId: src,
        targetId: tgt,
        sourceSide: handleToPos(handles.sourceHandle),
        targetSide: handleToPos(handles.targetHandle),
        hasLabel: false,
      };
    });

    const routed = routeAllSdEdges(inputs, boxes);
    const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
    expect(cardHits, `connector crossed a card: ${JSON.stringify(cardHits)}`).toEqual([]);

    for (const [edgeId, path] of routed.entries()) {
      assertStrictlyOrthogonal(path.points, edgeId);
    }
  });

  it("should avoid crossing cards even when explicit tight-gap vertical ports are passed directly to routeAllSdEdges", () => {
    // Caller explicitly asks for Top -> Bottom when `blocker` sits 12px below `target`
    const boxes: NodeBox[] = [
      { id: "target", x: 400, y: 100, width: 268, height: 200 },
      { id: "blocker", x: 400, y: 312, width: 268, height: 190 }, // 12px gap (< MIN_PORT_STUB=16)
      { id: "source", x: 60, y: 580, width: 268, height: 180 },
    ];
    const inputs: BatchEdgeRouteInput[] = [
      {
        id: "tight_vert",
        sourceId: "source",
        targetId: "target",
        sourceSide: Position.Top,
        targetSide: Position.Bottom,
        hasLabel: false,
      },
    ];

    const routed = routeAllSdEdges(inputs, boxes);
    const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
    expect(cardHits, `tight-gap vertical edge crossed a card: ${JSON.stringify(cardHits)}`).toEqual([]);
    assertStrictlyOrthogonal(routed.get("tight_vert")!.points, "tight_vert");
  });

  it("should route around complex staggered multi-card obstacles via orthogonal A* without crossing any card", () => {
    // Staggered labyrinth where no straight 3- or 5-segment horizontal/vertical corridor clears all cards
    const boxes: NodeBox[] = [
      { id: "src", x: 40, y: 260, width: 220, height: 140 },
      // Wall blocking right exit stub going straight AND blocking upward turn from src
      { id: "wall_above_src", x: 260, y: 40, width: 240, height: 190 },
      { id: "wall_mid_1", x: 340, y: 250, width: 220, height: 170 },
      { id: "wall_below_mid", x: 340, y: 450, width: 220, height: 180 },
      // Second staggered wall blocking direct exit into target
      { id: "wall_mid_2", x: 640, y: 120, width: 220, height: 220 },
      { id: "wall_low_2", x: 640, y: 380, width: 220, height: 200 },
      { id: "tgt", x: 940, y: 260, width: 220, height: 140 },
    ];
    const inputs: BatchEdgeRouteInput[] = [
      {
        id: "maze_lr",
        sourceId: "src",
        targetId: "tgt",
        sourceSide: Position.Right,
        targetSide: Position.Left,
        hasLabel: false,
      },
      {
        id: "maze_rl",
        sourceId: "tgt",
        targetId: "src",
        sourceSide: Position.Left,
        targetSide: Position.Right,
        hasLabel: false,
      },
    ];

    const routed = routeAllSdEdges(inputs, boxes);
    const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
    expect(cardHits, `maze edge crossed a card: ${JSON.stringify(cardHits)}`).toEqual([]);
    for (const [edgeId, path] of routed.entries()) {
      assertStrictlyOrthogonal(path.points, edgeId);
    }

    // U-shaped pocket: src exits Right into a dead-end pocket walled on Top, Right, and Bottom;
    // the ONLY escape goes Right -> Up/Down inside pocket -> Left around the pocket -> to tgt (requires >5 segments)
    const pocketBoxes: NodeBox[] = [
      { id: "src", x: 160, y: 260, width: 200, height: 120 },
      { id: "roof", x: 120, y: 120, width: 460, height: 100 },
      { id: "floor", x: 120, y: 420, width: 460, height: 100 },
      { id: "back_wall", x: 420, y: 220, width: 160, height: 200 },
      { id: "tgt", x: 740, y: 260, width: 200, height: 120 },
    ];
    const pocketInputs: BatchEdgeRouteInput[] = [
      {
        id: "escape_pocket",
        sourceId: "src",
        targetId: "tgt",
        sourceSide: Position.Right,
        targetSide: Position.Left,
        hasLabel: false,
      },
    ];
    const pocketRouted = routeAllSdEdges(pocketInputs, pocketBoxes);
    expect(findEdgeCardIntersections(pocketRouted, pocketInputs, pocketBoxes, 0)).toEqual([]);
    assertStrictlyOrthogonal(pocketRouted.get("escape_pocket")!.points, "escape_pocket");
  });

  it("should route cleanly when cards are placed literally touching (0px gap)", () => {
    const boxes: NodeBox[] = [
      { id: "top", x: 400, y: 100, width: 268, height: 200 },
      { id: "mid", x: 400, y: 300, width: 268, height: 200 }, // 0px touching top!
      { id: "bot", x: 400, y: 500, width: 268, height: 200 }, // 0px touching mid!
      { id: "left", x: 40, y: 480, width: 268, height: 200 },
    ];
    const boxById = new Map(boxes.map((b) => [b.id, b]));
    const pairs: Array<[string, string]> = [
      ["left", "top"],
      ["bot", "top"],
      ["top", "bot"],
      ["left", "mid"],
    ];
    const inputs: BatchEdgeRouteInput[] = pairs.map(([src, tgt], idx) => {
      const handles = pickSdSmartHandles(boxById.get(src)!, boxById.get(tgt)!, boxes);
      return {
        id: `touch_${idx}`,
        sourceId: src,
        targetId: tgt,
        sourceSide: handleToPos(handles.sourceHandle),
        targetSide: handleToPos(handles.targetHandle),
        hasLabel: false,
      };
    });

    const routed = routeAllSdEdges(inputs, boxes);
    expect(findEdgeCardIntersections(routed, inputs, boxes, 0)).toEqual([]);
    for (const [edgeId, path] of routed.entries()) {
      assertStrictlyOrthogonal(path.points, edgeId);
    }
  });

  it("should support all 16 sourceSide/targetSide combinations (including perpendicular and same-side) without crossing cards", () => {
    const sides: Position[] = [Position.Left, Position.Right, Position.Top, Position.Bottom];
    const boxes: NodeBox[] = [
      { id: "a", x: 80, y: 120, width: 240, height: 160 },
      { id: "mid", x: 400, y: 200, width: 240, height: 160 },
      { id: "b", x: 720, y: 320, width: 240, height: 160 },
    ];

    for (const sourceSide of sides) {
      for (const targetSide of sides) {
        const inputs: BatchEdgeRouteInput[] = [
          { id: `e_${sourceSide}_${targetSide}`, sourceId: "a", targetId: "b", sourceSide, targetSide, hasLabel: false },
        ];
        const routed = routeAllSdEdges(inputs, boxes);
        const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
        expect(cardHits, `card hit for ${sourceSide}->${targetSide}: ${JSON.stringify(cardHits)}`).toEqual([]);
        assertStrictlyOrthogonal(routed.get(inputs[0]!.id)!.points, inputs[0]!.id);

        const fast = routeFastDragEdge({
          sourceBox: boxes[0]!,
          targetBox: boxes[2]!,
          sourceSide,
          targetSide,
        });
        assertStrictlyOrthogonal(fast.points, `fast_${sourceSide}_${targetSide}`);
      }
    }
  });

  it("should produce zero card crossings across all 10 layout modes even when perspective badges make cards tall (212px)", async () => {
    const mkEl = (
      id: string,
      name: string,
      kind: "actor" | "container" | "external_system",
      subtype: "default" | "web_app" | "api_gateway" | "service" | "worker" | "queue" | "cache" | "database" | "object_storage",
      trustBoundaryId: string | null,
      boundedContextId: string | null,
    ) => ({
      id,
      key: id,
      name,
      kind,
      subtype,
      parentElementId: null,
      technology: "Node 22 + Fastify 5",
      responsibility: "Handles core system workflows and state persistence.",
      notes: "",
      owner: "Platform",
      criticality: "high" as const,
      trustBoundaryId,
      boundedContextId,
      tags: [],
      createdAt: "",
      updatedAt: "",
    });

    const elements = [
      mkEl("actor_1", "Developer", "actor", "default", null, null),
      mkEl("web", "Studio Web UI", "container", "web_app", "tb_host", "bc_ui"),
      mkEl("rest", "Studio REST API", "container", "api_gateway", "tb_host", "bc_core"),
      mkEl("conv", "Universal Conversation & Ledger Service", "container", "service", "tb_host", "bc_core"),
      mkEl("acp", "ACP Agent Harnesses", "container", "service", "tb_agent", "bc_agent"),
      mkEl("mcp", "MCP Server", "container", "service", "tb_host", "bc_core"),
      mkEl("sd_svc", "System Design Service", "container", "service", "tb_host", "bc_sd"),
      mkEl("erd_svc", "ERD Service", "container", "service", "tb_host", "bc_sd"),
      mkEl("sd_db", "System Design Database", "container", "database", "tb_host", "bc_sd"),
      mkEl("conv_db", "Conversation SQLite", "container", "database", "tb_host", "bc_core"),
      mkEl("ext_llm", "Model Providers", "external_system", "default", "tb_ext", null),
    ];

    const pairs: Array<[string, string]> = [
      ["actor_1", "web"],
      ["web", "rest"],
      ["web", "sd_svc"],
      ["web", "erd_svc"],
      ["web", "conv"],
      ["rest", "conv"],
      ["rest", "acp"],
      ["conv", "conv_db"],
      ["conv", "acp"],
      ["acp", "conv"],
      ["acp", "mcp"],
      ["acp", "ext_llm"],
      ["mcp", "rest"],
      ["mcp", "sd_svc"],
      ["mcp", "erd_svc"],
      ["sd_svc", "sd_db"],
      ["sd_svc", "conv"],
      ["erd_svc", "conv"],
    ];

    const rels = pairs.map(([src, tgt], idx) => ({
      id: `r_${idx}`,
      key: `r_${idx}`,
      sourceElementId: src,
      targetElementId: tgt,
      label: `Rel ${idx}`,
      protocol: "HTTP",
      communicationMode: idx % 2 === 0 ? ("sync" as const) : ("async" as const),
      authMechanism: "",
      encryptionNote: "",
      dataClassification: "internal" as const,
      latencyBudgetMs: null,
      throughputNote: "",
      notes: "",
      createdAt: "",
      updatedAt: "",
    }));

    const context = {
      trustBoundaries: [
        { id: "tb_host", key: "host", name: "Loopback Studio Host", securityTier: "internal" as const, description: "", colorToken: "blue", createdAt: "", updatedAt: "" },
        { id: "tb_agent", key: "agent", name: "Agent Harness Process", securityTier: "restricted" as const, description: "", colorToken: "amber", createdAt: "", updatedAt: "" },
        { id: "tb_ext", key: "ext", name: "External", securityTier: "external" as const, description: "", colorToken: "slate", createdAt: "", updatedAt: "" },
      ],
      boundedContexts: [
        { id: "bc_ui", key: "ui", name: "UI", description: "", owner: "", colorToken: "cyan", createdAt: "", updatedAt: "" },
        { id: "bc_core", key: "core", name: "Core", description: "", owner: "", colorToken: "blue", createdAt: "", updatedAt: "" },
        { id: "bc_agent", key: "agent", name: "Agent", description: "", owner: "", colorToken: "purple", createdAt: "", updatedAt: "" },
        { id: "bc_sd", key: "sd", name: "Design", description: "", owner: "", colorToken: "teal", createdAt: "", updatedAt: "" },
      ],
    };

    const modes: SdLayoutMode[] = [
      "LR",
      "TB",
      "tiered",
      "tiered_tb",
      "trust_zone",
      "bounded_context",
      "radial",
      "grid",
      "elk_layered",
      "elk_stress",
    ];

    const TALL_CARD_HEIGHT = 212;
    for (const mode of modes) {
      const positions = await computeAutoLayoutAsync(elements, rels, mode, {
        ...context,
        nodeSizes: new Map(elements.map((el) => [el.id, { width: SD_CARD_WIDTH, height: TALL_CARD_HEIGHT }])),
      });
      const boxes: NodeBox[] = elements.map((el) => {
        const pos = positions.get(el.id)!;
        return { id: el.id, x: pos.x, y: pos.y, width: SD_CARD_WIDTH, height: TALL_CARD_HEIGHT };
      });
      // Every pair of tall cards must retain comfortable visual breathing room (never almost touching)
      for (let i = 0; i < boxes.length; i++) {
        const a = boxes[i]!;
        for (let j = i + 1; j < boxes.length; j++) {
          const b = boxes[j]!;
          const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
          const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
          expect(
            gapX >= SD_MIN_CARD_GAP_X || gapY >= SD_MIN_CARD_GAP_Y,
            `cramped cards ${a.id} & ${b.id} in mode ${mode}: gapX=${gapX}, gapY=${gapY}`,
          ).toBe(true);
        }
      }
      const boxById = new Map(boxes.map((b) => [b.id, b]));
      const inputs: BatchEdgeRouteInput[] = rels.map((rel) => {
        const handles = pickSdSmartHandles(boxById.get(rel.sourceElementId)!, boxById.get(rel.targetElementId)!, boxes);
        return {
          id: rel.id,
          sourceId: rel.sourceElementId,
          targetId: rel.targetElementId,
          sourceSide: handleToPos(handles.sourceHandle),
          targetSide: handleToPos(handles.targetHandle),
          hasLabel: false,
        };
      });

      const routed = routeAllSdEdges(inputs, boxes);
      const cardHits = findEdgeCardIntersections(routed, inputs, boxes, 0);
      expect(cardHits, `tall-card connector crossed a card in mode ${mode}: ${JSON.stringify(cardHits)}`).toEqual([]);
      const collapses = findCollinearEdgeOverlaps(routed, 5);
      expect(collapses, `collinear overlap in mode ${mode}: ${JSON.stringify(collapses)}`).toEqual([]);
    }
  });

  it("should automatically enforce comfortable minimum gaps on cramped saved views without disturbing well-spaced cards", () => {
    // Reproduces Screenshot #2: conv (216px tall) and acp sit only 8px apart vertically
    const cramped = [
      { id: "conv", x: 520, y: 120, width: 268, height: 216 },
      { id: "acp", x: 520, y: 344, width: 268, height: 216 }, // 8px gap!
      { id: "sddb", x: 520, y: 584, width: 268, height: 216 }, // 24px gap below acp
      { id: "left_card", x: 80, y: 200, width: 268, height: 216 }, // separate column (172px away)
    ];

    const spaced = ensureMinimumCardGaps(cramped);
    expect(spaced).not.toBeNull();
    // Anchor top card and unrelated column stay untouched
    expect(spaced!.get("conv")).toEqual({ x: 520, y: 120 });
    expect(spaced!.get("left_card")).toEqual({ x: 80, y: 200 });

    // Every pair now has >= 64px edge-to-edge breathing room
    const updated = cramped.map((r) => ({ ...r, ...spaced!.get(r.id)! }));
    for (let i = 0; i < updated.length; i++) {
      for (let j = i + 1; j < updated.length; j++) {
        const a = updated[i]!;
        const b = updated[j]!;
        const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
        const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
        expect(gapX >= SD_MIN_CARD_GAP_X || gapY >= SD_MIN_CARD_GAP_Y).toBe(true);
      }
    }

    // Already comfortably spaced layout is a complete no-op
    expect(ensureMinimumCardGaps(updated)).toBeNull();
  });
});
