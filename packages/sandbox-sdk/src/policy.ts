import { SbxCliError } from "./errors.js";
import type { SbxRunner } from "./runner.js";
import type {
  GlobalPolicyPreset,
  SbxPolicyNetworkRuleOptions,
  SbxPolicyRemoveOptions,
  SbxPolicyRule,
} from "./types.js";

export function parsePolicyRules(stdout: string): SbxPolicyRule[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray((parsed as { rules?: unknown }).rules)) {
    return null;
  }
  const rules = (parsed as { rules: unknown[] }).rules;
  const out: SbxPolicyRule[] = [];
  for (const r of rules) {
    if (!r || typeof r !== "object") continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.id !== "string") continue;
    out.push({
      id: rec.id,
      ...(typeof rec.name === "string" ? { name: rec.name } : {}),
      ...(typeof rec.scope === "string" ? { scope: rec.scope } : {}),
      ...(typeof rec.applies_to === "string" ? { appliesTo: rec.applies_to } : {}),
      ...(typeof rec.resource_type === "string" ? { resourceType: rec.resource_type } : {}),
      ...(typeof rec.decision === "string" ? { decision: rec.decision } : {}),
      resources: Array.isArray(rec.resources) ? rec.resources.filter((x): x is string => typeof x === "string") : [],
      ...(typeof rec.status === "string" ? { status: rec.status } : {}),
      raw: rec,
    });
  }
  return out;
}

export function parsePolicyPreset(stdout: string): GlobalPolicyPreset {
  const rules = parsePolicyRules(stdout);
  if (!rules) return "unknown";
  const globalNet = rules.filter(
    (r) => r.scope === "global" && r.resourceType === "network" && r.status === "active",
  );
  if (globalNet.length === 0) return "unknown";
  const hasAllowAll = globalNet.some(
    (r) => r.decision === "allow" && (r.id === "default-allow-all" || r.resources.includes("**")),
  );
  if (hasAllowAll) return "allow-all";
  if (globalNet.some((r) => r.decision === "allow")) return "balanced";
  const hasDenyAll = globalNet.some((r) => r.decision === "deny" && r.resources.includes("**"));
  return hasDenyAll ? "deny-all" : "unknown";
}

function buildNetworkRuleArgs(
  decision: "allow" | "deny",
  resource: string,
  opts: SbxPolicyNetworkRuleOptions,
): string[] {
  const args = ["policy", decision, "network"];
  if (opts.sandbox) args.push("--sandbox", opts.sandbox);
  if (opts.protocol) args.push("--protocol", opts.protocol);
  if (opts.methods && opts.methods.length > 0) args.push("--method", opts.methods.join(","));
  if (opts.path) args.push("--path", opts.path);
  for (const q of opts.query ?? []) args.push("--query", q);
  args.push(resource);
  return args;
}

/** Network policy inspection and per-sandbox allow/deny rules over `sbx policy`. */
export class PolicyApi {
  constructor(private readonly runner: SbxRunner) {}

  async list(opts: { sandbox?: string; timeoutMs?: number } = {}): Promise<SbxPolicyRule[]> {
    const args = ["policy", "ls", "--json", ...(opts.sandbox ? ["--sandbox", opts.sandbox] : [])];
    const res = await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 5_000 });
    return parsePolicyRules(res.stdout) ?? [];
  }

  async getGlobalPreset(timeoutMs = 5_000): Promise<GlobalPolicyPreset> {
    try {
      const res = await this.runner.run(["policy", "ls", "--json"], { timeoutMs });
      return parsePolicyPreset(res.stdout);
    } catch (err) {
      if (err instanceof SbxCliError && err.code === "sandbox_policy_uninitialized") {
        return "uninitialized";
      }
      throw err;
    }
  }

  async allowNetwork(resource: string, opts: SbxPolicyNetworkRuleOptions = {}): Promise<void> {
    await this.runner.run(buildNetworkRuleArgs("allow", resource, opts), {
      timeoutMs: opts.timeoutMs ?? 10_000,
    });
  }

  async denyNetwork(resource: string, opts: SbxPolicyNetworkRuleOptions = {}): Promise<void> {
    await this.runner.run(buildNetworkRuleArgs("deny", resource, opts), {
      timeoutMs: opts.timeoutMs ?? 10_000,
    });
  }

  async removeNetwork(opts: SbxPolicyRemoveOptions): Promise<void> {
    const args = ["policy", "rm", "network"];
    if (opts.force ?? true) args.push("--force");
    if (opts.sandbox) args.push("--sandbox", opts.sandbox);
    if (opts.id) args.push("--id", opts.id);
    if (opts.resource) args.push("--resource", opts.resource);
    await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 10_000 });
  }
}
