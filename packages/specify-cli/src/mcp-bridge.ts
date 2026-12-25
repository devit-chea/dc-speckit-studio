import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { SpecifyCliError, invalidRequest } from "./errors.js";
import { childEnv } from "./runner.js";

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

export interface SpecifyMcpBridgeOptions {
  bin?: string;
  cwd?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

/**
 * Stdio JSON-RPC 2.0 client/bridge for `specify mcp` (which is read-only and stdio-only).
 * Lazily spawns a single `specify mcp` child process and forwards JSON-RPC messages line-by-line.
 */
export class SpecifyMcpBridge {
  private child: ChildProcessWithoutNullStreams | undefined;
  private buffer = "";
  private pending = new Map<string, Pending>();
  private readonly bin: string;
  private readonly cwd: string;
  private readonly timeoutMs: number;
  private readonly env: NodeJS.ProcessEnv | undefined;

  constructor(options: SpecifyMcpBridgeOptions = {}) {
    this.bin = options.bin ?? "specify";
    this.cwd = options.cwd ?? process.cwd();
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.env = options.env;
  }

  private ensureRunning(): ChildProcessWithoutNullStreams {
    if (this.child && !this.child.killed && this.child.exitCode === null) return this.child;
    const child = spawn(this.bin, ["mcp"], {
      cwd: this.cwd,
      env: this.env ?? childEnv(),
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
      windowsHide: true,
    });
    this.child = child;
    this.buffer = "";

    child.stdout.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      let nl: number;
      while ((nl = this.buffer.indexOf("\n")) !== -1) {
        const line = this.buffer.slice(0, nl).trim();
        this.buffer = this.buffer.slice(nl + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line) as { id?: string | number };
          if (msg.id !== undefined) {
            const key = String(msg.id);
            const p = this.pending.get(key);
            if (p) {
              clearTimeout(p.timer);
              this.pending.delete(key);
              p.resolve(msg);
            }
          }
        } catch {
          /* ignore non-JSON framing noise */
        }
      }
    });

    const failAll = (reason: string) => {
      for (const [k, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new SpecifyCliError("mcp_disconnected", reason, 502));
        this.pending.delete(k);
      }
      if (this.child === child) this.child = undefined;
    };

    child.on("error", (err) => failAll(`specify mcp failed to start: ${err.message}`));
    child.on("close", (code) => failAll(`specify mcp exited (code ${code ?? "null"})`));
    return child;
  }

  async send(rpc: Record<string, unknown>): Promise<unknown> {
    if (rpc["jsonrpc"] !== "2.0" || typeof rpc["method"] !== "string") {
      throw invalidRequest(`Body must be a JSON-RPC 2.0 object with "jsonrpc": "2.0" and "method"`);
    }
    const child = this.ensureRunning();
    const payload = JSON.stringify(rpc) + "\n";

    if (rpc["id"] === undefined || rpc["id"] === null) {
      child.stdin.write(payload);
      return { ok: true, notification: true };
    }

    const key = String(rpc["id"]);
    if (this.pending.has(key)) {
      throw invalidRequest(`Duplicate in-flight JSON-RPC id "${key}"`);
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(key);
        reject(new SpecifyCliError("mcp_timeout", "specify mcp did not respond in time", 504));
      }, this.timeoutMs);
      timer.unref();
      this.pending.set(key, { resolve, reject, timer });
      child.stdin.write(payload, (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(key);
          reject(new SpecifyCliError("mcp_write_failed", err.message, 502));
        }
      });
    });
  }

  close(): void {
    for (const [k, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new SpecifyCliError("mcp_disconnected", "specify mcp bridge closed", 502));
      this.pending.delete(k);
    }
    if (this.child && !this.child.killed) {
      this.child.kill("SIGTERM");
    }
    this.child = undefined;
  }
}
