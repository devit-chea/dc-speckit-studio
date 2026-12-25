import type { AgentLaunchOptionSpec, AgentListing } from "./types";

const STORAGE_KEY = "speckit_studio_harness_options";

export type SavedHarnessLaunchOptions = Record<string, Record<string, boolean>>;

export interface ResolvedLaunchOptionItem {
  id: string;
  label: string;
  description: string;
  value: boolean;
}

export function readSavedLaunchOptions(storage: Pick<Storage, "getItem">): SavedHarnessLaunchOptions {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const clean: SavedHarnessLaunchOptions = {};
    for (const [agentId, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
      const flags: Record<string, boolean> = {};
      for (const [key, val] of Object.entries(entry as Record<string, unknown>)) {
        if (typeof val === "boolean") flags[key] = val;
      }
      clean[agentId] = flags;
    }
    return clean;
  } catch {
    return {};
  }
}

export function writeSavedLaunchOptions(
  storage: Pick<Storage, "setItem">,
  saved: SavedHarnessLaunchOptions,
): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // Ignore quota or storage unavailability errors.
  }
}

/** Resolves effective launch options for the selected harness (session values win when a session is active). */
export function resolveHarnessLaunchOptions(
  agent: AgentListing | undefined,
  savedByAgent: SavedHarnessLaunchOptions,
  sessionLaunchOptions?: Record<string, boolean>,
): { items: ResolvedLaunchOptionItem[]; values: Record<string, boolean> | undefined } {
  const specs: AgentLaunchOptionSpec[] = agent?.launchOptions ?? [];
  if (!agent || specs.length === 0) return { items: [], values: undefined };

  const saved = savedByAgent[agent.id] ?? {};
  const values: Record<string, boolean> = {};
  const items: ResolvedLaunchOptionItem[] = specs.map((spec) => {
    const raw = sessionLaunchOptions?.[spec.id] ?? saved[spec.id] ?? spec.defaultValue;
    values[spec.id] = raw;
    return {
      id: spec.id,
      label: spec.label,
      description: spec.description,
      value: raw,
    };
  });
  return { items, values };
}

/** Applies one option toggle for a harness while preserving harness-specific invariants. */
export function updateHarnessLaunchOption(
  current: SavedHarnessLaunchOptions,
  agentId: string,
  optionId: string,
  value: boolean,
): SavedHarnessLaunchOptions {
  const nextAgentOpts: Record<string, boolean> = {
    ...(current[agentId] ?? {}),
    [optionId]: value,
  };
  if (agentId.toLowerCase().startsWith("claude") && optionId === "dangerouslySkipPermissions" && value) {
    nextAgentOpts.allowBypassPermissions = true;
  }
  if (agentId.toLowerCase().startsWith("claude") && optionId === "allowBypassPermissions" && !value) {
    nextAgentOpts.dangerouslySkipPermissions = false;
  }
  return {
    ...current,
    [agentId]: nextAgentOpts,
  };
}
