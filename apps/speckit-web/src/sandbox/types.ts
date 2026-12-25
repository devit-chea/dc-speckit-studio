export type GlobalPolicyPreset = "allow-all" | "balanced" | "deny-all" | "uninitialized" | "unknown";

export interface SandboxRuntimeStatus {
  isInstalled: boolean;
  version: string | null;
  isSignedIn: boolean;
  globalPreset: GlobalPolicyPreset;
  installHint: string;
  checkedAt: string;
}

export interface SandboxHarnessInfo {
  id: string;
  kit: string;
  description: string;
}

export type SandboxInfo = {
  name: string;
  id?: string;
  agent?: string;
  status: string;
  workspaces: string[];
  mounts: string[];
  createdAt?: string;
};

export interface SandboxInspectInfo {
  name: string;
  raw: Record<string, unknown>;
}

export interface CreateSandboxInput {
  name: string;
  kit: string;
  workspaces: string[];
  clone?: boolean;
  denyNetwork?: string[];
  kitMixins?: string[];
  env?: Record<string, string>;
}

export interface SandboxExecInput {
  command: string[];
  workdir?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface SandboxExecResult {
  ok: true;
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface SandboxPruneResult {
  ok: true;
  dryRun: boolean;
  removed: string[];
  rawOutput: string;
}

export interface SandboxPortMapping {
  hostIp?: string;
  hostPort?: number;
  sandboxPort?: number;
  protocol?: string;
  url?: string;
  raw: Record<string, unknown>;
}

export type SandboxPolicyRule = {
  id: string;
  name?: string;
  scope?: string;
  appliesTo?: string;
  resourceType?: string;
  decision?: string;
  resources: string[];
  status?: string;
  raw: Record<string, unknown>;
};

export interface AddNetworkPolicyRuleInput {
  decision: "allow" | "deny";
  resource: string;
  sandbox?: string;
  protocol?: "tcp" | "udp" | "tcp,udp";
}

export type SandboxSecretSummary = {
  service?: string;
  name?: string;
  scope?: string;
  sandbox?: string;
  envName?: string;
  host?: string;
  raw: Record<string, unknown>;
};

export type SandboxSettingRecord = {
  key: string;
  value: unknown;
  type?: string;
  source?: string;
  restartRequired?: boolean;
  description?: string;
  raw: Record<string, unknown>;
};

export type SandboxWorkspaceMode = "direct" | "clone" | "mountless";

export interface GitFileStatus {
  status: string;
  path: string;
}

export interface GitCommitSummary {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
}

export interface GitWorktreeEntry {
  path: string;
  head?: string;
  branch?: string;
  isDetached?: boolean;
  isBare?: boolean;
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

export interface SandboxGitCommitResult {
  commit: string;
  shortCommit: string;
  branch: string | null;
}

export interface SandboxGitFetchResult {
  ok: true;
  remote: string;
  branches: { name: string; commit: string }[];
}

export interface SandboxExportResult {
  branch: string;
  commit: string;
  remote: string;
  sourceRef: string;
  exportedAt: string;
  exportedAtMs: number;
}

export interface SandboxUnexportedCheck {
  hasUnexportedChanges: boolean;
  headCommit?: string;
}
