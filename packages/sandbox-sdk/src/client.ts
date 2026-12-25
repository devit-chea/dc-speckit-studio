import { CloneApi } from "./clone.js";
import type { SandboxHarness } from "./harnesses/base.js";
import { SandboxHarnessRegistry } from "./harnesses/registry.js";
import { PolicyApi } from "./policy.js";
import { preflightSandboxRuntime, type SandboxPreflightOptions, type SandboxPreflightResult } from "./preflight.js";
import { reapSandboxes, type ReapOptions, type ReapReport } from "./reaper.js";
import { SbxRunner } from "./runner.js";
import { SandboxRuntimeProbe } from "./runtime.js";
import { SandboxesApi } from "./sandboxes.js";
import { SecretsApi } from "./secrets.js";
import { SettingsApi } from "./settings.js";
import type {
  GlobalPolicyPreset,
  SbxCreateOptions,
  SbxExecOptions,
  SbxRunnerOptions,
  SbxSandboxInfo,
} from "./types.js";

export interface SandboxSdkOptions extends SbxRunnerOptions {
  runtimeCacheTtlMs?: number;
  /** Optional extra `SandboxHarness` instances to register alongside the built-in defaults. */
  harnesses?: readonly SandboxHarness[];
}

/** Typed generic TypeScript SDK facade over the Docker Sandboxes (`sbx`) CLI. */
export class SandboxSdk {
  readonly runner: SbxRunner;
  readonly sandboxes: SandboxesApi;
  readonly clone: CloneApi;
  readonly policy: PolicyApi;
  readonly secrets: SecretsApi;
  readonly settings: SettingsApi;
  readonly runtime: SandboxRuntimeProbe;
  readonly harnesses: SandboxHarnessRegistry;

  constructor(opts: SandboxSdkOptions = {}) {
    this.runner = new SbxRunner(opts);
    this.sandboxes = new SandboxesApi(this.runner);
    this.clone = new CloneApi(this.sandboxes);
    this.policy = new PolicyApi(this.runner);
    this.secrets = new SecretsApi(this.runner);
    this.settings = new SettingsApi(this.runner);
    this.runtime = new SandboxRuntimeProbe(this.sandboxes, this.policy, opts.runtimeCacheTtlMs);
    this.harnesses = SandboxHarnessRegistry.createDefault();
    for (const harness of opts.harnesses ?? []) {
      this.harnesses.register(harness);
    }
  }

  get bin(): string {
    return this.runner.bin;
  }

  preflight(opts?: SandboxPreflightOptions): Promise<SandboxPreflightResult> {
    return preflightSandboxRuntime(this.runtime, opts);
  }

  reap(opts: ReapOptions): Promise<ReapReport> {
    return reapSandboxes(this.sandboxes, opts);
  }
}

export type SbxCliOptions = SandboxSdkOptions;

/**
 * Flat convenience wrapper over `SandboxSdk` preserving the ergonomic method surface
 * used by `speckit-acp` and `speckit-rest`.
 */
export class SbxCli {
  readonly sdk: SandboxSdk;

  constructor(opts: SbxCliOptions = {}) {
    this.sdk = new SandboxSdk(opts);
  }

  get bin(): string {
    return this.sdk.bin;
  }

  version(timeoutMs?: number): Promise<string> {
    return this.sdk.sandboxes.version(timeoutMs);
  }

  getGlobalPolicyPreset(timeoutMs?: number): Promise<GlobalPolicyPreset> {
    return this.sdk.policy.getGlobalPreset(timeoutMs);
  }

  create(opts: SbxCreateOptions): Promise<void> {
    return this.sdk.sandboxes.create(opts);
  }

  allowNetwork(sandboxName: string, resource: string, timeoutMs?: number): Promise<void> {
    return this.sdk.policy.allowNetwork(resource, { sandbox: sandboxName, timeoutMs });
  }

  async exec(
    sandboxName: string,
    command: string[],
    opts: SbxExecOptions = {},
  ): Promise<{ stdout: string; stderr: string }> {
    const res = await this.sdk.sandboxes.exec(sandboxName, command, opts);
    return { stdout: res.stdout, stderr: res.stderr };
  }

  list(timeoutMs?: number): Promise<SbxSandboxInfo[]> {
    return this.sdk.sandboxes.list(timeoutMs);
  }

  stop(sandboxName: string, timeoutMs?: number): Promise<void> {
    return this.sdk.sandboxes.stop(sandboxName, timeoutMs);
  }

  remove(sandboxName: string, timeoutMs?: number): Promise<void> {
    return this.sdk.sandboxes.remove(sandboxName, timeoutMs);
  }
}
