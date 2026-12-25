import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import type { IdeConfig } from "../../common/config.js";
import { forbidden } from "../../common/errors.js";
import { IDE_CONFIG } from "../../common/tokens.js";
import { IS_PUBLIC_KEY } from "./auth.guard.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export function isAllowedOrigin(origin: string, hostHeader: string | undefined, allowedOrigins: string[]): boolean {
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

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(IDE_CONFIG) private readonly config: IdeConfig,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<FastifyRequest>();
    const originHeader = req.headers.origin;
    if (typeof originHeader === "string" && originHeader.length > 0) {
      if (!isAllowedOrigin(originHeader, req.headers.host, this.config.allowedOrigins)) {
        throw forbidden("bad_origin", `Cross-origin request rejected from ${originHeader}`);
      }
    }
    return true;
  }
}
