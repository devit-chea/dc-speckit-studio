import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runExecFile } from "../../../common/exec.js";
import { FilePolicyService } from "../file-policy.service.js";
import { GitRepoService } from "../git-repo.service.js";
import { PathGuardService } from "../path-guard.service.js";

describe("GitRepoService", () => {
  const pathGuard = new PathGuardService();
  const filePolicy = new FilePolicyService();
  const gitRepo = new GitRepoService(pathGuard, filePolicy);
  const tempDirs: string[] = [];

  async function makeTempDir(): Promise<string> {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "speckit-ide-git-"));
    tempDirs.push(dir);
    return fs.realpath(dir);
  }

  async function git(cwd: string, ...args: string[]) {
    const res = await runExecFile("git", args, {
      cwd,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Test Dev",
        GIT_AUTHOR_EMAIL: "test@example.com",
        GIT_COMMITTER_NAME: "Test Dev",
        GIT_COMMITTER_EMAIL: "test@example.com",
      },
    });
    if (res.code !== 0) throw new Error(`git ${args.join(" ")} failed: ${res.stderr}`);
    return res.stdout.trim();
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })));
  });

  it("should degrade cleanly on non-Git flat projects and zero-commit repositories", async () => {
    const nonGit = await makeTempDir();
    await fs.writeFile(path.join(nonGit, "README.md"), "# Hello\n");
    const nonGitSnap = await gitRepo.getSnapshot("plain", nonGit);
    expect(nonGitSnap.isGitRepo).toBe(false);
    expect(nonGitSnap.hasCommits).toBe(false);
    expect(nonGitSnap.workingSummary.changedFileCount).toBe(0);

    const zeroCommit = await makeTempDir();
    await git(zeroCommit, "init", "-b", "main");
    await fs.writeFile(path.join(zeroCommit, "fresh.ts"), "export const a = 1;\n");
    const zeroSnap = await gitRepo.getSnapshot("zero", zeroCommit);
    expect(zeroSnap.isGitRepo).toBe(true);
    expect(zeroSnap.hasCommits).toBe(false);
    expect(zeroSnap.workingSummary.changedFileCount).toBe(1);
  });

  it("should inspect working changes (staged, unstaged, untracked, renamed, secret masking) and branch/commit diffs", async () => {
    const repo = await makeTempDir();
    await git(repo, "init", "-b", "main");
    await fs.writeFile(path.join(repo, "app.ts"), "const v = 1;\n");
    await fs.writeFile(path.join(repo, "old.ts"), "export const legacy = true;\n");
    await git(repo, "add", ".");
    await git(repo, "commit", "-m", "initial commit");
    const initialSha = await git(repo, "rev-parse", "HEAD");

    // Feature branch commit
    await git(repo, "checkout", "-b", "feat/ide");
    await fs.writeFile(path.join(repo, "app.ts"), "const v = 2;\nexport const ok = true;\n");
    await git(repo, "mv", "old.ts", "renamed.ts");
    await git(repo, "add", ".");
    await git(repo, "commit", "-m", "feat: update app and rename");
    const featureSha = await git(repo, "rev-parse", "HEAD");

    // Working changes: staged, unstaged, untracked, and secret
    await fs.writeFile(path.join(repo, "staged.ts"), "export const staged = 1;\n");
    await git(repo, "add", "staged.ts");
    await fs.writeFile(path.join(repo, "app.ts"), "const v = 3;\nexport const ok = true;\n");
    await fs.writeFile(path.join(repo, "untracked.ts"), "export const brandNew = 42;\n");
    await fs.writeFile(path.join(repo, ".env.local"), "API_KEY=super-secret\n");

    const snap = await gitRepo.getSnapshot("demo", repo);
    expect(snap.isGitRepo).toBe(true);
    expect(snap.branch).toBe("feat/ide");
    expect(snap.defaultBaseRef).toBe("main");
    expect(snap.recentCommits.length).toBe(2);

    // Stage filtering
    const stagedOnly = await gitRepo.getScopedChanges(repo, { kind: "working", stage: "staged" });
    expect(stagedOnly.map((c) => c.path)).toEqual(["staged.ts"]);

    const unstagedOnly = await gitRepo.getScopedChanges(repo, { kind: "working", stage: "unstaged" });
    expect(unstagedOnly.map((c) => c.path)).toContain("app.ts");
    expect(unstagedOnly.map((c) => c.path)).toContain("untracked.ts");
    expect(unstagedOnly.map((c) => c.path)).not.toContain("staged.ts");

    // Untracked synthetic patch
    const untrackedDiff = await gitRepo.getFileDiff({
      projectId: "demo",
      canonicalRoot: repo,
      rawPath: "untracked.ts",
      scope: { kind: "working", stage: "all" },
      revealSecret: false,
      force: false,
    });
    expect(untrackedDiff.status).toBe("untracked");
    expect(untrackedDiff.patch).toContain("+export const brandNew = 42;");
    expect(untrackedDiff.newContent).toContain("brandNew");

    // Secret masking on diff
    const maskedSecret = await gitRepo.getFileDiff({
      projectId: "demo",
      canonicalRoot: repo,
      rawPath: ".env.local",
      scope: { kind: "working", stage: "all" },
      revealSecret: false,
      force: false,
    });
    expect(maskedSecret.isSecret).toBe(true);
    expect(maskedSecret.isMasked).toBe(true);
    expect(maskedSecret.patch).toBeNull();
    expect(maskedSecret.newContent).toBeNull();

    // Branch vs. Base comparison
    const branchChanges = await gitRepo.getScopedChanges(repo, { kind: "branch", baseRef: "main" });
    expect(branchChanges.map((c) => c.path)).toContain("app.ts");
    expect(branchChanges.find((c) => c.path === "renamed.ts")?.status).toBe("renamed");

    // Recent commit diff (including root commit)
    const rootCommitChanges = await gitRepo.getScopedChanges(repo, { kind: "commit", commitSha: initialSha });
    expect(rootCommitChanges.map((c) => c.path)).toContain("app.ts");

    const featDiff = await gitRepo.getFileDiff({
      projectId: "demo",
      canonicalRoot: repo,
      rawPath: "app.ts",
      scope: { kind: "commit", commitSha: featureSha },
      revealSecret: false,
      force: false,
    });
    expect(featDiff.patch).toContain("-const v = 1;");
    expect(featDiff.patch).toContain("+const v = 2;");
  });
});
