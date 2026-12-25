import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const SRC_ROOT = resolve(THIS_DIR, "../src");

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

describe("@speckit-studio/canvas-graph package boundary audit", () => {
  const allSrcFiles = collectSourceFiles(SRC_ROOT);

  it("should contain zero domain-specific, legacy-renderer, or icon-library references in src/**", () => {
    const forbiddenPatterns: Array<{ name: string; regex: RegExp }> = [
      { name: "system-design path", regex: /system-design/i },
      { name: "sdElement/sdRelationship", regex: /\bsd(Element|Relationship|Boundary|Deployment|Note)\b/ },
      { name: "@xyflow/react", regex: /@xyflow\/react/ },
      { name: "lucide-react", regex: /lucide-react/ },
      { name: "apps/speckit-web", regex: /apps\/speckit-web/ },
      { name: "@speckit-studio/client", regex: /@speckit-studio\/client/ },
    ];

    const violations: string[] = [];
    for (const file of allSrcFiles) {
      const content = readFileSync(file, "utf8");
      const rel = relative(SRC_ROOT, file);
      for (const { name, regex } of forbiddenPatterns) {
        if (regex.test(content)) {
          violations.push(`${rel} matched forbidden pattern: ${name}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("should keep headless core entrypoint (src/index.ts & src/core/**) 100% free of React imports", () => {
    const coreFiles = allSrcFiles.filter((file) => {
      const rel = relative(SRC_ROOT, file);
      return rel === "index.ts" || rel.startsWith("core/") || rel.startsWith("core\\");
    });

    expect(coreFiles.length).toBeGreaterThanOrEqual(7);
    const reactImportRegex = /from\s+["']react(?:\/[^"']*)?["']|require\(["']react["']\)/;
    const violations: string[] = [];
    for (const file of coreFiles) {
      const content = readFileSync(file, "utf8");
      if (reactImportRegex.test(content)) {
        violations.push(relative(SRC_ROOT, file));
      }
    }
    expect(violations).toEqual([]);
  });
});
