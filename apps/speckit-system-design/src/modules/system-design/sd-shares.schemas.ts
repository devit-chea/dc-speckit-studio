import crypto from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { badRequest } from "../../common/errors.js";

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;

export const MAX_ACTIVE_SHARES_PER_PROJECT = 50;
export const VIEWER_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const MAX_EXPIRY_HOURS = 8760;
export const MIN_PASSWORD_LENGTH = 6;
export const MAX_PASSWORD_LENGTH = 128;

export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
export const SHARE_ID_RE = /^sdsh_[a-f0-9]{16}$/;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export type SdCanvasShareStatus = "active" | "expired" | "revoked";

export interface SdCanvasShareInfo {
  id: string;
  projectId: string;
  defaultViewId: string | null;
  defaultViewName: string | null;
  label: string | null;
  status: SdCanvasShareStatus;
  isPasswordProtected: boolean;
  token: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export const shareIdSchema = z
  .string()
  .trim()
  .regex(SHARE_ID_RE, "Invalid share link identifier");

export const createSdShareSchema = z
  .object({
    label: z
      .string()
      .max(120, "Label must be at most 120 characters")
      .transform((v) => v.trim())
      .optional()
      .nullable(),
    defaultViewId: z.string().trim().min(1).max(128).optional().nullable(),
    expiresInHours: z
      .number()
      .finite()
      .min(1, "Expiration must be at least 1 hour")
      .max(MAX_EXPIRY_HOURS, `Expiration cannot exceed ${MAX_EXPIRY_HOURS} hours`)
      .optional()
      .nullable(),
    expiresAt: z.string().trim().min(1).max(64).optional().nullable(),
    password: z
      .string()
      .max(MAX_PASSWORD_LENGTH, `Password must be at most ${MAX_PASSWORD_LENGTH} characters`)
      .optional()
      .nullable(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.expiresInHours != null && val.expiresAt != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["expiresAt"],
        message: "Specify either expiresInHours or expiresAt, not both",
      });
    }
    if (val.password !== undefined && val.password !== null) {
      if (val.password.trim().length === 0 || val.password.length < MIN_PASSWORD_LENGTH) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["password"],
          message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
        });
      }
    }
  });

export type CreateSdShareInput = z.infer<typeof createSdShareSchema>;

export const unlockSdShareSchema = z
  .object({
    password: z.string().min(1, "Password is required").max(MAX_PASSWORD_LENGTH),
  })
  .strict();

export type UnlockSdShareInput = z.infer<typeof unlockSdShareSchema>;

export function resolveShareExpiresAt(input: CreateSdShareInput, nowMs = Date.now()): string | null {
  if (typeof input.expiresInHours === "number") {
    return new Date(nowMs + input.expiresInHours * 3_600_000).toISOString();
  }
  if (typeof input.expiresAt === "string") {
    const parsed = Date.parse(input.expiresAt);
    if (!Number.isFinite(parsed)) {
      throw badRequest("validation_error", "expiresAt must be a valid ISO-8601 timestamp");
    }
    if (parsed <= nowMs) {
      throw badRequest("validation_error", "Expiration timestamp must be in the future");
    }
    const maxFutureMs = nowMs + MAX_EXPIRY_HOURS * 3_600_000;
    if (parsed > maxFutureMs) {
      throw badRequest("validation_error", `Expiration timestamp cannot be more than ${MAX_EXPIRY_HOURS} hours in the future`);
    }
    return new Date(parsed).toISOString();
  }
  return null;
}

export function generateShareId(): string {
  return `sdsh_${crypto.randomBytes(8).toString("hex")}`;
}

export function generateSessionId(): string {
  return `sdss_${crypto.randomBytes(8).toString("hex")}`;
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashTokenHex(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest("hex");
}

export function hashTokenBuffer(rawToken: string): Buffer {
  return crypto.createHash("sha256").update(rawToken, "utf8").digest();
}

export function timingSafeHexEquals(hexA: string, digestB: Buffer): boolean {
  const bufA = Buffer.from(hexA, "hex");
  return bufA.length === digestB.length && crypto.timingSafeEqual(bufA, digestB);
}

export async function hashSharePassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

export async function verifySharePassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4] ?? "";
  const expectedHex = parts[5] ?? "";
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
  if (!saltHex || !expectedHex) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(expectedHex, "hex");
  if (salt.length === 0 || expected.length === 0) return false;

  const derived = await scryptAsync(password, salt, expected.length, { N, r, p });
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

export function deriveShareStatus(
  record: { revokedAt: string | null; expiresAt: string | null },
  nowMs = Date.now(),
): SdCanvasShareStatus {
  if (record.revokedAt !== null) return "revoked";
  if (record.expiresAt !== null) {
    const expMs = Date.parse(record.expiresAt);
    if (Number.isFinite(expMs) && nowMs >= expMs) return "expired";
  }
  return "active";
}
