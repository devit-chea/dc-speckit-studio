import path from "node:path";
import { isPlainObject, SandboxHarness } from "./base.js";

/** Built-in harness for Claude Code (`claude-code`, backed by the `claude` sbx kit). */
export class ClaudeCodeHarness extends SandboxHarness {
  readonly id = "claude-code";
  readonly kit = "claude";
  readonly description =
    "Claude Code harness (forwards ~/.claude/settings.json env & ANTHROPIC_*/CLAUDE_CODE_* overrides)";

  protected override readonly envPrefixes = ["ANTHROPIC_", "CLAUDE_CODE_"];
  protected override readonly loopbackUrlEnvKeys = ["ANTHROPIC_BASE_URL"];

  protected override defaultSettingsPath(env: NodeJS.ProcessEnv): string | null {
    return env.HOME ? path.join(env.HOME, ".claude", "settings.json") : null;
  }

  protected override applySettings(settings: Record<string, unknown> | null, env: Record<string, string>): void {
    if (!settings || !isPlainObject(settings.env)) return;
    for (const [key, value] of Object.entries(settings.env)) {
      this.setEnv(env, key, value);
    }
  }
}
