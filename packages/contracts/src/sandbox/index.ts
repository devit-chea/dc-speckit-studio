export const SANDBOX_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
export const SANDBOX_IDENT_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/;
export const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

export type SandboxMode = "shared" | "clone";
export type SandboxStatus = "creating" | "running" | "stopped" | "removed" | "failed" | "orphaned";
export type SandboxPolicyPreset = "allow-all" | "balanced" | "deny-all" | "unknown";

export interface SandboxPolicySummary {
  globalPreset: SandboxPolicyPreset;
  denyNetwork: string[];
}

export interface SandboxExportSummary {
  branch: string;
  commit: string;
  exportedAt: string;
}

export interface SandboxSummary {
  mode: SandboxMode;
  status: SandboxStatus;
  policy: SandboxPolicySummary;
  export?: SandboxExportSummary;
  hasUnexportedChanges?: boolean;
}

export interface SandboxRuntime {
  isInstalled: boolean;
  version?: string;
  isSignedIn: boolean;
  globalPreset: SandboxPolicyPreset | "uninitialized";
  installHint: string;
}
