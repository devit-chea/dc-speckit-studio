import { execFile } from "node:child_process";

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface ExecBufferResult {
  code: number;
  stdout: Buffer;
  stderr: string;
  timedOut: boolean;
}

export interface ExecOptions {
  cwd: string;
  timeoutMs?: number;
  maxBuffer?: number;
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BUFFER = 16 * 1024 * 1024;

/**
 * Safe subprocess execution without shell interpolation.
 * Always passes fixed argv arrays and enforces timeout + buffer caps.
 */
export function runExecFile(
  file: string,
  args: readonly string[],
  options: ExecOptions,
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        cwd: options.cwd,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
        encoding: "utf8",
        env: options.env ?? process.env,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          const errno = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string; code?: number | string };
          if (errno.killed || errno.signal === "SIGTERM") {
            resolve({ code: 124, stdout: stdout ?? "", stderr: stderr ?? "", timedOut: true });
            return;
          }
          if (typeof errno.code === "number") {
            resolve({ code: errno.code, stdout: stdout ?? "", stderr: stderr ?? "", timedOut: false });
            return;
          }
          reject(err);
          return;
        }
        resolve({ code: 0, stdout: stdout ?? "", stderr: stderr ?? "", timedOut: false });
      },
    );
  });
}

export function runExecFileBuffer(
  file: string,
  args: readonly string[],
  options: ExecOptions,
): Promise<ExecBufferResult> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        cwd: options.cwd,
        timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        maxBuffer: options.maxBuffer ?? DEFAULT_MAX_BUFFER,
        encoding: "buffer",
        env: options.env ?? process.env,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        const outBuf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? "");
        const errStr = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
        if (err) {
          const errno = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string; code?: number | string };
          if (errno.killed || errno.signal === "SIGTERM") {
            resolve({ code: 124, stdout: outBuf, stderr: errStr, timedOut: true });
            return;
          }
          if (typeof errno.code === "number") {
            resolve({ code: errno.code, stdout: outBuf, stderr: errStr, timedOut: false });
            return;
          }
          reject(err);
          return;
        }
        resolve({ code: 0, stdout: outBuf, stderr: errStr, timedOut: false });
      },
    );
  });
}

export async function isBinaryAvailable(binary: string): Promise<boolean> {
  try {
    const res = await runExecFile(binary, ["--version"], { cwd: process.cwd(), timeoutMs: 2_000 });
    return res.code === 0;
  } catch {
    return false;
  }
}
