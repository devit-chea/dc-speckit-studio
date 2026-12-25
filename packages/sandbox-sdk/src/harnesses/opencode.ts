import path from "node:path";
import { isPlainObject, SandboxHarness } from "./base.js";
import type { HarnessFileTransfer, HarnessHostContext } from "./types.js";

/** Keys from host `opencode.json` safe and useful inside a sandbox VM (host `mcp` paths are omitted). */
const FORWARDED_CONFIG_KEYS = new Set([
  "$schema",
  "provider",
  "model",
  "small_model",
  "disabled_providers",
  "enabled_providers",
]);

const PROVIDER_URL_FIELDS = ["baseURL", "baseUrl"] as const;

/** Built-in harness for opencode (`opencode` kit). */
export class OpencodeHarness extends SandboxHarness {
  readonly id = "opencode";
  readonly kit = "opencode";
  readonly description =
    "opencode harness (forwards ~/.config/opencode/opencode.json providers, auth.json, and provider API key env vars)";

  protected override readonly envPrefixes = ["OPENCODE_", "ANTHROPIC_", "OPENAI_", "OLLAMA_"];
  protected override readonly envKeys = new Set([
    "GEMINI_API_KEY",
    "GOOGLE_GENERATIVE_AI_API_KEY",
    "OPENROUTER_API_KEY",
    "GROQ_API_KEY",
    "XAI_API_KEY",
    "MISTRAL_API_KEY",
    "DEEPSEEK_API_KEY",
    "FIREWORKS_API_KEY",
    "CEREBRAS_API_KEY",
    "TOGETHER_API_KEY",
  ]);
  protected override readonly loopbackUrlEnvKeys = [
    "ANTHROPIC_BASE_URL",
    "OPENAI_BASE_URL",
    "OLLAMA_HOST",
    "OLLAMA_BASE_URL",
  ];

  protected override defaultSettingsPath(env: NodeJS.ProcessEnv): string | null {
    const xdgConfig = env.XDG_CONFIG_HOME || (env.HOME ? path.join(env.HOME, ".config") : null);
    if (!xdgConfig) return null;
    return this.firstExistingPath([
      path.join(xdgConfig, "opencode", "opencode.json"),
      path.join(xdgConfig, "opencode", "config.json"),
    ]);
  }

  protected override applySettings(
    settings: Record<string, unknown> | null,
    env: Record<string, string>,
    loopbackPorts: Set<number>,
  ): void {
    if (!settings) return;
    const sanitized = this.sanitizeConfig(settings, loopbackPorts);
    if (sanitized) {
      this.setEnv(env, "OPENCODE_CONFIG_CONTENT", JSON.stringify(sanitized));
    }
  }

  protected override collectFiles(context: HarnessHostContext): HarnessFileTransfer[] {
    const xdgData =
      context.env.XDG_DATA_HOME || (context.env.HOME ? path.join(context.env.HOME, ".local", "share") : null);
    if (!xdgData) return [];
    const authFile = this.existingFile(path.join(xdgData, "opencode", "auth.json"), "~/.local/share/opencode/auth.json");
    return authFile ? [authFile] : [];
  }

  private sanitizeConfig(
    raw: Record<string, unknown>,
    loopbackPorts: Set<number>,
  ): Record<string, unknown> | null {
    const picked: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (!FORWARDED_CONFIG_KEYS.has(key)) continue;
      picked[key] =
        key === "provider" && isPlainObject(value) ? this.rewriteProviders(value, loopbackPorts) : value;
    }
    return Object.keys(picked).length > 0 ? picked : null;
  }

  private rewriteProviders(
    providerMap: Record<string, unknown>,
    loopbackPorts: Set<number>,
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [providerId, rawEntry] of Object.entries(providerMap)) {
      if (!isPlainObject(rawEntry)) {
        out[providerId] = rawEntry;
        continue;
      }
      const entry = this.rewriteUrlFields(rawEntry, loopbackPorts);
      if (isPlainObject(entry.options)) {
        entry.options = this.rewriteUrlFields(entry.options, loopbackPorts);
      }
      out[providerId] = entry;
    }
    return out;
  }

  private rewriteUrlFields(record: Record<string, unknown>, loopbackPorts: Set<number>): Record<string, unknown> {
    const copy = { ...record };
    for (const field of PROVIDER_URL_FIELDS) {
      if (typeof copy[field] === "string") {
        copy[field] = this.rewriteUrl(copy[field], loopbackPorts);
      }
    }
    return copy;
  }
}
