import crypto from "node:crypto";
import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { sha256Buffer, type LoadedApiKeys } from "../../common/config.js";
import { forbidden, unauthorized } from "../../common/errors.js";
import { IDE_API_KEYS } from "../../common/tokens.js";

export const IS_PUBLIC_KEY = "ide_is_public";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

const ALLOWED_READONLY_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Fail-closed Bearer API-key (SHA-256 constant-time) + strict read-only HTTP method guard.
 * speckit-ide NEVER permits mutating HTTP verbs (FR-002, FR-022).
 */
@Injectable()
export class IdeAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(IDE_API_KEYS) private readonly apiKeys: LoadedApiKeys,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<FastifyRequest>();
    if (!ALLOWED_READONLY_METHODS.has(req.method.toUpperCase())) {
      throw forbidden("readonly_mode", "speckit-ide is strictly read-only");
    }

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      throw unauthorized();
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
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
      throw unauthorized();
    }

    return true;
  }
}
