import { Inject, Injectable } from "@nestjs/common";
import { AuditLogService } from "../../common/audit-log.service.js";
import { ApiError, badRequest, conflict, notFound } from "../../common/errors.js";
import { SdModelService } from "./sd-model.service.js";
import { SdProjectRepository } from "./sd-project.repository.js";
import { SdShareRateLimiter } from "./sd-share-rate-limiter.js";
import { SdSharesRepository, type SdCanvasShareRow } from "./sd-shares.repository.js";
import {
  MAX_ACTIVE_SHARES_PER_PROJECT,
  VIEWER_SESSION_TTL_MS,
  deriveShareStatus,
  generateOpaqueToken,
  generateSessionId,
  generateShareId,
  hashSharePassword,
  hashTokenHex,
  resolveShareExpiresAt,
  verifySharePassword,
  type CreateSdShareInput,
  type SdCanvasShareInfo,
} from "./sd-shares.schemas.js";
import { SdValidatorService } from "./sd-validator.service.js";
import { SdViewRepository } from "./sd-view.repository.js";
import type { CanonicalSystemDesignDocument, SdDiagnostic } from "./sd.types.js";

export type SharedCanvasAccessResult =
  | {
      ok: true;
      access: "password_required";
      share: {
        isPasswordProtected: true;
      };
    }
  | {
      ok: true;
      access: "granted";
      share: {
        id: string;
        label: string | null;
        defaultViewId: string | null;
        expiresAt: string | null;
        isPasswordProtected: boolean;
      };
      model: CanonicalSystemDesignDocument;
      diagnostics: SdDiagnostic[];
    };

export interface UnlockShareResult {
  ok: true;
  sessionToken: string;
  expiresAt: string;
}

@Injectable()
export class SdSharesService {
  constructor(
    @Inject(SdSharesRepository) private readonly sharesRepo: SdSharesRepository,
    @Inject(SdProjectRepository) private readonly projectsRepo: SdProjectRepository,
    @Inject(SdViewRepository) private readonly viewsRepo: SdViewRepository,
    @Inject(SdModelService) private readonly modelService: SdModelService,
    @Inject(SdValidatorService) private readonly validator: SdValidatorService,
    @Inject(SdShareRateLimiter) private readonly rateLimiter: SdShareRateLimiter,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  private shareUnavailableError(): ApiError {
    return new ApiError(404, "share_unavailable", "This shared canvas is unavailable or has expired");
  }

  private rateLimitError(retryAfterSeconds: number, message: string): ApiError {
    return new ApiError(429, "rate_limit_exceeded", message, { retryAfterSeconds });
  }

  private toShareInfo(row: SdCanvasShareRow, nowMs = Date.now()): SdCanvasShareInfo {
    const status = deriveShareStatus(row, nowMs);
    if (status === "expired" && row.tokenValue !== null) {
      this.sharesRepo.clearTokenValue(row.id, new Date(nowMs).toISOString());
    }
    return {
      id: row.id,
      projectId: row.projectId,
      defaultViewId: row.defaultViewId,
      defaultViewName: row.defaultViewName,
      label: row.label,
      status,
      isPasswordProtected: row.passwordHash !== null,
      token: status === "active" ? row.tokenValue : null,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
    };
  }

  private requireProject(projectId: string): void {
    const project = this.projectsRepo.findRowById(projectId);
    if (!project) {
      throw notFound("project_not_found", `System Design project "${projectId}" not found.`);
    }
  }

  listShares(projectId: string): { ok: true; projectId: string; shares: SdCanvasShareInfo[] } {
    this.requireProject(projectId);
    const nowMs = Date.now();
    const rows = this.sharesRepo.listByProject(projectId);
    return {
      ok: true,
      projectId,
      shares: rows.map((row) => this.toShareInfo(row, nowMs)),
    };
  }

  async createShare(
    projectId: string,
    input: CreateSdShareInput,
    actor = "api-key",
  ): Promise<{ ok: true; share: SdCanvasShareInfo }> {
    this.requireProject(projectId);

    const nowMs = Date.now();
    const activeCount = this.sharesRepo.countActiveByProject(projectId, nowMs);
    if (activeCount >= MAX_ACTIVE_SHARES_PER_PROJECT) {
      throw conflict(
        "share_limit_exceeded",
        `Maximum of ${MAX_ACTIVE_SHARES_PER_PROJECT} active share links per project reached; revoke unused links first`,
      );
    }

    const expiresAt = resolveShareExpiresAt(input, nowMs);

    let defaultViewId: string | null = null;
    if (input.defaultViewId) {
      if (!this.sharesRepo.viewExistsInProject(projectId, input.defaultViewId)) {
        throw badRequest("validation_error", `View "${input.defaultViewId}" does not belong to project "${projectId}"`);
      }
      defaultViewId = input.defaultViewId;
    } else {
      const views = this.viewsRepo.loadViews(projectId);
      defaultViewId = views[0]?.id ?? null;
    }

    const label = input.label && input.label.length > 0 ? input.label : null;
    const passwordHash =
      typeof input.password === "string" && input.password.length > 0
        ? await hashSharePassword(input.password)
        : null;

    const id = generateShareId();
    const rawToken = generateOpaqueToken();
    const tokenHash = hashTokenHex(rawToken);
    const nowIso = new Date(nowMs).toISOString();

    const row = this.sharesRepo.insertShare({
      id,
      projectId,
      defaultViewId,
      label,
      tokenHash,
      tokenValue: rawToken,
      passwordHash,
      createdBy: actor,
      expiresAt,
      nowIso,
    });

    this.audit.record("sd.share.created", {
      projectId,
      shareId: id,
      defaultViewId,
      isPasswordProtected: passwordHash !== null,
      hasExpiry: expiresAt !== null,
      actor,
    });

    return { ok: true, share: this.toShareInfo(row, nowMs) };
  }

  revokeShare(
    projectId: string,
    shareId: string,
    confirmed: boolean,
    actor = "api-key",
  ): { ok: true; share: SdCanvasShareInfo } {
    if (!confirmed) {
      throw badRequest("confirmation_required", "Revoking a share link requires confirm=true");
    }
    this.requireProject(projectId);

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const updated = this.sharesRepo.revokeShareTransactional(projectId, shareId, nowIso);
    if (!updated) {
      throw notFound("share_not_found", `Share link "${shareId}" not found for project "${projectId}"`);
    }

    this.audit.record("sd.share.revoked", {
      projectId,
      shareId: updated.id,
      actor,
    });

    return { ok: true, share: this.toShareInfo(updated, nowMs) };
  }

  private resolveActiveShareForPublic(rawToken: string | undefined, nowMs = Date.now()): SdCanvasShareRow {
    const row = this.sharesRepo.findByTokenConstantTime(rawToken);
    if (!row) {
      this.audit.record("sd.share.denied", { outcome: "not_found" });
      throw this.shareUnavailableError();
    }

    const status = deriveShareStatus(row, nowMs);
    if (status !== "active") {
      if (status === "expired" && row.tokenValue !== null) {
        this.sharesRepo.clearTokenValue(row.id, new Date(nowMs).toISOString());
      }
      this.audit.record("sd.share.denied", {
        projectId: row.projectId,
        shareId: row.id,
        outcome: status,
      });
      throw this.shareUnavailableError();
    }

    if (!this.projectsRepo.findRowById(row.projectId)) {
      this.audit.record("sd.share.denied", {
        projectId: row.projectId,
        shareId: row.id,
        outcome: "not_found",
      });
      throw this.shareUnavailableError();
    }

    return row;
  }

  getSharedCanvas(
    rawToken: string | undefined,
    rawSessionToken: string | undefined,
    clientIp: string,
    setRetryAfter?: (seconds: number) => void,
  ): SharedCanvasAccessResult {
    const nowMs = Date.now();
    const limit = this.rateLimiter.checkPublicRead(clientIp, nowMs);
    if (!limit.allowed) {
      setRetryAfter?.(limit.retryAfterSeconds);
      throw this.rateLimitError(limit.retryAfterSeconds, "Rate limit exceeded; please retry shortly.");
    }

    const row = this.resolveActiveShareForPublic(rawToken, nowMs);

    if (row.passwordHash !== null) {
      const validSession = this.sharesRepo.findValidSessionForShare(row.id, rawSessionToken, nowMs);
      if (!validSession) {
        this.audit.record("sd.share.read", {
          projectId: row.projectId,
          shareId: row.id,
          outcome: "password_required",
        });
        return {
          ok: true,
          access: "password_required",
          share: {
            isPasswordProtected: true,
          },
        };
      }
    }

    const doc = this.modelService.loadDocument(row.projectId);
    const validated = this.validator.validateWithWaivers(doc);
    const sanitizedModel: CanonicalSystemDesignDocument = {
      projectId: doc.projectId,
      name: doc.name,
      description: doc.description,
      profiles: doc.profiles,
      revision: doc.revision,
      boundedContexts: doc.boundedContexts,
      trustBoundaries: doc.trustBoundaries,
      elements: doc.elements,
      relationships: doc.relationships,
      deploymentNodes: doc.deploymentNodes,
      deploymentPlacements: doc.deploymentPlacements,
      runtimeFlows: doc.runtimeFlows,
      nfrs: doc.nfrs,
      capacityEstimates: doc.capacityEstimates,
      adrs: doc.adrs,
      diagnosticWaivers: [],
      views: doc.views,
    };

    this.audit.record("sd.share.read", {
      projectId: row.projectId,
      shareId: row.id,
      outcome: "granted",
    });

    return {
      ok: true,
      access: "granted",
      share: {
        id: row.id,
        label: row.label,
        defaultViewId: row.defaultViewId,
        expiresAt: row.expiresAt,
        isPasswordProtected: row.passwordHash !== null,
      },
      model: sanitizedModel,
      diagnostics: validated.diagnostics,
    };
  }

  async unlockShare(
    rawToken: string | undefined,
    password: string,
    clientIp: string,
    setRetryAfter?: (seconds: number) => void,
  ): Promise<UnlockShareResult> {
    const nowMs = Date.now();
    const ipLimit = this.rateLimiter.checkUnlockIp(clientIp, nowMs);
    if (!ipLimit.allowed) {
      setRetryAfter?.(ipLimit.retryAfterSeconds);
      this.audit.record("sd.share.unlock_throttled", {
        retryAfterSeconds: ipLimit.retryAfterSeconds,
        outcome: "rate_limited",
      });
      throw this.rateLimitError(ipLimit.retryAfterSeconds, "Too many unlock attempts. Please try again later.");
    }

    const row = this.resolveActiveShareForPublic(rawToken, nowMs);

    if (row.passwordHash === null) {
      throw badRequest("share_not_password_protected", "This shared canvas does not require a password");
    }

    const lockout = this.rateLimiter.checkUnlockLockout(clientIp, row.id, nowMs);
    if (!lockout.allowed) {
      setRetryAfter?.(lockout.retryAfterSeconds);
      this.audit.record("sd.share.unlock_throttled", {
        projectId: row.projectId,
        shareId: row.id,
        retryAfterSeconds: lockout.retryAfterSeconds,
        outcome: "rate_limited",
      });
      throw this.rateLimitError(
        lockout.retryAfterSeconds,
        "Too many failed password attempts. Please try again later.",
      );
    }

    const matches = await verifySharePassword(password, row.passwordHash);
    if (!matches) {
      this.rateLimiter.recordUnlockFailure(clientIp, row.id, nowMs);
      this.audit.record("sd.share.unlock_failed", {
        projectId: row.projectId,
        shareId: row.id,
        outcome: "invalid_password",
      });
      throw new ApiError(401, "invalid_share_password", "Incorrect password");
    }

    this.rateLimiter.clearUnlockFailures(clientIp, row.id);
    const nowIso = new Date(nowMs).toISOString();
    this.sharesRepo.pruneExpiredSessions(nowIso);

    const shareExpMs = row.expiresAt !== null ? Date.parse(row.expiresAt) : Number.POSITIVE_INFINITY;
    const sessionExpMs = Math.min(nowMs + VIEWER_SESSION_TTL_MS, shareExpMs);
    const sessionExpiresAt = new Date(sessionExpMs).toISOString();

    const sessionId = generateSessionId();
    const rawSessionToken = generateOpaqueToken();
    const sessionTokenHash = hashTokenHex(rawSessionToken);

    this.sharesRepo.insertSession({
      id: sessionId,
      shareId: row.id,
      sessionTokenHash,
      expiresAt: sessionExpiresAt,
      nowIso,
    });

    this.audit.record("sd.share.unlock_succeeded", {
      projectId: row.projectId,
      shareId: row.id,
      sessionId,
    });

    return {
      ok: true,
      sessionToken: rawSessionToken,
      expiresAt: sessionExpiresAt,
    };
  }
}
