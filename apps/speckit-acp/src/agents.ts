import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { AgentLaunchOptionSpec } from "./harness-options.js";

/** Optional extra availability check (`data-model.md §1 AgentSpec.probe`). Must exit 0 within 5 s. */
export interface AgentProbe {
  command: string;
  args: string[];
}

/** Sandbox launch configuration (`data-model.md §1 AgentSpec.sandbox`). Present means `canSandbox = true`. */
export interface AgentSandboxSpec {
  kit: string;
  command: string;
  args: string[];
  kitMixins?: string[];
}

/** How to launch one ACP agent harness over stdio. */
export interface AgentSpec {
  id: string;
  label: string;
  description: string;
  command: string;
  args: string[];
  /** Optional extra environment variables merged when spawning this harness. */
  env?: Record<string, string>;
  /** Shown when the command is not on PATH or probe fails. */
  installHint?: string;
  /** Optional override declaring whether this harness supports mid-turn steering via concurrent `session/prompt`. */
  supportsSteering?: boolean;
  probe?: AgentProbe;
  sandbox?: AgentSandboxSpec;
  /** Provenance of this agent definition (defaults to `"builtin"`). */
  source?: "builtin" | "registry" | "local";
  /** Official ACP Registry agent ID when installed from the registry. */
  registryAgentId?: string | null;
  /** Optional validated icon URL (e.g. from the ACP Registry CDN). */
  iconUrl?: string | null;
  /** Whether this harness is enabled for new sessions and delegation (defaults to `true`). */
  enabled?: boolean;
  /** Distribution mode used to install this registry agent. */
  distribution?: "auto" | "binary" | "npx" | "uvx" | null;
  /** Installed version reported by the ACP Registry. */
  installedVersion?: string | null;
  /** Managed tools directory path when installed by Studio. */
  managedInstallPath?: string | null;
}

export interface AgentListing extends AgentSpec {
  isAvailable: boolean;
  /** True when `AgentSpec.sandbox` is configured (`data-model.md §1 AgentListing.canSandbox`). */
  canSandbox: boolean;
  /** Allowlisted session-launch config options supported by this harness. */
  launchOptions?: AgentLaunchOptionSpec[];
  /** Always populated on listings (`"builtin" | "registry" | "local"`). */
  source: "builtin" | "registry" | "local";
  /** Always populated on listings. */
  enabled: boolean;
  /** True for non-builtin agents that can be removed/uninstalled. */
  canUninstall: boolean;
  /** Latest version available in the ACP Registry when known from the registry index. */
  latestVersion?: string | null;
  /** True when the ACP Registry has a newer version than `installedVersion`. */
  updateAvailable?: boolean;
}

const DEFAULT_PROBE_TIMEOUT_MS = 5_000;

export function defaultAgents(): AgentSpec[] {
  return [];
}

/** Built-in default ACP agent definitions (empty — install harnesses via the ACP Registry or local commands). */
export const DEFAULT_AGENTS: AgentSpec[] = defaultAgents();

const AGENT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((a) => typeof a === "string");
}

function validateProbe(raw: unknown, source: string, owner: unknown): AgentProbe | undefined {
  if (raw === undefined) return undefined;
  const p = raw as Partial<AgentProbe> | null;
  if (!p || typeof p !== "object" || typeof p.command !== "string" || p.command.length === 0 || !isStringArray(p.args)) {
    throw new Error(`Invalid agent probe in ${source}: ${JSON.stringify(owner)}`);
  }
  return { command: p.command, args: p.args };
}

function validateSandbox(raw: unknown, source: string, owner: unknown): AgentSandboxSpec | undefined {
  if (raw === undefined) return undefined;
  const s = raw as Partial<AgentSandboxSpec> | null;
  if (
    !s ||
    typeof s !== "object" ||
    typeof s.kit !== "string" ||
    s.kit.length === 0 ||
    typeof s.command !== "string" ||
    s.command.length === 0 ||
    !isStringArray(s.args) ||
    (s.kitMixins !== undefined && !isStringArray(s.kitMixins))
  ) {
    throw new Error(`Invalid agent sandbox in ${source}: ${JSON.stringify(owner)}`);
  }
  return {
    kit: s.kit,
    command: s.command,
    args: s.args,
    ...(s.kitMixins ? { kitMixins: s.kitMixins } : {}),
  };
}

function validateSpec(raw: unknown, source: string): AgentSpec {
  const spec = raw as Partial<AgentSpec> | null;
  const isValid =
    spec !== null &&
    typeof spec === "object" &&
    typeof spec.id === "string" &&
    AGENT_ID_PATTERN.test(spec.id) &&
    typeof spec.label === "string" &&
    typeof spec.command === "string" &&
    spec.command.length > 0 &&
    isStringArray(spec.args) &&
    (spec.supportsSteering === undefined || typeof spec.supportsSteering === "boolean");
  if (!isValid) throw new Error(`Invalid agent definition in ${source}: ${JSON.stringify(raw)}`);
  const probe = validateProbe(spec.probe, source, raw);
  const sandbox = validateSandbox(spec.sandbox, source, raw);
  return {
    id: spec.id!,
    label: spec.label!,
    description: typeof spec.description === "string" ? spec.description : "",
    command: spec.command!,
    args: spec.args!,
    ...(typeof spec.installHint === "string" ? { installHint: spec.installHint } : {}),
    ...(spec.supportsSteering !== undefined ? { supportsSteering: spec.supportsSteering } : {}),
    ...(probe ? { probe } : {}),
    ...(sandbox ? { sandbox } : {}),
  };
}

/** Optional JSON file (`[{ id, label, command, args, probe?, sandbox?, ... }]`); empty when omitted. */
export function loadAgentSpecs(agentsFile: string | null): AgentSpec[] {
  const base = defaultAgents();
  if (!agentsFile) return base;
  const parsed: unknown = JSON.parse(fs.readFileSync(agentsFile, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`${agentsFile} must contain a JSON array of agents`);
  const byId = new Map(base.map((a) => [a.id, a]));
  for (const raw of parsed) {
    const spec = validateSpec(raw, agentsFile);
    byId.set(spec.id, spec);
  }
  return [...byId.values()];
}

/** Absolute path of an executable, searching PATH for bare command names. */
export function resolveExecutable(command: string, envPath = process.env.PATH ?? ""): string | null {
  const isExecutable = (candidate: string) => {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  };
  if (command.includes(path.sep)) return isExecutable(command) ? command : null;
  for (const dir of envPath.split(path.delimiter).filter(Boolean)) {
    const candidate = path.join(dir, command);
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

/** Run `spec.probe` with a strict timeout; exits 0 means available. */
export function runProbe(probe: AgentProbe, timeoutMs = DEFAULT_PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(probe.command, probe.args, { timeout: timeoutMs, shell: false }, (err) => {
      resolve(!err);
    });
  });
}

/** Caches agent availability probes for the gateway's lifetime, refreshed via `?refresh=1`. */
export class AgentAvailabilityCache {
  private readonly cached = new Map<string, boolean>();

  constructor(private readonly probeTimeoutMs = DEFAULT_PROBE_TIMEOUT_MS) {}

  invalidate(agentId?: string): void {
    if (agentId !== undefined) {
      this.cached.delete(agentId);
    } else {
      this.cached.clear();
    }
  }

  async isAvailable(spec: AgentSpec, opts: { refresh?: boolean } = {}): Promise<boolean> {
    if (!opts.refresh && this.cached.has(spec.id)) return this.cached.get(spec.id)!;
    const onPath = resolveExecutable(spec.command) !== null;
    if (!onPath) {
      this.cached.set(spec.id, false);
      return false;
    }
    const ok = spec.probe ? await runProbe(spec.probe, this.probeTimeoutMs) : true;
    this.cached.set(spec.id, ok);
    return ok;
  }

  async list(specs: AgentSpec[], opts: { refresh?: boolean } = {}): Promise<AgentListing[]> {
    return Promise.all(
      specs.map(async (spec) => {
        const source = spec.source ?? "builtin";
        return {
          ...spec,
          source,
          enabled: spec.enabled !== false,
          canUninstall: source !== "builtin",
          isAvailable: await this.isAvailable(spec, opts),
          canSandbox: Boolean(spec.sandbox),
        };
      }),
    );
  }
}

export function listAgents(specs: AgentSpec[]): AgentListing[] {
  return specs.map((spec) => {
    const source = spec.source ?? "builtin";
    return {
      ...spec,
      source,
      enabled: spec.enabled !== false,
      canUninstall: source !== "builtin",
      isAvailable: resolveExecutable(spec.command) !== null,
      canSandbox: Boolean(spec.sandbox),
    };
  });
}
