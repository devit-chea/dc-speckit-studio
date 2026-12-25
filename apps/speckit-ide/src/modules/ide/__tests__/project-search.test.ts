import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FilePolicyService } from "../file-policy.service.js";
import { GitRepoService } from "../git-repo.service.js";
import { PathGuardService } from "../path-guard.service.js";
import { ProjectSearchService } from "../project-search.service.js";
import { TreeScannerService } from "../tree-scanner.service.js";

describe("ProjectSearchService", () => {
  const pathGuard = new PathGuardService();
  const filePolicy = new FilePolicyService();
  const gitRepo = new GitRepoService(pathGuard, filePolicy);
  const treeScanner = new TreeScannerService(gitRepo, pathGuard, filePolicy);
  const searchService = new ProjectSearchService(gitRepo, treeScanner, pathGuard, filePolicy);
  const tempDirs: string[] = [];

  async function makeTempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "speckit-ide-search-"));
    tempDirs.push(dir);
    return fs.realpath(dir);
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
  });

  it("should search literal and regex patterns via Node fallback while excluding secret files and binaries", async () => {
    const root = await makeTempDir();
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.writeFile(path.join(root, "src/app.ts"), "export const tokenName = 'IDE_MARKER_123';\n");
    await fs.writeFile(path.join(root, ".env.local"), "SECRET_VAL=IDE_MARKER_123\n");
    await fs.writeFile(path.join(root, ".env.example"), "EXAMPLE_VAL=IDE_MARKER_123\n");
    await fs.writeFile(path.join(root, "binary.bin"), Buffer.from([0x00, 0x01, ...Buffer.from("IDE_MARKER_123")]));

    const literal = await searchService.search({
      projectId: "demo",
      canonicalRoot: root,
      query: "IDE_MARKER_123",
      isRegex: false,
      isCaseSensitive: true,
      isWholeWord: false,
      maxMatches: 50,
      forceEngine: "node-fs",
    });

    expect(literal.engine).toBe("node-fs");
    const matchedPaths = literal.files.map((f) => f.path);
    expect(matchedPaths).toContain("src/app.ts");
    expect(matchedPaths).toContain(".env.example");
    expect(matchedPaths).not.toContain(".env.local");
    expect(matchedPaths).not.toContain("binary.bin");

    const regexRes = await searchService.search({
      projectId: "demo",
      canonicalRoot: root,
      query: "IDE_MARKER_\\d+",
      isRegex: true,
      isCaseSensitive: true,
      isWholeWord: false,
      includeGlob: "src/**",
      maxMatches: 50,
      forceEngine: "node-fs",
    });
    expect(regexRes.files.map((f) => f.path)).toEqual(["src/app.ts"]);
  });

  it("should reject invalid regex syntax cleanly", async () => {
    const root = await makeTempDir();
    await expect(
      searchService.search({
        projectId: "demo",
        canonicalRoot: root,
        query: "[unterminated",
        isRegex: true,
        isCaseSensitive: false,
        isWholeWord: false,
        maxMatches: 50,
      }),
    ).rejects.toThrow(/Invalid regular expression/i);
  });
});
