import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { APP_CONFIG_KEY, type Config } from "../../../common/config.js";
import { ApiError } from "../../../common/errors.js";
import { MUTATING_ROUTE_KEY } from "../auth.decorators.js";

/**
 * Global operational guard enforcing server-wide `--readonly` (`SPECKIT_REST_READONLY=1`)
 * on controller classes and handlers decorated with `@Mutating()`.
 */
@Injectable()
export class ReadOnlyGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(APP_CONFIG_KEY) private readonly config: Config,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.config.readonly) {
      return true;
    }
    const isMutating = this.reflector.getAllAndOverride<boolean>(MUTATING_ROUTE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isMutating) {
      throw new ApiError(403, "read_only_mode", "Server is running in read-only mode");
    }
    return true;
  }
}
