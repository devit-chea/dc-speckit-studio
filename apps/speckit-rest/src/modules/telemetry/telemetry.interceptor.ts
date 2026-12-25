import { Inject, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Observable } from "rxjs";
import { TELEMETRY_META_KEY } from "./telemetry.decorator.js";
import { TelemetryContext } from "./telemetry-context.service.js";
import type { TelemetryMetadata } from "./telemetry.types.js";

/**
 * Merges declarative `@TelemetryMeta()` decorator values and standard route params (`projectId`, `groupId`)
 * into the active `TelemetryContext` before controller execution.
 */
@Injectable()
export class TelemetryInterceptor implements NestInterceptor {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(TelemetryContext) private readonly context: TelemetryContext,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{ params?: Record<string, string> }>();
    const state = this.context.getForRequest(req);
    if (!state) return next.handle();

    const staticMeta = this.reflector.getAllAndOverride<TelemetryMetadata>(TELEMETRY_META_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (staticMeta) {
      Object.assign(state.meta, staticMeta);
    }

    const params = req.params;
    if (params?.["projectId"] && !state.meta.project) {
      state.meta.project = params["projectId"];
    }
    if (params?.["groupId"] && !state.meta.group) {
      state.meta.group = params["groupId"];
    }

    if (this.context.get() === state) {
      return next.handle();
    }
    return this.context.run(req, state, () => next.handle());
  }
}
