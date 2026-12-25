import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CloneApi,
  parseCommitLog,
  parsePorcelainStatus,
  parseWorktreeList,
  SandboxCloneError,
  SandboxSdk,
  sandboxRemoteName,
} from "../src/index.js";
import type { GitRunner } from "../src/clone.js";
import type { SandboxesApi } from "../src/sandboxes.js";

const FAKE_SBX = path.resolve(import.meta.dirname, "fixtures/fake-sbx.mjs");
const tmpDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("git-parsers", () => {
  it("should format standard Docker sandbox remote names", () => {
    expect(sandboxRemoteName("my-sbx")).toBe("sandbox-my-sbx");
  });

  it("should parse porcelain status entries", () => {
    expect(parsePorcelainStatus(" M src/app.ts\n?? new-file.ts\nA  added.ts\n")).toEqual([
      { status: "M", path: "src/app.ts" },
      { status: "??", path: "new-file.ts" },
      { status: "A", path: "added.ts" },
    ]);
  });

  it("should parse structured commit logs", () => {
    const raw = `abcdef1234567890\x1fabcdef1\x1fAdd git workflow\x1fAlice\x1f2026-11-29T10:00:00Z\n`;
    expect(parseCommitLog(raw)).toEqual([
      {
        hash: "abcdef1234567890",
        shortHash: "abcdef1",
        subject: "Add git workflow",
        author: "Alice",
        date: "2026-11-29T10:00:00Z",
      },
    ]);
  });

  it("should parse git worktree porcelain output", () => {
    const raw = [
      "worktree /repo",
      "HEAD 1111111111111111111111111111111111111111",
      "branch refs/heads/main",
      "",
      "worktree /repo-wt",
      "HEAD 2222222222222222222222222222222222222222",
      "detached",
      "",
    ].join("\n");
    expect(parseWorktreeList(raw)).toEqual([
      { path: "/repo", head: "1111111111111111111111111111111111111111", branch: "main" },
      { path: "/repo-wt", head: "2222222222222222222222222222222222222222", isDetached: true },
    ]);
  });
});

describe("CloneApi Git workflow", () => {
  it("should inspect git state, diff, commit changes, fetch sandbox remote, and export branch", async () => {
    let isDirty = true;
    const headCommit = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const committedHash = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    const fakeExec: SandboxesApi["exec"] = vi.fn(async (_name, cmd) => {
      const joined = cmd.join(" ");
      if (joined === "true") return { stdout: "", stderr: "", exitCode: 0 };
      if (joined === "git rev-parse --is-inside-work-tree") return { stdout: "true\n", stderr: "", exitCode: 0 };
      if (joined === "git symbolic-ref --short HEAD") return { stdout: "main\n", stderr: "", exitCode: 0 };
      if (joined === "git rev-parse HEAD") {
        return { stdout: `${isDirty ? headCommit : committedHash}\n`, stderr: "", exitCode: 0 };
      }
      if (joined === "git status --porcelain") {
        return { stdout: isDirty ? " M README.md\n" : "", stderr: "", exitCode: 0 };
      }
      if (joined.startsWith("git log -n 10")) {
        return {
          stdout: `${headCommit}\x1faaaaaaa\x1finitial commit\x1fTest\x1f2026-11-29T10:00:00Z\n`,
          stderr: "",
          exitCode: 0,
        };
      }
      if (joined === "git diff HEAD --stat") return { stdout: " README.md | 1 +\n", stderr: "", exitCode: 0 };
      if (joined === "git diff HEAD") return { stdout: "+world\n", stderr: "", exitCode: 0 };
      if (joined === "git worktree list --porcelain") {
        return { stdout: `worktree /repo\nHEAD ${headCommit}\nbranch refs/heads/main\n`, stderr: "", exitCode: 0 };
      }
      if (joined === "git add -A") return { stdout: "", stderr: "", exitCode: 0 };
      if (cmd.includes("commit")) {
        isDirty = false;
        return { stdout: "[main bbbbbbb] Add world\n", stderr: "", exitCode: 0 };
      }
      throw new Error(`Unexpected sandbox exec: ${joined}`);
    });

    const fakeHostGit: GitRunner = vi.fn(async (_cwd, args) => {
      const joined = args.join(" ");
      if (joined === "rev-parse --is-inside-work-tree") return { stdout: "true\n", stderr: "" };
      if (joined === "remote get-url sandbox-sb1") return { stdout: "git://127.0.0.1:9418/repo\n", stderr: "" };
      if (joined === "fetch --prune sandbox-sb1") return { stdout: "", stderr: "" };
      if (joined.startsWith("for-each-ref")) {
        return { stdout: "sandbox-sb1/main\tbbbbbbb\nsandbox-sb1/feat/x\tccccccc\n", stderr: "" };
      }
      if (joined.startsWith("check-ref-format --branch ")) return { stdout: "", stderr: "" };
      if (joined.startsWith("show-ref --verify --quiet refs/heads/")) throw new Error("not found");
      if (joined === "fetch sandbox-sb1 HEAD:refs/heads/sandbox/feature-1") return { stdout: "", stderr: "" };
      if (joined === "rev-parse refs/heads/sandbox/feature-1") return { stdout: `${committedHash}\n`, stderr: "" };
      throw new Error(`Unexpected host git: ${joined}`);
    });

    const api = new CloneApi({ exec: fakeExec } as SandboxesApi, fakeHostGit);

    const state = await api.inspectGitState("sb1", "/repo");
    expect(state.isGitRepo).toBe(true);
    expect(state.branch).toBe("main");
    expect(state.isCloneMode).toBe(true);
    expect(state.hostRemoteName).toBe("sandbox-sb1");
    expect(state.hostRemoteUrl).toBe("git://127.0.0.1:9418/repo");
    expect(state.dirtyFiles).toEqual([{ status: "M", path: "README.md" }]);
    expect(state.recentCommits[0]?.subject).toBe("initial commit");
    expect(state.worktrees).toHaveLength(1);

    const diffRes = await api.diff("sb1", "/repo");
    expect(diffRes.isTruncated).toBe(false);
    expect(diffRes.diff).toContain("+world");

    const commitRes = await api.commitChanges({ sandboxName: "sb1", repoPath: "/repo", message: "Add world" });
    expect(commitRes.commit).toBe(committedHash);
    expect(commitRes.shortCommit).toBe("bbbbbbb");

    const fetchRes = await api.fetchRemote("sb1", "/repo");
    expect(fetchRes.remote).toBe("sandbox-sb1");
    expect(fetchRes.branches).toEqual([
      { name: "main", commit: "bbbbbbb" },
      { name: "feat/x", commit: "ccccccc" },
    ]);

    const exported = await api.exportBranch({
      sandboxName: "sb1",
      hostRepoPath: "/repo",
      branch: "sandbox/feature-1",
    });
    expect(exported.branch).toBe("sandbox/feature-1");
    expect(exported.remote).toBe("sandbox-sb1");
    expect(exported.commit).toBe(committedHash);

    await expect(
      api.commitChanges({ sandboxName: "sb1", repoPath: "/repo", message: "No-op" }),
    ).rejects.toMatchObject({ code: "nothing_to_commit" });
  });

  it("should allow creating mountless sandboxes with zero workspaces", async () => {
    const dir = makeTempDir("sbx-mountless-");
    const logPath = path.join(dir, "sbx.jsonl");
    const statePath = path.join(dir, "sbx.state.json");
    const sdk = new SandboxSdk({
      bin: FAKE_SBX,
      env: { ...process.env, FAKE_SBX_LOG: logPath, FAKE_SBX_STATE: statePath },
      runtimeCacheTtlMs: 0,
    });

    await sdk.sandboxes.create({ name: "mountless-1", kit: "claude", workspaces: [] });
    const list = await sdk.sandboxes.list();
    expect(list.find((s) => s.name === "mountless-1")?.workspaces).toEqual([]);
  });

  it("should throw remote_missing when fetching from a non-clone host repo", async () => {
    const fakeHostGit: GitRunner = async (_cwd, args) => {
      if (args[0] === "rev-parse") return { stdout: "true\n", stderr: "" };
      throw new Error("No such remote");
    };
    const api = new CloneApi({} as SandboxesApi, fakeHostGit);
    await expect(api.fetchRemote("sb-missing", "/repo")).rejects.toBeInstanceOf(SandboxCloneError);
    await expect(api.fetchRemote("sb-missing", "/repo")).rejects.toMatchObject({ code: "remote_missing" });
  });
});
