import { z } from "zod";

/** Origin of a configured ACP harness in Spec Kit Studio. */
export const acpAgentSourceSchema = z.enum(["builtin", "registry", "local"]);
export type AcpAgentSource = z.infer<typeof acpAgentSourceSchema>;

/** Supported distribution formats published by the official ACP Registry. */
export const acpRegistryDistributionSchema = z.enum(["binary", "npx", "uvx"]);
export type AcpRegistryDistribution = z.infer<typeof acpRegistryDistributionSchema>;

export const acpRegistryDistributionPreferenceSchema = z.enum(["auto", "binary", "npx", "uvx"]);
export type AcpRegistryDistributionPreference = z.infer<typeof acpRegistryDistributionPreferenceSchema>;

export const acpAgentIdSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "Agent ID must start with a lowercase letter or digit (max 64 chars)");

export const acpEnvRecordSchema = z
  .record(
    z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/, "Invalid environment variable name"),
    z.string().max(4096),
  )
  .refine((obj) => Object.keys(obj).length <= 64, "At most 64 environment variables allowed");

/** Search result returned from `GET /v1/acp/registry/search`. */
export const acpRegistrySearchEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  iconUrl: z.string().nullable(),
  website: z.string().nullable(),
  repository: z.string().nullable(),
  authors: z.array(z.string()),
  distributions: z.array(acpRegistryDistributionSchema),
  preferredDistribution: acpRegistryDistributionSchema.nullable(),
  compatible: z.boolean(),
  installed: z.boolean(),
  installedAgentId: z.string().nullable(),
  installedVersion: z.string().nullable().optional().default(null),
  updateAvailable: z.boolean().optional().default(false),
  enabled: z.boolean(),
});
export type AcpRegistrySearchEntry = z.infer<typeof acpRegistrySearchEntrySchema>;

/** Request body for `POST /v1/acp/agents/registry/install`. */
export const installRegistryAgentInputSchema = z.object({
  registryAgentId: acpAgentIdSchema,
  /** Optional custom Studio agent ID (defaults to `registryAgentId`). */
  id: acpAgentIdSchema.optional(),
  label: z.string().trim().min(1).max(120).optional(),
  distribution: acpRegistryDistributionPreferenceSchema.optional().default("auto"),
  env: acpEnvRecordSchema.optional(),
  enabled: z.boolean().optional().default(true),
});
export type InstallRegistryAgentInput = z.infer<typeof installRegistryAgentInputSchema>;

/** Request body for `POST /v1/acp/agents/:agentId/upgrade`. */
export const upgradeRegistryAgentInputSchema = z.object({
  /** Optional distribution preference override (defaults to existing agent distribution, falling back to `"auto"`). */
  distribution: acpRegistryDistributionPreferenceSchema.optional(),
  /** Force re-downloading/reinstalling even when already on the latest registry version. */
  force: z.boolean().optional(),
});
export type UpgradeRegistryAgentInput = z.infer<typeof upgradeRegistryAgentInputSchema>;

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_RE = /^v?([0-9]+)\.([0-9]+)\.([0-9]+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC_ID_RE = /^[0-9]+$/;

function parseSemver(raw: string): ParsedSemver | null {
  const match = SEMVER_RE.exec(raw.trim());
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split(".") : [],
  };
}

/**
 * Compares two ACP Registry version strings per SemVer 2.0.0 when both parse as SemVer,
 * returning `< 0` if `a < b`, `0` if equal, or `> 0` if `a > b`.
 * Returns `null` when either string is not SemVer.
 */
export function compareRegistryVersions(a: string, b: string): number | null {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;

  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i += 1) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;

    const aNum = NUMERIC_ID_RE.test(ai);
    const bNum = NUMERIC_ID_RE.test(bi);
    if (aNum && bNum) return Number(ai) - Number(bi);
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

/**
 * Returns `true` when `latestVersion` represents an available upgrade over `installedVersion`.
 * Missing installed versions are treated as upgradeable; non-SemVer versions compare by trimmed equality.
 */
export function isRegistryVersionUpdateAvailable(
  installedVersion: string | null | undefined,
  latestVersion: string | null | undefined,
): boolean {
  const latest = latestVersion?.trim();
  if (!latest) return false;
  const installed = installedVersion?.trim();
  if (!installed) return true;

  const cmp = compareRegistryVersions(installed, latest);
  if (cmp !== null) return cmp < 0;
  return installed.replace(/^v/i, "") !== latest.replace(/^v/i, "");
}

/** Request body for `POST /v1/acp/agents` (custom local ACP command). */
export const createLocalAgentInputSchema = z.object({
  id: acpAgentIdSchema,
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().default(""),
  command: z.string().trim().min(1).max(512),
  args: z.array(z.string().max(512)).max(64).optional().default([]),
  env: acpEnvRecordSchema.optional(),
  supportsSteering: z.boolean().optional(),
  enabled: z.boolean().optional().default(true),
});
export type CreateLocalAgentInput = z.infer<typeof createLocalAgentInputSchema>;

/** Request body for `PATCH /v1/acp/agents/:agentId`. */
export const updateAgentConfigInputSchema = z
  .object({
    enabled: z.boolean().optional(),
    label: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    command: z.string().trim().min(1).max(512).optional(),
    args: z.array(z.string().max(512)).max(64).optional(),
    env: acpEnvRecordSchema.nullable().optional(),
    supportsSteering: z.boolean().optional(),
    distribution: acpRegistryDistributionPreferenceSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "At least one field must be provided");
export type UpdateAgentConfigInput = z.infer<typeof updateAgentConfigInputSchema>;
