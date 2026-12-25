import { describe, expect, it } from "vitest";
import { computeUnifiedDiff, inferLanguageFromPath, parseUnifiedDiff } from "./tool-call-diff";

describe("inferLanguageFromPath", () => {
  it("should infer syntax highlighting languages from common file extensions and filenames", () => {
    expect(inferLanguageFromPath("src/utils/formatDate.ts")).toBe("typescript");
    expect(inferLanguageFromPath("src/App.tsx")).toBe("typescript");
    expect(inferLanguageFromPath("scripts/check.sh")).toBe("bash");
    expect(inferLanguageFromPath("schema/users.dbml")).toBe("sql");
    expect(inferLanguageFromPath("Dockerfile")).toBe("dockerfile");
    expect(inferLanguageFromPath("README.md")).toBe("markdown");
    expect(inferLanguageFromPath("notes.unknownext")).toBe("plaintext");
    expect(inferLanguageFromPath(null)).toBe("plaintext");
  });
});

describe("computeUnifiedDiff", () => {
  it("should compute accurate additions, deletions, and unified hunks for a standard edit", () => {
    const oldText = [
      "import { helper } from './helper';",
      "",
      "export function formatDate(date: Date): string {",
      "  return date.toLocaleDateString();",
      "}",
      "",
      "export const version = 1;",
    ].join("\n");
    const newText = [
      "import { helper } from './helper';",
      "",
      "export function formatDate(",
      "  date: Date,",
      "  locale = 'en-US',",
      "  options?: Intl.DateTimeFormatOptions,",
      "): string {",
      "  return new Intl.DateTimeFormat(locale, options).format(date);",
      "}",
      "",
      "export const version = 1;",
    ].join("\n");

    const diff = computeUnifiedDiff({ path: "/repo/src/utils/formatDate.ts", displayPath: "src/utils/formatDate.ts", oldText, newText });
    expect(diff.isBinary).toBe(false);
    expect(diff.language).toBe("typescript");
    expect(diff.additions).toBe(6);
    expect(diff.deletions).toBe(2);
    expect(diff.unifiedDiff).toContain("--- a/src/utils/formatDate.ts");
    expect(diff.unifiedDiff).toContain("+++ b/src/utils/formatDate.ts");
    expect(diff.unifiedDiff).toContain("@@ -1,7 +1,11 @@");
    expect(diff.unifiedDiff).toContain("-  return date.toLocaleDateString();");
    expect(diff.unifiedDiff).toContain("+  return new Intl.DateTimeFormat(locale, options).format(date);");
  });

  it("should emit separate hunks when edits are far apart in a file", () => {
    const base = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const updated = [...base];
    updated[1] = "line 2 edited";
    updated[18] = "line 19 edited";

    const diff = computeUnifiedDiff({ path: "notes.txt", oldText: base.join("\n"), newText: updated.join("\n") });
    expect(diff.additions).toBe(2);
    expect(diff.deletions).toBe(2);
    expect(diff.unifiedDiff.match(/^@@ /gm)).toHaveLength(2);
  });

  it("should handle new files with zero deletions and N additions", () => {
    const diff = computeUnifiedDiff({ path: "src/new.ts", oldText: null, newText: "export const a = 1;\nexport const b = 2;\n" });
    expect(diff.additions).toBe(2);
    expect(diff.deletions).toBe(0);
    expect(diff.unifiedDiff).toContain("--- /dev/null");
    expect(diff.unifiedDiff).toContain("+++ b/src/new.ts");
    expect(diff.unifiedDiff).toContain("@@ -0,0 +1,2 @@");
  });

  it("should handle deleted files with N deletions and zero additions", () => {
    const diff = computeUnifiedDiff({ path: "src/old.ts", oldText: "const x = 1;\nconst y = 2;", newText: "" });
    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(2);
    expect(diff.unifiedDiff).toContain("--- a/src/old.ts");
    expect(diff.unifiedDiff).toContain("+++ /dev/null");
    expect(diff.unifiedDiff).toContain("@@ -1,2 +0,0 @@");
  });

  it("should return zero additions/deletions and empty diff for no-op edits", () => {
    const diff = computeUnifiedDiff({ path: "src/same.ts", oldText: "const a = 1;\n", newText: "const a = 1;\n" });
    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(0);
    expect(diff.unifiedDiff).toBe("");
  });

  it("should flag binary payloads and omit line counts", () => {
    const diff = computeUnifiedDiff({ path: "assets/icon.png", oldText: "PNG\0\u0001", newText: "PNG\0\u0002" });
    expect(diff.isBinary).toBe(true);
    expect(diff.additions).toBe(0);
    expect(diff.deletions).toBe(0);
    expect(diff.unifiedDiff).toBe("");
  });

  it("should fall back cleanly on oversized diffs without blocking", () => {
    const oldLines = Array.from({ length: 600 }, (_, i) => `old-${i}`).join("\n");
    const newLines = Array.from({ length: 600 }, (_, i) => `new-${i}`).join("\n");
    const diff = computeUnifiedDiff({ path: "big.ts", oldText: oldLines, newText: newLines });
    expect(diff.additions).toBe(600);
    expect(diff.deletions).toBe(600);
    expect(diff.unifiedDiff).toContain("@@ -1,600 +1,600 @@");
  });
});

describe("parseUnifiedDiff", () => {
  it("should parse a pre-formatted unified diff string and count additions/deletions accurately", () => {
    const raw = [
      "--- a/src/utils/formatDate.ts",
      "+++ b/src/utils/formatDate.ts",
      "@@ -8,7 +8,11 @@",
      "-export function formatDate(date: Date): string {",
      "-  return date.toLocaleDateString();",
      "-}",
      "+export function formatDate(",
      "+  date: Date,",
      "+  locale = 'en-US',",
      "+  options?: Intl.DateTimeFormatOptions,",
      "+): string {",
      "+  return new Intl.DateTimeFormat(locale, options).format(date);",
      "+}",
    ].join("\n");

    const parsed = parseUnifiedDiff(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.language).toBe("typescript");
    expect(parsed?.additions).toBe(7);
    expect(parsed?.deletions).toBe(3);
  });

  it("should return null for plain command output that is not a unified diff", () => {
    expect(parseUnifiedDiff("$ yarn test\nPASS src/a.test.ts\nTests: 4 passed")).toBeNull();
  });
});
