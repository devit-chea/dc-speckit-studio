import { ndJsonStream } from "@agentclientprotocol/sdk";
import { redactStderr } from "@speckit-studio/sandbox-sdk";
import type { ChildProcessByStdio } from "node:child_process";
import { Readable, Writable } from "node:stream";
import type { AgentLink } from "../session.js";

const DEFAULT_KILL_GRACE_MS = 3_000;
const DEFAULT_STARTUP_PROBE_MS = 50;
const STDERR_TAIL_CHARS = 4_000;

export interface SandboxProcessBridgeOptions {
  /** Invoked once when the agent emits stdout, errors, exits, or is disposed (e.g. temp env file cleanup). */
  onDetach?: () => void;
  /** Converts an early spawn/exit failure into a runtime-specific error. */
  createStartupError?: (message: string, exitCode: number | null, stderrTail: string) => Error;
  startupProbeMs?: number;
  killGraceMs?: number;
}

/**
 * Bridges an interactive sandboxed child process (`stdin`/`stdout`/`stderr`) into an ACP `AgentLink`,
 * managing startup health probing, redacted stderr tail buffering, detach cleanup, and graceful shutdown.
 */
export class SandboxProcessBridge {
  readonly exited: Promise<string>;
  private stderr = "";
  private hasDetached = false;
  private readonly startupProbeMs: number;
  private readonly killGraceMs: number;
  private readonly onDetachCallback?: () => void;
  private readonly createStartupError: (message: string, exitCode: number | null, stderrTail: string) => Error;

  constructor(
    private readonly child: ChildProcessByStdio<Writable, Readable, Readable>,
    opts: SandboxProcessBridgeOptions = {},
  ) {
    this.startupProbeMs = opts.startupProbeMs ?? DEFAULT_STARTUP_PROBE_MS;
    this.killGraceMs = opts.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
    this.onDetachCallback = opts.onDetach;
    this.createStartupError = opts.createStartupError ?? ((message) => new Error(message));

    const detach = () => this.detach();
    child.stdout.once("data", detach);
    child.once("error", detach);
    child.once("exit", detach);

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-STDERR_TAIL_CHARS);
    });

    this.exited = new Promise<string>((resolve) => {
      child.once("error", (error) => resolve(error.message));
      child.once("exit", (code, signal) => resolve(signal ? `signal ${signal}` : `exit code ${code}`));
    });
  }

  /** Waits briefly for immediate spawn failures or non-zero early exits (such as `sbx exec` exit code 125). */
  awaitStartup(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        this.child.off("error", onError);
        this.child.off("exit", onEarlyExit);
      };
      const onError = (err: Error) => {
        cleanup();
        reject(this.createStartupError(err.message, null, redactStderr(err.message)));
      };
      const onEarlyExit = (code: number | null) => {
        cleanup();
        if (code === 125 || (code !== null && code !== 0)) {
          reject(this.createStartupError(`sbx exec exited early with code ${code}`, code, this.redactedStderrTail()));
        } else {
          resolve();
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve();
      }, this.startupProbeMs);

      this.child.once("error", onError);
      this.child.once("exit", onEarlyExit);
    });
  }

  redactedStderrTail(): string {
    return redactStderr(this.stderr);
  }

  toAgentLink(): AgentLink {
    const stream = ndJsonStream(
      Writable.toWeb(this.child.stdin) as WritableStream<Uint8Array>,
      Readable.toWeb(this.child.stdout) as ReadableStream<Uint8Array>,
    );
    return {
      kind: "stream",
      stream,
      dispose: () => this.dispose(),
      exited: this.exited,
      stderrTail: () => this.redactedStderrTail(),
    };
  }

  dispose(): void {
    this.detach();
    if (this.child.exitCode !== null || this.child.signalCode !== null) return;
    this.child.kill("SIGTERM");
    const forceKill = setTimeout(() => {
      if (this.child.exitCode === null && this.child.signalCode === null) {
        this.child.kill("SIGKILL");
      }
    }, this.killGraceMs);
    forceKill.unref();
  }

  private detach(): void {
    if (this.hasDetached) return;
    this.hasDetached = true;
    this.onDetachCallback?.();
  }
}
