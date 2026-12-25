import fs from "node:fs/promises";
import { Inject, Injectable } from "@nestjs/common";
import { badRequest } from "../../common/errors.js";
import { isBinaryAvailable, runExecFile } from "../../common/exec.js";
import { FilePolicyService, MAX_SEARCH_FILE_BYTES } from "./file-policy.service.js";
import { GitRepoService } from "./git-repo.service.js";
import { PathGuardService } from "./path-guard.service.js";
import { TreeScannerService } from "./tree-scanner.service.js";

const SEARCH_TIMEOUT_MS = 5_000;
const MAX_SEARCH_FILES = 200;
const MAX_LINE_PREVIEW_CHARS = 500;

export interface SearchMatchResult {
  line: number;
  column: number;
  matchLength: number;
  lineText: string;
  isLineTruncated: boolean;
}

export interface SearchFileGroup {
  path: string;
  matchCount: number;
  matches: SearchMatchResult[];
}

export interface ProjectSearchResponse {
  query: string;
  isRegex: boolean;
  isCaseSensitive: boolean;
  isWholeWord: boolean;
  includeGlob: string | null;
  excludeGlob: string | null;
  engine: "rg" | "git-grep" | "node-fs";
  totalMatches: number;
  totalFiles: number;
  isTruncated: boolean;
  durationMs: number;
  files: SearchFileGroup[];
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/\\/g, "/")
    .replace(/[.+^${}()|[\]]/g, "\\$&")
    .replace(/\*\*\//g, "(?:.*/)?")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, "[^/]");
  return new RegExp(`^(?:.*/)?${escaped}$`, "i");
}

function compileSearchRegExp(opts: {
  query: string;
  isRegex: boolean;
  isCaseSensitive: boolean;
  isWholeWord: boolean;
}): RegExp {
  const core = opts.isRegex ? opts.query : escapeRegExp(opts.query);
  const pattern = opts.isWholeWord ? `\\b(?:${core})\\b` : core;
  const flags = opts.isCaseSensitive ? "g" : "gi";
  try {
    return new RegExp(pattern, flags);
  } catch (err) {
    throw badRequest("invalid_regex", `Invalid regular expression: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function truncateLine(raw: string): { lineText: string; isLineTruncated: boolean } {
  const clean = raw.replace(/\r$/, "");
  if (clean.length <= MAX_LINE_PREVIEW_CHARS) {
    return { lineText: clean, isLineTruncated: false };
  }
  return { lineText: clean.slice(0, MAX_LINE_PREVIEW_CHARS), isLineTruncated: true };
}

/**
 * Tiered cross-repository full-text search across the live working directory (FR-020, FR-021, SC-007).
 * Unconditionally excludes `.git/`, binaries, files > 1 MB, and secret-pattern files.
 */
@Injectable()
export class ProjectSearchService {
  private rgAvailablePromise: Promise<boolean> | null = null;

  constructor(
    @Inject(GitRepoService) private readonly gitRepo: GitRepoService,
    @Inject(TreeScannerService) private readonly treeScanner: TreeScannerService,
    @Inject(PathGuardService) private readonly pathGuard: PathGuardService,
    @Inject(FilePolicyService) private readonly filePolicy: FilePolicyService,
  ) {}

  private hasRg(): Promise<boolean> {
    if (!this.rgAvailablePromise) {
      this.rgAvailablePromise = isBinaryAvailable("rg");
    }
    return this.rgAvailablePromise;
  }

  async search(opts: {
    projectId: string;
    canonicalRoot: string;
    query: string;
    isRegex: boolean;
    isCaseSensitive: boolean;
    isWholeWord: boolean;
    includeGlob?: string;
    excludeGlob?: string;
    maxMatches: number;
    forceEngine?: "rg" | "git-grep" | "node-fs";
  }): Promise<ProjectSearchResponse> {
    const startedAt = Date.now();
    // Validate regex up-front regardless of backend engine
    const matcher = compileSearchRegExp(opts);
    const includeRe = opts.includeGlob ? globToRegExp(opts.includeGlob) : null;
    const excludeRe = opts.excludeGlob ? globToRegExp(opts.excludeGlob) : null;

    const pathAllowed = (relPosix: string): boolean => {
      if (relPosix.split("/").includes(".git")) return false;
      if (this.filePolicy.isSecretPath(relPosix)) return false;
      if (includeRe && !includeRe.test(relPosix)) return false;
      if (excludeRe && excludeRe.test(relPosix)) return false;
      return true;
    };

    const useRg = opts.forceEngine === "rg" || (!opts.forceEngine && (await this.hasRg()));
    if (useRg) {
      const rgResult = await this.searchWithRg({ ...opts, pathAllowed, startedAt });
      if (rgResult) return rgResult;
    }

    const isGit = await this.gitRepo.isGitRepository(opts.canonicalRoot);
    if (opts.forceEngine !== "node-fs" && isGit) {
      const gitResult = await this.searchWithGitGrep({ ...opts, matcher, pathAllowed, startedAt });
      if (gitResult) return gitResult;
    }

    return this.searchWithNodeFs({ ...opts, matcher, pathAllowed, startedAt });
  }

  private async searchWithRg(opts: {
    canonicalRoot: string;
    query: string;
    isRegex: boolean;
    isCaseSensitive: boolean;
    isWholeWord: boolean;
    includeGlob?: string;
    excludeGlob?: string;
    maxMatches: number;
    pathAllowed: (p: string) => boolean;
    startedAt: number;
  }): Promise<ProjectSearchResponse | null> {
    const args: string[] = [
      "--json",
      "--max-filesize",
      `${MAX_SEARCH_FILE_BYTES}`,
      "--glob",
      "!.git/**",
    ];
    if (!opts.isRegex) args.push("--fixed-strings");
    if (!opts.isCaseSensitive) args.push("--ignore-case");
    if (opts.isWholeWord) args.push("--word-regexp");
    if (opts.includeGlob) args.push("--glob", opts.includeGlob);
    if (opts.excludeGlob) args.push("--glob", `!${opts.excludeGlob}`);
    args.push("--", opts.query, ".");

    let res;
    try {
      res = await runExecFile("rg", args, { cwd: opts.canonicalRoot, timeoutMs: SEARCH_TIMEOUT_MS });
    } catch {
      return null;
    }
    if (res.code > 1 && !res.timedOut) return null;

    const groups = new Map<string, SearchMatchResult[]>();
    let totalMatches = 0;
    let isTruncated = res.timedOut;

    for (const line of res.stdout.split("\n")) {
      if (!line.trim()) continue;
      let event: {
        type?: string;
        data?: {
          path?: { text?: string };
          line_number?: number;
          lines?: { text?: string };
          submatches?: Array<{ start?: number; end?: number }>;
        };
      };
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type !== "match" || !event.data?.path?.text) continue;
      const rel = event.data.path.text.replace(/^\.\//, "").replace(/\\/g, "/");
      if (!opts.pathAllowed(rel)) continue;

      const list = groups.get(rel);
      if (!list && groups.size >= MAX_SEARCH_FILES) {
        isTruncated = true;
        break;
      }
      const target = list ?? [];
      if (!list) groups.set(rel, target);

      const { lineText, isLineTruncated } = truncateLine(event.data.lines?.text ?? "");
      const sub = event.data.submatches?.[0];
      const start = sub?.start ?? 0;
      const end = sub?.end ?? start;
      target.push({
        line: event.data.line_number ?? 1,
        column: start + 1,
        matchLength: Math.max(1, end - start),
        lineText,
        isLineTruncated,
      });
      totalMatches++;
      if (totalMatches >= opts.maxMatches) {
        isTruncated = true;
        break;
      }
    }

    return this.buildResponse("rg", opts, groups, totalMatches, isTruncated);
  }

  private async searchWithGitGrep(opts: {
    projectId: string;
    canonicalRoot: string;
    query: string;
    isRegex: boolean;
    isCaseSensitive: boolean;
    isWholeWord: boolean;
    includeGlob?: string;
    excludeGlob?: string;
    maxMatches: number;
    matcher: RegExp;
    pathAllowed: (p: string) => boolean;
    startedAt: number;
  }): Promise<ProjectSearchResponse | null> {
    const args = ["grep", "-nI", "--column", "-z"];
    if (!opts.isRegex) args.push("-F");
    else args.push("-E");
    if (!opts.isCaseSensitive) args.push("-i");
    if (opts.isWholeWord) args.push("-w");
    args.push("-e", opts.query);

    const res = await this.gitRepo.runGit(opts.canonicalRoot, args, SEARCH_TIMEOUT_MS);
    // git grep exit code 1 means 0 matches; >1 (and not timedOut) means unsupported regex syntax -> fallback to Node
    if (res.code > 1 && !res.timedOut) return null;

    const groups = new Map<string, SearchMatchResult[]>();
    let totalMatches = 0;
    let isTruncated = res.timedOut;

    if (res.stdout) {
      // With -z: <path>\0<line>\0<col>\0<text>\n
      for (const rawRecord of res.stdout.split("\n")) {
        if (!rawRecord) continue;
        const parts = rawRecord.split("\0");
        if (parts.length < 4) continue;
        const rel = parts[0]!.replace(/\\/g, "/");
        if (!opts.pathAllowed(rel)) continue;
        const lineNum = Number(parts[1]) || 1;
        const colNum = Number(parts[2]) || 1;
        const rawText = parts.slice(3).join("\0");

        const list = groups.get(rel);
        if (!list && groups.size >= MAX_SEARCH_FILES) {
          isTruncated = true;
          break;
        }
        const target = list ?? [];
        if (!list) groups.set(rel, target);

        opts.matcher.lastIndex = 0;
        const m = opts.matcher.exec(rawText);
        const matchLength = m && m[0] ? Math.max(1, m[0].length) : Math.max(1, opts.query.length);
        const { lineText, isLineTruncated } = truncateLine(rawText);
        target.push({ line: lineNum, column: colNum, matchLength, lineText, isLineTruncated });
        totalMatches++;
        if (totalMatches >= opts.maxMatches) {
          isTruncated = true;
          break;
        }
      }
    }

    // Also scan untracked non-ignored files so brand-new agent files appear in search
    if (!isTruncated) {
      const untrackedRes = await this.gitRepo.runGit(
        opts.canonicalRoot,
        ["ls-files", "--others", "--exclude-standard", "-z"],
        2_000,
      );
      if (untrackedRes.code === 0 && untrackedRes.stdout) {
        const untrackedPaths = untrackedRes.stdout.split("\0").filter((p) => p && opts.pathAllowed(p));
        const extra = await this.scanFilePathsWithNode({
          canonicalRoot: opts.canonicalRoot,
          paths: untrackedPaths,
          matcher: opts.matcher,
          groups,
          initialMatches: totalMatches,
          maxMatches: opts.maxMatches,
          deadlineMs: opts.startedAt + SEARCH_TIMEOUT_MS,
        });
        totalMatches = extra.totalMatches;
        if (extra.isTruncated) isTruncated = true;
      }
    }

    return this.buildResponse("git-grep", opts, groups, totalMatches, isTruncated);
  }

  private async searchWithNodeFs(opts: {
    projectId: string;
    canonicalRoot: string;
    query: string;
    isRegex: boolean;
    isCaseSensitive: boolean;
    isWholeWord: boolean;
    includeGlob?: string;
    excludeGlob?: string;
    maxMatches: number;
    matcher: RegExp;
    pathAllowed: (p: string) => boolean;
    startedAt: number;
  }): Promise<ProjectSearchResponse> {
    const tree = await this.treeScanner.scanTree({
      projectId: opts.projectId,
      canonicalRoot: opts.canonicalRoot,
      mode: "explorer",
      includeIgnored: false,
      scope: { kind: "working", stage: "all" },
    });
    const candidatePaths = tree.paths.filter(opts.pathAllowed);
    const groups = new Map<string, SearchMatchResult[]>();
    const scanned = await this.scanFilePathsWithNode({
      canonicalRoot: opts.canonicalRoot,
      paths: candidatePaths,
      matcher: opts.matcher,
      groups,
      initialMatches: 0,
      maxMatches: opts.maxMatches,
      deadlineMs: opts.startedAt + SEARCH_TIMEOUT_MS,
    });
    return this.buildResponse("node-fs", opts, groups, scanned.totalMatches, scanned.isTruncated);
  }

  private async scanFilePathsWithNode(opts: {
    canonicalRoot: string;
    paths: string[];
    matcher: RegExp;
    groups: Map<string, SearchMatchResult[]>;
    initialMatches: number;
    maxMatches: number;
    deadlineMs: number;
  }): Promise<{ totalMatches: number; isTruncated: boolean }> {
    let totalMatches = opts.initialMatches;
    let isTruncated = false;

    for (const rel of opts.paths) {
      if (Date.now() > opts.deadlineMs) {
        isTruncated = true;
        break;
      }
      if (totalMatches >= opts.maxMatches || opts.groups.size >= MAX_SEARCH_FILES) {
        isTruncated = true;
        break;
      }

      let buf: Buffer;
      try {
        const contained = await this.pathGuard.resolveExistingFile(opts.canonicalRoot, rel);
        const stat = await fs.stat(contained.absolutePath);
        if (!stat.isFile() || stat.size === 0 || stat.size > MAX_SEARCH_FILE_BYTES) continue;
        buf = await fs.readFile(contained.absolutePath);
      } catch {
        continue;
      }

      if (this.filePolicy.isBinaryBuffer(buf)) continue;
      const lines = buf.toString("utf8").split("\n");
      for (let idx = 0; idx < lines.length; idx++) {
        const rawLine = lines[idx]!;
        opts.matcher.lastIndex = 0;
        const match = opts.matcher.exec(rawLine);
        if (!match) continue;

        let target = opts.groups.get(rel);
        if (!target) {
          if (opts.groups.size >= MAX_SEARCH_FILES) {
            isTruncated = true;
            break;
          }
          target = [];
          opts.groups.set(rel, target);
        }

        const { lineText, isLineTruncated } = truncateLine(rawLine);
        target.push({
          line: idx + 1,
          column: match.index + 1,
          matchLength: Math.max(1, match[0].length),
          lineText,
          isLineTruncated,
        });
        totalMatches++;
        if (totalMatches >= opts.maxMatches) {
          isTruncated = true;
          break;
        }
      }
    }

    return { totalMatches, isTruncated };
  }

  private buildResponse(
    engine: ProjectSearchResponse["engine"],
    opts: {
      query: string;
      isRegex: boolean;
      isCaseSensitive: boolean;
      isWholeWord: boolean;
      includeGlob?: string;
      excludeGlob?: string;
      startedAt: number;
    },
    groups: Map<string, SearchMatchResult[]>,
    totalMatches: number,
    isTruncated: boolean,
  ): ProjectSearchResponse {
    const files: SearchFileGroup[] = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([filePath, matches]) => ({
        path: filePath,
        matchCount: matches.length,
        matches,
      }));
    return {
      query: opts.query,
      isRegex: opts.isRegex,
      isCaseSensitive: opts.isCaseSensitive,
      isWholeWord: opts.isWholeWord,
      includeGlob: opts.includeGlob ?? null,
      excludeGlob: opts.excludeGlob ?? null,
      engine,
      totalMatches,
      totalFiles: files.length,
      isTruncated,
      durationMs: Math.max(0, Date.now() - opts.startedAt),
      files,
    };
  }
}
