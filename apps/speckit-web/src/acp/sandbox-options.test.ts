import { describe, expect, it } from "vitest";
import { DEFAULT_SANDBOX_SETTINGS, resolveSandboxToggleState } from "./sandbox-options";
import type { AgentListing, SandboxRuntime } from "./types";

const claude: AgentListing = {
  id: "claude",
  label: "Claude Code",
  description: "",
  command: "claude-agent-acp",
  isAvailable: true,
  canSandbox: true,
};

const agy: AgentListing = {
  id: "agy",
  label: "Google Antigravity",
  description: "",
  command: "agy",
  isAvailable: true,
  canSandbox: false,
};

const readyRuntime: SandboxRuntime = {
  isInstalled: true,
  version: "v0.54.1",
  isSignedIn: true,
  globalPreset: "allow-all",
  installHint: "brew install docker/tap/sbx",
};

describe("resolveSandboxToggleState (US2, T048)", () => {
  it("should default off unless project settings enable it, inheriting defaultMode", () => {
    const off = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: null,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(off).toMatchObject({ isEnabled: false, mode: "shared", isDisabled: false, disabledReason: null });

    const on = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: { ...DEFAULT_SANDBOX_SETTINGS, isDefaultEnabled: true, defaultMode: "clone", denyNetwork: ["example.com"] },
      userOverrideEnabled: null,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(on).toMatchObject({
      isEnabled: true,
      mode: "clone",
      isDisabled: false,
      policySummary: "Policy: allow-all (1 denied host)",
      policyWarning: null,
    });
  });

  it("should disable with a clear reason when !canSandbox or !SandboxRuntime.isInstalled", () => {
    const noAgentSandbox = resolveSandboxToggleState({
      agent: agy,
      runtime: readyRuntime,
      projectSettings: { ...DEFAULT_SANDBOX_SETTINGS, isDefaultEnabled: true },
      userOverrideEnabled: null,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(noAgentSandbox.isDisabled).toBe(true);
    expect(noAgentSandbox.isEnabled).toBe(false);
    expect(noAgentSandbox.disabledReason).toContain("does not support running in a sandbox");

    const notInstalled = resolveSandboxToggleState({
      agent: claude,
      runtime: { ...readyRuntime, isInstalled: false },
      projectSettings: { ...DEFAULT_SANDBOX_SETTINGS, isDefaultEnabled: true },
      userOverrideEnabled: null,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(notInstalled.isDisabled).toBe(true);
    expect(notInstalled.disabledReason).toContain("not installed");
  });

  it("should emit a warning when global policy is balanced", () => {
    const balanced = resolveSandboxToggleState({
      agent: claude,
      runtime: { ...readyRuntime, globalPreset: "balanced" },
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: true,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(balanced.isDisabled).toBe(false);
    expect(balanced.isVisible).toBe(true);
    expect(balanced.policyWarning).toContain("balanced");
  });

  it("should hide the sandbox toggle once a conversation starts without a sandbox, and keep it visible when sandboxed or unlocked", () => {
    const unlocked = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: false,
      userOverrideMode: null,
      isLocked: false,
    });
    expect(unlocked.isVisible).toBe(true);

    const startedWithoutSandbox = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: false,
      userOverrideMode: null,
      isLocked: true,
    });
    expect(startedWithoutSandbox.isEnabled).toBe(false);
    expect(startedWithoutSandbox.isDisabled).toBe(true);
    expect(startedWithoutSandbox.isVisible).toBe(false);

    const startedWithSandbox = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: DEFAULT_SANDBOX_SETTINGS,
      userOverrideEnabled: true,
      userOverrideMode: "clone",
      isLocked: true,
    });
    expect(startedWithSandbox.isEnabled).toBe(true);
    expect(startedWithSandbox.isDisabled).toBe(true);
    expect(startedWithSandbox.isVisible).toBe(true);
  });

  it("W2: should fail closed with disabled state and explicit reason for Project Groups", () => {
    const groupState = resolveSandboxToggleState({
      agent: claude,
      runtime: readyRuntime,
      projectSettings: { ...DEFAULT_SANDBOX_SETTINGS, isDefaultEnabled: true },
      userOverrideEnabled: true,
      userOverrideMode: "clone",
      isLocked: false,
      isGroup: true,
    });
    expect(groupState.isVisible).toBe(true);
    expect(groupState.isEnabled).toBe(false);
    expect(groupState.isDisabled).toBe(true);
    expect(groupState.disabledReason).toContain("Project Groups");
  });
});
