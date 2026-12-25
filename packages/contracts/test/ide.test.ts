import { describe, expect, it } from "vitest";
import {
  diffQuerySchema,
  searchQuerySchema,
  summaryQuerySchema,
  treeQuerySchema,
} from "../src/ide/index.js";

describe("@speckit-studio/contracts/ide", () => {
  it("applies defaults for summaryQuerySchema", () => {
    expect(summaryQuerySchema.parse({})).toEqual({ commitLimit: 30 });
  });

  it("enforces baseRef when scope is branch", () => {
    const result = treeQuerySchema.safeParse({ scope: "branch" });
    expect(result.success).toBe(false);
  });

  it("rejects unsafe git refs in diffQuerySchema", () => {
    const result = diffQuerySchema.safeParse({
      path: "src/index.ts",
      scope: "branch",
      baseRef: "--exec=bad",
    });
    expect(result.success).toBe(false);
  });

  it("parses boolean query strings in searchQuerySchema", () => {
    expect(
      searchQuerySchema.parse({
        q: "contracts",
        isRegex: "true",
        isCaseSensitive: "1",
        isWholeWord: "false",
      }),
    ).toMatchObject({
      q: "contracts",
      isRegex: true,
      isCaseSensitive: true,
      isWholeWord: false,
      maxMatches: 200,
    });
  });
});
