import { SbxCli } from "@speckit-studio/sandbox-sdk";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures", "fake-sbx.mjs");
const tmpDirs: string[] = [];

function initGitRepo(): { repoDir: string; logPath: string; statePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "branch-export-test-"));
  const repoDir = path.join(dir, "repo");
  fs.mkdirSync(repoDir, { recursive: true });
  execFileSync("git", ["-C", repoDir, "init", "-b", "main"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "config", "user.email", "dev@example.com"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "config", "user.name", "Dev"], { stdio: "pipe" });
  fs.writeFileSync(path.join(repoDir, "README.md"), "initial\n");
  execFileSync("git", ["-C", repoDir, "add", "README.md"], { stdio: "pipe" });
  execFileSync("git", ["-C", repoDir, "commit", "-m", "init"], { stdio: "pipe" });
  tmpDirs.push(dir);
  return { repoDir, logPath: path.join(dir, "sbx.jsonl"), statePath: path.join(dir, "state.json") };
}

afterEach(() => {
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("CloneApi branch export (via @speckit-studio/sandbox-sdk)", () => {
  it("should reject invalid branch names and existing branches without modifying host repo", async () => {
    const { repoDir, logPath, statePath } = initGitRepo();
    const cli = new SbxCli({ bin: FAKE_SBX, env: { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath } });
    await cli.create({ name: "speckit-acp-111122223333", kit: "shell", workspaces: [repoDir], clone: true });

    await expect(
      cli.sdk.clone.exportBranch({
        sandboxName: "speckit-acp-111122223333",
        hostRepoPath: repoDir,
        branch: "bad..branch",
      }),
    ).rejects.toMatchObject({ code: "invalid_branch_name" });

    await expect(
      cli.sdk.clone.exportBranch({
        sandboxName: "speckit-acp-111122223333",
        hostRepoPath: repoDir,
        branch: "main",
      }),
    ).rejects.toMatchObject({ code: "branch_exists" });
  });

  it("should start a stopped clone sandbox, commit dirty work via argv, and fetch into a new host branch without changing checkout", async () => {
    const { repoDir, logPath, statePath } = initGitRepo();
    const cli = new SbxCli({ bin: FAKE_SBX, env: { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath } });
    const name = "speckit-acp-aaaa11112222";
    await cli.create({ name, kit: "shell", workspaces: [repoDir], clone: true });

    await cli.exec(name, [process.execPath, "-e", 'require("fs").writeFileSync("feature.txt", "from clone\\n")']);
    await cli.stop(name);

    const beforeExport = await cli.sdk.clone.checkUnexportedChanges(name, repoDir, null);
    expect(beforeExport.hasUnexportedChanges).toBe(true);

    const exported = await cli.sdk.clone.exportBranch({
      sandboxName: name,
      hostRepoPath: repoDir,
      branch: "feature/004-test",
      commitMessage: "Studio export: Add feature file",
    });

    expect(exported.branch).toBe("feature/004-test");
    expect(exported.commit).toMatch(/^[0-9a-f]{40}$/);

    expect(execFileSync("git", ["-C", repoDir, "branch", "--show-current"], { encoding: "utf8" }).trim()).toBe("main");
    expect(fs.existsSync(path.join(repoDir, "feature.txt"))).toBe(false);
    const showFile = execFileSync("git", ["-C", repoDir, "show", "feature/004-test:feature.txt"], { encoding: "utf8" });
    expect(showFile).toBe("from clone\n");

    const afterExport = await cli.sdk.clone.checkUnexportedChanges(name, repoDir, exported.commit);
    expect(afterExport.hasUnexportedChanges).toBe(false);
  });

  it("should report export_failed with details.step on sandbox start failure", async () => {
    const { repoDir, logPath, statePath } = initGitRepo();
    const cli = new SbxCli({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath, FAKE_SBX_FAIL: "exec" },
    });
    await expect(
      cli.sdk.clone.exportBranch({
        sandboxName: "speckit-acp-deadbeef0000",
        hostRepoPath: repoDir,
        branch: "feature/fail",
      }),
    ).rejects.toMatchObject({ code: "export_failed", details: { step: "start" } });
  });
});
