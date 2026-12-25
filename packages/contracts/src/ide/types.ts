export type GitRefKind = "local-branch" | "remote-branch" | "tag";

export interface GitRefSummary {
  name: string;
  kind: GitRefKind;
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

export interface ChangeSummaryStats {
  changedFileCount: number;
  additions: number;
  deletions: number;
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

export type ComparisonScopeKind = "working" | "branch" | "commit";
export type WorkingStageFilter = "all" | "staged" | "unstaged";

export interface ComparisonScope {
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

export type IdeTreeMode = "explorer" | "changes";

export interface FileTreeSnapshot {
  projectId: string;
  mode: IdeTreeMode;
  includeIgnored: boolean;
  paths: string[];
  totalFileCount: number;
  isTruncated: boolean;
  changes: FileTreeChangeEntry[];
  secretPaths: string[];
  summary: ChangeSummaryStats;
}

export type ReadOnlyFileKind = "text" | "image" | "binary" | "empty";

export interface ReadOnlyImageMeta {
  mimeType: string;
  rawUrl: string;
  isSvg: boolean;
}

export interface ReadOnlyFileDocument {
  path: string;
  ref: string | null;
  sizeBytes: number;
  lineCount: number | null;
  languageHint: string | null;
  kind: ReadOnlyFileKind;
  isSecret: boolean;
  isMasked: boolean;
  isTruncated: boolean;
  hasLongLines: boolean;
  content: string | null;
  imageMeta: ReadOnlyImageMeta | null;
}

export interface ImageDiffComparison {
  oldUrl: string | null;
  newUrl: string | null;
  oldSizeBytes: number | null;
  newSizeBytes: number | null;
}

export interface FileDiffDocument {
  path: string;
  oldPath: string | null;
  scope: ComparisonScope;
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
  imageComparison: ImageDiffComparison | null;
}

export type SearchEngineKind = "rg" | "git-grep" | "node-fs";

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
  engine: SearchEngineKind;
  totalMatches: number;
  totalFiles: number;
  isTruncated: boolean;
  durationMs: number;
  files: SearchFileGroup[];
}

export interface IdeHealthResponse {
  ok: true;
  service: "speckit-ide";
  version: string;
  readonly: true;
  capabilities: {
    git: boolean;
    rg: boolean;
  };
}

export interface IdeTreeQuery {
  mode?: IdeTreeMode;
  includeIgnored?: boolean;
  scope?: ComparisonScopeKind;
  stage?: WorkingStageFilter;
  baseRef?: string;
  commitSha?: string;
}

export interface IdeFileQuery {
  path: string;
  ref?: string;
  revealSecret?: boolean;
  force?: boolean;
}

export interface IdeDiffQuery {
  path: string;
  scope?: ComparisonScopeKind;
  stage?: WorkingStageFilter;
  baseRef?: string;
  commitSha?: string;
  revealSecret?: boolean;
  force?: boolean;
}

export interface IdeSearchQuery {
  q: string;
  isRegex?: boolean;
  isCaseSensitive?: boolean;
  isWholeWord?: boolean;
  includeGlob?: string;
  excludeGlob?: string;
  maxMatches?: number;
}
