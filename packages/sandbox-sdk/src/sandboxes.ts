import type { ChildProcessByStdio } from "node:child_process";
import type { Readable, Writable } from "node:stream";
import type { SbxRunner } from "./runner.js";
import type {
  SbxCpOptions,
  SbxCreateOptions,
  SbxExecOptions,
  SbxExecResult,
  SbxInspectInfo,
  SbxPortMapping,
  SbxPruneOptions,
  SbxPruneResult,
  SbxSandboxInfo,
  SbxSpawnExecOptions,
} from "./types.js";

function parseJsonSafe(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

export function parseSandboxList(stdout: string): SbxSandboxInfo[] {
  const parsed = parseJsonSafe(stdout);
  if (!Array.isArray(parsed)) return [];
  const out: SbxSandboxInfo[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.name !== "string" || typeof rec.status !== "string") continue;
    out.push({
      name: rec.name,
      ...(typeof rec.id === "string" ? { id: rec.id } : {}),
      ...(typeof rec.agent === "string" ? { agent: rec.agent } : {}),
      status: rec.status,
      workspaces: Array.isArray(rec.workspaces) ? rec.workspaces.filter((w): w is string => typeof w === "string") : [],
      mounts: Array.isArray(rec.mounts) ? rec.mounts.filter((m): m is string => typeof m === "string") : [],
      ...(typeof rec.created_at === "string" ? { createdAt: rec.created_at } : {}),
    });
  }
  return out;
}

function parsePortList(stdout: string): SbxPortMapping[] {
  const parsed = parseJsonSafe(stdout);
  const items = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { ports?: unknown }).ports)
      ? (parsed as { ports: unknown[] }).ports
      : [];
  const out: SbxPortMapping[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    out.push({
      ...(typeof rec.host_ip === "string" ? { hostIp: rec.host_ip } : {}),
      ...(typeof rec.host_port === "number" ? { hostPort: rec.host_port } : {}),
      ...(typeof rec.sandbox_port === "number" ? { sandboxPort: rec.sandbox_port } : {}),
      ...(typeof rec.protocol === "string" ? { protocol: rec.protocol } : {}),
      ...(typeof rec.url === "string" ? { url: rec.url } : {}),
      raw: rec,
    });
  }
  return out;
}

function buildExecArgs(sandboxName: string, command: string[], opts: SbxExecOptions & { interactive?: boolean }): string[] {
  const args: string[] = ["exec"];
  if (opts.interactive) args.push("-i");
  if (opts.workdir) args.push("-w", opts.workdir);
  if (opts.user) args.push("-u", opts.user);
  if (opts.envFile) args.push("--env-file", opts.envFile);
  for (const [k, v] of Object.entries(opts.env ?? {})) args.push("-e", `${k}=${v}`);
  args.push(sandboxName, ...command);
  return args;
}

/** Sandbox lifecycle, exec, copy, prune, and port operations over `sbx`. */
export class SandboxesApi {
  constructor(private readonly runner: SbxRunner) {}

  async version(timeoutMs = 5_000): Promise<string> {
    const res = await this.runner.run(["version"], { timeoutMs });
    const match = /v?\d+\.\d+\.\d+[^\s]*/.exec(res.stdout);
    return match ? match[0] : res.stdout.trim();
  }

  async list(timeoutMs = 10_000): Promise<SbxSandboxInfo[]> {
    const res = await this.runner.run(["ls", "--json"], { timeoutMs });
    return parseSandboxList(res.stdout);
  }

  async inspect(sandboxName: string, timeoutMs = 10_000): Promise<SbxInspectInfo> {
    const res = await this.runner.run(["inspect", sandboxName, "--json"], { timeoutMs });
    const parsed = parseJsonSafe(res.stdout);
    const raw =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : { rawOutput: res.stdout };
    return { name: sandboxName, raw };
  }

  async create(opts: SbxCreateOptions): Promise<void> {
    const args: string[] = ["create", "--no-progress", "--name", opts.name];
    if (opts.clone) args.push("--clone");
    for (const host of opts.denyNetwork ?? []) args.push("--deny-network", host);
    for (const mixin of opts.kitMixins ?? []) args.push("--kit", mixin);
    for (const [k, v] of Object.entries(opts.env ?? {})) args.push("-e", `${k}=${v}`);
    args.push(opts.kit, ...opts.workspaces);
    await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 60_000 });
  }

  async stop(sandboxName: string, timeoutMs = 15_000): Promise<void> {
    await this.runner.run(["stop", sandboxName], { timeoutMs });
  }

  async remove(sandboxName: string, timeoutMs = 15_000): Promise<void> {
    await this.runner.run(["rm", "--force", sandboxName], { timeoutMs });
  }

  async prune(opts: SbxPruneOptions = {}): Promise<SbxPruneResult> {
    const args: string[] = ["prune", "--json"];
    if (opts.dryRun) args.push("--dry-run");
    if (opts.force ?? !opts.dryRun) args.push("--force");
    if (opts.until) args.push("--filter", `until=${opts.until}`);
    const res = await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 30_000 });
    const parsed = parseJsonSafe(res.stdout);
    let removed: string[] = [];
    if (Array.isArray(parsed)) {
      removed = parsed
        .map((item) => (typeof item === "string" ? item : item && typeof item === "object" && typeof (item as { name?: unknown }).name === "string" ? (item as { name: string }).name : null))
        .filter((x): x is string => x !== null);
    } else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { removed?: unknown }).removed)) {
      removed = (parsed as { removed: unknown[] }).removed.filter((x): x is string => typeof x === "string");
    }
    return { dryRun: Boolean(opts.dryRun), removed, rawOutput: res.stdout };
  }

  async exec(sandboxName: string, command: string[], opts: SbxExecOptions = {}): Promise<SbxExecResult> {
    const args = buildExecArgs(sandboxName, command, opts);
    return this.runner.run(args, { timeoutMs: opts.timeoutMs });
  }

  spawnExec(
    sandboxName: string,
    command: string[],
    opts: SbxSpawnExecOptions = {},
  ): ChildProcessByStdio<Writable, Readable, Readable> {
    const args = buildExecArgs(sandboxName, command, { ...opts, interactive: opts.interactive ?? true });
    return this.runner.spawnPiped(args, { cwd: opts.cwd });
  }

  async cp(src: string, dst: string, opts: SbxCpOptions = {}): Promise<void> {
    const args = ["cp", ...(opts.followLink ? ["--follow-link"] : []), src, dst];
    await this.runner.run(args, { timeoutMs: opts.timeoutMs ?? 30_000 });
  }

  async portsList(sandboxName: string, timeoutMs = 10_000): Promise<SbxPortMapping[]> {
    const res = await this.runner.run(["port", "ls", sandboxName, "--json"], { timeoutMs });
    return parsePortList(res.stdout);
  }

  async portsPublish(sandboxName: string, specs: string[], timeoutMs = 15_000): Promise<SbxPortMapping[]> {
    const res = await this.runner.run(["port", "publish", sandboxName, ...specs, "--json"], { timeoutMs });
    return parsePortList(res.stdout);
  }

  async portsUnpublish(sandboxName: string, specs: string[], timeoutMs = 15_000): Promise<void> {
    await this.runner.run(["port", "unpublish", sandboxName, ...specs], { timeoutMs });
  }
}
