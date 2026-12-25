import crypto from "node:crypto";
import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { AuditLogService } from "./audit-log.service.js";
import { sha256Buffer, type LoadedApiKeys, type SystemDesignConfig } from "./config.js";
import { forbidden, unauthorized } from "./errors.js";
import { SD_API_KEYS, SD_CONFIG } from "./tokens.js";

export const IS_PUBLIC_KEY = "sd_is_public";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Fail-closed Bearer API-key (SHA-256 constant-time) and readonly enforcement guard.
 */
@Injectable()
export class SdAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SD_CONFIG) private readonly config: SystemDesignConfig,
    @Inject(SD_API_KEYS) private readonly apiKeys: LoadedApiKeys,
    @Inject(AuditLogService) private readonly audit: AuditLogService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      this.audit.record("auth.denied", { method: req.method, path: req.url.split("?")[0], outcome: "missing_header" });
      throw unauthorized();
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      this.audit.record("auth.denied", { method: req.method, path: req.url.split("?")[0], outcome: "empty_token" });
      throw unauthorized();
    }

    const candidateHash = sha256Buffer(token);
    let matched = false;
    for (const storedHash of this.apiKeys.hashes) {
      if (storedHash.length === candidateHash.length && crypto.timingSafeEqual(storedHash, candidateHash)) {
        matched = true;
      }
    }
    if (!matched) {
      this.audit.record("auth.denied", { method: req.method, path: req.url.split("?")[0], outcome: "invalid_key" });
      throw unauthorized();
    }

    if (this.config.readonly && WRITE_METHODS.has(req.method.toUpperCase())) {
      const pathOnly = req.url.split("?")[0] ?? "";
      if (!pathOnly.endsWith("/export") && !pathOnly.endsWith("/model/impact") && !pathOnly.endsWith("/import/preview")) {
        throw forbidden("readonly_mode", "speckit-system-design is running in read-only mode");
      }
    }

    return true;
  }
}
