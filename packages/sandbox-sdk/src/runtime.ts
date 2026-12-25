import { SbxCliError } from "./errors.js";
import type { PolicyApi } from "./policy.js";
import type { SandboxesApi } from "./sandboxes.js";
import type { SbxRuntimeStatus } from "./types.js";

export const DEFAULT_SBX_INSTALL_HINT = "brew install docker/tap/sbx && sbx login && sbx policy init allow-all";
const DEFAULT_CACHE_TTL_MS = 10_000;

/** Probes `sbx` binary installation, sign-in state, and global network policy preset (with TTL cache). */
export class SandboxRuntimeProbe {
  private cached: { value: SbxRuntimeStatus; expiresAt: number } | null = null;

  constructor(
    private readonly sandboxes: SandboxesApi,
    private readonly policy: PolicyApi,
    private readonly cacheTtlMs = DEFAULT_CACHE_TTL_MS,
  ) {}

  async get(opts: { refresh?: boolean } = {}): Promise<SbxRuntimeStatus> {
    if (!opts.refresh && this.cached && this.cached.expiresAt > Date.now()) {
      return this.cached.value;
    }
    const status = await this.probe();
    this.cached = { value: status, expiresAt: Date.now() + this.cacheTtlMs };
    return status;
  }

  invalidate(): void {
    this.cached = null;
  }

  private async probe(): Promise<SbxRuntimeStatus> {
    const checkedAt = new Date().toISOString();
    let version: string;
    try {
      version = await this.sandboxes.version();
    } catch (err) {
      if (err instanceof SbxCliError && err.code === "sandbox_unavailable") {
        return {
          isInstalled: false,
          version: null,
          isSignedIn: false,
          globalPreset: "unknown",
          installHint: DEFAULT_SBX_INSTALL_HINT,
          checkedAt,
        };
      }
      return {
        isInstalled: false,
        version: null,
        isSignedIn: false,
        globalPreset: "unknown",
        installHint: DEFAULT_SBX_INSTALL_HINT,
        checkedAt,
      };
    }

    try {
      const globalPreset = await this.policy.getGlobalPreset();
      return {
        isInstalled: true,
        version,
        isSignedIn: true,
        globalPreset,
        installHint: DEFAULT_SBX_INSTALL_HINT,
        checkedAt,
      };
    } catch (err) {
      if (err instanceof SbxCliError && err.code === "sandbox_not_signed_in") {
        return {
          isInstalled: true,
          version,
          isSignedIn: false,
          globalPreset: "unknown",
          installHint: "Run `sbx login` to sign in to Docker Sandboxes",
          checkedAt,
        };
      }
      return {
        isInstalled: true,
        version,
        isSignedIn: true,
        globalPreset: "unknown",
        installHint: DEFAULT_SBX_INSTALL_HINT,
        checkedAt,
      };
    }
  }
}
