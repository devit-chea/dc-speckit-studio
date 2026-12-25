import crypto from "node:crypto";
import { z } from "zod";
import { optionalBodyObject } from "../../common/zod-validation.pipe.js";
import { sha256Digest } from "../auth/auth.helpers.js";

export const SHARE_ID_RE = /^shr_[0-9a-f]{16}$/;
export const SHARE_TOKEN_RE = /^fs_[A-Za-z0-9_-]{43}$/;
export const TOKEN_HASH_RE = /^[0-9a-f]{64}$/;
export const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

export const MAX_LABEL_LEN = 100;
export const MIN_EXPIRES_HOURS = 1;
export const MAX_EXPIRES_HOURS = 8760;
export const MAX_ACTIVE_SHARES_PER_FEATURE = 50;
export const MAX_RETAINED_SHARES_PER_FEATURE = 200;

export type ShareStatus = "active" | "expired" | "revoked";

export interface PersistedFeatureShare {
  id: string;
  projectId: string;
  feature: string;
  label?: string;
  tokenHash: string;
  token?: string;
  createdByKeyId: string;
  createdByKeyName: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface PersistedSharesFile {
  version: 1;
  shares: PersistedFeatureShare[];
}

export interface FeatureShareInfo {
  id: string;
  projectId: string;
  feature: string;
  label: string | null;
  status: ShareStatus;
  token: string | null;
  createdBy: { keyId: string; name: string };
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export function generateShareId(): string {
  return `shr_${crypto.randomBytes(8).toString("hex")}`;
}

export function generateShareToken(): string {
  return `fs_${crypto.randomBytes(32).toString("base64url")}`;
}

export function hashShareToken(rawToken: string): string {
  return sha256Digest(rawToken).toString("hex");
}

export function deriveShareStatus(record: Pick<PersistedFeatureShare, "revokedAt" | "expiresAt">, nowMs = Date.now()): ShareStatus {
  if (record.revokedAt !== null) return "revoked";
  if (record.expiresAt !== null) {
    const expMs = Date.parse(record.expiresAt);
    if (!Number.isFinite(expMs) || expMs <= nowMs) return "expired";
  }
  return "active";
}

export const createFeatureShareSchema = optionalBodyObject({
  label: z
    .string({ error: '"label" must be a string' })
    .transform((v) => v.trim())
    .refine((v) => v.length >= 1 && v.length <= MAX_LABEL_LEN, `"label" must be 1..${MAX_LABEL_LEN} characters`)
    .refine((v) => !CONTROL_CHARS_RE.test(v), '"label" must not contain ASCII control characters')
    .optional(),
  expiresInHours: z
    .number({ error: '"expiresInHours" must be an integer' })
    .int('"expiresInHours" must be an integer')
    .min(MIN_EXPIRES_HOURS, `"expiresInHours" must be at least ${MIN_EXPIRES_HOURS}`)
    .max(MAX_EXPIRES_HOURS, `"expiresInHours" must be at most ${MAX_EXPIRES_HOURS}`)
    .nullable()
    .optional(),
});

export type CreateFeatureShareBody = z.infer<typeof createFeatureShareSchema>;

const boolish = z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]);

export const revokeShareQuerySchema = optionalBodyObject({
  confirm: boolish.optional(),
});

export type RevokeShareQuery = z.infer<typeof revokeShareQuerySchema>;
