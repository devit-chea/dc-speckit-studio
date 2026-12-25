import { buildArgs, type BuildContext } from "./arg-builder.js";
import { invalidRequest } from "./errors.js";
import { SpecifyMcpBridge } from "./mcp-bridge.js";
import { findCommand } from "./registry/index.js";
import { childEnv, runProcess, toEnvelope, type RunResult } from "./runner.js";
import { buildInitHereArgs, buildIntegrationInstallArgs, type SpecifyScriptKind } from "./sdd.js";
import type { CommandSpec, Envelope } from "./types.js";
import { checkSpecifyVersion } from "./version.js";

export interface SpecifyCliOptions {
  bin?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  scrubEnvPrefixes?: readonly string[];
}

export interface ExecCallOptions {
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  onChunk?: (stream: "stdout" | "stderr", text: string) => void;
}

/**
 * High-level typed wrapper around the GitHub Spec Kit `specify` CLI.
 * Zero shell execution, bounded streams, structured errors, and configurable env scrubbing.
 */
export class SpecifyCli {
  public readonly bin: string;
  public readonly timeoutMs: number;
  public readonly maxOutputBytes: number;
  private readonly scrubEnvPrefixes: readonly string[] | undefined;

  constructor(options: SpecifyCliOptions = {}) {
    this.bin = options.bin ?? "specify";
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.maxOutputBytes = options.maxOutputBytes ?? 4 * 1024 * 1024;
    this.scrubEnvPrefixes = options.scrubEnvPrefixes;
  }

  private env(): NodeJS.ProcessEnv {
    return childEnv(
      process.env,
      this.scrubEnvPrefixes ? { scrubPrefixes: this.scrubEnvPrefixes } : undefined,
    );
  }

  checkVersion(minVersion: string, cwd: string = process.cwd()): Promise<string> {
    return checkSpecifyVersion(this.bin, minVersion, cwd);
  }

  async exec(
    specOrId: CommandSpec | string,
    input: Record<string, unknown>,
    ctx: BuildContext,
    opts: ExecCallOptions = {},
  ): Promise<Envelope> {
    const spec = typeof specOrId === "string" ? findCommand(specOrId) : specOrId;
    if (!spec) {
      throw invalidRequest(`Unknown specify command "${String(specOrId)}"`);
    }
    const args = await buildArgs(spec, input, ctx);
    const res = await this.runRaw(args, opts.cwd ?? ctx.baseDir, opts);
    return toEnvelope(spec.cli.join(" "), args, spec.json, res);
  }

  runRaw(args: string[], cwd: string, opts: Omit<ExecCallOptions, "cwd"> = {}): Promise<RunResult> {
    return runProcess({
      bin: this.bin,
      args,
      cwd,
      timeoutMs: opts.timeoutMs ?? this.timeoutMs,
      maxOutputBytes: opts.maxOutputBytes ?? this.maxOutputBytes,
      env: this.env(),
      signal: opts.signal,
      onChunk: opts.onChunk,
    });
  }

  initHere(
    cwd: string,
    opts: { script?: SpecifyScriptKind; integration?: string; timeoutMs?: number } = {},
  ): Promise<RunResult> {
    return this.runRaw(buildInitHereArgs(opts), cwd, { timeoutMs: opts.timeoutMs });
  }

  installIntegration(
    cwd: string,
    integration: string,
    opts: { script?: SpecifyScriptKind; timeoutMs?: number } = {},
  ): Promise<RunResult> {
    return this.runRaw(buildIntegrationInstallArgs(integration, opts), cwd, { timeoutMs: opts.timeoutMs });
  }

  createMcpBridge(cwd: string = process.cwd(), timeoutMs?: number): SpecifyMcpBridge {
    return new SpecifyMcpBridge({
      bin: this.bin,
      cwd,
      timeoutMs: timeoutMs ?? Math.min(this.timeoutMs, 30_000),
      env: this.env(),
    });
  }
}
