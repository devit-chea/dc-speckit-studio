import crypto from "node:crypto";
import {
  Injectable,
  Inject,
  SetMetadata,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { sha256Buffer, type ErdConfig, type LoadedApiKeys } from "./config.js";
import { forbidden, unauthorized } from "./errors.js";
import { ERD_API_KEYS, ERD_CONFIG } from "./tokens.js";

export const IS_PUBLIC_KEY = "erd_is_public";
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isAllowedOrigin(origin: string, hostHeader: string | undefined, allowedOrigins: string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (allowedOrigins.includes(origin)) return true;
  if (hostHeader && parsed.host.toLowerCase() === hostHeader.toLowerCase()) return true;
  if (LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return true;
  return false;
}

/**
 * Fail-closed Bearer API-key (SHA-256 constant-time), Origin/CSRF, and readonly guard.
 */
@Injectable()
export class ErdAuthGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ERD_CONFIG) private readonly config: ErdConfig,
    @Inject(ERD_API_KEYS) private readonly apiKeys: LoadedApiKeys,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<FastifyRequest>();

    // 1. Origin / CSRF validation for browser-originated requests
    const originHeader = req.headers.origin;
    if (typeof originHeader === "string" && originHeader.length > 0) {
      if (!isAllowedOrigin(originHeader, req.headers.host, this.config.allowedOrigins)) {
        throw forbidden("bad_origin", `Cross-origin request rejected from ${originHeader}`);
      }
    }

    // 2. Bearer API-key constant-time SHA-256 verification (no short-circuiting)
    const authHeader = req.headers.authorization;
    if (typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) {
      throw unauthorized();
    }
    const token = authHeader.slice(7).trim();
    if (!token) throw unauthorized();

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

    // 3. Readonly enforcement on write methods (export and non-mutating import preview POSTs are read-only safe)
    if (this.config.readonly && WRITE_METHODS.has(req.method.toUpperCase())) {
      const pathOnly = req.url.split("?")[0] ?? "";
      if (!pathOnly.endsWith("/export") && !pathOnly.endsWith("/import/preview")) {
        throw forbidden("readonly_mode", "speckit-erd is running in read-only mode");
      }
    }

    return true;
  }
}
