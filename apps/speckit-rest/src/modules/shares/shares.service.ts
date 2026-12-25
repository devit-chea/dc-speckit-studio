import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { HttpException, Inject, Injectable } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { getStorageToken, type ThrottlerStorage } from "@nestjs/throttler";
import { parseTasksMarkdown, type TasksSummary } from "@speckit-studio/specify-cli";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";
import { ApiError, badRequest, notFound } from "../../common/errors.js";
import type { ApiKeyIdentity } from "../../common/types.js";
import { sha256Digest } from "../auth/auth.helpers.js";
import { ProjectRegistry } from "../projects/project-registry.service.js";
import {
  MAX_FILE_BYTES,
  realpathLoose,
  requireInitialized,
  resolveFeatureDir,
  resolveFeatureFile,
  within,
} from "../sdd/sdd-parsers.js";
import { TelemetryContext } from "../telemetry/telemetry-context.service.js";
import { loadSharesFile, pruneSharesForFeature, saveSharesFile } from "./shares-fs.js";
import {
  MAX_ACTIVE_SHARES_PER_FEATURE,
  SHARE_TOKEN_RE,
  deriveShareStatus,
  generateShareId,
  generateShareToken,
  hashShareToken,
  type CreateFeatureShareBody,
  type FeatureShareInfo,
  type PersistedFeatureShare,
} from "./shares.schemas.js";

const RATE_LIMIT_WINDOW_MS = 60_000;

async function listFeatureFiles(baseDir: string): Promise<string[]> {
  const baseReal = await realpathLoose(baseDir);
  const out: string[] = [];
  async function walk(dir: string, prefix: string): Promise<void> {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      const real = await realpathLoose(full);
      if (!within(baseReal, real)) continue;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(full, rel);
      else if (e.isFile()) out.push(rel);
    }
  }
  await walk(baseDir, "");
  return out.sort();
}

@Injectable()
export class SharesService {
  protected readonly shares = new Map<string, PersistedFeatureShare>();
  private readonly persistPath: string | undefined;

  constructor(
    @Inject(APP_CONFIG_KEY) protected readonly config: Config,
    @Inject(ProjectRegistry) protected readonly projects: ProjectRegistry,
    @Inject(TelemetryContext) protected readonly telemetry: TelemetryContext,
    @Inject(getStorageToken()) private readonly throttlerStorage: ThrottlerStorage,
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
  ) {
    this.persistPath = config.stateDir ? path.resolve(path.join(config.stateDir, "shares.json")) : undefined;
    if (this.persistPath) {
      loadSharesFile(this.persistPath, this.shares);
    }
  }

  protected save(projectId?: string, feature?: string, nowMs = Date.now()): void {
    if (projectId && feature) {
      pruneSharesForFeature(this.shares, projectId, feature, nowMs);
    }
    if (!this.persistPath) return;
    saveSharesFile(this.persistPath, this.shares);
  }

  protected shareUnavailableError(): ApiError {
    return new ApiError(404, "share_unavailable", "This shared view is unavailable or has expired");
  }

  protected toShareInfo(record: PersistedFeatureShare, nowMs = Date.now()): FeatureShareInfo {
    const status = deriveShareStatus(record, nowMs);
    return {
      id: record.id,
      projectId: record.projectId,
      feature: record.feature,
      label: record.label ?? null,
      status,
      token: status === "active" ? (record.token ?? null) : null,
      createdBy: { keyId: record.createdByKeyId, name: record.createdByKeyName },
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      expiresAt: record.expiresAt,
      revokedAt: record.revokedAt,
    };
  }

  protected countActiveShares(projectId: string, feature: string, nowMs = Date.now()): number {
    let count = 0;
    for (const s of this.shares.values()) {
      if (s.projectId === projectId && s.feature === feature && deriveShareStatus(s, nowMs) === "active") {
        count += 1;
      }
    }
    return count;
  }

  protected ensureWithinActiveLimit(projectId: string, feature: string, nowMs = Date.now()): void {
    if (this.countActiveShares(projectId, feature, nowMs) >= MAX_ACTIVE_SHARES_PER_FEATURE) {
      throw new ApiError(
        409,
        "share_limit_exceeded",
        `Maximum of ${MAX_ACTIVE_SHARES_PER_FEATURE} active share links per feature reached; revoke unused links first`,
      );
    }
  }

  /** Constant-time SHA-256 lookup across all persisted share records without early-exit timing leaks. */
  protected findByTokenConstantTime(rawToken: string | undefined): PersistedFeatureShare | null {
    if (!rawToken || !SHARE_TOKEN_RE.test(rawToken)) {
      return null;
    }
    const candidate = sha256Digest(rawToken);
    let matched: PersistedFeatureShare | null = null;
    for (const record of this.shares.values()) {
      const expected = Buffer.from(record.tokenHash, "hex");
      if (expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate)) {
        matched = record;
      }
    }
    return matched;
  }

  /** Sliding-window IP rate limit for unauthenticated `/v1/shared/*` routes. */
  async enforcePublicRateLimit(clientIp: string, res: unknown): Promise<void> {
    if (this.config.rateLimit <= 0) return;
    const key = `share-ip:${clientIp || "unknown"}`;
    const record = await this.throttlerStorage.increment(
      key,
      RATE_LIMIT_WINDOW_MS,
      this.config.rateLimit,
      0,
      "default",
    );
    if (record.isBlocked) {
      const retryAfterSec = Math.max(1, record.timeToBlockExpire || record.timeToExpire);
      this.adapterHost.httpAdapter?.setHeader(res, "Retry-After", String(retryAfterSec));
      throw new HttpException("Rate limit exceeded; retry later", 429);
    }
  }

  async listShares(projectId: string, feature: string) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);

    this.telemetry.setMeta({ action: "share.list", project: projectId, feature });

    const nowMs = Date.now();
    const shares = [...this.shares.values()]
      .filter((s) => s.projectId === projectId && s.feature === feature)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((s) => this.toShareInfo(s, nowMs));

    return { ok: true as const, project: projectId, feature, shares };
  }

  async createShare(projectId: string, feature: string, body: CreateFeatureShareBody, actor: ApiKeyIdentity) {
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);

    const nowMs = Date.now();
    this.ensureWithinActiveLimit(projectId, feature, nowMs);

    const id = generateShareId();
    const token = generateShareToken();
    const tokenHash = hashShareToken(token);
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt =
      typeof body.expiresInHours === "number"
        ? new Date(nowMs + body.expiresInHours * 3_600_000).toISOString()
        : null;

    const record: PersistedFeatureShare = {
      id,
      projectId,
      feature,
      ...(body.label ? { label: body.label } : {}),
      tokenHash,
      token,
      createdByKeyId: actor.keyId,
      createdByKeyName: actor.name,
      createdAt: nowIso,
      updatedAt: nowIso,
      expiresAt,
      revokedAt: null,
    };

    this.shares.set(id, record);
    this.save(projectId, feature, nowMs);
    this.telemetry.setMeta({ action: "share.create", project: projectId, feature, shareId: id });

    return { ok: true as const, share: this.toShareInfo(record, nowMs) };
  }

  async revokeShare(projectId: string, feature: string, shareId: string, confirmed: boolean) {
    if (!confirmed) {
      throw new ApiError(400, "confirmation_required", "Revoking a share link requires confirm=true");
    }
    const projectDir = await this.projects.resolve(projectId);
    await requireInitialized(projectDir);
    await resolveFeatureDir(projectDir, feature);

    const record = this.shares.get(shareId);
    if (!record || record.projectId !== projectId || record.feature !== feature) {
      throw notFound(`Share link "${shareId}" not found for feature "${feature}"`);
    }

    const nowMs = Date.now();
    if (record.revokedAt === null) {
      const nowIso = new Date(nowMs).toISOString();
      record.revokedAt = nowIso;
      record.updatedAt = nowIso;
      delete record.token;
      this.save(projectId, feature, nowMs);
    }

    this.telemetry.setMeta({ action: "share.revoke", project: projectId, feature, shareId: record.id });
    return { ok: true as const, share: this.toShareInfo(record, nowMs) };
  }

  private async resolveActiveShare(rawToken: string | undefined): Promise<{
    record: PersistedFeatureShare;
    featureDir: string;
  }> {
    const record = this.findByTokenConstantTime(rawToken);
    if (!record) {
      this.telemetry.setMeta({ action: "share.denied" });
      throw this.shareUnavailableError();
    }
    if (deriveShareStatus(record) !== "active") {
      this.telemetry.setMeta({
        action: "share.denied",
        project: record.projectId,
        feature: record.feature,
        shareId: record.id,
      });
      throw this.shareUnavailableError();
    }

    try {
      const projectDir = await this.projects.resolve(record.projectId);
      await requireInitialized(projectDir);
      const featureDir = await resolveFeatureDir(projectDir, record.feature);
      return { record, featureDir };
    } catch {
      this.telemetry.setMeta({
        action: "share.denied",
        project: record.projectId,
        feature: record.feature,
        shareId: record.id,
      });
      throw this.shareUnavailableError();
    }
  }

  async getSharedFeature(rawToken: string | undefined) {
    const { record, featureDir } = await this.resolveActiveShare(rawToken);
    const files = await listFeatureFiles(featureDir);
    let tasks: TasksSummary | null = null;
    if (files.includes("tasks.md")) {
      try {
        const content = await fs.readFile(path.join(featureDir, "tasks.md"), "utf8");
        tasks = parseTasksMarkdown(content);
      } catch {
        tasks = null;
      }
    }
    const defaultFile = files.includes("spec.md") ? "spec.md" : (files[0] ?? null);
    this.telemetry.setMeta({
      action: "share.read",
      project: record.projectId,
      feature: record.feature,
      shareId: record.id,
    });
    return {
      ok: true as const,
      shared: {
        projectName: record.projectId,
        feature: record.feature,
        label: record.label ?? null,
        expiresAt: record.expiresAt,
        files,
        defaultFile,
        tasks,
      },
    };
  }

  async readSharedFeatureFile(rawToken: string | undefined, rawPath: string) {
    const { record, featureDir } = await this.resolveActiveShare(rawToken);
    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(rawPath);
    } catch {
      throw badRequest("Invalid file path");
    }
    const cleanRel = decodedPath.replace(/^\/+/, "");
    const resolvedFile = await resolveFeatureFile(featureDir, cleanRel);

    try {
      const st = await fs.stat(resolvedFile);
      if (!st.isFile()) throw notFound("Document not found in shared feature");
      if (st.size > MAX_FILE_BYTES) {
        throw new ApiError(413, "file_too_large", `File exceeds ${MAX_FILE_BYTES} bytes`);
      }
      const content = await fs.readFile(resolvedFile, "utf8");
      this.telemetry.setMeta({
        action: "share.read_file",
        project: record.projectId,
        feature: record.feature,
        shareId: record.id,
      });
      return { ok: true as const, feature: record.feature, path: cleanRel, content };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw notFound("Document not found in shared feature");
    }
  }
}
