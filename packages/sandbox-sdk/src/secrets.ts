import type { SbxRunner } from "./runner.js";
import type { SbxSecretSetCustomOptions, SbxSecretSetOptions, SbxSecretSummary } from "./types.js";

function parseSecrets(stdout: string): SbxSecretSummary[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return [];
  }
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { secrets?: unknown }).secrets)
      ? (parsed as { secrets: unknown[] }).secrets
      : [];
  const out: SbxSecretSummary[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    out.push({
      ...(typeof rec.service === "string" ? { service: rec.service } : {}),
      ...(typeof rec.name === "string" ? { name: rec.name } : {}),
      ...(typeof rec.scope === "string" ? { scope: rec.scope } : {}),
      ...(typeof rec.sandbox === "string" ? { sandbox: rec.sandbox } : {}),
      ...(typeof rec.env_name === "string" ? { envName: rec.env_name } : {}),
      ...(typeof rec.host === "string" ? { host: rec.host } : {}),
      raw: rec,
    });
  }
  return out;
}

/**
 * Stored secret management over `sbx secret`.
 * Secret values are ALWAYS piped via stdin and NEVER placed in CLI arguments.
 */
export class SecretsApi {
  constructor(private readonly runner: SbxRunner) {}

  async list(opts: { sandbox?: string; globalOnly?: boolean; timeoutMs?: number } = {}): Promise<SbxSecretSummary[]> {
    const args = ["secret", "ls", "--json"];
    if (opts.globalOnly) args.push("--global");
    if (opts.sandbox) args.push("--sandbox", opts.sandbox);
    const res = await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 10_000 });
    return parseSecrets(res.stdout);
  }

  /** Stores a built-in service secret via stdin (never passes value in argv). */
  async set(service: string, value: string, opts: SbxSecretSetOptions = {}): Promise<void> {
    const args = ["secret", "set", service];
    if (opts.sandbox) args.push("--sandbox", opts.sandbox);
    if (opts.force ?? true) args.push("--force");
    await this.runner.run(args, { stdin: value, timeoutMs: opts.timeoutMs ?? 15_000 });
  }

  /** Stores a custom proxy-substituted secret via `--value-stdin` (never passes value in argv). */
  async setCustom(value: string, opts: SbxSecretSetCustomOptions): Promise<void> {
    const args = ["secret", "set-custom", "--env", opts.envName, "--value-stdin"];
    for (const host of opts.hosts) args.push("--host", host);
    if (opts.sandbox) args.push("--sandbox", opts.sandbox);
    if (opts.placeholder) args.push("--placeholder", opts.placeholder);
    await this.runner.run(args, { stdin: value, timeoutMs: opts.timeoutMs ?? 15_000 });
  }

  async remove(service: string, opts: { sandbox?: string; force?: boolean; timeoutMs?: number } = {}): Promise<void> {
    const args = ["secret", "rm", service];
    if (opts.sandbox) args.push("--sandbox", opts.sandbox);
    if (opts.force ?? true) args.push("--force");
    await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 10_000 });
  }
}
