import fs from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import { badRequest, notFound } from "../../common/errors.js";
import { runExecFile, runExecFileBuffer } from "../../common/exec.js";
import { FilePolicyService, INLINE_DIFF_CONTEXT_BYTES } from "./file-policy.service.js";
import { PathGuardService } from "./path-guard.service.js";

export type ComparisonScopeKind = "working" | "branch" | "commit";
export type WorkingStageFilter = "all" | "staged" | "unstaged";

export interface ComparisonScopeInput {
  kind: ComparisonScopeKind;
  stage?: WorkingStageFilter;
  baseRef?: string;
  commitSha?: string;
}

export type FileChangeStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "untracked"
  | "conflicted";

export interface ChangeSummaryStats {
  changedFileCount: number;
  additions: number;
  deletions: number;
}

export interface FileTreeChangeEntry {
  path: string;
  oldPath: string | null;
  status: FileChangeStatus;
  additions: number | null;
  deletions: number | null;
  isBinary: boolean;
  isStaged: boolean;
  isUnstaged: boolean;
}

export interface GitRefSummary {
  name: string;
  kind: "local-branch" | "remote-branch" | "tag";
  sha: string;
  isCurrent: boolean;
}

export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  subject: string;
  authorName: string;
  authoredAt: string;
}

export interface ProjectCodeSnapshot {
  projectId: string;
  isGitRepo: boolean;
  hasCommits: boolean;
  branch: string | null;
  headSha: string | null;
  headShortSha: string | null;
  isDetachedHead: boolean;
  defaultBaseRef: string | null;
  refs: GitRefSummary[];
  recentCommits: GitCommitSummary[];
  workingSummary: ChangeSummaryStats;
  refreshedAt: string;
}

export interface FileDiffDocument {
  path: string;
  oldPath: string | null;
  scope: ComparisonScopeInput;
  status: FileChangeStatus;
  oldMode: string | null;
  newMode: string | null;
  isModeOnly: boolean;
  isBinary: boolean;
  isImage: boolean;
  isSecret: boolean;
  isMasked: boolean;
  isTruncated: boolean;
  hasConflicts: boolean;
  additions: number;
  deletions: number;
  oldRef: string | null;
  newRef: string | null;
  patch: string | null;
  oldContent: string | null;
  newContent: string | null;
  imageComparison: {
    oldUrl: string | null;
    newUrl: string | null;
    oldSizeBytes: number | null;
    newSizeBytes: number | null;
  } | null;
}

const MAX_DIFF_PATCH_LINES = 10_000;
const GIT_TIMEOUT_MS = 12_000;
const GIT_COMMON_FLAGS = ["-c", "core.quotepath=false"] as const;

function summarizeChanges(changes: FileTreeChangeEntry[]): ChangeSummaryStats {
  let additions = 0;
  let deletions = 0;
  for (const c of changes) {
    additions += c.additions ?? 0;
    deletions += c.deletions ?? 0;
  }
  return { changedFileCount: changes.length, additions, deletions };
}

function mapPorcelainStatus(xy: string): FileChangeStatus {
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "conflicted";
  if (xy.includes("R")) return "renamed";
  if (xy.includes("C")) return "copied";
  if (xy.includes("A")) return "added";
  if (xy.includes("D")) return "deleted";
  return "modified";
}

function mapDiffStatusCode(code: string): FileChangeStatus {
  const lead = code[0] ?? "M";
  if (lead === "A") return "added";
  if (lead === "D") return "deleted";
  if (lead === "R") return "renamed";
  if (lead === "C") return "copied";
  if (lead === "U") return "conflicted";
  return "modified";
}

function synthesizeAddedPatch(relPath: string, content: string): { patch: string; additions: number } {
  if (content.length === 0) {
    return {
      patch: `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n--- /dev/null\n+++ b/${relPath}\n`,
      additions: 0,
    };
  }
  const hasTrailingNewline = content.endsWith("\n");
  const rawLines = hasTrailingNewline ? content.slice(0, -1).split("\n") : content.split("\n");
  const body = rawLines.map((l) => `+${l}`).join("\n");
  const noNl = hasTrailingNewline ? "" : "\n\\ No newline at end of file";
  return {
    patch: `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${rawLines.length} @@\n${body}${noNl}\n`,
    additions: rawLines.length,
  };
}

function parsePatchStats(patch: string): {
  additions: number;
  deletions: number;
  oldMode: string | null;
  newMode: string | null;
  isBinary: boolean;
} {
  let additions = 0;
  let deletions = 0;
  let oldMode: string | null = null;
  let newMode: string | null = null;
  let isBinary = false;
  let inHunk = false;

  for (const line of patch.split("\n")) {
    if (line.startsWith("old mode ")) oldMode = line.slice(9).trim();
    else if (line.startsWith("new mode ")) newMode = line.slice(9).trim();
    else if (line.startsWith("Binary files ") || line === "GIT binary patch") isBinary = true;
    else if (line.startsWith("@@ ")) inHunk = true;
    else if (inHunk) {
      if (line.startsWith("+") && !line.startsWith("+++")) additions++;
      else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
    }
  }
  return { additions, deletions, oldMode, newMode, isBinary };
}

/**
 * Strictly read-only Git repository inspection & diff engine (FR-005, FR-008, FR-009, FR-012, FR-018).
 * Always executes `git` via execFile with fixed argument arrays and `--` separators.
 */
@Injectable()
export class GitRepoService {
  constructor(
    @Inject(PathGuardService) private readonly pathGuard: PathGuardService,
    @Inject(FilePolicyService) private readonly filePolicy: FilePolicyService,
  ) {}

  async runGit(cwd: string, args: readonly string[], timeoutMs = GIT_TIMEOUT_MS) {
    return runExecFile("git", [...GIT_COMMON_FLAGS, ...args], { cwd, timeoutMs });
  }

  async runGitBuffer(cwd: string, args: readonly string[], timeoutMs = GIT_TIMEOUT_MS) {
    return runExecFileBuffer("git", [...GIT_COMMON_FLAGS, ...args], { cwd, timeoutMs });
  }

  async isGitRepository(canonicalRoot: string): Promise<boolean> {
    try {
      const res = await this.runGit(canonicalRoot, ["rev-parse", "--is-inside-work-tree"], 3_000);
      return res.code === 0 && res.stdout.trim() === "true";
    } catch {
      return false;
    }
  }

  async hasCommits(canonicalRoot: string): Promise<boolean> {
    try {
      const res = await this.runGit(canonicalRoot, ["rev-parse", "--verify", "HEAD"], 3_000);
      return res.code === 0 && res.stdout.trim().length > 0;
    } catch {
      return false;
    }
  }

  async getSnapshot(projectId: string, canonicalRoot: string, commitLimit = 30): Promise<ProjectCodeSnapshot> {
    const refreshedAt = new Date().toISOString();
    const isGitRepo = await this.isGitRepository(canonicalRoot);
    if (!isGitRepo) {
      return {
        projectId,
        isGitRepo: false,
        hasCommits: false,
        branch: null,
        headSha: null,
        headShortSha: null,
        isDetachedHead: false,
        defaultBaseRef: null,
        refs: [],
        recentCommits: [],
        workingSummary: { changedFileCount: 0, additions: 0, deletions: 0 },
        refreshedAt,
      };
    }

    const hasHead = await this.hasCommits(canonicalRoot);
    const [branchRes, headRes, refs, recentCommits, workingChanges] = await Promise.all([
      this.runGit(canonicalRoot, ["symbolic-ref", "--short", "-q", "HEAD"], 3_000),
      hasHead ? this.runGit(canonicalRoot, ["rev-parse", "HEAD"], 3_000) : Promise.resolve({ code: 1, stdout: "", stderr: "", timedOut: false }),
      hasHead ? this.listRefs(canonicalRoot) : Promise.resolve([]),
      hasHead ? this.listRecentCommits(canonicalRoot, commitLimit) : Promise.resolve([]),
      this.getScopedChanges(canonicalRoot, { kind: "working", stage: "all" }, hasHead),
    ]);

    const branch = branchRes.code === 0 ? branchRes.stdout.trim() || null : null;
    const headSha = headRes.code === 0 ? headRes.stdout.trim() || null : null;
    const headShortSha = headSha ? headSha.slice(0, 7) : null;
    const isDetachedHead = hasHead && branch === null;
    const defaultBaseRef = this.detectDefaultBaseRef(refs, branch);

    return {
      projectId,
      isGitRepo: true,
      hasCommits: hasHead,
      branch,
      headSha,
      headShortSha,
      isDetachedHead,
      defaultBaseRef,
      refs,
      recentCommits,
      workingSummary: summarizeChanges(workingChanges),
      refreshedAt,
    };
  }

  private detectDefaultBaseRef(refs: GitRefSummary[], currentBranch: string | null): string | null {
    const preferred = ["main", "master", "origin/main", "origin/master", "develop"];
    for (const candidate of preferred) {
      if (candidate !== currentBranch && refs.some((r) => r.name === candidate)) {
        return candidate;
      }
    }
    const otherLocal = refs.find((r) => r.kind === "local-branch" && r.name !== currentBranch);
    return otherLocal?.name ?? refs[0]?.name ?? null;
  }

  private async listRefs(canonicalRoot: string): Promise<GitRefSummary[]> {
    const res = await this.runGit(canonicalRoot, [
      "for-each-ref",
      "--sort=-committerdate",
      "--format=%(refname)%09%(refname:short)%09%(objectname)%09%(HEAD)",
      "refs/heads",
      "refs/remotes",
      "refs/tags",
    ]);
    if (res.code !== 0) return [];
    const out: GitRefSummary[] = [];
    for (const line of res.stdout.split("\n")) {
      if (!line.trim()) continue;
      const [fullName, shortName, sha, headMark] = line.split("\t");
      if (!fullName || !shortName || !sha) continue;
      if (shortName.endsWith("/HEAD")) continue;
      const kind: GitRefSummary["kind"] = fullName.startsWith("refs/heads/")
        ? "local-branch"
        : fullName.startsWith("refs/remotes/")
          ? "remote-branch"
          : "tag";
      out.push({ name: shortName, kind, sha, isCurrent: headMark === "*" });
      if (out.length >= 100) break;
    }
    return out;
  }

  private async listRecentCommits(canonicalRoot: string, limit: number): Promise<GitCommitSummary[]> {
    const res = await this.runGit(canonicalRoot, [
      "log",
      `-${limit}`,
      "--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1e",
    ]);
    if (res.code !== 0) return [];
    const commits: GitCommitSummary[] = [];
    for (const record of res.stdout.split("\x1e")) {
      const trimmed = record.trim();
      if (!trimmed) continue;
      const [sha, shortSha, subject, authorName, authoredAt] = trimmed.split("\x1f");
      if (!sha || !shortSha) continue;
      commits.push({
        sha,
        shortSha,
        subject: subject ?? "",
        authorName: authorName ?? "",
        authoredAt: authoredAt ?? "",
      });
    }
    return commits;
  }

  async readFileAtRef(canonicalRoot: string, ref: string, relativePosix: string): Promise<Buffer> {
    const normalized = this.pathGuard.normalizeRelativePath(relativePosix);
    const res = await this.runGitBuffer(canonicalRoot, ["show", `${ref}:${normalized}`]);
    if (res.code !== 0) {
      throw notFound("file_not_found", `File "${normalized}" not found at ref "${ref}"`);
    }
    return res.stdout;
  }

  async getScopedChanges(
    canonicalRoot: string,
    scope: ComparisonScopeInput,
    hasHeadOverride?: boolean,
  ): Promise<FileTreeChangeEntry[]> {
    const isGit = await this.isGitRepository(canonicalRoot);
    if (!isGit) return [];
    const hasHead = hasHeadOverride ?? (await this.hasCommits(canonicalRoot));

    if (scope.kind === "working") {
      return this.getWorkingChanges(canonicalRoot, scope.stage ?? "all", hasHead);
    }
    if (scope.kind === "branch") {
      if (!hasHead) return [];
      const baseRef = scope.baseRef;
      if (!baseRef) throw badRequest("invalid_query", "baseRef is required when scope=branch");
      return this.getRangeChanges(canonicalRoot, `${baseRef}...HEAD`, `${baseRef}..HEAD`);
    }
    if (scope.kind === "commit") {
      if (!hasHead) return [];
      const sha = scope.commitSha;
      if (!sha) throw badRequest("invalid_query", "commitSha is required when scope=commit");
      return this.getCommitChanges(canonicalRoot, sha);
    }
    return [];
  }

  private async getWorkingChanges(
    canonicalRoot: string,
    stage: WorkingStageFilter,
    hasHead: boolean,
  ): Promise<FileTreeChangeEntry[]> {
    const statusRes = await this.runGit(canonicalRoot, [
      "status",
      "--porcelain=v2",
      "-z",
      "--untracked-files=all",
    ]);
    if (statusRes.code !== 0) return [];

    const byPath = new Map<string, FileTreeChangeEntry>();
    const tokens = statusRes.stdout.split("\0");
    for (let i = 0; i < tokens.length; i++) {
      const entry = tokens[i];
      if (!entry) continue;

      if (entry.startsWith("? ")) {
        const rel = entry.slice(2);
        if (stage === "staged") continue;
        byPath.set(rel, {
          path: rel,
          oldPath: null,
          status: "untracked",
          additions: null,
          deletions: null,
          isBinary: false,
          isStaged: false,
          isUnstaged: true,
        });
        continue;
      }

      if (entry.startsWith("1 ") || entry.startsWith("u ")) {
        const parts = entry.split(" ");
        const xy = parts[1] ?? "..";
        const isStaged = xy[0] !== "." && xy[0] !== "?";
        const isUnstaged = xy[1] !== "." && xy[1] !== "?";
        if (stage === "staged" && !isStaged) continue;
        if (stage === "unstaged" && !isUnstaged) continue;
        // Format: 1 XY sub mH mI mW hH hI <path> (8 fixed tokens before path)
        // Unmerged: u XY sub m1 m2 m3 mW h1 h2 h3 <path> (10 fixed tokens before path)
        const fixedFields = entry.startsWith("u ") ? 10 : 8;
        const rel = parts.slice(fixedFields).join(" ");
        if (!rel) continue;
        byPath.set(rel, {
          path: rel,
          oldPath: null,
          status: entry.startsWith("u ") ? "conflicted" : mapPorcelainStatus(xy),
          additions: null,
          deletions: null,
          isBinary: false,
          isStaged,
          isUnstaged,
        });
        continue;
      }

      if (entry.startsWith("2 ")) {
        const parts = entry.split(" ");
        const xy = parts[1] ?? "..";
        const isStaged = xy[0] !== ".";
        const isUnstaged = xy[1] !== ".";
        const rel = parts.slice(9).join(" ");
        const origPath = tokens[i + 1] ?? null;
        i++; // consume origPath token
        if (stage === "staged" && !isStaged) continue;
        if (stage === "unstaged" && !isUnstaged) continue;
        if (!rel) continue;
        byPath.set(rel, {
          path: rel,
          oldPath: origPath,
          status: mapPorcelainStatus(xy),
          additions: null,
          deletions: null,
          isBinary: false,
          isStaged,
          isUnstaged,
        });
      }
    }

    // Enrich with numstat counts
    const numstatArgs =
      stage === "staged"
        ? ["diff", "--cached", "--numstat", "-z", "-M"]
        : stage === "unstaged"
          ? ["diff", "--numstat", "-z", "-M"]
          : hasHead
            ? ["diff", "HEAD", "--numstat", "-z", "-M"]
            : ["diff", "--cached", "--numstat", "-z", "-M"];

    const numstatRes = await this.runGit(canonicalRoot, numstatArgs);
    if (numstatRes.code === 0) {
      this.applyNumstatZ(byPath, numstatRes.stdout);
    }

    // Count lines for untracked files (cheap stat + read up to 256 KB)
    await Promise.all(
      [...byPath.values()]
        .filter((e) => e.status === "untracked" && e.additions === null)
        .map(async (e) => {
          try {
            const safe = await this.pathGuard.resolveExistingFile(canonicalRoot, e.path);
            const stat = await fs.stat(safe.absolutePath);
            if (stat.size === 0) {
              e.additions = 0;
              e.deletions = 0;
              return;
            }
            if (stat.size > INLINE_DIFF_CONTEXT_BYTES) {
              const handle = await fs.open(safe.absolutePath, "r");
              try {
                const probe = Buffer.alloc(Math.min(stat.size, 8192));
                await handle.read(probe, 0, probe.length, 0);
                e.isBinary = this.filePolicy.isBinaryBuffer(probe);
              } finally {
                await handle.close();
              }
              return;
            }
            const buf = await fs.readFile(safe.absolutePath);
            if (this.filePolicy.isBinaryBuffer(buf)) {
              e.isBinary = true;
            } else {
              e.additions = this.filePolicy.countLines(buf.toString("utf8"));
              e.deletions = 0;
            }
          } catch {
            // ignore inaccessible transient files
          }
        }),
    );

    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  private async getRangeChanges(
    canonicalRoot: string,
    primaryRange: string,
    fallbackRange: string,
  ): Promise<FileTreeChangeEntry[]> {
    let nameStatus = await this.runGit(canonicalRoot, ["diff", "--name-status", "-z", "-M", primaryRange]);
    let usedRange = primaryRange;
    if (nameStatus.code !== 0) {
      nameStatus = await this.runGit(canonicalRoot, ["diff", "--name-status", "-z", "-M", fallbackRange]);
      usedRange = fallbackRange;
      if (nameStatus.code !== 0) {
        throw badRequest("invalid_ref", `Could not compare against ref range "${primaryRange}"`);
      }
    }
    const byPath = this.parseNameStatusZ(nameStatus.stdout);
    const numstat = await this.runGit(canonicalRoot, ["diff", "--numstat", "-z", "-M", usedRange]);
    if (numstat.code === 0) this.applyNumstatZ(byPath, numstat.stdout);
    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  private async getCommitChanges(canonicalRoot: string, sha: string): Promise<FileTreeChangeEntry[]> {
    const nameStatus = await this.runGit(canonicalRoot, [
      "diff-tree",
      "--no-commit-id",
      "--root",
      "-r",
      "-M",
      "--name-status",
      "-z",
      sha,
    ]);
    if (nameStatus.code !== 0) {
      throw notFound("commit_not_found", `Commit "${sha}" not found`);
    }
    const byPath = this.parseNameStatusZ(nameStatus.stdout);
    const numstat = await this.runGit(canonicalRoot, [
      "diff-tree",
      "--no-commit-id",
      "--root",
      "-r",
      "-M",
      "--numstat",
      "-z",
      sha,
    ]);
    if (numstat.code === 0) this.applyNumstatZ(byPath, numstat.stdout);
    return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  private parseNameStatusZ(stdout: string): Map<string, FileTreeChangeEntry> {
    const byPath = new Map<string, FileTreeChangeEntry>();
    const tokens = stdout.split("\0");
    for (let i = 0; i < tokens.length; i++) {
      const code = tokens[i];
      if (!code) continue;
      const status = mapDiffStatusCode(code);
      if (status === "renamed" || status === "copied") {
        const oldPath = tokens[i + 1] ?? null;
        const newPath = tokens[i + 2] ?? "";
        i += 2;
        if (!newPath) continue;
        byPath.set(newPath, {
          path: newPath,
          oldPath,
          status,
          additions: 0,
          deletions: 0,
          isBinary: false,
          isStaged: false,
          isUnstaged: false,
        });
      } else {
        const filePath = tokens[i + 1] ?? "";
        i += 1;
        if (!filePath) continue;
        byPath.set(filePath, {
          path: filePath,
          oldPath: null,
          status,
          additions: 0,
          deletions: 0,
          isBinary: false,
          isStaged: false,
          isUnstaged: false,
        });
      }
    }
    return byPath;
  }

  private applyNumstatZ(byPath: Map<string, FileTreeChangeEntry>, stdout: string): void {
    const tokens = stdout.split("\0");
    for (let i = 0; i < tokens.length; i++) {
      const rec = tokens[i];
      if (!rec) continue;
      const firstTab = rec.indexOf("\t");
      if (firstTab === -1) continue;
      const secondTab = rec.indexOf("\t", firstTab + 1);
      if (secondTab === -1) continue;
      const addStr = rec.slice(0, firstTab);
      const delStr = rec.slice(firstTab + 1, secondTab);
      let filePath = rec.slice(secondTab + 1);
      if (filePath === "") {
        // Rename/copy format under -z: "<add>\t<del>\t\0<oldPath>\0<newPath>"
        const newPath = tokens[i + 2] ?? "";
        i += 2;
        filePath = newPath;
      }
      const existing = byPath.get(filePath);
      if (!existing) continue;
      if (addStr === "-" || delStr === "-") {
        existing.isBinary = true;
        existing.additions = null;
        existing.deletions = null;
      } else {
        existing.additions = Number(addStr) || 0;
        existing.deletions = Number(delStr) || 0;
      }
    }
  }

  async getFileDiff(opts: {
    projectId: string;
    canonicalRoot: string;
    rawPath: string;
    scope: ComparisonScopeInput;
    revealSecret: boolean;
    force: boolean;
  }): Promise<FileDiffDocument> {
    const isGit = await this.isGitRepository(opts.canonicalRoot);
    if (!isGit) {
      throw badRequest("not_a_git_repo", "Diff inspection requires a Git repository");
    }

    const relPath = this.pathGuard.normalizeRelativePath(opts.rawPath);
    const hasHead = await this.hasCommits(opts.canonicalRoot);
    const changes = await this.getScopedChanges(opts.canonicalRoot, opts.scope, hasHead);
    const changeEntry = changes.find((c) => c.path === relPath);
    const oldPath = changeEntry?.oldPath ?? null;

    const isSecret =
      this.filePolicy.isSecretPath(relPath) || (oldPath ? this.filePolicy.isSecretPath(oldPath) : false);

    if (isSecret && !opts.revealSecret) {
      return {
        path: relPath,
        oldPath,
        scope: opts.scope,
        status: changeEntry?.status ?? "modified",
        oldMode: null,
        newMode: null,
        isModeOnly: false,
        isBinary: changeEntry?.isBinary ?? false,
        isImage: Boolean(this.filePolicy.getImageMimeType(relPath)),
        isSecret: true,
        isMasked: true,
        isTruncated: false,
        hasConflicts: false,
        additions: changeEntry?.additions ?? 0,
        deletions: changeEntry?.deletions ?? 0,
        oldRef: null,
        newRef: null,
        patch: null,
        oldContent: null,
        newContent: null,
        imageComparison: null,
      };
    }

    const { oldRef, newRef } = await this.resolveScopeRefs(opts.canonicalRoot, opts.scope, hasHead);
    const status: FileChangeStatus = changeEntry?.status ?? "modified";
    const isImage = Boolean(this.filePolicy.getImageMimeType(relPath));
    const capBytes = this.filePolicy.getInlineCap(opts.force);

    // Untracked file in working scope -> synthesize full-addition diff
    if (opts.scope.kind === "working" && status === "untracked") {
      return this.buildUntrackedDiff({
        projectId: opts.projectId,
        canonicalRoot: opts.canonicalRoot,
        relPath,
        scope: opts.scope,
        isSecret,
        isImage,
        capBytes,
      });
    }

    // Run scoped git diff for this path
    const diffArgs = this.buildSingleFileDiffArgs(opts.scope, relPath, oldPath, hasHead);
    const diffRes = await this.runGit(opts.canonicalRoot, diffArgs);
    if (diffRes.code !== 0 && opts.scope.kind === "branch" && opts.scope.baseRef) {
      // Fallback to two-dot if merge-base unavailable
      const fallbackArgs = ["diff", "-M", `${opts.scope.baseRef}..HEAD`, "--", ...(oldPath ? [oldPath, relPath] : [relPath])];
      const retry = await this.runGit(opts.canonicalRoot, fallbackArgs);
      if (retry.code === 0) {
        return this.finalizePatchDiff({
          projectId: opts.projectId,
          canonicalRoot: opts.canonicalRoot,
          relPath,
          oldPath,
          scope: opts.scope,
          status,
          oldRef: opts.scope.baseRef,
          newRef: "HEAD",
          patchText: retry.stdout,
          isSecret,
          isImage,
          capBytes,
          revealSecret: opts.revealSecret,
        });
      }
    }

    return this.finalizePatchDiff({
      projectId: opts.projectId,
      canonicalRoot: opts.canonicalRoot,
      relPath,
      oldPath,
      scope: opts.scope,
      status,
      oldRef,
      newRef,
      patchText: diffRes.stdout,
      isSecret,
      isImage,
      capBytes,
      revealSecret: opts.revealSecret,
    });
  }

  private async resolveScopeRefs(
    canonicalRoot: string,
    scope: ComparisonScopeInput,
    hasHead: boolean,
  ): Promise<{ oldRef: string | null; newRef: string | null }> {
    if (scope.kind === "working") {
      if (scope.stage === "staged") return { oldRef: hasHead ? "HEAD" : null, newRef: ":0" };
      if (scope.stage === "unstaged") return { oldRef: ":0", newRef: null };
      return { oldRef: hasHead ? "HEAD" : null, newRef: null };
    }
    if (scope.kind === "branch" && scope.baseRef) {
      const mb = await this.runGit(canonicalRoot, ["merge-base", scope.baseRef, "HEAD"], 3_000);
      return { oldRef: mb.code === 0 ? mb.stdout.trim() : scope.baseRef, newRef: "HEAD" };
    }
    if (scope.kind === "commit" && scope.commitSha) {
      const parent = await this.runGit(canonicalRoot, ["rev-parse", "--verify", `${scope.commitSha}^`], 3_000);
      return { oldRef: parent.code === 0 ? parent.stdout.trim() : null, newRef: scope.commitSha };
    }
    return { oldRef: null, newRef: null };
  }

  private buildSingleFileDiffArgs(
    scope: ComparisonScopeInput,
    relPath: string,
    oldPath: string | null,
    hasHead: boolean,
  ): string[] {
    const pathArgs = oldPath ? [oldPath, relPath] : [relPath];
    if (scope.kind === "working") {
      if (scope.stage === "staged") return ["diff", "--cached", "-M", "--", ...pathArgs];
      if (scope.stage === "unstaged") return ["diff", "-M", "--", ...pathArgs];
      return hasHead
        ? ["diff", "HEAD", "-M", "--", ...pathArgs]
        : ["diff", "--cached", "-M", "--", ...pathArgs];
    }
    if (scope.kind === "branch" && scope.baseRef) {
      return ["diff", "-M", `${scope.baseRef}...HEAD`, "--", ...pathArgs];
    }
    if (scope.kind === "commit" && scope.commitSha) {
      return ["show", "--format=", "--root", "-M", scope.commitSha, "--", ...pathArgs];
    }
    return ["diff", "-M", "--", ...pathArgs];
  }

  private async buildUntrackedDiff(opts: {
    projectId: string;
    canonicalRoot: string;
    relPath: string;
    scope: ComparisonScopeInput;
    isSecret: boolean;
    isImage: boolean;
    capBytes: number;
  }): Promise<FileDiffDocument> {
    const contained = await this.pathGuard.resolveExistingFile(opts.canonicalRoot, opts.relPath);
    const stat = await fs.stat(contained.absolutePath);
    const isOversized = stat.size > opts.capBytes;
    if (isOversized) {
      return {
        path: opts.relPath,
        oldPath: null,
        scope: opts.scope,
        status: "untracked",
        oldMode: null,
        newMode: "100644",
        isModeOnly: false,
        isBinary: false,
        isImage: opts.isImage,
        isSecret: opts.isSecret,
        isMasked: false,
        isTruncated: true,
        hasConflicts: false,
        additions: 0,
        deletions: 0,
        oldRef: null,
        newRef: null,
        patch: null,
        oldContent: null,
        newContent: null,
        imageComparison: null,
      };
    }

    const buf = await fs.readFile(contained.absolutePath);
    const isBinary = !opts.isImage ? this.filePolicy.isBinaryBuffer(buf) : !this.filePolicy.isSvgPath(opts.relPath);
    if (opts.isImage && isBinary) {
      return {
        path: opts.relPath,
        oldPath: null,
        scope: opts.scope,
        status: "untracked",
        oldMode: null,
        newMode: "100644",
        isModeOnly: false,
        isBinary: true,
        isImage: true,
        isSecret: opts.isSecret,
        isMasked: false,
        isTruncated: false,
        hasConflicts: false,
        additions: 0,
        deletions: 0,
        oldRef: null,
        newRef: null,
        patch: null,
        oldContent: null,
        newContent: null,
        imageComparison: {
          oldUrl: null,
          newUrl: `/v1/ide/projects/${encodeURIComponent(opts.projectId)}/raw?path=${encodeURIComponent(opts.relPath)}`,
          oldSizeBytes: null,
          newSizeBytes: stat.size,
        },
      };
    }

    if (isBinary) {
      return {
        path: opts.relPath,
        oldPath: null,
        scope: opts.scope,
        status: "untracked",
        oldMode: null,
        newMode: "100644",
        isModeOnly: false,
        isBinary: true,
        isImage: false,
        isSecret: opts.isSecret,
        isMasked: false,
        isTruncated: false,
        hasConflicts: false,
        additions: 0,
        deletions: 0,
        oldRef: null,
        newRef: null,
        patch: null,
        oldContent: null,
        newContent: null,
        imageComparison: null,
      };
    }

    const content = buf.toString("utf8");
    const { patch, additions } = synthesizeAddedPatch(opts.relPath, content);
    return {
      path: opts.relPath,
      oldPath: null,
      scope: opts.scope,
      status: "untracked",
      oldMode: null,
      newMode: "100644",
      isModeOnly: false,
      isBinary: false,
      isImage: opts.isImage,
      isSecret: opts.isSecret,
      isMasked: false,
      isTruncated: false,
      hasConflicts: this.filePolicy.hasMergeConflictMarkers(content),
      additions,
      deletions: 0,
      oldRef: null,
      newRef: null,
      patch,
      oldContent: "",
      newContent: stat.size <= INLINE_DIFF_CONTEXT_BYTES ? content : null,
      imageComparison: null,
    };
  }

  private async finalizePatchDiff(opts: {
    projectId: string;
    canonicalRoot: string;
    relPath: string;
    oldPath: string | null;
    scope: ComparisonScopeInput;
    status: FileChangeStatus;
    oldRef: string | null;
    newRef: string | null;
    patchText: string;
    isSecret: boolean;
    isImage: boolean;
    capBytes: number;
    revealSecret: boolean;
  }): Promise<FileDiffDocument> {
    const stats = parsePatchStats(opts.patchText);
    const patchBytes = Buffer.byteLength(opts.patchText, "utf8");
    const patchLines = this.filePolicy.countLines(opts.patchText);
    const isTruncated = patchBytes > opts.capBytes || patchLines > MAX_DIFF_PATCH_LINES;
    const isModeOnly =
      Boolean(stats.oldMode && stats.newMode && stats.oldMode !== stats.newMode) &&
      stats.additions === 0 &&
      stats.deletions === 0 &&
      !stats.isBinary;

    let imageComparison: FileDiffDocument["imageComparison"] = null;
    if (opts.isImage && stats.isBinary) {
      const base = `/v1/ide/projects/${encodeURIComponent(opts.projectId)}/raw`;
      const secretSuffix = opts.revealSecret ? "&revealSecret=true" : "";
      const oldTargetPath = opts.oldPath ?? opts.relPath;
      const oldBuf = opts.oldRef && opts.status !== "added"
        ? await this.tryReadRefBuffer(opts.canonicalRoot, opts.oldRef, oldTargetPath)
        : null;
      const newBuf = opts.status !== "deleted"
        ? await this.tryReadNewBuffer(opts.canonicalRoot, opts.newRef, opts.relPath)
        : null;
      imageComparison = {
        oldUrl: oldBuf && opts.oldRef ? `${base}?path=${encodeURIComponent(oldTargetPath)}&ref=${encodeURIComponent(opts.oldRef)}${secretSuffix}` : null,
        newUrl: newBuf ? `${base}?path=${encodeURIComponent(opts.relPath)}${opts.newRef ? `&ref=${encodeURIComponent(opts.newRef)}` : ""}${secretSuffix}` : null,
        oldSizeBytes: oldBuf?.length ?? null,
        newSizeBytes: newBuf?.length ?? null,
      };
    }

    // Inline old/new text when small (<= 256 KB) for zero-latency context expansion in @pierre/diffs
    let oldContent: string | null = null;
    let newContent: string | null = null;
    let hasConflicts = opts.status === "conflicted";
    if (!stats.isBinary && !isTruncated) {
      const oldTargetPath = opts.oldPath ?? opts.relPath;
      if (opts.status === "added") {
        oldContent = "";
      } else if (opts.oldRef) {
        const buf = await this.tryReadRefBuffer(opts.canonicalRoot, opts.oldRef, oldTargetPath);
        if (buf && buf.length <= INLINE_DIFF_CONTEXT_BYTES && !this.filePolicy.isBinaryBuffer(buf)) {
          oldContent = buf.toString("utf8");
        }
      }

      if (opts.status === "deleted") {
        newContent = "";
      } else {
        const buf = await this.tryReadNewBuffer(opts.canonicalRoot, opts.newRef, opts.relPath);
        if (buf && buf.length <= INLINE_DIFF_CONTEXT_BYTES && !this.filePolicy.isBinaryBuffer(buf)) {
          newContent = buf.toString("utf8");
          if (this.filePolicy.hasMergeConflictMarkers(newContent)) hasConflicts = true;
        }
      }
    }

    return {
      path: opts.relPath,
      oldPath: opts.oldPath,
      scope: opts.scope,
      status: opts.status,
      oldMode: stats.oldMode,
      newMode: stats.newMode,
      isModeOnly,
      isBinary: stats.isBinary,
      isImage: opts.isImage,
      isSecret: opts.isSecret,
      isMasked: false,
      isTruncated,
      hasConflicts,
      additions: stats.additions,
      deletions: stats.deletions,
      oldRef: opts.oldRef,
      newRef: opts.newRef,
      patch: isTruncated || stats.isBinary ? null : opts.patchText,
      oldContent,
      newContent,
      imageComparison,
    };
  }

  private async tryReadRefBuffer(canonicalRoot: string, ref: string, relPath: string): Promise<Buffer | null> {
    try {
      const spec = ref === ":0" ? `:0:${relPath}` : `${ref}:${relPath}`;
      const res = await this.runGitBuffer(canonicalRoot, ["show", spec], 5_000);
      return res.code === 0 ? res.stdout : null;
    } catch {
      return null;
    }
  }

  private async tryReadNewBuffer(canonicalRoot: string, newRef: string | null, relPath: string): Promise<Buffer | null> {
    if (newRef) return this.tryReadRefBuffer(canonicalRoot, newRef, relPath);
    try {
      const contained = await this.pathGuard.resolveExistingFile(canonicalRoot, relPath);
      const stat = await fs.stat(contained.absolutePath);
      if (stat.size > INLINE_DIFF_CONTEXT_BYTES) return null;
      return fs.readFile(contained.absolutePath);
    } catch {
      return null;
    }
  }
}
