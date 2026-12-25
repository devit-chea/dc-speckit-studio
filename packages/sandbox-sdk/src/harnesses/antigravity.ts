import path from "node:path";
import { isPlainObject, SandboxHarness } from "./base.js";
import type { HarnessFileTransfer, HarnessHostContext } from "./types.js";

/** Host `~/.gemini/` OAuth credential files copied into `~/.gemini/` inside the sandbox when present. */
const HOST_GEMINI_OAUTH_FILES = [
  "antigravity-cli/antigravity-oauth-token",
  "oauth_creds.json",
  "google_accounts.json",
] as const;

const SANDBOX_SETTINGS_PATH = "~/.gemini/antigravity-cli/settings.json";

/** Built-in harness for Google Antigravity (`agy`, backed by `sbx/antigravity:latest`). */
export class AntigravityHarness extends SandboxHarness {
  static readonly KIT = "sbx/antigravity:latest";

  readonly id = "agy";
  readonly kit = AntigravityHarness.KIT;
  readonly description =
    "Google Antigravity (agy) harness (forwards ~/.gemini/antigravity-cli/settings.json, OAuth credentials, and GEMINI_*/GOOGLE_*/ANTIGRAVITY_*/AGY_* env vars)";

  protected override readonly envPrefixes = ["GEMINI_", "GOOGLE_", "ANTIGRAVITY_", "AGY_"];
  protected override readonly loopbackUrlEnvKeys = [
    "GEMINI_API_BASE_URL",
    "GOOGLE_GEMINI_BASE_URL",
    "ANTIGRAVITY_BASE_URL",
  ];

  protected override defaultSettingsPath(env: NodeJS.ProcessEnv): string | null {
    return env.HOME ? path.join(env.HOME, ".gemini", "antigravity-cli", "settings.json") : null;
  }

  protected override applySettings(
    settings: Record<string, unknown> | null,
    _env: Record<string, string>,
    loopbackPorts: Set<number>,
  ): void {
    if (!settings || !isPlainObject(settings.customModelsConfig)) return;
    const models = settings.customModelsConfig.customModels;
    if (!isPlainObject(models)) return;
    for (const entry of Object.values(models)) {
      if (!isPlainObject(entry) || typeof entry.modelName !== "string") continue;
      const normalized = entry.modelName.replace(/^gemini-api:\/\//, "");
      const candidate = /^https?:\/\//i.test(normalized) ? normalized : `http://${normalized}`;
      this.rewriteUrl(candidate, loopbackPorts);
    }
  }

  protected override collectFiles(
    context: HarnessHostContext,
    settingsPath: string | null,
    settings: Record<string, unknown> | null,
  ): HarnessFileTransfer[] {
    const transfers: HarnessFileTransfer[] = [];

    if (settingsPath && settings && this.hasExplicitHeadlessProviderConfig(settings)) {
      transfers.push({ hostPath: settingsPath, sandboxPath: SANDBOX_SETTINGS_PATH });
    }

    if (context.settingsPath === undefined && context.env.HOME) {
      const geminiDir = path.join(context.env.HOME, ".gemini");
      for (const filename of HOST_GEMINI_OAUTH_FILES) {
        const transfer = this.existingFile(path.join(geminiDir, filename), `~/.gemini/${filename}`);
        if (transfer) transfers.push(transfer);
      }
    }

    return transfers;
  }

  /**
   * Avoids overwriting the `sbx/antigravity` kit's own `modelProvider: "gemini"` config
   * (used with `sbx secret set google`) when the host relies on macOS Keychain OAuth.
   */
  private hasExplicitHeadlessProviderConfig(settings: Record<string, unknown>): boolean {
    return typeof settings.modelProvider === "string" || Boolean(settings.customModelsConfig);
  }
}
