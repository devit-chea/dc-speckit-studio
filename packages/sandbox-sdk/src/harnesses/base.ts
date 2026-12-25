import fs from "node:fs";
import { isSafeSandboxEnvKey, isSafeSandboxEnvValue, rewriteLoopbackUrl } from "../env-file.js";
import type { HarnessFileTransfer, HarnessHostContext, HarnessInfo, PreparedHarness } from "./types.js";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Abstract base class for sandbox harness adapters (Template Method pattern).
 *
 * Subclasses declare identity (`id`, `kit`, `description`), allowed host env filters,
 * loopback URL env keys, and override only the hooks needed for their settings/auth files.
 */
export abstract class SandboxHarness implements HarnessInfo {
  abstract readonly id: string;
  abstract readonly kit: string;
  abstract readonly description: string;

  /** Host environment variable prefixes forwarded into the sandbox. */
  protected readonly envPrefixes: readonly string[] = [];

  /** Exact host environment variable names forwarded into the sandbox. */
  protected readonly envKeys: ReadonlySet<string> = new Set();

  /** Environment variable keys whose loopback URLs are rewritten to `host.docker.internal`. */
  protected readonly loopbackUrlEnvKeys: readonly string[] = [];

  toInfo(): HarnessInfo {
    return { id: this.id, kit: this.kit, description: this.description };
  }

  /**
   * Prepares sanitized env vars, host loopback proxy ports, and host file transfers
   * needed to run this harness inside a Docker Sandbox VM.
   */
  prepare(context: HarnessHostContext): PreparedHarness {
    const env: Record<string, string> = {};
    const loopbackPorts = new Set<number>();
    const settingsPath = this.findSettingsPath(context);
    const settings = settingsPath ? this.readJsonObject(settingsPath) : null;

    this.applySettings(settings, env, loopbackPorts);
    this.applyHostEnv(context.env, env);
    this.rewriteEnvLoopbackUrls(env, loopbackPorts);

    const files = context.settingsPath === null ? [] : this.collectFiles(context, settingsPath, settings);

    return {
      env,
      loopbackPorts: [...loopbackPorts],
      files,
    };
  }

  /** Subclasses override to locate their default host settings file when `context.settingsPath` is omitted. */
  protected defaultSettingsPath(_env: NodeJS.ProcessEnv): string | null {
    return null;
  }

  /** Subclasses override to extract sandbox env vars and loopback ports from parsed host settings. */
  protected applySettings(
    _settings: Record<string, unknown> | null,
    _env: Record<string, string>,
    _loopbackPorts: Set<number>,
  ): void {}

  /** Subclasses override to declare host config/credential files to copy into the sandbox VM. */
  protected collectFiles(
    _context: HarnessHostContext,
    _settingsPath: string | null,
    _settings: Record<string, unknown> | null,
  ): HarnessFileTransfer[] {
    return [];
  }

  protected findSettingsPath(context: HarnessHostContext): string | null {
    if (context.settingsPath === null) return null;
    const candidate =
      typeof context.settingsPath === "string" ? context.settingsPath : this.defaultSettingsPath(context.env);
    return candidate && fs.existsSync(candidate) ? candidate : null;
  }

  protected applyHostEnv(hostEnv: NodeJS.ProcessEnv, target: Record<string, string>): void {
    for (const [key, value] of Object.entries(hostEnv)) {
      if (!this.isAllowedHostEnvKey(key)) continue;
      this.setEnv(target, key, value);
    }
  }

  protected rewriteEnvLoopbackUrls(env: Record<string, string>, loopbackPorts: Set<number>): void {
    for (const key of this.loopbackUrlEnvKeys) {
      const raw = env[key];
      if (!raw) continue;
      env[key] = this.rewriteUrl(raw, loopbackPorts);
    }
  }

  protected rewriteUrl(rawUrl: string, loopbackPorts: Set<number>): string {
    const { url, loopbackPort } = rewriteLoopbackUrl(rawUrl);
    if (loopbackPort !== null) loopbackPorts.add(loopbackPort);
    return url;
  }

  protected setEnv(target: Record<string, string>, key: string, value: unknown): void {
    if (isSafeSandboxEnvKey(key) && isSafeSandboxEnvValue(value)) {
      target[key] = value;
    }
  }

  protected readJsonObject(filePath: string): Record<string, unknown> | null {
    try {
      const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return isPlainObject(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  protected firstExistingPath(candidates: readonly string[]): string | null {
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  }

  protected existingFile(hostPath: string, sandboxPath: string): HarnessFileTransfer | null {
    return fs.existsSync(hostPath) ? { hostPath, sandboxPath } : null;
  }

  private isAllowedHostEnvKey(key: string): boolean {
    return this.envKeys.has(key) || this.envPrefixes.some((prefix) => key.startsWith(prefix));
  }
}
