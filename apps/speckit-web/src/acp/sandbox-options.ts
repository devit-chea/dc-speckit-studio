import type { ProjectSandboxSettings } from "@speckit-studio/client/browser";
import type { AgentListing, SandboxMode, SandboxRuntime } from "./types";

export interface SandboxToggleState {
  isEnabled: boolean;
  mode: SandboxMode;
  isDisabled: boolean;
  /** False once a conversation has started without a sandbox, since one cannot be added mid-chat. */
  isVisible: boolean;
  disabledReason: string | null;
  policySummary: string | null;
  policyWarning: string | null;
}

export const DEFAULT_SANDBOX_SETTINGS: ProjectSandboxSettings = {
  isDefaultEnabled: false,
  defaultMode: "shared",
  denyNetwork: [],
  isJobsSandboxed: false,
};

/**
 * Pure derivation of the composer's "Run in sandbox" controls (US2, T048).
 * Defaults from `ProjectSandboxSettings.isDefaultEnabled` and `.defaultMode`,
 * and disables with a human-readable reason when agent or runtime cannot sandbox.
 */
export function resolveSandboxToggleState(input: {
  agent: AgentListing | undefined;
  runtime: SandboxRuntime | null;
  projectSettings: ProjectSandboxSettings;
  userOverrideEnabled: boolean | null;
  userOverrideMode: SandboxMode | null;
  isLocked: boolean;
  isGroup?: boolean;
}): SandboxToggleState {
  const { agent, runtime, projectSettings, userOverrideEnabled, userOverrideMode, isLocked, isGroup } = input;
  const mode: SandboxMode = userOverrideMode ?? projectSettings.defaultMode;
  const desiredEnabled = userOverrideEnabled ?? projectSettings.isDefaultEnabled;

  if (isGroup) {
    return {
      isEnabled: false,
      mode,
      isDisabled: true,
      isVisible: true,
      disabledReason: "Docker Sandbox is not supported for Project Groups yet. Sessions run on the host.",
      policySummary: null,
      policyWarning: null,
    };
  }

  let disabledReason: string | null = null;
  if (isLocked) {
    disabledReason = "Fixed for this chat; start a new chat to change";
  } else if (agent && !agent.canSandbox) {
    disabledReason = `${agent.label} does not support running in a sandbox`;
  } else if (runtime && !runtime.isInstalled) {
    disabledReason = `Docker Sandboxes is not installed. ${runtime.installHint}`;
  } else if (runtime && !runtime.isSignedIn) {
    disabledReason = "Sign in to Docker Sandboxes first (`sbx login`)";
  } else if (runtime && runtime.globalPreset === "uninitialized") {
    disabledReason = "Initialize sandbox network policy first (`sbx policy init allow-all`)";
  }

  const isDisabled = disabledReason !== null;
  const isEnabled = isDisabled && !isLocked ? false : desiredEnabled;
  const isVisible = !isLocked || isEnabled;

  let policySummary: string | null = null;
  let policyWarning: string | null = null;
  if (runtime && runtime.isInstalled && runtime.isSignedIn && runtime.globalPreset !== "uninitialized") {
    const denyCount = projectSettings.denyNetwork.length;
    policySummary =
      denyCount > 0
        ? `Policy: ${runtime.globalPreset} (${denyCount} denied ${denyCount === 1 ? "host" : "hosts"})`
        : `Policy: ${runtime.globalPreset}`;
    if (runtime.globalPreset === "balanced" || runtime.globalPreset === "deny-all") {
      policyWarning = `Global sandbox policy is '${runtime.globalPreset}' (stricter than Studio default)`;
    }
  }

  return { isEnabled, mode, isDisabled, isVisible, disabledReason, policySummary, policyWarning };
}
