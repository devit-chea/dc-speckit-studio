export type GlobalPolicyPreset = "allow-all" | "balanced" | "deny-all" | "uninitialized" | "unknown";

export type SbxErrorCode =
  | "sandbox_unavailable"
  | "sandbox_not_signed_in"
  | "sandbox_policy_uninitialized"
  | "sandbox_start_failed"
  | "sbx_failed";

export interface SbxRunnerOptions {
  bin?: string;
  env?: NodeJS.ProcessEnv;
  defaultTimeoutMs?: number;
  cloud?: boolean;
}

export interface SbxExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface SbxSandboxInfo {
  name: string;
  id?: string;
  agent?: string;
  status: string;
  workspaces: string[];
  mounts: string[];
  createdAt?: string;
}

export interface SbxInspectInfo {
  name: string;
  raw: Record<string, unknown>;
}

export interface SbxCreateOptions {
  name: string;
  kit: string;
  workspaces: string[];
  clone?: boolean;
  denyNetwork?: string[];
  kitMixins?: string[];
  env?: Record<string, string>;
  timeoutMs?: number;
}

export interface SbxExecOptions {
  workdir?: string;
  env?: Record<string, string>;
  envFile?: string;
  user?: string;
  timeoutMs?: number;
}

export interface SbxSpawnExecOptions extends Omit<SbxExecOptions, "timeoutMs"> {
  interactive?: boolean;
  cwd?: string;
}

export interface SbxCpOptions {
  followLink?: boolean;
  timeoutMs?: number;
}

export interface SbxPruneOptions {
  dryRun?: boolean;
  force?: boolean;
  until?: string;
  timeoutMs?: number;
}

export interface SbxPruneResult {
  dryRun: boolean;
  removed: string[];
  rawOutput: string;
}

export interface SbxPortMapping {
  hostIp?: string;
  hostPort?: number;
  sandboxPort?: number;
  protocol?: string;
  url?: string;
  raw: Record<string, unknown>;
}

export interface SbxPolicyRule {
  id: string;
  name?: string;
  scope?: string;
  appliesTo?: string;
  resourceType?: string;
  decision?: string;
  resources: string[];
  status?: string;
  raw: Record<string, unknown>;
}

export interface SbxPolicyNetworkRuleOptions {
  sandbox?: string;
  protocol?: "tcp" | "udp" | "tcp,udp";
  methods?: string[];
  path?: string;
  query?: string[];
  timeoutMs?: number;
}

export interface SbxPolicyRemoveOptions {
  id?: string;
  resource?: string;
  sandbox?: string;
  force?: boolean;
  timeoutMs?: number;
}

export interface SbxSecretSummary {
  service?: string;
  name?: string;
  scope?: string;
  sandbox?: string;
  envName?: string;
  host?: string;
  raw: Record<string, unknown>;
}

export interface SbxSecretSetOptions {
  sandbox?: string;
  force?: boolean;
  timeoutMs?: number;
}

export interface SbxSecretSetCustomOptions {
  hosts: string[];
  envName: string;
  sandbox?: string;
  placeholder?: string;
  timeoutMs?: number;
}

export interface SbxSettingRecord {
  key: string;
  value: unknown;
  type?: string;
  source?: string;
  restartRequired?: boolean;
  description?: string;
  raw: Record<string, unknown>;
}

export interface SbxRuntimeStatus {
  isInstalled: boolean;
  version: string | null;
  isSignedIn: boolean;
  globalPreset: GlobalPolicyPreset;
  installHint: string;
  checkedAt: string;
}
