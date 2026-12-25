import {
  isRegistryVersionUpdateAvailable,
  type AcpRegistryDistributionPreference,
  type AcpRegistrySearchEntry,
  type CreateLocalAgentInput,
  type InstallRegistryAgentInput,
  type UpdateAgentConfigInput,
  type UpgradeRegistryAgentInput,
} from "@speckit-studio/contracts/acp";
import { asc, eq } from "drizzle-orm";
import type { AcpRegistryClient, PreparedRegistryAgent } from "./acp-registry.js";
import { resolveExecutable, type AgentSpec } from "./agents.js";
import type { RegistryDb } from "./registry/database.js";
import { acpAgentConfigs, type AcpAgentConfigRow, type NewAcpAgentConfigRow } from "./registry/schema.js";
import { GatewayError } from "./sessions.js";

export interface AgentCatalogServiceOptions {
  db: RegistryDb;
  builtinAgents: readonly AgentSpec[];
  registryClient: AcpRegistryClient;
  now?: () => string;
}

export interface UpgradeRegistryAgentResult {
  spec: AgentSpec;
  previousVersion: string | null;
  currentVersion: string;
  upgraded: boolean;
}

function parseArgsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((v) => typeof v === "string")) {
      return parsed;
    }
  } catch {
    // Fall back to empty args for corrupt persisted JSON.
  }
  return [];
}

function normalizeEnv(env: Record<string, string> | null | undefined): Record<string, string> | undefined {
  if (!env) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function parseEnvJson(raw: string | null): Record<string, string> | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return normalizeEnv(parsed as Record<string, string>);
    }
  } catch {
    // Ignore malformed persisted env JSON.
  }
  return undefined;
}

function serializeEnv(env: Record<string, string> | null | undefined): string | null {
  const clean = normalizeEnv(env);
  return clean ? JSON.stringify(clean) : null;
}

/**
 * Manages the live catalog of ACP agent harnesses: built-in defaults (plus SQLite overrides),
 * official ACP Registry installs, and custom local commands.
 *
 * Exposes a single live `ReadonlyMap<string, AgentSpec>` mutated in-place so `SessionManager`,
 * `DelegationManager`, and HTTP handlers immediately observe additions, updates, disables, and removals.
 */
export class AgentCatalogService {
  private readonly db: RegistryDb;
  private readonly registryClient: AcpRegistryClient;
  private readonly now: () => string;
  private readonly builtinById = new Map<string, AgentSpec>();
  private readonly agentById = new Map<string, AgentSpec>();

  constructor(options: AgentCatalogServiceOptions) {
    this.db = options.db;
    this.registryClient = options.registryClient;
    this.now = options.now ?? (() => new Date().toISOString());

    for (const raw of options.builtinAgents) {
      const normalized: AgentSpec = {
        ...raw,
        source: "builtin",
        enabled: raw.enabled !== false,
      };
      this.builtinById.set(normalized.id, normalized);
    }

    this.hydrateFromDb();
  }

  /** Live map kept updated in-place on every mutation. */
  get map(): ReadonlyMap<string, AgentSpec> {
    return this.agentById;
  }

  get(id: string): AgentSpec | undefined {
    return this.agentById.get(id);
  }

  listSpecs(opts: { includeDisabled?: boolean } = {}): AgentSpec[] {
    const all = [...this.agentById.values()];
    return opts.includeDisabled ? all : all.filter((spec) => spec.enabled !== false);
  }

  getRegistryUpdateInfo(spec: AgentSpec): { latestVersion: string | null; updateAvailable: boolean } {
    if ((spec.source ?? "builtin") !== "registry" || !spec.registryAgentId) {
      return { latestVersion: null, updateAvailable: false };
    }
    const cached = this.registryClient.getCachedIndex();
    const manifest = cached?.find((entry) => entry.id === spec.registryAgentId);
    if (!manifest) {
      return { latestVersion: null, updateAvailable: false };
    }
    return {
      latestVersion: manifest.version,
      updateAvailable: isRegistryVersionUpdateAvailable(spec.installedVersion, manifest.version),
    };
  }

  async refreshRegistryIndexBestEffort(): Promise<void> {
    const hasRegistryAgent = [...this.agentById.values()].some((spec) => (spec.source ?? "builtin") === "registry");
    if (!hasRegistryAgent) return;
    await this.registryClient.fetchIndex({ refresh: true }).catch(() => {});
  }

  async searchRegistry(opts: { query?: string; refresh?: boolean; limit?: number } = {}): Promise<AcpRegistrySearchEntry[]> {
    return this.registryClient.search({
      query: opts.query,
      refresh: opts.refresh,
      limit: opts.limit,
      installedLookup: (registryAgentId) => this.findInstalledRegistryAgent(registryAgentId),
    });
  }

  async installFromRegistry(input: InstallRegistryAgentInput): Promise<AgentSpec> {
    const requestedId = input.id ?? input.registryAgentId;
    this.assertRegistryInstallTargetAvailable(requestedId);

    let prepared: PreparedRegistryAgent;
    try {
      prepared = await this.registryClient.prepare(input.registryAgentId, input.distribution ?? "auto");
    } catch (err) {
      if (err instanceof GatewayError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("was not found in the ACP Registry")) {
        throw new GatewayError(404, "registry_agent_not_found", message);
      }
      if (message.includes("No compatible")) {
        throw new GatewayError(422, "registry_incompatible", message);
      }
      throw new GatewayError(502, "registry_install_failed", message);
    }

    const targetId = input.id ?? prepared.registryAgentId;
    this.assertRegistryInstallTargetAvailable(targetId);

    const existing = this.agentById.get(targetId);
    const existingRow = this.db.select().from(acpAgentConfigs).where(eq(acpAgentConfigs.id, targetId)).get();
    const oldManagedPath = existingRow?.managedInstallPath ?? null;
    const now = this.now();

    const mergedEnv = normalizeEnv(
      prepared.env || input.env ? { ...(prepared.env ?? {}), ...(input.env ?? {}) } : undefined,
    );

    const row: NewAcpAgentConfigRow = {
      id: targetId,
      source: "registry",
      registryAgentId: prepared.registryAgentId,
      label: input.label ?? prepared.name,
      description: prepared.description,
      iconUrl: prepared.iconUrl,
      command: prepared.command,
      argsJson: JSON.stringify(prepared.args),
      envJson: serializeEnv(mergedEnv),
      enabled: input.enabled ?? true,
      supportsSteering: existing?.supportsSteering ?? null,
      distribution: prepared.distribution,
      installedVersion: prepared.version,
      managedInstallPath: prepared.managedInstallPath,
      createdAt: existingRow?.createdAt ?? now,
      updatedAt: now,
    };

    this.upsertRow(row);
    const spec = this.rowToSpec(row as AcpAgentConfigRow)!;
    this.agentById.set(spec.id, spec);

    if (
      oldManagedPath &&
      oldManagedPath !== prepared.managedInstallPath &&
      !this.isManagedPathReferenced(oldManagedPath)
    ) {
      await this.registryClient.uninstallManagedPath(oldManagedPath).catch(() => {});
    }

    return spec;
  }

  async upgradeFromRegistry(
    agentId: string,
    input: Partial<UpgradeRegistryAgentInput> = {},
  ): Promise<UpgradeRegistryAgentResult> {
    const existing = this.agentById.get(agentId);
    if (!existing) {
      throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
    }
    if ((existing.source ?? "builtin") !== "registry" || !existing.registryAgentId) {
      throw new GatewayError(
        409,
        "agent_not_registry",
        `Agent "${agentId}" was not installed from the ACP Registry`,
      );
    }

    let index;
    try {
      index = await this.registryClient.fetchIndex({ refresh: true });
    } catch (err) {
      if (err instanceof GatewayError) throw err;
      throw new GatewayError(
        502,
        "registry_unavailable",
        err instanceof Error ? err.message : "Failed to fetch ACP Registry",
      );
    }

    const manifest = index.find((entry) => entry.id === existing.registryAgentId);
    if (!manifest) {
      throw new GatewayError(
        404,
        "registry_agent_not_found",
        `Agent "${existing.registryAgentId}" was not found in the ACP Registry`,
      );
    }

    let effectiveDistribution: AcpRegistryDistributionPreference = "auto";
    if (input.distribution) {
      effectiveDistribution = input.distribution;
    } else if (existing.distribution && existing.distribution !== "auto") {
      const existingDistCheck = this.registryClient.resolveHostDistributions(manifest, existing.distribution);
      effectiveDistribution = existingDistCheck.preferred ? existing.distribution : "auto";
    }

    const force = Boolean(input.force);
    const previousVersion = existing.installedVersion ?? null;
    const versionUpdateAvailable = isRegistryVersionUpdateAvailable(previousVersion, manifest.version);
    const resolvedNextDist = this.registryClient.resolveHostDistributions(manifest, effectiveDistribution).preferred;
    if (!resolvedNextDist) {
      throw new GatewayError(
        422,
        "registry_incompatible",
        `No compatible ${effectiveDistribution === "auto" ? "" : `${effectiveDistribution} `}distribution is available for "${manifest.name}" on this host`,
      );
    }
    const distributionChanged = Boolean(existing.distribution && resolvedNextDist !== existing.distribution);
    const binaryMissing = resolveExecutable(existing.command) === null;

    if (!force && !versionUpdateAvailable && !distributionChanged && !binaryMissing) {
      return {
        spec: existing,
        previousVersion,
        currentVersion: existing.installedVersion ?? manifest.version,
        upgraded: false,
      };
    }

    let prepared: PreparedRegistryAgent;
    try {
      prepared = await this.registryClient.prepare(existing.registryAgentId, effectiveDistribution, {
        force: force || binaryMissing,
        refresh: false,
      });
    } catch (err) {
      if (err instanceof GatewayError) throw err;
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("was not found in the ACP Registry")) {
        throw new GatewayError(404, "registry_agent_not_found", message);
      }
      if (message.includes("No compatible")) {
        throw new GatewayError(422, "registry_incompatible", message);
      }
      throw new GatewayError(502, "registry_install_failed", message);
    }

    const existingRow = this.db.select().from(acpAgentConfigs).where(eq(acpAgentConfigs.id, agentId)).get();
    const oldManagedPath = existingRow?.managedInstallPath ?? existing.managedInstallPath ?? null;
    const now = this.now();

    const mergedEnv = normalizeEnv(
      prepared.env || existing.env ? { ...(prepared.env ?? {}), ...(existing.env ?? {}) } : undefined,
    );

    const row: NewAcpAgentConfigRow = {
      id: agentId,
      source: "registry",
      registryAgentId: prepared.registryAgentId,
      label: existing.label,
      description: prepared.description || existing.description,
      iconUrl: prepared.iconUrl ?? existing.iconUrl ?? null,
      command: prepared.command,
      argsJson: JSON.stringify(prepared.args),
      envJson: serializeEnv(mergedEnv),
      enabled: existing.enabled !== false,
      supportsSteering: existing.supportsSteering ?? null,
      distribution: prepared.distribution,
      installedVersion: prepared.version,
      managedInstallPath: prepared.managedInstallPath,
      createdAt: existingRow?.createdAt ?? now,
      updatedAt: now,
    };

    this.upsertRow(row);
    const spec = this.rowToSpec(row as AcpAgentConfigRow)!;
    this.agentById.set(spec.id, spec);

    if (
      oldManagedPath &&
      oldManagedPath !== prepared.managedInstallPath &&
      !this.isManagedPathReferenced(oldManagedPath)
    ) {
      await this.registryClient.uninstallManagedPath(oldManagedPath).catch(() => {});
    }

    return {
      spec,
      previousVersion,
      currentVersion: prepared.version,
      upgraded: true,
    };
  }

  createLocal(input: CreateLocalAgentInput): AgentSpec {
    if (this.agentById.has(input.id)) {
      throw new GatewayError(409, "agent_exists", `Agent "${input.id}" already exists`);
    }

    const now = this.now();
    const row: NewAcpAgentConfigRow = {
      id: input.id,
      source: "local",
      registryAgentId: null,
      iconUrl: null,
      label: input.label,
      description: input.description ?? "",
      command: input.command,
      argsJson: JSON.stringify(input.args ?? []),
      envJson: serializeEnv(input.env),
      enabled: input.enabled ?? true,
      supportsSteering: input.supportsSteering ?? null,
      distribution: null,
      installedVersion: null,
      managedInstallPath: null,
      createdAt: now,
      updatedAt: now,
    };

    this.db.insert(acpAgentConfigs).values(row).run();
    const spec = this.rowToSpec(row as AcpAgentConfigRow)!;
    this.agentById.set(spec.id, spec);
    return spec;
  }

  update(agentId: string, input: UpdateAgentConfigInput): AgentSpec {
    const existing = this.agentById.get(agentId);
    if (!existing) {
      throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
    }

    const existingRow = this.db.select().from(acpAgentConfigs).where(eq(acpAgentConfigs.id, agentId)).get();
    const source = this.builtinById.has(agentId) ? "builtin" : (existing.source ?? "local");
    const nextEnv =
      input.env === null
        ? undefined
        : input.env !== undefined
          ? normalizeEnv(input.env)
          : existing.env;
    const nextSupportsSteering =
      input.supportsSteering !== undefined
        ? input.supportsSteering
        : existing.supportsSteering !== undefined
          ? existing.supportsSteering
          : null;
    const now = this.now();

    const row: NewAcpAgentConfigRow = {
      id: agentId,
      source,
      registryAgentId: existing.registryAgentId ?? existingRow?.registryAgentId ?? null,
      iconUrl: existing.iconUrl ?? existingRow?.iconUrl ?? null,
      label: input.label ?? existing.label,
      description: input.description ?? existing.description,
      command: input.command ?? existing.command,
      argsJson: JSON.stringify(input.args ?? existing.args),
      envJson: serializeEnv(nextEnv),
      enabled: input.enabled !== undefined ? input.enabled : existing.enabled !== false,
      supportsSteering: nextSupportsSteering,
      distribution: input.distribution !== undefined ? input.distribution : (existing.distribution ?? existingRow?.distribution ?? null),
      installedVersion: existing.installedVersion ?? existingRow?.installedVersion ?? null,
      managedInstallPath: existing.managedInstallPath ?? existingRow?.managedInstallPath ?? null,
      createdAt: existingRow?.createdAt ?? now,
      updatedAt: now,
    };

    this.upsertRow(row);
    const spec = this.rowToSpec(row as AcpAgentConfigRow)!;
    this.agentById.set(spec.id, spec);
    return spec;
  }

  async remove(agentId: string): Promise<{ removed: boolean; managedBinaryRemoved: boolean }> {
    const existing = this.agentById.get(agentId);
    if (!existing) {
      throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
    }
    if ((existing.source ?? "builtin") === "builtin") {
      throw new GatewayError(
        409,
        "builtin_agent_cannot_be_removed",
        "Built-in agents cannot be removed; disable them instead",
      );
    }

    this.db.delete(acpAgentConfigs).where(eq(acpAgentConfigs.id, agentId)).run();
    this.agentById.delete(agentId);

    const managedPath = existing.managedInstallPath;
    let managedBinaryRemoved = false;
    if (managedPath && !this.isManagedPathReferenced(managedPath)) {
      managedBinaryRemoved = await this.registryClient.uninstallManagedPath(managedPath);
    }

    return { removed: true, managedBinaryRemoved };
  }

  private hydrateFromDb(): void {
    this.agentById.clear();
    for (const [id, builtin] of this.builtinById) {
      this.agentById.set(id, { ...builtin });
    }

    const rows = this.db.select().from(acpAgentConfigs).orderBy(asc(acpAgentConfigs.createdAt)).all();
    for (const row of rows) {
      if (row.source === "builtin" && !this.builtinById.has(row.id)) {
        this.db.delete(acpAgentConfigs).where(eq(acpAgentConfigs.id, row.id)).run();
        continue;
      }
      const spec = this.rowToSpec(row);
      if (spec) {
        this.agentById.set(spec.id, spec);
      }
    }
  }

  private rowToSpec(row: AcpAgentConfigRow): AgentSpec | null {
    const env = parseEnvJson(row.envJson);
    const args = parseArgsJson(row.argsJson);
    const builtinBase = this.builtinById.get(row.id);

    if (builtinBase) {
      const merged: AgentSpec = {
        ...builtinBase,
        label: row.label,
        description: row.description,
        command: row.command,
        args,
        source: "builtin",
        enabled: row.enabled,
      };
      if (env) {
        merged.env = env;
      } else {
        delete merged.env;
      }
      if (row.supportsSteering !== null) {
        merged.supportsSteering = row.supportsSteering;
      }
      return merged;
    }

    if (row.source === "builtin") {
      return null;
    }

    return {
      id: row.id,
      label: row.label,
      description: row.description,
      command: row.command,
      args,
      ...(env ? { env } : {}),
      ...(row.supportsSteering !== null ? { supportsSteering: row.supportsSteering } : {}),
      source: row.source,
      registryAgentId: row.registryAgentId,
      iconUrl: row.iconUrl,
      enabled: row.enabled,
      distribution: row.distribution,
      installedVersion: row.installedVersion,
      managedInstallPath: row.managedInstallPath,
    };
  }

  private upsertRow(row: NewAcpAgentConfigRow): void {
    this.db
      .insert(acpAgentConfigs)
      .values(row)
      .onConflictDoUpdate({
        target: acpAgentConfigs.id,
        set: {
          source: row.source,
          registryAgentId: row.registryAgentId,
          label: row.label,
          description: row.description,
          iconUrl: row.iconUrl,
          command: row.command,
          argsJson: row.argsJson,
          envJson: row.envJson,
          enabled: row.enabled,
          supportsSteering: row.supportsSteering,
          distribution: row.distribution,
          installedVersion: row.installedVersion,
          managedInstallPath: row.managedInstallPath,
          updatedAt: row.updatedAt,
        },
      })
      .run();
  }

  private assertRegistryInstallTargetAvailable(targetId: string): void {
    const existing = this.agentById.get(targetId);
    if (existing && (existing.source ?? "builtin") !== "registry") {
      throw new GatewayError(
        409,
        "agent_exists",
        `Agent "${targetId}" already exists as a ${existing.source ?? "builtin"} harness`,
      );
    }
  }

  private findInstalledRegistryAgent(
    registryAgentId: string,
  ): { agentId: string; enabled: boolean; installedVersion: string | null } | null {
    let fallback: { agentId: string; enabled: boolean; installedVersion: string | null } | null = null;
    for (const spec of this.agentById.values()) {
      if (spec.registryAgentId !== registryAgentId) continue;
      const entry = {
        agentId: spec.id,
        enabled: spec.enabled !== false,
        installedVersion: spec.installedVersion ?? null,
      };
      if (spec.id === registryAgentId) return entry;
      if (!fallback || (!fallback.enabled && entry.enabled)) {
        fallback = entry;
      }
    }
    return fallback;
  }

  private isManagedPathReferenced(managedInstallPath: string): boolean {
    for (const spec of this.agentById.values()) {
      if (spec.managedInstallPath === managedInstallPath) return true;
    }
    return false;
  }
}
