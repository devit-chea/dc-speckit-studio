import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PathGuardService } from "../path-guard.service.js";

describe("PathGuardService", () => {
  const guard = new PathGuardService();
  const tempDirs: string[] = [];

  async function makeTempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "speckit-ide-guard-"));
    tempDirs.push(dir);
    return fs.realpath(dir);
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
  });

  it("should normalize valid relative paths", () => {
    expect(guard.normalizeRelativePath("./src/app.ts")).toBe("src/app.ts");
    expect(guard.normalizeRelativePath("src\\utils\\a.ts")).toBe("src/utils/a.ts");
  });

  it("should reject path traversal, absolute paths, null bytes, and .git access", () => {
    expect(() => guard.normalizeRelativePath("../../etc/passwd")).toThrow(/forbidden|outside/i);
    expect(() => guard.normalizeRelativePath("/etc/passwd")).toThrow(/Absolute/i);
    expect(() => guard.normalizeRelativePath("src\0foo.ts")).toThrow(/control/i);
    expect(() => guard.normalizeRelativePath(".git/config")).toThrow(/\.git/i);
    expect(() => guard.normalizeRelativePath("nested/.git/HEAD")).toThrow(/\.git/i);
  });

  it("should resolve files inside the project root and block symlinks escaping outside", async () => {
    const root = await makeTempDir();
    const outside = await makeTempDir();
    await fs.writeFile(path.join(root, "index.ts"), "export const x = 1;\n");
    await fs.writeFile(path.join(outside, "secret.txt"), "top-secret");
    await fs.symlink(path.join(outside, "secret.txt"), path.join(root, "escape-link.txt"));

    const ok = await guard.resolveExistingFile(root, "index.ts");
    expect(ok.relativePosix).toBe("index.ts");
    expect(ok.absolutePath).toBe(path.join(root, "index.ts"));

    await expect(guard.resolveExistingFile(root, "escape-link.txt")).rejects.toThrow(/outside project root/i);
    await expect(guard.resolveExistingFile(root, "missing.ts")).rejects.toThrow(/does not exist/i);
  });
});
