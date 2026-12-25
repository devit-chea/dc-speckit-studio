import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const VALID_ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Host/sandbox runtime vars that must never be overridden inside a sandbox VM. */
const BLOCKED_ENV_KEYS = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "PWD",
  "OLDPWD",
  "TMPDIR",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_ENV_PROXY",
  "PROXY_CA_CERT_B64",
  "CLAUDE_ENV_FILE",
  "CLAUDE_CODE_ENTRYPOINT",
]);

const BLOCKED_PREFIXES = ["SBX_", "SPECKIT_"];
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isSafeSandboxEnvKey(key: string): boolean {
  if (!VALID_ENV_KEY.test(key)) return false;
  if (BLOCKED_ENV_KEYS.has(key)) return false;
  return !BLOCKED_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function isSafeSandboxEnvValue(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\n") && !value.includes("\r") && !value.includes("\0");
}

/**
 * Rewrites a host loopback URL (`localhost`, `127.0.0.1`, `::1`) to `host.docker.internal`
 * so a sandbox VM can reach a local proxy, and returns its host port for `sbx policy allow network`.
 */
export function rewriteLoopbackUrl(rawUrl: string): { url: string; loopbackPort: number | null } {
  try {
    const parsed = new URL(rawUrl);
    if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
      return { url: rawUrl, loopbackPort: null };
    }
    const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
    parsed.hostname = "host.docker.internal";
    const rewritten = rawUrl.endsWith("/") ? parsed.toString() : parsed.toString().replace(/\/+$/, "");
    return { url: rewritten, loopbackPort: Number.isInteger(port) && port > 0 ? port : null };
  } catch {
    return { url: rawUrl, loopbackPort: null };
  }
}

/** Temporary `0600` env file for `sbx exec --env-file` so secrets never appear in argv/`ps`. */
export class SandboxEnvFile {
  private isCleaned = false;

  private constructor(readonly filePath: string) {}

  static write(envVars: Record<string, string>): SandboxEnvFile | null {
    const entries = Object.entries(envVars);
    if (entries.length === 0) return null;
    const filePath = path.join(os.tmpdir(), `speckit-sbx-env-${crypto.randomBytes(12).toString("hex")}.env`);
    const content = entries.map(([key, value]) => `${key}=${value}`).join("\n") + "\n";
    fs.writeFileSync(filePath, content, { mode: 0o600, flag: "wx" });
    return new SandboxEnvFile(filePath);
  }

  cleanup(): void {
    if (this.isCleaned) return;
    this.isCleaned = true;
    try {
      fs.rmSync(this.filePath, { force: true });
    } catch {
      /* best effort cleanup */
    }
  }
}
