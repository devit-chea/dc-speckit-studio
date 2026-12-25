import type { IncomingMessage, ServerResponse } from "node:http";
import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";
import { TelemetryContext } from "./telemetry-context.service.js";
import { TelemetryService } from "./telemetry.service.js";
import type { TelemetryRequestState } from "./telemetry.types.js";

/**
 * Adapter-agnostic HTTP middleware establishing the per-request telemetry context (`AsyncLocalStorage`)
 * and guaranteeing exactly one JSONL telemetry entry per request on Node `ServerResponse` `finish`.
 */
@Injectable()
export class TelemetryMiddleware implements NestMiddleware {
  constructor(
    @Inject(TelemetryContext) private readonly context: TelemetryContext,
    @Inject(TelemetryService) private readonly telemetry: TelemetryService,
  ) {}

  use(req: IncomingMessage & { originalUrl?: string }, res: ServerResponse, next: () => void): void {
    const rawUrl = req.originalUrl ?? req.url ?? "/";
    const pathname = rawUrl.split("?")[0] ?? "/";
    const method = (req.method ?? "GET").toUpperCase();
    const state: TelemetryRequestState = { startMs: Date.now(), meta: {} };

    res.once("finish", () => {
      const auth = state.auth ?? { keyId: "anonymous", name: "anonymous" };
      const meta = state.meta;
      this.telemetry.write({
        ts: new Date().toISOString(),
        keyId: auth.keyId,
        keyName: auth.name,
        method,
        url: pathname,
        status: res.statusCode,
        durationMs: Date.now() - state.startMs,
        ...(meta.project ? { project: meta.project } : {}),
        ...(meta.group ? { group: meta.group } : {}),
        ...(meta.feature ? { feature: meta.feature } : {}),
        ...(meta.shareId ? { shareId: meta.shareId } : {}),
        ...(meta.action ? { action: meta.action } : {}),
        ...(meta.command ? { command: meta.command } : {}),
        ...(meta.sandboxed !== undefined ? { sandboxed: meta.sandboxed } : {}),
        ...(meta.sandboxMode ? { sandboxMode: meta.sandboxMode } : {}),
        ...(meta.sandboxPolicy ? { sandboxPolicy: meta.sandboxPolicy } : {}),
      });
    });

    this.context.run(req, state, () => next());
  }
}
