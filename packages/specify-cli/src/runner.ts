import { execFile, spawn } from "node:child_process";
import { parseTextOutput } from "./parsers.js";
import type { Envelope } from "./types.js";

export interface RunOptions {
  bin: string;
  args: string[];
  cwd: string;
  timeoutMs: number;
  maxOutputBytes: number;
  env?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
  onChunk?: (stream: "stdout" | "stderr", text: string) => void;
}

export interface RunResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  aborted: boolean;
  truncated: boolean;
  spawnError?: string;
  durationMs: number;
}

export interface ChildEnvOptions {
  /** Environment variable prefixes to strip from child processes (defaults to `["SPECKIT_REST_"]`). */
  scrubPrefixes?: readonly string[];
}

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g;
export const stripAnsi = (s: string) => s.replace(ANSI_RE, "");

const DEFAULT_SCRUB_PREFIXES: readonly string[] = ["SPECKIT_REST_"];

/** Environment for the child: no colour/wrapping, no leaking of Studio secrets. */
export function childEnv(
  base: NodeJS.ProcessEnv = process.env,
  opts: ChildEnvOptions = {},
): NodeJS.ProcessEnv {
  const prefixes = opts.scrubPrefixes ?? DEFAULT_SCRUB_PREFIXES;
  const env: NodeJS.ProcessEnv = { ...base };
  for (const k of Object.keys(env)) {
    if (prefixes.some((prefix) => k.startsWith(prefix))) {
      delete env[k];
    }
  }
  env.NO_COLOR = "1";
  env.TERM = "dumb";
  env.COLUMNS = "240";
  env.PYTHONIOENCODING = "utf-8";
  env.PYTHONUNBUFFERED = "1";
  return env;
}

function killTree(pid: number | undefined, sig: NodeJS.Signals): void {
  if (!pid) return;
  try {
    if (process.platform !== "win32") {
      // Negative pid = the whole process group (the child is spawned detached).
      process.kill(-pid, sig);
    } else if (sig === "SIGKILL") {
      execFile("taskkill", ["/PID", String(pid), "/T", "/F"], () => {});
    } else {
      execFile("taskkill", ["/PID", String(pid), "/T"], () => {});
    }
  } catch {
    /* already gone */
  }
}

/** Run the CLI without a shell and with stdin closed so it can never block on a prompt. */
export function runProcess(opts: RunOptions): Promise<RunResult> {
  const started = Date.now();
  return new Promise<RunResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let truncated = false;
    let timedOut = false;
    let aborted = false;
    let settled = false;

    const child = spawn(opts.bin, opts.args, {
      cwd: opts.cwd,
      env: opts.env ?? childEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
      detached: process.platform !== "win32",
      windowsHide: true,
    });

    const finish = (r: Partial<RunResult>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      resolve({
        exitCode: null,
        signal: null,
        stdout,
        stderr,
        timedOut,
        aborted,
        truncated,
        durationMs: Date.now() - started,
        ...r,
      });
    };

    const append = (stream: "stdout" | "stderr") => (buf: Buffer) => {
      const text = buf.toString("utf8");
      opts.onChunk?.(stream, text);
      const cur = stream === "stdout" ? stdout : stderr;
      if (cur.length >= opts.maxOutputBytes) {
        truncated = true;
        return;
      }
      const room = opts.maxOutputBytes - cur.length;
      const piece = text.length > room ? ((truncated = true), text.slice(0, room)) : text;
      if (stream === "stdout") stdout += piece;
      else stderr += piece;
    };
    child.stdout.on("data", append("stdout"));
    child.stderr.on("data", append("stderr"));

    const terminate = () => {
      killTree(child.pid, "SIGTERM");
      setTimeout(() => killTree(child.pid, "SIGKILL"), 2000).unref();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      terminate();
    }, opts.timeoutMs);
    timer.unref();

    const onAbort = () => {
      aborted = true;
      terminate();
    };
    if (opts.signal) {
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener("abort", onAbort, { once: true });
    }

    child.on("error", (err) => finish({ spawnError: err.message, exitCode: null }));
    child.on("close", (code, signal) => finish({ exitCode: code, signal }));
  });
}

/** Turn a raw process result into a canonical structured envelope. */
export function toEnvelope(
  commandName: string,
  argv: string[],
  expectJson: boolean,
  r: RunResult,
): Envelope {
  const base = {
    command: commandName,
    argv,
    exitCode: r.exitCode,
    durationMs: r.durationMs,
    ...(r.truncated ? { truncated: true } : {}),
  };
  const out = stripAnsi(r.stdout).trim();
  const err = stripAnsi(r.stderr).trim();

  if (r.spawnError) {
    return {
      ...base,
      ok: false,
      format: "text",
      error: { code: "spawn_failed", message: r.spawnError },
    };
  }
  if (r.timedOut) {
    return {
      ...base,
      ok: false,
      format: "text",
      stdout: out,
      stderr: err,
      error: { code: "timeout", message: "Command timed out and was terminated" },
    };
  }
  if (r.aborted) {
    return {
      ...base,
      ok: false,
      format: "text",
      stdout: out,
      stderr: err,
      error: { code: "cancelled", message: "Command was cancelled" },
    };
  }

  const tryJson = (s: string): unknown => {
    if (!s) return undefined;
    try {
      return JSON.parse(s);
    } catch {
      /* The CLI may print warnings before the payload; retry from the first JSON-looking line. */
      const m = /^[{[]/m.exec(s);
      if (m && m.index > 0) {
        try {
          return JSON.parse(s.slice(m.index));
        } catch {
          return undefined;
        }
      }
      return undefined;
    }
  };

  if (r.exitCode === 0) {
    if (expectJson) {
      const data = tryJson(out);
      if (data !== undefined) return { ...base, ok: true, format: "json", data };
    }
    const parsed = parseTextOutput(commandName, out);
    return {
      ...base,
      ok: true,
      format: "text",
      stdout: out,
      ...(parsed !== undefined ? { parsed } : {}),
      ...(err ? { stderr: err } : {}),
    };
  }

  // Failure: the CLI reports `{"error": ...}` on stderr (sometimes stdout) in --json mode.
  const parsed = tryJson(err) ?? tryJson(out);
  let message = err || out || `Command exited with code ${r.exitCode}`;
  let details: unknown;
  if (parsed && typeof parsed === "object" && "error" in parsed) {
    const e = (parsed as { error: unknown }).error;
    if (typeof e === "string") message = e;
    else if (e && typeof e === "object") {
      const eo = e as { message?: unknown; code?: unknown };
      if (typeof eo.message === "string") message = eo.message;
      details = e;
    }
  }
  const notProject = /not a spec ?kit project|no \.specify\/? directory/i.test(message);
  return {
    ...base,
    ok: false,
    format: expectJson && parsed !== undefined ? "json" : "text",
    stdout: out,
    stderr: err,
    error: {
      code: notProject ? "not_a_project" : "command_failed",
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
}

/** Map an execution envelope to a conventional HTTP status code. */
export function statusFor(env: Envelope): number {
  if (env.ok) return 200;
  switch (env.error?.code) {
    case "timeout":
      return 504;
    case "not_a_project":
      return 409;
    case "spawn_failed":
      return 502;
    case "cancelled":
      return 499 as number;
    default:
      return 422;
  }
}
