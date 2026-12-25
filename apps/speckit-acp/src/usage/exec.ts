import { spawn } from "node:child_process";
import { scrubSecrets } from "./scrub.js";

const DEFAULT_MAX_STDOUT_BYTES = 256 * 1024;
const DEFAULT_MAX_STDERR_BYTES = 64 * 1024;
const KILL_GRACE_MS = 1_500;

/** Never leak Studio's internal REST API keys into third-party CLIs. */
const STRIPPED_ENV_KEYS = [
  "SPECKIT_REST_API_KEY",
  "SPECKIT_REST_API_KEYS",
  "SPECKIT_REST_API_KEY_FILE",
  "SPECKIT_REST_TOKEN",
  "SPECKIT_REST_TOKEN_FILE",
  "SPECKIT_REST_TOKENS_FILE",
];

export interface UsageCommandRequest {
  command: string;
  args: string[];
  timeoutMs: number;
  cwd?: string;
  signal?: AbortSignal;
  maxStdoutBytes?: number;
  maxStderrBytes?: number;
}

export interface UsageCommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  notFound: boolean;
  errorMessage?: string;
}

export type UsageCommandRunner = (req: UsageCommandRequest) => Promise<UsageCommandResult>;

function cleanEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of STRIPPED_ENV_KEYS) delete env[key];
  return env;
}

/**
 * Execute an allowlisted usage CLI via discrete `argv` (`shell: false`), bounded output buffers,
 * hard timeout, and guaranteed SIGTERM -> SIGKILL cleanup.
 */
export function runUsageCommand(req: UsageCommandRequest): Promise<UsageCommandResult> {
  const maxStdout = req.maxStdoutBytes ?? DEFAULT_MAX_STDOUT_BYTES;
  const maxStderr = req.maxStderrBytes ?? DEFAULT_MAX_STDERR_BYTES;

  if (req.signal?.aborted) {
    return Promise.resolve({
      exitCode: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      aborted: true,
      notFound: false,
      errorMessage: "Aborted",
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let aborted = false;
    const stdoutChunks: Buffer[] = [];
    let stdoutBytes = 0;
    const stderrChunks: Buffer[] = [];
    let stderrBytes = 0;

    let child;
    try {
      child = spawn(req.command, req.args, {
        cwd: req.cwd,
        env: cleanEnv(),
        shell: false,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      resolve({
        exitCode: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        aborted: false,
        notFound: code === "ENOENT",
        errorMessage: scrubSecrets(error instanceof Error ? error.message : String(error)),
      });
      return;
    }

    let killTimer: NodeJS.Timeout | undefined;
    const terminate = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      try {
        child.kill("SIGTERM");
      } catch {
        return;
      }
      killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          try {
            child.kill("SIGKILL");
          } catch {
            /* already exited */
          }
        }
      }, KILL_GRACE_MS);
      killTimer.unref();
    };

    const timeoutTimer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, req.timeoutMs);
    timeoutTimer.unref();

    const onAbort = () => {
      aborted = true;
      terminate();
    };
    req.signal?.addEventListener("abort", onAbort, { once: true });

    const cleanup = () => {
      clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      req.signal?.removeEventListener("abort", onAbort);
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      if (stdoutBytes >= maxStdout) return;
      const remaining = maxStdout - stdoutBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stdoutChunks.push(slice);
      stdoutBytes += slice.length;
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      if (stderrBytes >= maxStderr) return;
      const remaining = maxStderr - stderrBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      stderrChunks.push(slice);
      stderrBytes += slice.length;
    });

    child.once("error", (error: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        exitCode: null,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: scrubSecrets(Buffer.concat(stderrChunks).toString("utf8")),
        timedOut,
        aborted,
        notFound: error.code === "ENOENT",
        errorMessage: scrubSecrets(error.message),
      });
    });

    child.once("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        exitCode: code,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: scrubSecrets(Buffer.concat(stderrChunks).toString("utf8")),
        timedOut,
        aborted,
        notFound: false,
      });
    });
  });
}
