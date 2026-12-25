import { describe, expect, it, vi } from "vitest";
import {
  drawPillBadge,
  drawVectorIcon,
  getCachedVectorIcon,
  truncateTextToWidth,
  wrapTextClamped,
  type StructuralRenderIcon,
  type VectorIconDefinition,
  type VectorIconNode,
} from "../src/index.js";

function createMockCanvasCtx() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const ctx = {
    font: "",
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    textBaseline: "alphabetic",
    textAlign: "start",
    save: vi.fn(() => calls.push({ op: "save", args: [] })),
    restore: vi.fn(() => calls.push({ op: "restore", args: [] })),
    translate: vi.fn((x: number, y: number) => calls.push({ op: "translate", args: [x, y] })),
    scale: vi.fn((sx: number, sy: number) => calls.push({ op: "scale", args: [sx, sy] })),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    roundRect: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn((path?: unknown) => calls.push({ op: "stroke", args: [path] })),
    fillText: vi.fn((text: string, x: number, y: number) => calls.push({ op: "fillText", args: [text, x, y] })),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

describe("@speckit-studio/canvas-graph canvas primitives", () => {
  it("should extract and cache vector icon geometry from plain tuples, custom viewBox definitions, and structural render icons", () => {
    const tupleIcon: readonly VectorIconNode[] = [
      ["rect", { x: 2, y: 2, width: 20, height: 20, rx: 4 }],
      ["line", { x1: 6, y1: 12, x2: 18, y2: 12 }],
    ];
    const cachedTuple = getCachedVectorIcon(tupleIcon);
    expect(cachedTuple.nodes).toHaveLength(2);
    expect(cachedTuple.viewBoxSize).toBe(24);
    expect(getCachedVectorIcon(tupleIcon)).toBe(cachedTuple);

    const customDef: VectorIconDefinition = {
      viewBoxSize: 32,
      nodes: [["circle", { cx: 16, cy: 16, r: 12 }]],
    };
    const cachedDef = getCachedVectorIcon(customDef);
    expect(cachedDef.viewBoxSize).toBe(32);
    expect(cachedDef.nodes).toHaveLength(1);

    const structuralIcon: StructuralRenderIcon = {
      render: () => ({
        props: {
          iconNode: [["path", { d: "M4 12h16" }]],
        },
      }),
    };
    const cachedStructural = getCachedVectorIcon(structuralIcon);
    expect(cachedStructural.nodes).toEqual([["path", { d: "M4 12h16" }]]);
    expect(cachedStructural.viewBoxSize).toBe(24);
  });

  it("should ignore null/undefined or non-positive sizes safely in drawVectorIcon", () => {
    const { ctx, calls } = createMockCanvasCtx();
    drawVectorIcon(ctx, null, 10, 10, 16, "#000");
    drawVectorIcon(ctx, undefined, 10, 10, 16, "#000");
    drawVectorIcon(ctx, [["circle", { cx: 12, cy: 12, r: 8 }]], 10, 10, 0, "#000");
    expect(calls).toHaveLength(0);
  });

  it("should truncate and wrap text deterministically within maxWidth and maxLines", () => {
    const { ctx } = createMockCanvasCtx();
    // 7px per char: "Hello" = 35px fits in 40px
    expect(truncateTextToWidth(ctx, "Hello", 40, "test-font")).toBe("Hello");
    // "LongServiceTitle" = 112px truncated to <= 56px (7 chars + ellipsis)
    const truncated = truncateTextToWidth(ctx, "LongServiceTitle", 56, "test-font");
    expect(truncated.endsWith("…")).toBe(true);
    expect(truncated.length * 7).toBeLessThanOrEqual(56);

    const wrapped = wrapTextClamped(
      ctx,
      "Fires scheduled webhook and business event triggers into the durable runtime engine",
      140,
      2,
      "test-font",
    );
    expect(wrapped).toHaveLength(2);
    expect(wrapped[1]!.endsWith("…")).toBe(true);
  });

  it("should draw pill badges honoring maxWidth truncation and returning pill width", () => {
    const { ctx, calls } = createMockCanvasCtx();
    const w = drawPillBadge(ctx, {
      x: 12,
      y: 20,
      label: "Owner: Very Long Platform Engineering Team",
      bg: "rgb(0, 116, 226)",
      color: "rgb(255, 255, 255)",
      font: "500 12px sans-serif",
      paddingX: 8,
      height: 22,
      maxWidth: 120,
    });

    expect(w).toBeLessThanOrEqual(120);
    const textCall = calls.find((c) => c.op === "fillText");
    expect(textCall).toBeDefined();
    expect(String(textCall!.args[0]).endsWith("…")).toBe(true);
  });
});
