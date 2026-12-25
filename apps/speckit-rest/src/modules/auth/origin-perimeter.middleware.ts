import type { IncomingMessage, ServerResponse } from "node:http";
import { Inject, Injectable, type NestMiddleware } from "@nestjs/common";
import { APP_CONFIG_KEY, type Config } from "../../common/config.js";

function denyOrigin(res: ServerResponse): void {
  res.statusCode = 403;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ ok: false, error: { code: "bad_origin", message: "Cross-origin requests are not allowed" } }));
}

/**
 * Adapter-agnostic pre-routing browser `Origin`/CORS guard (`403 bad_origin`).
 * Allows non-browser requests (no `Origin`), same-origin requests against the incoming `Host`,
 * and origins explicitly listed in `SPECKIT_REST_ALLOWED_ORIGINS`.
 */
@Injectable()
export class OriginPerimeterMiddleware implements NestMiddleware {
  constructor(@Inject(APP_CONFIG_KEY) private readonly config: Config) {}

  use(req: IncomingMessage, res: ServerResponse, next: () => void): void {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      const host = (req.headers.host ?? "").toLowerCase();
      const sameOrigin =
        host.length > 0 &&
        (origin.toLowerCase() === `http://${host}` || origin.toLowerCase() === `https://${host}`);
      if (!sameOrigin && !this.config.allowedOrigins.includes(origin)) {
        denyOrigin(res);
        return;
      }
    }
    next();
  }
}
