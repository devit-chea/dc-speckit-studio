import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import {
  buildCodeOutline,
  expandCodeLineRange,
  findCodeMatchingLines,
  formatCodeByteSize,
} from "../sd-code-utils";
import { tokenizeSdsl } from "../sdsl-language";

describe("System Design Code IDE utilities & SDSL tokenizer", () => {
  it("should tokenize SDSL keywords, declaration names, strings, attributes, comments, and arrows", () => {
    const src = [
      "// Elements",
      'element api_gw "API Gateway" kind=container subtype=gateway',
      'rel r1 api_gw -> auth_svc "Verify token" mode=sync',
    ].join("\n");

    const tokens = tokenizeSdsl(src);
    const byText = tokens.map((t) => [t.type, src.slice(t.start, t.end)]);

    expect(byText).toContainEqual(["comment", "// Elements"]);
    expect(byText).toContainEqual(["keyword", "element"]);
    expect(byText).toContainEqual(["function", "api_gw"]);
    expect(byText).toContainEqual(["string", '"API Gateway"']);
    expect(byText).toContainEqual(["attribute", "kind"]);
    expect(byText).toContainEqual(["type", "container"]);
    expect(byText).toContainEqual(["operator", "->"]);
  });

  it("should extract hierarchical outline symbols across elements, contexts, boundaries, flows, and ADRs", () => {
    const content = [
      'workspace "Demo" {',
      '  boundedContext bc_core "Core Domain" owner="Core" color="blue"',
      '  trustBoundary tb_dmz "Edge DMZ" tier=dmz color="orange"',
      '  element api "API Gateway" kind=container',
      '  flow checkout "Checkout Flow" {',
      '    step 1 api -> pay "Authorize" type=sequential',
      "  }",
      '  adr 1 "Use Event Sourcing" status=accepted',
      "}",
    ].join("\n");

    const model = {
      id: "demo",
      name: "Demo",
      elements: [{ id: "e1", key: "api", name: "API Gateway" }],
      boundedContexts: [{ id: "bc1", key: "bc_core", name: "Core Domain" }],
      trustBoundaries: [{ id: "tb1", key: "tb_dmz", name: "Edge DMZ" }],
      runtimeFlows: [{ id: "f1", key: "checkout", name: "Checkout Flow", steps: [] }],
      adrs: [{ id: "a1", adrNumber: 1, title: "Use Event Sourcing" }],
    } as unknown as CanonicalSystemDesignDocument;

    const outline = buildCodeOutline(content, model);
    expect(outline.map((s) => [s.kind, s.lineNumber, s.endLine])).toEqual([
      ["element", 4, 4],
      ["bounded_context", 2, 2],
      ["trust_boundary", 3, 3],
      ["flow", 5, 7],
      ["adr", 8, 8],
    ]);
  });

  it("should find matching lines, expand line ranges, and format byte sizes accurately", () => {
    const content = "line one\nElement API\nother\nelement db";
    expect(findCodeMatchingLines(content, "element")).toEqual([2, 4]);
    expect(findCodeMatchingLines(content, "")).toEqual([]);
    expect(expandCodeLineRange(5, 7)).toEqual([5, 6, 7]);
    expect(formatCodeByteSize("hello")).toBe("5 B");
    expect(formatCodeByteSize("a".repeat(2048))).toBe("2.0 KB");
  });
});
