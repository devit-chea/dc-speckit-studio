import { isGitRepository } from "./clone.js";
import type { SandboxRuntimeProbe } from "./runtime.js";
import type { GlobalPolicyPreset } from "./types.js";

export type SandboxPreflightErrorCode =
  | "sandbox_unavailable"
  | "sandbox_not_signed_in"
  | "sandbox_policy_uninitialized"
  | "clone_requires_git";

export class SandboxPreflightError extends Error {
  constructor(
    readonly code: SandboxPreflightErrorCode,
    message: string,
    readonly hint?: string,
  ) {
    super(message);
    this.name = "SandboxPreflightError";
  }
}

export interface SandboxPreflightOptions {
  cwd?: string;
  clone?: boolean;
  refresh?: boolean;
}

export interface SandboxPreflightResult {
  globalPreset: Exclude<GlobalPolicyPreset, "uninitialized">;
}

/** Generic fail-closed sandbox readiness check. */
export async function preflightSandboxRuntime(
  runtime: SandboxRuntimeProbe,
  opts: SandboxPreflightOptions = {},
): Promise<SandboxPreflightResult> {
  const status = await runtime.get({ refresh: opts.refresh ?? true });
  if (!status.isInstalled) {
    throw new SandboxPreflightError(
      "sandbox_unavailable",
      "Docker Sandboxes (`sbx`) is not installed",
      status.installHint,
    );
  }
  if (!status.isSignedIn) {
    throw new SandboxPreflightError(
      "sandbox_not_signed_in",
      "Docker Sandboxes is not signed in; run `sbx login`",
      "sbx login",
    );
  }
  if (status.globalPreset === "uninitialized") {
    throw new SandboxPreflightError(
      "sandbox_policy_uninitialized",
      "Docker Sandboxes global network policy is not initialized",
      "sbx policy init allow-all",
    );
  }
  if (opts.clone && opts.cwd && !(await isGitRepository(opts.cwd))) {
    throw new SandboxPreflightError("clone_requires_git", "Isolated copy (clone) mode requires a git repository");
  }
  return { globalPreset: status.globalPreset };
}
