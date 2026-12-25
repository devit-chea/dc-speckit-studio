import { execFile } from "node:child_process";
import fs from "node:fs";
import { redactStderr } from "./errors.js";
import {
  parseCommitLog,
  parsePorcelainStatus,
  parseWorktreeList,
  sandboxRemoteName,
  type GitCommitSummary,
  type GitFileStatus,
  type GitWorktreeEntry,
} from "./git-parsers.js";
import type { SandboxesApi } from "./sandboxes.js";

const MAX_DIFF_BYTES = 128 * 1024;
const COMMIT_LOG_FORMAT = "%H%x1f%h%x1f%s%x1f%an%x1f%aI";

export type SandboxCloneErrorCode =
  | "invalid_branch_name"
  | "branch_exists"
  | "remote_missing"
  | "nothing_to_commit"
  | "export_failed";

export class SandboxCloneError extends Error {
  constructor(
    readonly code: SandboxCloneErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "SandboxCloneError";
  }
}

export interface CloneExportResult {
  branch: string;
  commit: string;
  remote: string;
  sourceRef: string;
  exportedAt: string;
  exportedAtMs: number;
}

export interface CloneUnexportedCheck {
  hasUnexportedChanges: boolean;
  headCommit?: string;
}

export interface CloneExportInput {
  sandboxName: string;
  hostRepoPath: string;
  branch: string;
  sourceRef?: string;
  force?: boolean;
  commitAuthorName?: string;
  commitAuthorEmail?: string;
  commitMessage?: string;
}

export interface SandboxGitState {
  isGitRepo: boolean;
  repoPath: string;
  branch: string | null;
  headCommit: string | null;
  shortHead: string | null;
  dirtyFiles: GitFileStatus[];
  recentCommits: GitCommitSummary[];
  diffStat: string;
  worktrees: GitWorktreeEntry[];
  hostRemoteName: string;
  hostRemoteUrl: string | null;
  isCloneMode: boolean;
}

export interface SandboxGitDiffResult {
  diff: string;
  isTruncated: boolean;
}

export interface SandboxGitCommitInput {
  sandboxName: string;
  repoPath: string;
  message: string;
  authorName?: string;
  authorEmail?: string;
}

export interface SandboxGitCommitResult {
  commit: string;
  shortCommit: string;
  branch: string | null;
}

export interface SandboxGitFetchResult {
  remote: string;
  branches: { name: string; commit: string }[];
}

export function isGitRepository(dir: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!fs.existsSync(dir)) {
      resolve(false);
      return;
    }
    execFile("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], { timeout: 5_000, shell: false }, (err, stdout) => {
      resolve(!err && stdout.trim() === "true");
    });
  });
}

export type GitRunner = (
  cwd: string,
  args: string[],
  timeoutMs?: number,
) => Promise<{ stdout: string; stderr: string }>;

function runGit(cwd: string, args: string[], timeoutMs = 15_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", cwd, ...args], { timeout: timeoutMs, shell: false }, (err, stdout, stderr) => {
      if (!err) {
        resolve({ stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
        return;
      }
      reject(new Error(redactStderr(String(stderr || err.message))));
    });
  });
}

export async function isValidBranchName(cwd: string, branch: string, gitRunner: GitRunner = runGit): Promise<boolean> {
  if (!branch || branch.startsWith("-") || branch.includes("\0") || branch.length > 200) return false;
  try {
    await gitRunner(cwd, ["check-ref-format", "--branch", branch]);
    return true;
  } catch {
    return false;
  }
}

async function branchExists(cwd: string, branch: string, gitRunner: GitRunner): Promise<boolean> {
  try {
    await gitRunner(cwd, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]);
    return true;
  } catch {
    return false;
  }
}

async function getHostRemoteUrl(hostRepoPath: string, remote: string, gitRunner: GitRunner): Promise<string | null> {
  try {
    const inside = await gitRunner(hostRepoPath, ["rev-parse", "--is-inside-work-tree"], 5_000);
    if (inside.stdout.trim() !== "true") return null;
    const res = await gitRunner(hostRepoPath, ["remote", "get-url", remote], 5_000);
    return res.stdout.trim() || null;
  } catch {
    return null;
  }
}

/**
 * Git workflow operations for Docker Sandboxes (`--clone`, direct, and mountless):
 * inspect state, view diffs, commit inside sandbox, fetch `sandbox-<name>` remote, and export branches.
 */
export class CloneApi {
  constructor(
    private readonly sandboxes: SandboxesApi,
    private readonly gitRunner: GitRunner = runGit,
  ) {}

  /**
   * Inspects the Git state inside a sandbox repo path, plus whether the host repo has
   * Docker's `sandbox-<name>` remote configured (indicating `--clone` mode).
   */
  async inspectGitState(sandboxName: string, repoPath: string): Promise<SandboxGitState> {
    const remoteName = sandboxRemoteName(sandboxName);
    const hostRemoteUrl = await getHostRemoteUrl(repoPath, remoteName, this.gitRunner);

    const execGit = async (args: string[], timeoutMs = 10_000): Promise<string | null> => {
      try {
        const res = await this.sandboxes.exec(sandboxName, ["git", ...args], { workdir: repoPath, timeoutMs });
        return res.stdout;
      } catch {
        return null;
      }
    };

    const inside = await execGit(["rev-parse", "--is-inside-work-tree"]);
    if (!inside || inside.trim() !== "true") {
      return {
        isGitRepo: false,
        repoPath,
        branch: null,
        headCommit: null,
        shortHead: null,
        dirtyFiles: [],
        recentCommits: [],
        diffStat: "",
        worktrees: [],
        hostRemoteName: remoteName,
        hostRemoteUrl,
        isCloneMode: Boolean(hostRemoteUrl),
      };
    }

    const [branchOut, headOut, statusOut, logOut, diffStatOut, worktreeOut] = await Promise.all([
      execGit(["symbolic-ref", "--short", "HEAD"]),
      execGit(["rev-parse", "HEAD"]),
      execGit(["status", "--porcelain"]),
      execGit(["log", "-n", "10", `--format=${COMMIT_LOG_FORMAT}`]),
      execGit(["diff", "HEAD", "--stat"]),
      execGit(["worktree", "list", "--porcelain"]),
    ]);

    const headCommit = headOut?.trim() || null;
    return {
      isGitRepo: true,
      repoPath,
      branch: branchOut?.trim() || (headCommit ? "HEAD (detached)" : null),
      headCommit,
      shortHead: headCommit ? headCommit.slice(0, 7) : null,
      dirtyFiles: statusOut ? parsePorcelainStatus(statusOut) : [],
      recentCommits: logOut ? parseCommitLog(logOut) : [],
      diffStat: (diffStatOut ?? "").trim(),
      worktrees: worktreeOut ? parseWorktreeList(worktreeOut) : [],
      hostRemoteName: remoteName,
      hostRemoteUrl,
      isCloneMode: Boolean(hostRemoteUrl),
    };
  }

  /** Returns unified diff output from inside the sandbox, safely capped to `MAX_DIFF_BYTES`. */
  async diff(sandboxName: string, repoPath: string, opts: { staged?: boolean } = {}): Promise<SandboxGitDiffResult> {
    const args = opts.staged ? ["git", "diff", "--cached"] : ["git", "diff", "HEAD"];
    const res = await this.sandboxes.exec(sandboxName, args, { workdir: repoPath, timeoutMs: 15_000 });
    if (Buffer.byteLength(res.stdout, "utf8") <= MAX_DIFF_BYTES) {
      return { diff: res.stdout, isTruncated: false };
    }
    return {
      diff: res.stdout.slice(0, MAX_DIFF_BYTES),
      isTruncated: true,
    };
  }

  /** Stages all changes and creates a commit inside the sandbox. */
  async commitChanges(input: SandboxGitCommitInput): Promise<SandboxGitCommitResult> {
    const { sandboxName, repoPath, message } = input;
    const status = await this.sandboxes.exec(sandboxName, ["git", "status", "--porcelain"], {
      workdir: repoPath,
      timeoutMs: 15_000,
    });
    if (status.stdout.trim().length === 0) {
      throw new SandboxCloneError("nothing_to_commit", "Working tree inside sandbox is clean; nothing to commit");
    }

    await this.sandboxes.exec(sandboxName, ["git", "add", "-A"], { workdir: repoPath, timeoutMs: 15_000 });
    const authorName = input.authorName ?? "Spec Kit Studio";
    const authorEmail = input.authorEmail ?? "studio@localhost";
    await this.sandboxes.exec(
      sandboxName,
      ["git", "-c", `user.name=${authorName}`, "-c", `user.email=${authorEmail}`, "commit", "-m", message],
      { workdir: repoPath, timeoutMs: 15_000 },
    );

    const [headRes, branchRes] = await Promise.all([
      this.sandboxes.exec(sandboxName, ["git", "rev-parse", "HEAD"], { workdir: repoPath, timeoutMs: 10_000 }),
      this.sandboxes.exec(sandboxName, ["git", "symbolic-ref", "--short", "HEAD"], { workdir: repoPath, timeoutMs: 10_000 }).catch(() => ({ stdout: "" })),
    ]);
    const commit = headRes.stdout.trim();
    return {
      commit,
      shortCommit: commit.slice(0, 7),
      branch: branchRes.stdout.trim() || null,
    };
  }

  /**
   * Fetches all branches from Docker's `sandbox-<name>` remote on the host without modifying
   * the host's checked-out working tree, returning the fetched remote branches.
   */
  async fetchRemote(sandboxName: string, hostRepoPath: string): Promise<SandboxGitFetchResult> {
    const remote = sandboxRemoteName(sandboxName);
    const remoteUrl = await getHostRemoteUrl(hostRepoPath, remote, this.gitRunner);
    if (!remoteUrl) {
      throw new SandboxCloneError(
        "remote_missing",
        `Host repository does not have remote "${remote}". Only --clone sandboxes expose a host git remote.`,
      );
    }

    await this.gitRunner(hostRepoPath, ["fetch", "--prune", remote], 30_000);
    const refsRes = await this.gitRunner(
      hostRepoPath,
      ["for-each-ref", "--format=%(refname:short)%09%(objectname:short)", `refs/remotes/${remote}`],
      10_000,
    );
    const branches = refsRes.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name = "", commit = ""] = line.split("\t");
        return { name: name.replace(`${remote}/`, ""), commit };
      })
      .filter((b) => b.name && b.name !== "HEAD");

    return { remote, branches };
  }

  /**
   * Checks whether a clone sandbox has uncommitted work or commits past `exportedCommit`.
   * Never throws on unreachable/removed sandboxes: returns `{ hasUnexportedChanges: false }`.
   */
  async checkUnexportedChanges(
    sandboxName: string,
    clonePath: string,
    exportedCommit: string | null,
  ): Promise<CloneUnexportedCheck> {
    try {
      const statusRes = await this.sandboxes.exec(sandboxName, ["git", "status", "--porcelain"], {
        workdir: clonePath,
        timeoutMs: 10_000,
      });
      const headRes = await this.sandboxes.exec(sandboxName, ["git", "rev-parse", "HEAD"], {
        workdir: clonePath,
        timeoutMs: 10_000,
      });
      const headCommit = headRes.stdout.trim();
      const hasDirtyTree = statusRes.stdout.trim().length > 0;
      const hasNewCommits = exportedCommit ? headCommit !== exportedCommit : true;
      if (!exportedCommit && !hasDirtyTree) {
        try {
          const hostHead = (await this.gitRunner(clonePath, ["rev-parse", "HEAD"])).stdout.trim();
          return { hasUnexportedChanges: headCommit !== hostHead, headCommit };
        } catch {
          return { hasUnexportedChanges: true, headCommit };
        }
      }
      return { hasUnexportedChanges: hasDirtyTree || hasNewCommits, headCommit };
    } catch {
      return { hasUnexportedChanges: false };
    }
  }

  /**
   * Commits any dirty tree inside a clone sandbox (when exporting HEAD) and fetches the
   * ref from Docker's `sandbox-<name>` remote into a local host branch without touching
   * the user's checked-out branch.
   */
  async exportBranch(input: CloneExportInput): Promise<CloneExportResult> {
    const { sandboxName, hostRepoPath, branch, force = false } = input;
    const sourceRef = input.sourceRef?.trim() || "HEAD";
    const remote = sandboxRemoteName(sandboxName);

    if (!(await isValidBranchName(hostRepoPath, branch, this.gitRunner))) {
      throw new SandboxCloneError("invalid_branch_name", `"${branch}" is not a valid git branch name`);
    }
    if (!force && (await branchExists(hostRepoPath, branch, this.gitRunner))) {
      throw new SandboxCloneError("branch_exists", `Branch "${branch}" already exists; choose a different branch name`);
    }

    try {
      await this.sandboxes.exec(sandboxName, ["true"], { timeoutMs: 30_000 });
    } catch (err) {
      throw new SandboxCloneError(
        "export_failed",
        `Failed to start sandbox: ${err instanceof Error ? err.message : String(err)}`,
        { step: "start" },
      );
    }

    if (sourceRef === "HEAD") {
      try {
        const status = await this.sandboxes.exec(sandboxName, ["git", "status", "--porcelain"], {
          workdir: hostRepoPath,
          timeoutMs: 15_000,
        });
        if (status.stdout.trim().length > 0) {
          await this.commitChanges({
            sandboxName,
            repoPath: hostRepoPath,
            message: input.commitMessage ?? `Sandbox export: ${sandboxName}`,
            authorName: input.commitAuthorName,
            authorEmail: input.commitAuthorEmail,
          });
        }
      } catch (err) {
        throw new SandboxCloneError(
          "export_failed",
          `Failed to commit changes in sandbox: ${err instanceof Error ? err.message : String(err)}`,
          { step: "commit" },
        );
      }
    }

    try {
      const refspec = `${force ? "+" : ""}${sourceRef}:refs/heads/${branch}`;
      await this.gitRunner(hostRepoPath, ["fetch", remote, refspec], 30_000);
      const rev = await this.gitRunner(hostRepoPath, ["rev-parse", `refs/heads/${branch}`], 10_000);
      const commit = rev.stdout.trim();
      const exportedAtMs = Date.now();
      return { branch, commit, remote, sourceRef, exportedAt: new Date(exportedAtMs).toISOString(), exportedAtMs };
    } catch (err) {
      throw new SandboxCloneError(
        "export_failed",
        `Failed to fetch branch from sandbox: ${err instanceof Error ? err.message : String(err)}`,
        { step: "fetch" },
      );
    }
  }
}
