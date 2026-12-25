import {
  preflightSandboxRuntime,
  redactStderr,
  SandboxEnvFile,
  SandboxPreflightError,
  SbxCliError,
  type HarnessFileTransfer,
  type PreparedHarness,
  type SandboxRuntimeProbe,
  type SbxCli,
} from "@speckit-studio/sandbox-sdk";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import type { AgentSandboxSpec, AgentSpec } from "../agents.js";
import type { SandboxMode, SandboxPolicyPreset } from "../protocol.js";
import type { AgentLink, SandboxLaunch } from "../session.js";
import { GatewayError } from "../sessions.js";
import { SandboxNotRunningError } from "../title-generator.js";
import { AbstractSandboxConnector, LaunchDeadline, type BaseSandboxConnectorOptions } from "./base-connector.js";
import { SandboxFileStager } from "./file-stager.js";
import { SandboxProcessBridge } from "./process-bridge.js";

/**
 * Docker Sandbox kits pre-populate provider API key env vars with `"proxy-managed"` even when
 * no `sbx secret` is configured (`SBX_CRED_<PROVIDER>_MODE=none`). Harnesses like opencode treat
 * those placeholders as real credentials and fail on the first turn with 401.
 */
const PROXY_MANAGED_CRED_ENV_PAIRS = [
  "OPENAI_API_KEY:SBX_CRED_OPENAI_MODE",
  "ANTHROPIC_API_KEY:SBX_CRED_ANTHROPIC_MODE",
  "GOOGLE_GENERATIVE_AI_API_KEY:SBX_CRED_GOOGLE_MODE",
  "GEMINI_API_KEY:SBX_CRED_GOOGLE_MODE",
  "OPENROUTER_API_KEY:SBX_CRED_OPENROUTER_MODE",
  "GROQ_API_KEY:SBX_CRED_GROQ_MODE",
  "XAI_API_KEY:SBX_CRED_XAI_MODE",
] as const;

const STRIP_UNCONFIGURED_PROXY_CREDS_SCRIPT = [
  `for pair in ${PROXY_MANAGED_CRED_ENV_PAIRS.join(" ")}; do`,
  '  key=${pair%%:*}; mode=${pair#*:}',
  '  eval "val=\\${$key-}; mval=\\${$mode-}"',
  '  if [ "$val" = "proxy-managed" ] && [ "$mval" = "none" ]; then unset "$key"; fi',
  "done",
  'exec "$@"',
].join("\n");

const CLIENT_ERROR_CODES = new Set([
  "sandbox_unavailable",
  "sandbox_not_signed_in",
  "sandbox_policy_uninitialized",
]);

function extractPort(restUrl: string): number {
  const url = new URL(restUrl);
  if (url.port) return Number(url.port);
  return url.protocol === "https:" ? 443 : 80;
}

export interface DockerSandboxConnectorOptions extends BaseSandboxConnectorOptions {
  readonly cli: SbxCli;
  readonly runtimeStatus: SandboxRuntimeProbe;
  readonly restUrl: string;
  readonly mcpSandboxDir: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Override path to the harness's host settings file (or `null` to skip; used in tests). */
  readonly harnessSettingsPath?: string | null;
}

/**
 * Concrete Docker Sandboxes (`sbx`) connector bridging ACP's bidirectional `ndJsonStream`
 * over `sbx exec -i` via `@speckit-studio/sandbox-sdk`.
 */
export class DockerSandboxConnector extends AbstractSandboxConnector {
  static readonly NAME_PREFIX = "speckit-acp-";

  private readonly cli: SbxCli;
  private readonly runtimeStatus: SandboxRuntimeProbe;
  private readonly restPort: number;
  private readonly mcpSandboxDir: string;
  private readonly hostEnv?: NodeJS.ProcessEnv;
  private readonly harnessSettingsPath?: string | null;
  private readonly fileStager: SandboxFileStager;

  constructor(opts: DockerSandboxConnectorOptions) {
    super({ startTimeoutMs: opts.startTimeoutMs, fallbackConnector: opts.fallbackConnector });
    this.cli = opts.cli;
    this.runtimeStatus = opts.runtimeStatus;
    this.restPort = extractPort(opts.restUrl);
    this.mcpSandboxDir = opts.mcpSandboxDir;
    this.hostEnv = opts.env;
    this.harnessSettingsPath = opts.harnessSettingsPath;
    this.fileStager = new SandboxFileStager(opts.cli.sdk.sandboxes);
  }

  /** Deterministic sandbox name per session (`speckit-acp-<12 hex chars>`), disjoint from `speckit-job-*`. */
  static nameForSession(sessionId: string): string {
    const short = sessionId.replace(/-/g, "").slice(0, 12).toLowerCase();
    return `${DockerSandboxConnector.NAME_PREFIX}${short}`;
  }

  /**
   * Wraps the sandbox command so dead `"proxy-managed"` API key placeholders (whose matching
   * `SBX_CRED_*_MODE` is `none`) are unset before `exec`ing the agent process.
   */
  static wrapExecCommand(command: string, args: readonly string[]): string[] {
    return ["sh", "-c", STRIP_UNCONFIGURED_PROXY_CREDS_SCRIPT, "_", command, ...args];
  }

  /** Fail-closed runtime preflight when a caller holds only a `SandboxRuntimeProbe`. */
  static async preflightRuntime(
    runtimeStatus: SandboxRuntimeProbe,
    spec: AgentSpec,
    cwd: string,
    mode: SandboxMode,
  ): Promise<{ globalPreset: SandboxPolicyPreset }> {
    AbstractSandboxConnector.assertSandboxable(spec);
    return DockerSandboxConnector.checkRuntimeStatus(runtimeStatus, cwd, mode);
  }

  /**
   * Execute an ephemeral ACP agent process inside an already-running Docker sandbox
   * (used for background title generation). Fails closed with `SandboxNotRunningError`
   * if the sandbox is stopped or missing — never provisions or falls back to host.
   */
  async execInExistingSandbox(spec: AgentSpec, cwd: string, sandboxName: string): Promise<AgentLink> {
    const sandboxSpec = AbstractSandboxConnector.assertSandboxable(spec);
    const listed = await this.cli.list();
    const existing = listed.find((item) => item.name === sandboxName);
    if (!existing || existing.status !== "running") {
      throw new SandboxNotRunningError(`Sandbox ${sandboxName} is not running`);
    }

    const prepared = this.prepareHarness(sandboxSpec);
    const envFile = SandboxEnvFile.write(prepared.env);
    try {
      const child = this.cli.sdk.sandboxes.spawnExec(
        sandboxName,
        DockerSandboxConnector.wrapExecCommand(sandboxSpec.command, sandboxSpec.args),
        {
          interactive: true,
          workdir: cwd,
          cwd,
          ...(envFile ? { envFile: envFile.filePath } : {}),
        },
      );
      const bridge = new SandboxProcessBridge(child, {
        onDetach: () => envFile?.cleanup(),
        createStartupError: (message, exitCode, stderrTail) =>
          this.createStartupError(message, exitCode, stderrTail),
      });
      await bridge.awaitStartup();
      return bridge.toAgentLink();
    } catch (err) {
      envFile?.cleanup();
      throw this.translateError(err);
    }
  }

  private static async checkRuntimeStatus(
    runtimeStatus: SandboxRuntimeProbe,
    cwd: string,
    mode: SandboxMode,
  ): Promise<{ globalPreset: SandboxPolicyPreset }> {
    try {
      return await preflightSandboxRuntime(runtimeStatus, { cwd, clone: mode === "clone", refresh: true });
    } catch (err) {
      if (err instanceof SandboxPreflightError) {
        throw new GatewayError(409, err.code, err.message, err.hint ? { hint: err.hint } : undefined);
      }
      throw err;
    }
  }

  protected override checkRuntime(cwd: string, mode: SandboxMode): Promise<{ globalPreset: SandboxPolicyPreset }> {
    return DockerSandboxConnector.checkRuntimeStatus(this.runtimeStatus, cwd, mode);
  }

  protected override prepareHarness(sandboxSpec: AgentSandboxSpec): PreparedHarness {
    return this.cli.sdk.harnesses.prepare(sandboxSpec.kit, {
      env: this.hostEnv ?? process.env,
      settingsPath: this.harnessSettingsPath,
    });
  }

  protected override async provisionSandbox(
    launch: SandboxLaunch,
    sandboxSpec: AgentSandboxSpec,
    cwd: string,
    deadline: LaunchDeadline,
  ): Promise<void> {
    const workspaces = this.mcpSandboxDir ? [cwd, `${this.mcpSandboxDir}:ro`] : [cwd];
    await this.cli.create({
      name: launch.sandboxName,
      kit: sandboxSpec.kit,
      workspaces,
      clone: launch.mode === "clone",
      denyNetwork: launch.policy.denyNetwork,
      kitMixins: sandboxSpec.kitMixins,
      timeoutMs: deadline.remainingMs(),
    });
  }

  protected override stageFiles(
    launch: SandboxLaunch,
    files: readonly HarnessFileTransfer[],
    deadline: LaunchDeadline,
  ): Promise<void> {
    return this.fileStager.stage(launch.sandboxName, files, deadline);
  }

  protected override async configureNetwork(
    launch: SandboxLaunch,
    loopbackPorts: readonly number[],
    deadline: LaunchDeadline,
  ): Promise<void> {
    for (const port of new Set<number>([this.restPort, ...loopbackPorts])) {
      await this.cli.allowNetwork(launch.sandboxName, `localhost:${port}`, deadline.remainingMs());
    }
  }

  protected override spawnAgentProcess(
    launch: SandboxLaunch,
    sandboxSpec: AgentSandboxSpec,
    cwd: string,
    envFile: SandboxEnvFile | null,
  ): ChildProcessByStdio<Writable, Readable, Readable> {
    return this.cli.sdk.sandboxes.spawnExec(
      launch.sandboxName,
      DockerSandboxConnector.wrapExecCommand(sandboxSpec.command, sandboxSpec.args),
      {
        interactive: true,
        workdir: cwd,
        cwd,
        ...(envFile ? { envFile: envFile.filePath } : {}),
      },
    );
  }

  protected override destroySandbox(sandboxName: string): Promise<void> {
    return this.cli.remove(sandboxName);
  }

  protected override createStartupError(message: string, exitCode: number | null, stderrTail: string): Error {
    return new SbxCliError("sandbox_start_failed", message, exitCode, stderrTail);
  }

  protected override translateError(err: unknown): GatewayError {
    if (err instanceof GatewayError) return err;
    if (err instanceof SbxCliError) {
      const status = CLIENT_ERROR_CODES.has(err.code) ? 409 : 502;
      const code = err.code === "sbx_failed" ? "sandbox_start_failed" : err.code;
      return new GatewayError(status, code, err.message, {
        stderrTail: err.stderrTail,
        ...(code === "sandbox_policy_uninitialized" ? { hint: "sbx policy init allow-all" } : {}),
      });
    }
    const msg = err instanceof Error ? err.message : String(err);
    return new GatewayError(502, "sandbox_start_failed", msg, { stderrTail: redactStderr(msg) });
  }
}

export { AbstractSandboxConnector, LaunchDeadline, type BaseSandboxConnectorOptions } from "./base-connector.js";
export { SandboxFileStager, type SandboxUserIdentity } from "./file-stager.js";
export { SandboxProcessBridge, type SandboxProcessBridgeOptions } from "./process-bridge.js";
