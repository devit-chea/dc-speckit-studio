import { SandboxEnvFile, type HarnessFileTransfer, type PreparedHarness } from "@speckit-studio/sandbox-sdk";
import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import type { AgentSandboxSpec, AgentSpec } from "../agents.js";
import type { SandboxMode, SandboxPolicyPreset } from "../protocol.js";
import type { AgentConnector, AgentConnectorLike, AgentLink, SandboxLaunch } from "../session.js";
import { GatewayError } from "../sessions.js";
import { SandboxProcessBridge } from "./process-bridge.js";

const MIN_STEP_TIMEOUT_MS = 100;

/** Tracks the remaining time budget across a multi-step sandbox launch. */
export class LaunchDeadline {
  private readonly startedAt = Date.now();

  constructor(private readonly budgetMs: number) {}

  remainingMs(): number {
    return Math.max(MIN_STEP_TIMEOUT_MS, this.budgetMs - (Date.now() - this.startedAt));
  }
}

export interface BaseSandboxConnectorOptions {
  readonly startTimeoutMs: number;
  /** Unsandboxed fallback connector used ONLY when `options?.sandbox` is omitted (FR-010). */
  readonly fallbackConnector: AgentConnector;
}

/**
 * Abstract template-method connector for launching ACP agents inside isolated sandboxes.
 *
 * Enforces fail-closed semantics (never falls back to unsandboxed once `options.sandbox` is
 * present), shared lifecycle ordering, rollback on failure, and ACP stdio stream bridging.
 * Concrete subclasses supply the runtime-specific operations (e.g. Docker Sandboxes `sbx`).
 */
export abstract class AbstractSandboxConnector implements AgentConnectorLike {
  protected readonly startTimeoutMs: number;
  private readonly fallbackConnector: AgentConnector;

  protected constructor(opts: BaseSandboxConnectorOptions) {
    this.startTimeoutMs = opts.startTimeoutMs;
    this.fallbackConnector = opts.fallbackConnector;
  }

  static assertSandboxable(spec: AgentSpec): AgentSandboxSpec {
    if (!spec.sandbox) {
      throw new GatewayError(409, "agent_not_sandboxable", `${spec.label} does not support running in a sandbox`);
    }
    return spec.sandbox;
  }

  /** Fail-closed preflight before creating or reopening a sandboxed session (FR-010). */
  async preflight(spec: AgentSpec, cwd: string, mode: SandboxMode): Promise<{ globalPreset: SandboxPolicyPreset }> {
    AbstractSandboxConnector.assertSandboxable(spec);
    return this.checkRuntime(cwd, mode);
  }

  /**
   * Connects an ACP agent session. Delegates to `fallbackConnector` ONLY when `options?.sandbox`
   * is omitted; any sandboxed launch runs the fail-closed template pipeline with automatic rollback.
   */
  async connect(spec: AgentSpec, cwd: string, options?: { sandbox?: SandboxLaunch }): Promise<AgentLink> {
    const launch = options?.sandbox;
    if (!launch) {
      return typeof this.fallbackConnector === "function"
        ? this.fallbackConnector(spec, cwd)
        : this.fallbackConnector.connect(spec, cwd);
    }

    const sandboxSpec = AbstractSandboxConnector.assertSandboxable(spec);
    const deadline = new LaunchDeadline(this.startTimeoutMs);
    const createdThisCall = !launch.isReopen;
    let didCreate = false;
    let envFile: SandboxEnvFile | null = null;

    try {
      launch.onStatus?.("creating", `Starting sandbox ${launch.sandboxName}`);

      const prepared = this.prepareHarness(sandboxSpec, launch);

      if (createdThisCall) {
        await this.provisionSandbox(launch, sandboxSpec, cwd, deadline);
        didCreate = true;
      }

      if (prepared.files.length > 0) {
        await this.stageFiles(launch, prepared.files, deadline);
      }

      await this.configureNetwork(launch, prepared.loopbackPorts, deadline);
      this.emitPolicyNotice(launch);

      envFile = SandboxEnvFile.write(prepared.env);
      const child = this.spawnAgentProcess(launch, sandboxSpec, cwd, envFile);
      const bridge = new SandboxProcessBridge(child, {
        onDetach: () => envFile?.cleanup(),
        createStartupError: (message, exitCode, stderrTail) =>
          this.createStartupError(message, exitCode, stderrTail),
      });

      await bridge.awaitStartup();
      launch.onStatus?.("running");
      return bridge.toAgentLink();
    } catch (err) {
      envFile?.cleanup();
      if (didCreate && createdThisCall) {
        await this.safeDestroySandbox(launch.sandboxName);
      }
      launch.onStatus?.("failed", err instanceof Error ? err.message : String(err));
      throw this.translateError(err);
    }
  }

  protected abstract checkRuntime(cwd: string, mode: SandboxMode): Promise<{ globalPreset: SandboxPolicyPreset }>;

  protected abstract prepareHarness(sandboxSpec: AgentSandboxSpec, launch: SandboxLaunch): PreparedHarness;

  protected abstract provisionSandbox(
    launch: SandboxLaunch,
    sandboxSpec: AgentSandboxSpec,
    cwd: string,
    deadline: LaunchDeadline,
  ): Promise<void>;

  protected abstract stageFiles(
    launch: SandboxLaunch,
    files: readonly HarnessFileTransfer[],
    deadline: LaunchDeadline,
  ): Promise<void>;

  protected abstract configureNetwork(
    launch: SandboxLaunch,
    loopbackPorts: readonly number[],
    deadline: LaunchDeadline,
  ): Promise<void>;

  protected abstract spawnAgentProcess(
    launch: SandboxLaunch,
    sandboxSpec: AgentSandboxSpec,
    cwd: string,
    envFile: SandboxEnvFile | null,
  ): ChildProcessByStdio<Writable, Readable, Readable>;

  protected abstract destroySandbox(sandboxName: string): Promise<void>;

  protected abstract createStartupError(message: string, exitCode: number | null, stderrTail: string): Error;

  protected abstract translateError(error: unknown): GatewayError;

  protected emitPolicyNotice(launch: SandboxLaunch): void {
    if (launch.policy.globalPreset === "balanced" || launch.policy.globalPreset === "deny-all") {
      launch.onNotice?.(
        `Sandbox network policy is '${launch.policy.globalPreset}' (stricter than Studio default)`,
        "warning",
      );
    }
  }

  private async safeDestroySandbox(sandboxName: string): Promise<void> {
    try {
      await this.destroySandbox(sandboxName);
    } catch {
      /* best effort cleanup */
    }
  }
}
