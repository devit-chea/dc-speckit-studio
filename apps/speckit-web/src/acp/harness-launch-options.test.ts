import { describe, expect, it } from "vitest";
import {
  readSavedLaunchOptions,
  resolveHarnessLaunchOptions,
  updateHarnessLaunchOption,
  writeSavedLaunchOptions,
} from "./harness-launch-options";
import type { AgentListing } from "./types";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
  };
}

const AGY_AGENT: AgentListing = {
  id: "agy",
  label: "Google Antigravity",
  description: "",
  command: "agy",
  isAvailable: true,
  launchOptions: [
    { id: "dangerouslySkipPermissions", label: "Skip permission prompts", description: "Auto-approve", defaultValue: false },
    { id: "includeDefaultCustomizations", label: "Default customizations", description: "Include defaults", defaultValue: true },
  ],
};

const CLAUDE_AGENT: AgentListing = {
  id: "claude",
  label: "Claude Code",
  description: "",
  command: "claude-agent-acp",
  isAvailable: true,
  launchOptions: [
    { id: "dangerouslySkipPermissions", label: "Skip permission prompts", description: "Bypass", defaultValue: false },
    { id: "allowBypassPermissions", label: "Allow bypass mode", description: "Allow", defaultValue: true },
  ],
};

const CUSTOM_AGENT: AgentListing = {
  id: "custom",
  label: "Custom",
  description: "",
  command: "custom",
  isAvailable: true,
  launchOptions: [],
};

describe("harness launch options (per-harness composer menu)", () => {
  it("should resolve options strictly for the selected harness and persist preferences per harness", () => {
    const storage = makeMemoryStorage();
    const initial = readSavedLaunchOptions(storage);
    const updated = updateHarnessLaunchOption(initial, "agy", "dangerouslySkipPermissions", true);
    writeSavedLaunchOptions(storage, updated);

    const reloaded = readSavedLaunchOptions(storage);
    const agyResolved = resolveHarnessLaunchOptions(AGY_AGENT, reloaded);
    expect(agyResolved.values).toEqual({
      dangerouslySkipPermissions: true,
      includeDefaultCustomizations: true,
    });

    // Claude stays isolated from agy preferences
    const claudeResolved = resolveHarnessLaunchOptions(CLAUDE_AGENT, reloaded);
    expect(claudeResolved.values).toEqual({
      dangerouslySkipPermissions: false,
      allowBypassPermissions: true,
    });

    // Active session values take precedence over saved defaults
    const sessionOverride = resolveHarnessLaunchOptions(AGY_AGENT, reloaded, {
      dangerouslySkipPermissions: false,
      includeDefaultCustomizations: false,
    });
    expect(sessionOverride.values).toEqual({
      dangerouslySkipPermissions: false,
      includeDefaultCustomizations: false,
    });

    // Custom harness without launchOptions returns empty items
    expect(resolveHarnessLaunchOptions(CUSTOM_AGENT, reloaded)).toEqual({ items: [], values: undefined });
  });

  it("should keep Claude bypass permissions options consistent when toggled", () => {
    const disabled = updateHarnessLaunchOption({}, "claude", "allowBypassPermissions", false);
    expect(disabled.claude).toEqual({ allowBypassPermissions: false, dangerouslySkipPermissions: false });

    const enabledSkip = updateHarnessLaunchOption(disabled, "claude", "dangerouslySkipPermissions", true);
    expect(enabledSkip.claude).toEqual({ allowBypassPermissions: true, dangerouslySkipPermissions: true });
  });
});
