import fsSync from "node:fs";
import path from "node:path";
import { FEATURE_RE } from "@speckit-studio/specify-cli";
import { PROJECT_ID_RE } from "../projects/project-registry.service.js";
import {
  CONTROL_CHARS_RE,
  MAX_LABEL_LEN,
  MAX_RETAINED_SHARES_PER_FEATURE,
  SHARE_ID_RE,
  SHARE_TOKEN_RE,
  TOKEN_HASH_RE,
  deriveShareStatus,
  type PersistedFeatureShare,
  type PersistedSharesFile,
} from "./shares.schemas.js";

function isIsoString(v: unknown): v is string {
  return typeof v === "string" && Number.isFinite(Date.parse(v));
}

export function loadSharesFile(persistPath: string, target: Map<string, PersistedFeatureShare>): void {
  if (!fsSync.existsSync(persistPath)) return;
  try {
    const parsed = JSON.parse(fsSync.readFileSync(persistPath, "utf8")) as PersistedSharesFile;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.shares)) return;
    const nowMs = Date.now();
    for (const s of parsed.shares) {
      if (!s || typeof s !== "object") continue;
      if (typeof s.id !== "string" || !SHARE_ID_RE.test(s.id)) continue;
      if (typeof s.projectId !== "string" || !PROJECT_ID_RE.test(s.projectId)) continue;
      if (typeof s.feature !== "string" || !FEATURE_RE.test(s.feature)) continue;
      if (typeof s.tokenHash !== "string" || !TOKEN_HASH_RE.test(s.tokenHash)) continue;
      if (typeof s.createdByKeyId !== "string" || !s.createdByKeyId) continue;
      if (typeof s.createdByKeyName !== "string" || !s.createdByKeyName) continue;
      if (!isIsoString(s.createdAt) || !isIsoString(s.updatedAt)) continue;
      if (s.expiresAt !== null && !isIsoString(s.expiresAt)) continue;
      if (s.revokedAt !== null && !isIsoString(s.revokedAt)) continue;

      const label =
        typeof s.label === "string" &&
        s.label.trim().length > 0 &&
        s.label.trim().length <= MAX_LABEL_LEN &&
        !CONTROL_CHARS_RE.test(s.label.trim())
          ? s.label.trim()
          : undefined;

      const status = deriveShareStatus({ revokedAt: s.revokedAt, expiresAt: s.expiresAt }, nowMs);
      const token =
        status === "active" && typeof s.token === "string" && SHARE_TOKEN_RE.test(s.token)
          ? s.token
          : undefined;

      target.set(s.id, {
        id: s.id,
        projectId: s.projectId,
        feature: s.feature,
        ...(label ? { label } : {}),
        tokenHash: s.tokenHash,
        ...(token ? { token } : {}),
        createdByKeyId: s.createdByKeyId,
        createdByKeyName: s.createdByKeyName,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
      });
    }
  } catch {
    /* ignore corrupt state file */
  }
}

export function pruneSharesForFeature(
  shares: Map<string, PersistedFeatureShare>,
  projectId: string,
  feature: string,
  nowMs = Date.now(),
): void {
  const matching = [...shares.values()].filter((s) => s.projectId === projectId && s.feature === feature);
  if (matching.length <= MAX_RETAINED_SHARES_PER_FEATURE) return;

  const inactive = matching
    .filter((s) => deriveShareStatus(s, nowMs) !== "active")
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  let excess = matching.length - MAX_RETAINED_SHARES_PER_FEATURE;
  for (const item of inactive) {
    if (excess <= 0) break;
    shares.delete(item.id);
    excess -= 1;
  }
}

export function saveSharesFile(persistPath: string, shares: Map<string, PersistedFeatureShare>): void {
  const dir = path.dirname(persistPath);
  fsSync.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const nowMs = Date.now();
  const payload: PersistedSharesFile = {
    version: 1,
    shares: [...shares.values()]
      .map((s) => {
        if (deriveShareStatus(s, nowMs) !== "active" && s.token !== undefined) {
          const { token: _dropped, ...rest } = s;
          return rest;
        }
        return s;
      })
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
  const tmp = `${persistPath}.${process.pid}.${Date.now()}.tmp`;
  fsSync.writeFileSync(tmp, JSON.stringify(payload, null, 2) + "\n", { mode: 0o600 });
  fsSync.chmodSync(tmp, 0o600);
  fsSync.renameSync(tmp, persistPath);
}
