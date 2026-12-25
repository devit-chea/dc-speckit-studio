import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_DIR = path.join(PKG_ROOT, "src");
const CORE_DIR = path.join(SRC_DIR, "core");

function collectSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const FORBIDDEN_DOMAIN_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Spec Kit reference", regex: /\bspeckit\b|Spec Kit/i },
  { label: "SddStatus domain model", regex: /\bSddStatus/ },
  { label: "WorkspaceDoc domain model", regex: /\bWorkspaceDoc\b/ },
  { label: "Studio ComposerProjectDrawer", regex: /\bComposerProjectDrawer\b/ },
  { label: "Studio HarnessLogo", regex: /\bHarnessLogo\b/ },
  { label: "apps/speckit-web path", regex: /apps\/speckit-web/ },
  { label: "Studio CSS classes", regex: /\bsk-working-ring\b|\bsk-composer-drop-active\b/ },
  { label: "Studio ACP Harnesses settings copy", regex: /ACP Harnesses/ },
];

describe("@speckit-studio/agent-chat-ui package boundaries", () => {
  it("should contain zero Spec Kit or Studio domain references in src/", () => {
    const files = collectSourceFiles(SRC_DIR);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(PKG_ROOT, file);
      const content = readFileSync(file, "utf8");
      for (const { label, regex } of FORBIDDEN_DOMAIN_PATTERNS) {
        if (regex.test(content)) {
          violations.push(`${rel}: forbidden ${label}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("should keep src/core/ strictly free of React, Astryx, and Lucide imports", () => {
    const files = collectSourceFiles(CORE_DIR);
    expect(files.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const file of files) {
      const rel = path.relative(PKG_ROOT, file);
      const content = readFileSync(file, "utf8");
      if (/from\s+["'](react|react-dom|@astryxdesign\/|lucide-react)/.test(content)) {
        violations.push(`${rel}: forbidden UI framework import inside headless core`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("should ship self-contained stylesheet rules with reduced-motion support", () => {
    const css = readFileSync(path.join(SRC_DIR, "styles.css"), "utf8");
    expect(css).toContain(".acu-working-ring");
    expect(css).toContain(".acu-composer-drop-active");
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
