import {
  SandboxPreflightError,
  SbxCli,
  SbxCliError,
  type GlobalPolicyPreset,
} from "@speckit-studio/sandbox-sdk";
import crypto from "node:crypto";
import { ApiError } from "../../common/errors.js";
import { runProcess, type RunOptions, type RunResult } from "@speckit-studio/specify-cli";

export const JOB_SANDBOX_PREFIX = "speckit-job-";

export function jobSandboxName(jobId?: string): string {
  const short = (jobId ?? crypto.randomUUID()).replace(/-/g, "").slice(0, 12).toLowerCase();
  return `${JOB_SANDBOX_PREFIX}${short}`;
}

export interface JobSandboxPreflight {
  globalPreset: GlobalPolicyPreset;
}

/** Fail-closed preflight before running a sandboxed job; delegates to `@speckit-studio/sandbox-sdk`. */
export async function preflightJobSandbox(cli: SbxCli): Promise<JobSandboxPreflight> {
  try {
    return await cli.sdk.preflight({ refresh: true });
  } catch (err) {
    if (err instanceof SandboxPreflightError) {
      throw new ApiError(409, "sandbox_unavailable", err.message);
    }
    throw new ApiError(
      409,
      "sandbox_unavailable",
      `Docker Sandboxes preflight failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

export interface SandboxRunOptions extends RunOptions {
  cli: SbxCli;
  sandboxName: string;
  projectDir: string;
  denyNetwork?: string[];
  kit?: string;
  sbxEnv?: NodeJS.ProcessEnv;
}

/** Runs a single verify command inside a throwaway `speckit-job-*` sandbox and removes it in `finally`. */
export async function runInSandbox(opts: SandboxRunOptions): Promise<RunResult> {
  const { cli, sandboxName, projectDir, denyNetwork, kit = "shell", sbxEnv, ...runOpts } = opts;
  const started = Date.now();
  let created = false;
  try {
    await cli.create({
      name: sandboxName,
      kit,
      workspaces: [projectDir],
      denyNetwork: denyNetwork ?? [],
      timeoutMs: Math.min(runOpts.timeoutMs, 60_000),
    });
    created = true;

    const execArgs = ["--no-input", "exec", "-w", runOpts.cwd, sandboxName, runOpts.bin, ...runOpts.args];
    return await runProcess({
      ...runOpts,
      bin: cli.bin,
      args: execArgs,
      env: sbxEnv ?? runOpts.env,
    });
  } catch (err) {
    if (err instanceof SbxCliError) {
      return {
        exitCode: err.exitCode,
        signal: null,
        stdout: "",
        stderr: err.stderrTail,
        timedOut: false,
        aborted: Boolean(runOpts.signal?.aborted),
        truncated: false,
        spawnError: err.message,
        durationMs: Date.now() - started,
      };
    }
    throw err;
  } finally {
    if (created) {
      try {
        await cli.remove(sandboxName);
      } catch {
        /* best effort cleanup */
      }
    }
  }
}

/** Startup sweep removing any orphaned `speckit-job-*` sandboxes via `@speckit-studio/sandbox-sdk`. */
export async function sweepOrphanJobSandboxes(cli: SbxCli): Promise<string[]> {
  try {
    const report = await cli.sdk.reap({ prefix: JOB_SANDBOX_PREFIX, removeRegistered: true });
    return report.removed;
  } catch {
    return [];
  }
}
