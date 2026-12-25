import { execFile, spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import { classifyFailure, redactStderr, SbxCliError } from "./errors.js";
import type { SbxExecResult, SbxRunnerOptions } from "./types.js";

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUFFER = 4 * 1024 * 1024;

export interface RunOptions {
  timeoutMs?: number;
  stdin?: string;
  maxBuffer?: number;
}

export interface SpawnOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
}

/** Low-level argv-only process runner for `sbx`. Never invokes a shell. */
export class SbxRunner {
  readonly bin: string;
  readonly env: NodeJS.ProcessEnv;
  readonly defaultTimeoutMs: number;
  readonly cloud: boolean;

  constructor(opts: SbxRunnerOptions = {}) {
    this.bin = opts.bin ?? process.env.SPECKIT_SBX_BIN ?? "sbx";
    this.env = opts.env ?? process.env;
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.cloud = Boolean(opts.cloud);
  }

  private buildArgs(args: string[]): string[] {
    return ["--no-input", ...(this.cloud ? ["--cloud"] : []), ...args];
  }

  run(args: string[], opts: RunOptions = {}): Promise<SbxExecResult> {
    const fullArgs = this.buildArgs(args);
    const timeoutMs = opts.timeoutMs ?? this.defaultTimeoutMs;
    const maxBuffer = opts.maxBuffer ?? DEFAULT_MAX_BUFFER;

    if (opts.stdin !== undefined) {
      return this.runWithStdin(fullArgs, args[0] ?? "", opts.stdin, timeoutMs, maxBuffer);
    }

    return new Promise((resolve, reject) => {
      execFile(
        this.bin,
        fullArgs,
        { env: this.env, timeout: timeoutMs, maxBuffer, shell: false },
        (err, stdout, stderr) => {
          const outStr = String(stdout ?? "");
          const errStr = String(stderr ?? "");
          if (!err) {
            resolve({ stdout: outStr, stderr: errStr, exitCode: 0 });
            return;
          }
          const errno = err as NodeJS.ErrnoException & { status?: number | null; code?: string | number };
          const exitCode =
            typeof errno.code === "number" ? errno.code : typeof errno.status === "number" ? errno.status : null;
          const code = classifyFailure(errno, errStr, exitCode);
          const tail = redactStderr(errStr || err.message);
          reject(new SbxCliError(code, tail || `sbx ${args[0] ?? ""} failed`, exitCode, tail));
        },
      );
    });
  }

  private runWithStdin(
    fullArgs: string[],
    verb: string,
    stdinData: string,
    timeoutMs: number,
    maxBuffer: number,
  ): Promise<SbxExecResult> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, fullArgs, {
        env: this.env,
        stdio: ["pipe", "pipe", "pipe"],
        shell: false,
      });

      let stdout = "";
      let stderr = "";
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        child.kill("SIGKILL");
        const tail = redactStderr(stderr || `sbx ${verb} timed out after ${timeoutMs}ms`);
        reject(new SbxCliError("sbx_failed", tail, null, tail));
      }, timeoutMs);

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };

      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk: string) => {
        if (stdout.length < maxBuffer) stdout += chunk;
      });
      child.stderr.setEncoding("utf8");
      child.stderr.on("data", (chunk: string) => {
        if (stderr.length < maxBuffer) stderr += chunk;
      });

      child.once("error", (err: NodeJS.ErrnoException) => {
        finish(() => {
          const code = classifyFailure(err, stderr, null);
          const tail = redactStderr(stderr || err.message);
          reject(new SbxCliError(code, tail || `sbx ${verb} failed`, null, tail));
        });
      });

      child.once("close", (exitCode) => {
        finish(() => {
          if (exitCode === 0) {
            resolve({ stdout, stderr, exitCode: 0 });
            return;
          }
          const code = classifyFailure(null, stderr, exitCode);
          const tail = redactStderr(stderr || `sbx ${verb} exited with code ${exitCode}`);
          reject(new SbxCliError(code, tail, exitCode, tail));
        });
      });

      child.stdin.end(stdinData, "utf8");
    });
  }

  spawnPiped(
    args: string[],
    opts: SpawnOptions = {},
  ): ChildProcessByStdio<Writable, Readable, Readable> {
    return spawn(this.bin, this.buildArgs(args), {
      cwd: opts.cwd,
      env: opts.env ?? this.env,
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
  }
}
