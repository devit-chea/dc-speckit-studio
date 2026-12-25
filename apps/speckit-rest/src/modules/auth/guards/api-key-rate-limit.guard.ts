import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ApiKeyIdentity } from "../../../common/types.js";
import { RequestSecurityService } from "../request-security.service.js";

const AUTHENTICATION_PUBLIC = Symbol.for("@nestjs/authentication:public");

/**
 * Global guard enforcing per-key rate limits (`429 rate_limited` + `Retry-After`)
 * immediately after `AuthenticationGuard` and before `ReadOnlyGuard`.
 */
@Injectable()
export class ApiKeyRateLimitGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(RequestSecurityService) private readonly requestSecurity: RequestSecurityService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(AUTHENTICATION_PUBLIC, [context.getHandler(), context.getClass()])) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<{ user?: ApiKeyIdentity | null }>();
    if (!req.user) {
      return true;
    }

    await this.requestSecurity.enforceRateLimit(req.user, http.getResponse());
    return true;
  }
}
