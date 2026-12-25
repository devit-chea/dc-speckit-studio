import { describe, expect, it } from "vitest";
import {
  formatAgentHandoffDraft,
  formatLineReference,
  MAX_HANDOFF_EXCERPT_LINES,
  mergeAgentHandoffDraft,
  sliceLinesExcerpt,
} from "../ide-helpers";

describe("CodeReviewHandoffNote helpers", () => {
  it("should format structured Agent draft with file path, line range, scope, note, and excerpt", () => {
    expect(formatLineReference("src/app.ts", 12, 12)).toBe("src/app.ts:L12");
    expect(formatLineReference("src/app.ts", 20, 10)).toBe("src/app.ts:L10-L20");

    const draft = formatAgentHandoffDraft({
      projectId: "demo",
      path: "src/app.ts",
      startLine: 10,
      endLine: 12,
      side: "new",
      scopeLabel: "Working changes",
      excerpt: "const a = 1;\nconst b = 2;",
      note: "Please add error handling here.",
    });

    expect(draft).toContain("`src/app.ts:L10-L12` [updated/new] (Working changes)");
    expect(draft).toContain("Please add error handling here.");
    expect(draft).toContain("```ts\nconst a = 1;\nconst b = 2;\n```");
  });

  it("should cap excerpts at 200 lines and reject secret-pattern files", () => {
    const huge = Array.from({ length: 300 }, (_, i) => `line ${i + 1}`).join("\n");
    const sliced = sliceLinesExcerpt(huge, 1, 300);
    expect(sliced.split("\n").length).toBe(MAX_HANDOFF_EXCERPT_LINES);

    expect(() =>
      formatAgentHandoffDraft({
        projectId: "demo",
        path: ".env.local",
        startLine: 1,
        endLine: 1,
        side: "source",
        scopeLabel: "Working changes",
        excerpt: "SECRET=123",
        note: "",
        isSecret: true,
      }),
    ).toThrow(/secret-pattern/i);
  });

  it("should merge Ask Agent prompts cleanly into empty or existing composer drafts", () => {
    const first = formatAgentHandoffDraft({
      projectId: "demo",
      path: "src/a.ts",
      startLine: 1,
      endLine: 2,
      side: "source",
      scopeLabel: "Working changes",
      excerpt: "export const a = 1;",
      note: "",
    });
    const second = formatAgentHandoffDraft({
      projectId: "demo",
      path: "src/b.ts",
      startLine: 5,
      endLine: 6,
      side: "new",
      scopeLabel: "Working changes",
      excerpt: "export const b = 2;",
      note: "",
    });

    const afterFirst = mergeAgentHandoffDraft("", first);
    expect(afterFirst).toBe(`${first}\n\n`);

    const afterSecond = mergeAgentHandoffDraft(afterFirst, second);
    expect(afterSecond).toContain("`src/a.ts:L1-L2`");
    expect(afterSecond).toContain("`src/b.ts:L5-L6`");
    expect(afterSecond).toBe(`${first}\n\n${second}\n\n`);

    expect(mergeAgentHandoffDraft("Keep my question", "   ")).toBe("Keep my question");
  });
});
