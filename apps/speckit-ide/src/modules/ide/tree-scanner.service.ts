import fs from "node:fs/promises";
import path from "node:path";
import { Inject, Injectable } from "@nestjs/common";
import { FilePolicyService } from "./file-policy.service.js";
import {
  GitRepoService,
  type ChangeSummaryStats,
  type ComparisonScopeInput,
  type FileTreeChangeEntry,
} from "./git-repo.service.js";
import { PathGuardService } from "./path-guard.service.js";

export const MAX_TREE_PATHS = 100_000;

const DEFAULT_NON_GIT_IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".pnpm-store",
  ".next",
  ".nuxt",
  "dist",
  "build",
  "target",
  ".venv",
  "__pycache__",
  ".cache",
]);

export interface FileTreeSnapshot {
  projectId: string;
  mode: "explorer" | "changes";
  includeIgnored: boolean;
  paths: string[];
  totalFileCount: number;
  isTruncated: boolean;
  changes: FileTreeChangeEntry[];
  secretPaths: string[];
  summary: ChangeSummaryStats;
}

function summarize(changes: FileTreeChangeEntry[]): ChangeSummaryStats {
  let additions = 0;
  let deletions = 0;
  for (const c of changes) {
    additions += c.additions ?? 0;
    deletions += c.deletions ?? 0;
  }
  return { changedFileCount: changes.length, additions, deletions };
}

/**
 * Produces flat POSIX path arrays + Git change overlays tailored for `@pierre/trees` (FR-003, FR-004, FR-021).
 */
@Injectable()
export class TreeScannerService {
  constructor(
    @Inject(GitRepoService) private readonly gitRepo: GitRepoService,
    @Inject(PathGuardService) private readonly pathGuard: PathGuardService,
    @Inject(FilePolicyService) private readonly filePolicy: FilePolicyService,
  ) {}

  async scanTree(opts: {
    projectId: string;
    canonicalRoot: string;
    mode: "explorer" | "changes";
    includeIgnored: boolean;
    scope: ComparisonScopeInput;
  }): Promise<FileTreeSnapshot> {
    const changes = await this.gitRepo.getScopedChanges(opts.canonicalRoot, opts.scope);
    const summary = summarize(changes);

    if (opts.mode === "changes") {
      const paths = changes.map((c) => c.path);
      const secretPaths = paths.filter((p) => this.filePolicy.isSecretPath(p));
      return {
        projectId: opts.projectId,
        mode: "changes",
        includeIgnored: false,
        paths,
        totalFileCount: paths.length,
        isTruncated: false,
        changes,
        secretPaths,
        summary,
      };
    }

    // Explorer mode always reflects the live working directory on disk
    const isGit = await this.gitRepo.isGitRepository(opts.canonicalRoot);
    let allPaths: string[];
    let isTruncated = false;
    let totalFileCount = 0;

    if (isGit && !opts.includeIgnored) {
      const lsRes = await this.gitRepo.runGit(opts.canonicalRoot, [
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
        "-z",
      ]);
      if (lsRes.code === 0) {
        const raw = lsRes.stdout
          .split("\0")
          .filter((p) => p.length > 0 && !p.split("/").includes(".git"));
        // Deduplicate & drop deleted tracked files that no longer exist on disk? Keep sorted unique set
        const unique = [...new Set(raw)].sort();
        totalFileCount = unique.length;
        if (unique.length > MAX_TREE_PATHS) {
          allPaths = unique.slice(0, MAX_TREE_PATHS);
          isTruncated = true;
        } else {
          allPaths = unique;
        }
      } else {
        const walked = await this.walkFilesystem(opts.canonicalRoot, opts.includeIgnored);
        allPaths = walked.paths;
        totalFileCount = walked.totalFileCount;
        isTruncated = walked.isTruncated;
      }
    } else {
      const walked = await this.walkFilesystem(opts.canonicalRoot, opts.includeIgnored);
      allPaths = walked.paths;
      totalFileCount = walked.totalFileCount;
      isTruncated = walked.isTruncated;
    }

    const secretPaths = allPaths.filter((p) => this.filePolicy.isSecretPath(p));
    return {
      projectId: opts.projectId,
      mode: "explorer",
      includeIgnored: opts.includeIgnored,
      paths: allPaths,
      totalFileCount,
      isTruncated,
      changes,
      secretPaths,
      summary,
    };
  }

  private async walkFilesystem(
    canonicalRoot: string,
    includeIgnored: boolean,
  ): Promise<{ paths: string[]; totalFileCount: number; isTruncated: boolean }> {
    const paths: string[] = [];
    let isTruncated = false;

    const stack: Array<{ absDir: string; relPrefix: string }> = [{ absDir: canonicalRoot, relPrefix: "" }];
    while (stack.length > 0) {
      const current = stack.pop()!;
      let dirents;
      try {
        dirents = await fs.readdir(current.absDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const d of dirents) {
        if (d.name === ".git") continue;
        if (!includeIgnored && d.isDirectory() && DEFAULT_NON_GIT_IGNORED_DIRS.has(d.name)) continue;

        const rel = current.relPrefix ? `${current.relPrefix}/${d.name}` : d.name;
        const abs = path.join(current.absDir, d.name);

        if (d.isSymbolicLink()) {
          // Do not follow symlinks escaping the canonical root or looping directories
          if (!(await this.pathGuard.isSafeDescendant(canonicalRoot, abs))) continue;
          try {
            const st = await fs.stat(abs);
            if (st.isFile()) {
              if (paths.length >= MAX_TREE_PATHS) {
                isTruncated = true;
                break;
              }
              paths.push(rel);
            }
          } catch {
            continue;
          }
          continue;
        }

        if (d.isDirectory()) {
          stack.push({ absDir: abs, relPrefix: rel });
        } else if (d.isFile()) {
          if (paths.length >= MAX_TREE_PATHS) {
            isTruncated = true;
            break;
          }
          paths.push(rel);
        }
      }

      if (isTruncated) break;
    }

    paths.sort();
    return { paths, totalFileCount: paths.length, isTruncated };
  }
}
