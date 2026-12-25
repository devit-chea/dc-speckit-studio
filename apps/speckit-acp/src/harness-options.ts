import type { AgentSpec } from "./agents.js";

/** One boolean session-launch config option declared by a harness. */
export interface AgentLaunchOptionSpec {
  id: string;
  label: string;
  description: string;
  defaultValue: boolean;
}

export type KnownHarnessKey = "agy" | "claude" | "opencode";

export function resolveHarnessOptionKey(spec: Pick<AgentSpec, "id" | "command" | "label">): KnownHarnessKey | null {
  const id = spec.id.toLowerCase();
  const cmd = spec.command.toLowerCase();
  if (id === "agy" || id === "antigravity" || id.startsWith("agy-") || cmd === "agy" || cmd.endsWith("/agy")) {
    return "agy";
  }
  if (id === "claude" || id.startsWith("claude-") || cmd.includes("claude")) {
    return "claude";
  }
  if (id === "opencode" || id.startsWith("opencode-") || cmd.includes("opencode")) {
    return "opencode";
  }
  return null;
}

const AGY_LAUNCH_OPTIONS: readonly AgentLaunchOptionSpec[] = [
  {
    id: "dangerouslySkipPermissions",
    label: "Skip permission prompts",
    description: "Auto-approve all tool permission requests (--dangerously-skip-permissions)",
    defaultValue: false,
  },
  {
    id: "sandbox",
    label: "CLI terminal sandbox",
    description: "Run agy with built-in terminal restrictions (--sandbox)",
    defaultValue: false,
  },
  {
    id: "disableTelemetry",
    label: "Disable telemetry",
    description: "Opt out of Antigravity CLI telemetry (--disable-telemetry)",
    defaultValue: false,
  },
  {
    id: "includeDefaultCustomizations",
    label: "Default customizations",
    description: "Include Antigravity built-in skills and rules",
    defaultValue: true,
  },
];

const CLAUDE_LAUNCH_OPTIONS: readonly AgentLaunchOptionSpec[] = [
  {
    id: "dangerouslySkipPermissions",
    label: "Skip permission prompts",
    description: "Start chat in bypassPermissions mode (auto-approves tools)",
    defaultValue: false,
  },
  {
    id: "allowBypassPermissions",
    label: "Allow bypass mode",
    description: "Allow switching to bypassPermissions during this chat",
    defaultValue: true,
  },
  {
    id: "strictMcpConfig",
    label: "Strict MCP config",
    description: "Only load Studio-attached MCP servers",
    defaultValue: false,
  },
];

const OPENCODE_LAUNCH_OPTIONS: readonly AgentLaunchOptionSpec[] = [
  {
    id: "pure",
    label: "Pure mode",
    description: "Run without external plugins (--pure)",
    defaultValue: false,
  },
  {
    id: "printLogs",
    label: "Verbose ACP logs",
    description: "Print opencode logs to stderr (--print-logs)",
    defaultValue: false,
  },
];

/** Returns the allowlisted launch options supported by a given harness. */
export function getLaunchOptionsForAgent(spec: Pick<AgentSpec, "id" | "command" | "label">): AgentLaunchOptionSpec[] {
  switch (resolveHarnessOptionKey(spec)) {
    case "agy":
      return AGY_LAUNCH_OPTIONS.map((o) => ({ ...o }));
    case "claude":
      return CLAUDE_LAUNCH_OPTIONS.map((o) => ({ ...o }));
    case "opencode":
      return OPENCODE_LAUNCH_OPTIONS.map((o) => ({ ...o }));
    default:
      return [];
  }
}

export class InvalidLaunchOptionsError extends Error {}

/**
 * Validates client-supplied launchOptions strictly against the harness's allowlist.
 * Returns undefined when no options exist for this harness and none were provided.
 */
export function validateLaunchOptions(
  spec: Pick<AgentSpec, "id" | "command" | "label">,
  raw: unknown,
): Record<string, boolean> | undefined {
  const catalog = getLaunchOptionsForAgent(spec);
  if (raw === undefined) {
    if (catalog.length === 0) return undefined;
    return Object.fromEntries(catalog.map((opt) => [opt.id, opt.defaultValue]));
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new InvalidLaunchOptionsError("launchOptions must be a boolean map");
  }
  const byId = new Map(catalog.map((opt) => [opt.id, opt]));
  const result: Record<string, boolean> = Object.fromEntries(catalog.map((opt) => [opt.id, opt.defaultValue]));
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!byId.has(key)) {
      throw new InvalidLaunchOptionsError(`Unknown launch option "${key}" for ${spec.label}`);
    }
    if (typeof value !== "boolean") {
      throw new InvalidLaunchOptionsError(`Launch option "${key}" must be a boolean`);
    }
    result[key] = value;
  }

  // Claude invariant: starting in bypassPermissions requires allowing bypass mode.
  if (resolveHarnessOptionKey(spec) === "claude" && result.dangerouslySkipPermissions === true) {
    result.allowBypassPermissions = true;
  }

  return catalog.length > 0 ? result : undefined;
}

function appendUniqueFlags(baseArgs: readonly string[], extraFlags: readonly string[]): string[] {
  const next = [...baseArgs];
  for (const flag of extraFlags) {
    if (!next.includes(flag)) next.push(flag);
  }
  return next;
}

export interface AppliedLaunchOptions {
  spec: AgentSpec;
  launchOptions?: Record<string, boolean>;
  sessionMeta?: Record<string, unknown>;
  initialModeId?: string;
}

/**
 * Translates validated harness launchOptions into argv flags (for CLI-flag harnesses like agy/opencode)
 * or ACP session metadata & initial mode (for claude-agent-acp). Never mutates the input spec.
 */
export function applyLaunchOptionsToSpec(
  spec: AgentSpec,
  launchOptions?: Record<string, boolean>,
): AppliedLaunchOptions {
  const key = resolveHarnessOptionKey(spec);
  if (!key || !launchOptions) return { spec };

  const extraFlags: string[] = [];
  let sessionMeta: Record<string, unknown> | undefined;
  let initialModeId: string | undefined;

  if (key === "agy") {
    if (launchOptions.dangerouslySkipPermissions === true) extraFlags.push("--dangerously-skip-permissions");
    if (launchOptions.sandbox === true) extraFlags.push("--sandbox");
    if (launchOptions.disableTelemetry === true) extraFlags.push("--disable-telemetry");
    if (launchOptions.includeDefaultCustomizations === false) extraFlags.push("--include-default-customizations=false");
  } else if (key === "opencode") {
    if (launchOptions.pure === true) extraFlags.push("--pure");
    if (launchOptions.printLogs === true) extraFlags.push("--print-logs");
  } else if (key === "claude") {
    const claudeOpts: Record<string, unknown> = {};
    if (launchOptions.allowBypassPermissions === false && launchOptions.dangerouslySkipPermissions !== true) {
      claudeOpts.allowDangerouslySkipPermissions = false;
    }
    if (launchOptions.strictMcpConfig === true) {
      claudeOpts.strictMcpConfig = true;
    }
    if (Object.keys(claudeOpts).length > 0) {
      sessionMeta = { claudeCode: { options: claudeOpts } };
    }
    if (launchOptions.dangerouslySkipPermissions === true) {
      initialModeId = "bypassPermissions";
    }
  }

  const effectiveSpec: AgentSpec =
    extraFlags.length > 0
      ? {
          ...spec,
          args: appendUniqueFlags(spec.args, extraFlags),
          ...(spec.sandbox
            ? {
                sandbox: {
                  ...spec.sandbox,
                  args: appendUniqueFlags(spec.sandbox.args, extraFlags),
                },
              }
            : {}),
        }
      : spec;

  return {
    spec: effectiveSpec,
    launchOptions: { ...launchOptions },
    ...(sessionMeta ? { sessionMeta } : {}),
    ...(initialModeId ? { initialModeId } : {}),
  };
}
