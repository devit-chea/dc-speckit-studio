import {
  isRegistryVersionUpdateAvailable,
  type AcpRegistryDistribution,
  type AcpRegistryDistributionPreference,
  type AcpRegistrySearchEntry,
} from "@speckit-studio/contracts/acp";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { resolveExecutable } from "./agents.js";

const execFileAsync = promisify(execFile);

export const ACP_REGISTRY_URL = "https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json";
const ACP_REGISTRY_CDN_BASE = "https://cdn.agentclientprotocol.com/registry/v1/latest/";
const MAX_REGISTRY_BYTES = 1024 * 1024;
const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;
const MAX_REGISTRY_AGENTS = 512;
const REGISTRY_CACHE_TTL_MS = 5 * 60 * 1_000;
const REGISTRY_FETCH_TIMEOUT_MS = 20_000;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1_000;

const AGENT_ID_RE = /^[a-z0-9][a-z0-9._-]{0,127}$/;
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/;
const EXACT_SEMVER = "v?[0-9]+\\.[0-9]+\\.[0-9]+(?:-[0-9A-Za-z.-]+)?(?:\\+[0-9A-Za-z.-]+)?";
const EXACT_NPX_PACKAGE_RE = new RegExp(`^(?:@[^/@\\s]+/[^@\\s]+|[a-z0-9][a-z0-9._-]*)@${EXACT_SEMVER}$`, "i");
const EXACT_UVX_PACKAGE_RE = new RegExp(`^[a-z0-9][a-z0-9._-]*(?:@|==)${EXACT_SEMVER}$`, "i");

export interface RegistryBinaryTarget {
  archive: string;
  cmd: string;
  args?: string[];
  env?: Record<string, string>;
  sha256?: string;
}

export interface RegistryPackageDist {
  package: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface RegistryAgentManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  iconUrl: string | null;
  website: string | null;
  repository: string | null;
  authors: string[];
  distribution: {
    binary?: Record<string, RegistryBinaryTarget>;
    npx?: RegistryPackageDist;
    uvx?: RegistryPackageDist;
  };
}

export interface PreparedRegistryAgent {
  registryAgentId: string;
  name: string;
  version: string;
  description: string;
  iconUrl: string | null;
  distribution: AcpRegistryDistribution;
  command: string;
  args: string[];
  env?: Record<string, string>;
  managedInstallPath: string;
}

export interface AcpRegistryClientOptions {
  stateDir: string | null;
  registryUrl?: string;
  fetchFn?: typeof fetch;
  platform?: NodeJS.Platform;
  arch?: string;
  hasCommand?: (cmd: string) => boolean;
  /** Optional installer override used in unit tests without running network/npm/uv. */
  prepareOverride?: (
    manifest: RegistryAgentManifest,
    distribution: AcpRegistryDistribution,
    installRoot: string,
  ) => Promise<PreparedRegistryAgent>;
  log?: (message: string, details?: Record<string, unknown>) => void;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function validateHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > 2048) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function validateStringRecord(raw: unknown): Record<string, string> | undefined {
  const obj = asRecord(raw);
  if (!obj) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string" && k.length > 0 && k.length <= 256 && v.length <= 2048) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function validateStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.filter((v): v is string => typeof v === "string" && v.length <= 1024).slice(0, 64);
  return out.length > 0 ? out : undefined;
}

function parseBinaryTarget(raw: unknown): RegistryBinaryTarget | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const archive = validateHttpsUrl(obj.archive);
  const cmd = typeof obj.cmd === "string" && obj.cmd.trim().length > 0 && obj.cmd.length <= 512 ? obj.cmd.trim() : null;
  if (!archive || !cmd) return null;
  const sha256 =
    typeof obj.sha256 === "string" && /^[a-f0-9]{64}$/i.test(obj.sha256.trim()) ? obj.sha256.trim().toLowerCase() : undefined;
  return {
    archive,
    cmd,
    args: validateStringArray(obj.args),
    env: validateStringRecord(obj.env),
    ...(sha256 ? { sha256 } : {}),
  };
}

function parsePackageDist(raw: unknown, pattern: RegExp): RegistryPackageDist | null {
  const obj = asRecord(raw);
  if (!obj) return null;
  const pkg = typeof obj.package === "string" ? obj.package.trim() : "";
  if (!pkg || pkg.length > 256 || !pattern.test(pkg)) return null;
  return {
    package: pkg,
    args: validateStringArray(obj.args),
    env: validateStringRecord(obj.env),
  };
}

/** Validates and normalizes a raw ACP Registry JSON document, skipping malformed individual entries. */
export function parseAcpRegistryIndex(raw: unknown): RegistryAgentManifest[] {
  const root = asRecord(raw);
  const rawAgents = Array.isArray(root?.agents) ? root.agents : [];
  const agents: RegistryAgentManifest[] = [];
  const seen = new Set<string>();

  for (const item of rawAgents) {
    if (agents.length >= MAX_REGISTRY_AGENTS) break;
    const obj = asRecord(item);
    if (!obj) continue;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const version = typeof obj.version === "string" ? obj.version.trim() : "";
    if (!AGENT_ID_RE.test(id) || !name || name.length > 160 || !VERSION_RE.test(version)) continue;
    if (seen.has(id)) continue;

    const rawDist = asRecord(obj.distribution);
    if (!rawDist) continue;
    let binary: Record<string, RegistryBinaryTarget> | undefined;
    const rawBin = asRecord(rawDist.binary);
    if (rawBin) {
      const parsedTargets: Record<string, RegistryBinaryTarget> = {};
      for (const [targetKey, targetVal] of Object.entries(rawBin)) {
        const parsed = parseBinaryTarget(targetVal);
        if (parsed) parsedTargets[targetKey] = parsed;
      }
      if (Object.keys(parsedTargets).length > 0) binary = parsedTargets;
    }
    const npx = parsePackageDist(rawDist.npx, EXACT_NPX_PACKAGE_RE) ?? undefined;
    const uvx = parsePackageDist(rawDist.uvx, EXACT_UVX_PACKAGE_RE) ?? undefined;
    if (!binary && !npx && !uvx) continue;

    const rawIcon = validateHttpsUrl(obj.icon);
    const iconUrl =
      rawIcon && new URL(rawIcon).hostname === "cdn.agentclientprotocol.com"
        ? rawIcon
        : `${ACP_REGISTRY_CDN_BASE}${id}.svg`;
    const authors = Array.isArray(obj.authors)
      ? obj.authors.filter((a): a is string => typeof a === "string" && a.trim().length > 0).map((a) => a.trim())
      : [];

    seen.add(id);
    agents.push({
      id,
      name,
      version,
      description: typeof obj.description === "string" ? obj.description.trim().slice(0, 1024) : "",
      iconUrl,
      website: validateHttpsUrl(obj.website),
      repository: validateHttpsUrl(obj.repository),
      authors,
      distribution: {
        ...(binary ? { binary } : {}),
        ...(npx ? { npx } : {}),
        ...(uvx ? { uvx } : {}),
      },
    });
  }

  return agents;
}

/** Maps Node platform/arch to ACP Registry binary target keys in preference order. */
export function hostBinaryTargetKeys(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string[] {
  const osKey = platform === "darwin" ? "darwin" : platform === "win32" ? "windows" : platform === "linux" ? "linux" : null;
  const archKey = arch === "arm64" ? "aarch64" : arch === "x64" ? "x86_64" : null;
  if (!osKey || !archKey) return [];
  const keys = [`${osKey}-${archKey}`];
  if (osKey === "linux") keys.push(`${osKey}-${archKey}-musl`);
  if (osKey === "windows" && archKey === "aarch64") keys.push("windows-x86_64");
  return keys;
}

/** Resolves available compatible distributions and picks the preferred one matching T3 Code's order (`binary` -> `npx` -> `uvx`). */
export function resolveDistributions(
  manifest: RegistryAgentManifest,
  opts: {
    preference?: AcpRegistryDistributionPreference;
    platform?: NodeJS.Platform;
    arch?: string;
    hasCommand?: (cmd: string) => boolean;
  } = {},
): {
  available: AcpRegistryDistribution[];
  preferred: AcpRegistryDistribution | null;
  binaryTargetKey: string | null;
} {
  const hasCmd = opts.hasCommand ?? ((cmd: string) => resolveExecutable(cmd) !== null);
  const targetKeys = hostBinaryTargetKeys(opts.platform, opts.arch);
  const binaryTargetKey =
    manifest.distribution.binary
      ? (targetKeys.find((k) => Boolean(manifest.distribution.binary?.[k])) ?? null)
      : null;

  const available: AcpRegistryDistribution[] = [];
  if (binaryTargetKey) available.push("binary");
  if (manifest.distribution.npx && hasCmd("npm")) available.push("npx");
  if (manifest.distribution.uvx && hasCmd("uv")) available.push("uvx");

  const pref = opts.preference ?? "auto";
  let preferred: AcpRegistryDistribution | null = null;
  if (pref !== "auto") {
    preferred = available.includes(pref) ? pref : null;
  } else {
    preferred = available[0] ?? null;
  }
  return { available, preferred, binaryTargetKey };
}

function rankSearchMatch(manifest: RegistryAgentManifest, query: string): number {
  if (!query) return 10;
  const q = query.toLowerCase();
  const id = manifest.id.toLowerCase();
  const name = manifest.name.toLowerCase();
  if (id === q || name === q) return 0;
  if (id.startsWith(q) || name.startsWith(q)) return 1;
  if (name.split(/[\s_-]+/).some((tok) => tok.startsWith(q))) return 2;
  if (id.includes(q) || name.includes(q)) return 3;
  if (manifest.authors.some((a) => a.toLowerCase().includes(q))) return 4;
  if (manifest.description.toLowerCase().includes(q)) return 5;
  return -1;
}

function assertPathInside(rootDir: string, candidatePath: string): string {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(candidatePath);
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error(`Unsafe archive or command path escapes install directory: ${candidatePath}`);
  }
  return resolvedTarget;
}

function parsePackageNameFromPinnedSpec(spec: string): string {
  // Handle scoped `@scope/pkg@1.2.3` or unscoped `pkg@1.2.3` or `pkg==1.2.3`
  const eqIdx = spec.indexOf("==");
  if (eqIdx > 0) return spec.slice(0, eqIdx);
  const lastAt = spec.lastIndexOf("@");
  return lastAt > 0 ? spec.slice(0, lastAt) : spec;
}

/**
 * Fetches, caches, searches, installs, and uninstalls official ACP Registry agents
 * (mirroring T3 Code's `packages/provider-acp-registry/src/server/AcpRegistrySupport.ts`).
 */
export class AcpRegistryClient {
  private readonly registryUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;
  private readonly hasCommand: (cmd: string) => boolean;
  private readonly log: (message: string, details?: Record<string, unknown>) => void;
  private cache: { fetchedAt: number; agents: RegistryAgentManifest[] } | null = null;
  private readonly inFlightInstalls = new Map<string, Promise<PreparedRegistryAgent>>();

  constructor(private readonly options: AcpRegistryClientOptions) {
    this.registryUrl = options.registryUrl ?? ACP_REGISTRY_URL;
    this.fetchFn = options.fetchFn ?? fetch;
    this.platform = options.platform ?? process.platform;
    this.arch = options.arch ?? process.arch;
    this.hasCommand = options.hasCommand ?? ((cmd) => resolveExecutable(cmd) !== null);
    this.log = options.log ?? (() => {});
  }

  toolsRootDir(): string {
    const base = this.options.stateDir ?? path.join(os.tmpdir(), "speckit-acp-tools");
    return path.join(path.resolve(base), "tools");
  }

  private diskCachePath(): string | null {
    if (!this.options.stateDir) return null;
    return path.join(path.resolve(this.options.stateDir), "acp-registry", "registry.json");
  }

  private async readDiskCache(): Promise<RegistryAgentManifest[] | null> {
    const cacheFile = this.diskCachePath();
    if (!cacheFile) return null;
    try {
      const raw = await fsp.readFile(cacheFile, "utf8");
      return parseAcpRegistryIndex(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  private async writeDiskCache(rawJson: string): Promise<void> {
    const cacheFile = this.diskCachePath();
    if (!cacheFile) return;
    try {
      await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
      const tmp = `${cacheFile}.${crypto.randomUUID()}.tmp`;
      await fsp.writeFile(tmp, rawJson, "utf8");
      await fsp.rename(tmp, cacheFile);
    } catch (err) {
      this.log("acp-registry.cache_write_failed", { error: err instanceof Error ? err.message : String(err) });
    }
  }

  async fetchIndex(opts: { refresh?: boolean } = {}): Promise<RegistryAgentManifest[]> {
    const now = Date.now();
    if (!opts.refresh && this.cache && now - this.cache.fetchedAt < REGISTRY_CACHE_TTL_MS) {
      return this.cache.agents;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), REGISTRY_FETCH_TIMEOUT_MS);
      try {
        const res = await this.fetchFn(this.registryUrl, {
          headers: { accept: "application/json" },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`ACP Registry responded with HTTP ${res.status}`);
        }
        const text = await res.text();
        if (Buffer.byteLength(text, "utf8") > MAX_REGISTRY_BYTES) {
          throw new Error("ACP Registry response exceeded maximum allowed size");
        }
        const agents = parseAcpRegistryIndex(JSON.parse(text));
        this.cache = { fetchedAt: Date.now(), agents };
        await this.writeDiskCache(text);
        return agents;
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      if (this.cache) return this.cache.agents;
      const fromDisk = await this.readDiskCache();
      if (fromDisk) {
        this.cache = { fetchedAt: Date.now(), agents: fromDisk };
        return fromDisk;
      }
      throw err;
    }
  }

  getCachedIndex(): RegistryAgentManifest[] | null {
    return this.cache?.agents ?? null;
  }

  resolveHostDistributions(
    manifest: RegistryAgentManifest,
    preference: AcpRegistryDistributionPreference = "auto",
  ): {
    available: AcpRegistryDistribution[];
    preferred: AcpRegistryDistribution | null;
    binaryTargetKey: string | null;
  } {
    return resolveDistributions(manifest, {
      preference,
      platform: this.platform,
      arch: this.arch,
      hasCommand: this.hasCommand,
    });
  }

  async search(opts: {
    query?: string;
    refresh?: boolean;
    limit?: number;
    installedLookup?: (
      registryAgentId: string,
    ) => { agentId: string; enabled: boolean; installedVersion?: string | null } | null;
  } = {}): Promise<AcpRegistrySearchEntry[]> {
    const index = await this.fetchIndex({ refresh: opts.refresh });
    const q = (opts.query ?? "").trim();
    const limit = Math.min(MAX_REGISTRY_AGENTS, Math.max(1, opts.limit ?? 100));

    const ranked: Array<{ rank: number; entry: AcpRegistrySearchEntry }> = [];
    for (const manifest of index) {
      const rank = rankSearchMatch(manifest, q);
      if (rank < 0) continue;
      const dist = resolveDistributions(manifest, {
        platform: this.platform,
        arch: this.arch,
        hasCommand: this.hasCommand,
      });
      const installed = opts.installedLookup?.(manifest.id) ?? null;
      const installedVersion = installed?.installedVersion ?? null;
      ranked.push({
        rank,
        entry: {
          id: manifest.id,
          name: manifest.name,
          version: manifest.version,
          description: manifest.description,
          iconUrl: manifest.iconUrl,
          website: manifest.website,
          repository: manifest.repository,
          authors: manifest.authors,
          distributions: dist.available,
          preferredDistribution: dist.preferred,
          compatible: dist.available.length > 0,
          installed: Boolean(installed),
          installedAgentId: installed?.agentId ?? null,
          installedVersion,
          updateAvailable: Boolean(installed) && isRegistryVersionUpdateAvailable(installedVersion, manifest.version),
          enabled: installed?.enabled ?? false,
        },
      });
    }

    ranked.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.entry.compatible !== b.entry.compatible) return a.entry.compatible ? -1 : 1;
      return a.entry.name.localeCompare(b.entry.name);
    });

    return ranked.slice(0, limit).map((r) => r.entry);
  }

  async prepare(
    registryAgentId: string,
    preference: AcpRegistryDistributionPreference = "auto",
    opts: { force?: boolean; refresh?: boolean } = {},
  ): Promise<PreparedRegistryAgent> {
    const force = Boolean(opts.force);
    const refresh = opts.refresh !== false;
    const key = `${registryAgentId}:${preference}:${force ? "force" : "normal"}`;
    const existing = this.inFlightInstalls.get(key);
    if (existing) return existing;

    const job = this.doPrepare(registryAgentId, preference, { force, refresh }).finally(() => {
      if (this.inFlightInstalls.get(key) === job) {
        this.inFlightInstalls.delete(key);
      }
    });
    this.inFlightInstalls.set(key, job);
    return job;
  }

  private async doPrepare(
    registryAgentId: string,
    preference: AcpRegistryDistributionPreference,
    opts: { force: boolean; refresh: boolean },
  ): Promise<PreparedRegistryAgent> {
    const index = await this.fetchIndex({ refresh: opts.refresh });
    const manifest = index.find((a) => a.id === registryAgentId);
    if (!manifest) {
      throw new Error(`Agent "${registryAgentId}" was not found in the ACP Registry`);
    }
    const resolved = resolveDistributions(manifest, {
      preference,
      platform: this.platform,
      arch: this.arch,
      hasCommand: this.hasCommand,
    });
    if (!resolved.preferred) {
      throw new Error(
        `No compatible ${preference === "auto" ? "" : `${preference} `}distribution is available for "${manifest.name}" on this host (${this.platform}/${this.arch})`,
      );
    }

    const installRoot = path.join(this.toolsRootDir(), manifest.id, manifest.version);
    if (this.options.prepareOverride) {
      return this.options.prepareOverride(manifest, resolved.preferred, installRoot);
    }

    if (resolved.preferred === "binary" && resolved.binaryTargetKey) {
      const target = manifest.distribution.binary![resolved.binaryTargetKey]!;
      return this.installBinary(manifest, resolved.binaryTargetKey, target, installRoot, opts.force);
    }
    if (resolved.preferred === "npx" && manifest.distribution.npx) {
      return this.installNpx(manifest, manifest.distribution.npx, installRoot, opts.force);
    }
    if (resolved.preferred === "uvx" && manifest.distribution.uvx) {
      return this.installUvx(manifest, manifest.distribution.uvx, installRoot);
    }
    throw new Error(`Unsupported distribution "${resolved.preferred}" for "${manifest.id}"`);
  }

  private async installBinary(
    manifest: RegistryAgentManifest,
    targetKey: string,
    target: RegistryBinaryTarget,
    versionRoot: string,
    force = false,
  ): Promise<PreparedRegistryAgent> {
    const destDir = path.join(versionRoot, targetKey);
    const cmdPath = assertPathInside(destDir, path.resolve(destDir, target.cmd));

    if (!force && fs.existsSync(cmdPath)) {
      return {
        registryAgentId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        iconUrl: manifest.iconUrl,
        distribution: "binary",
        command: cmdPath,
        args: target.args ?? [],
        env: target.env,
        managedInstallPath: destDir,
      };
    }

    await fsp.mkdir(versionRoot, { recursive: true });
    const tmpDir = path.join(versionRoot, `.tmp-${targetKey}-${crypto.randomUUID()}`);
    await fsp.mkdir(tmpDir, { recursive: true });

    try {
      const res = await this.fetchFn(target.archive);
      if (!res.ok) throw new Error(`Failed to download ${manifest.name} archive (HTTP ${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength > MAX_ARCHIVE_BYTES) {
        throw new Error(`Archive for ${manifest.name} exceeds size limit`);
      }
      if (target.sha256) {
        const actual = crypto.createHash("sha256").update(buf).digest("hex");
        if (actual !== target.sha256) {
          throw new Error(`SHA-256 mismatch downloading ${manifest.name}`);
        }
      }

      const urlPath = new URL(target.archive).pathname.toLowerCase();
      if (urlPath.endsWith(".tar.gz") || urlPath.endsWith(".tgz") || urlPath.endsWith(".tar.xz") || urlPath.endsWith(".tar.bz2") || urlPath.endsWith(".tar")) {
        const archiveFile = path.join(tmpDir, "archive.tar");
        await fsp.writeFile(archiveFile, buf);
        const { stdout: listing } = await execFileAsync("tar", ["-tf", archiveFile], { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
        for (const entry of listing.split(/\r?\n/)) {
          const trimmed = entry.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith("/") || trimmed.split(/[\\/]/).includes("..")) {
            throw new Error(`Archive contains unsafe path entry: ${trimmed}`);
          }
        }
        await execFileAsync("tar", ["-xf", archiveFile, "-C", tmpDir], { timeout: INSTALL_TIMEOUT_MS });
        await fsp.rm(archiveFile, { force: true });
      } else if (urlPath.endsWith(".zip")) {
        const archiveFile = path.join(tmpDir, "archive.zip");
        await fsp.writeFile(archiveFile, buf);
        const { stdout: listing } = await execFileAsync("unzip", ["-Z1", archiveFile], { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
        for (const entry of listing.split(/\r?\n/)) {
          const trimmed = entry.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith("/") || trimmed.split(/[\\/]/).includes("..")) {
            throw new Error(`Zip archive contains unsafe path entry: ${trimmed}`);
          }
        }
        await execFileAsync("unzip", ["-q", archiveFile, "-d", tmpDir], { timeout: INSTALL_TIMEOUT_MS });
        await fsp.rm(archiveFile, { force: true });
      } else {
        const rawBin = assertPathInside(tmpDir, path.resolve(tmpDir, target.cmd));
        await fsp.mkdir(path.dirname(rawBin), { recursive: true });
        await fsp.writeFile(rawBin, buf);
      }

      const extractedCmd = assertPathInside(tmpDir, path.resolve(tmpDir, target.cmd));
      if (!fs.existsSync(extractedCmd)) {
        throw new Error(`Expected executable "${target.cmd}" not found after extracting ${manifest.name}`);
      }
      if (this.platform !== "win32") {
        await fsp.chmod(extractedCmd, 0o755);
      }

      await fsp.rm(destDir, { recursive: true, force: true });
      await fsp.rename(tmpDir, destDir);

      return {
        registryAgentId: manifest.id,
        name: manifest.name,
        version: manifest.version,
        description: manifest.description,
        iconUrl: manifest.iconUrl,
        distribution: "binary",
        command: cmdPath,
        args: target.args ?? [],
        env: target.env,
        managedInstallPath: destDir,
      };
    } catch (err) {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }

  private async installNpx(
    manifest: RegistryAgentManifest,
    dist: RegistryPackageDist,
    versionRoot: string,
    force = false,
  ): Promise<PreparedRegistryAgent> {
    const prefixDir = path.join(versionRoot, "npm");
    const binDir = this.platform === "win32" ? prefixDir : path.join(prefixDir, "bin");
    if (force) {
      await fsp.rm(prefixDir, { recursive: true, force: true });
    }
    await fsp.mkdir(prefixDir, { recursive: true });

    await execFileAsync(
      "npm",
      ["install", "--global", "--no-fund", "--no-audit", "--prefix", prefixDir, dist.package],
      {
        timeout: INSTALL_TIMEOUT_MS,
        env: { ...process.env, npm_config_prefix: prefixDir },
        maxBuffer: 8 * 1024 * 1024,
      },
    );

    const pkgName = parsePackageNameFromPinnedSpec(dist.package);
    const pkgJsonPath = path.join(
      this.platform === "win32" ? prefixDir : path.join(prefixDir, "lib"),
      "node_modules",
      ...pkgName.split("/"),
      "package.json",
    );
    let binName: string | null = null;
    try {
      const pkgJson = JSON.parse(await fsp.readFile(pkgJsonPath, "utf8")) as { bin?: string | Record<string, string> };
      if (typeof pkgJson.bin === "string") {
        binName = pkgName.split("/").pop() ?? null;
      } else if (pkgJson.bin && typeof pkgJson.bin === "object") {
        const keys = Object.keys(pkgJson.bin);
        binName = keys.find((k) => k === manifest.id) ?? keys[0] ?? null;
      }
    } catch {
      // Fallback to listing bin directory below.
    }

    let resolvedBin: string | null = null;
    if (binName) {
      const candidate = path.join(binDir, this.platform === "win32" ? `${binName}.cmd` : binName);
      if (fs.existsSync(candidate)) resolvedBin = candidate;
    }
    if (!resolvedBin && fs.existsSync(binDir)) {
      const entries = (await fsp.readdir(binDir)).filter((f) => !f.startsWith("."));
      if (entries[0]) resolvedBin = path.join(binDir, entries[0]);
    }
    if (!resolvedBin) {
      throw new Error(`Could not locate installed npm binary for ${dist.package}`);
    }

    return {
      registryAgentId: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      iconUrl: manifest.iconUrl,
      distribution: "npx",
      command: resolvedBin,
      args: dist.args ?? [],
      env: dist.env,
      managedInstallPath: prefixDir,
    };
  }

  private async installUvx(
    manifest: RegistryAgentManifest,
    dist: RegistryPackageDist,
    versionRoot: string,
  ): Promise<PreparedRegistryAgent> {
    const pyRoot = path.join(versionRoot, "python");
    const toolDir = path.join(pyRoot, "tools");
    const binDir = path.join(pyRoot, "bin");
    await fsp.mkdir(toolDir, { recursive: true });
    await fsp.mkdir(binDir, { recursive: true });

    await execFileAsync("uv", ["tool", "install", "--force", dist.package], {
      timeout: INSTALL_TIMEOUT_MS,
      env: { ...process.env, UV_TOOL_DIR: toolDir, UV_TOOL_BIN_DIR: binDir },
      maxBuffer: 8 * 1024 * 1024,
    });

    const entries = (await fsp.readdir(binDir)).filter((f) => !f.startsWith("."));
    const chosen = entries.find((e) => e === manifest.id || e.startsWith(`${manifest.id}.`)) ?? entries[0];
    if (!chosen) {
      throw new Error(`Could not locate installed uv binary for ${dist.package}`);
    }

    return {
      registryAgentId: manifest.id,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      iconUrl: manifest.iconUrl,
      distribution: "uvx",
      command: path.join(binDir, chosen),
      args: dist.args ?? [],
      env: dist.env,
      managedInstallPath: pyRoot,
    };
  }

  /** Safely deletes a managed tool directory only if it resides strictly inside `toolsRootDir()`. */
  async uninstallManagedPath(managedInstallPath: string | null | undefined): Promise<boolean> {
    if (!managedInstallPath) return false;
    const root = this.toolsRootDir();
    const resolved = path.resolve(managedInstallPath);
    if (resolved === root || !resolved.startsWith(root + path.sep)) {
      return false;
    }
    if (!fs.existsSync(resolved)) return false;
    await fsp.rm(resolved, { recursive: true, force: true });
    // Prune empty parent version/agent directories up to toolsRootDir.
    let parent = path.dirname(resolved);
    while (parent !== root && parent.startsWith(root + path.sep)) {
      const remaining = await fsp.readdir(parent).catch(() => ["keep"]);
      if (remaining.length > 0) break;
      await fsp.rmdir(parent).catch(() => {});
      parent = path.dirname(parent);
    }
    return true;
  }
}
