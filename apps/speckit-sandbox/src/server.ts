import { SandboxSdk } from "@speckit-studio/sandbox-sdk";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import {
  bearerToken,
  canWrite,
  isAdmin,
  isAllowedOrigin,
  isLoopbackHost,
  type Principal,
  type TokenVerifier,
} from "./auth.js";
import type { SandboxServiceConfig } from "./config.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerSandboxRoutes } from "./routes/sandboxes.js";
import { SandboxHttpError } from "./validation.js";

declare module "fastify" {
  interface FastifyRequest {
    principal: Principal | null;
  }
}

export interface SandboxServerDeps {
  config: SandboxServiceConfig;
  verifier: TokenVerifier;
  sdk?: SandboxSdk;
  logger?: boolean;
}

export interface SandboxServer {
  app: FastifyInstance;
  sdk: SandboxSdk;
}

function sendError(
  reply: FastifyReply,
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
) {
  return reply.code(status).send({ error: { code, message, ...(details ? { details } : {}) } });
}

export function buildSandboxServer(deps: SandboxServerDeps): SandboxServer {
  const { config } = deps;
  const sdk = deps.sdk ?? new SandboxSdk({ bin: config.sbxBin });

  const app = Fastify({
    logger: deps.logger ? { redact: ["req.headers.authorization", "req.body.value"] } : false,
    bodyLimit: 256 * 1024,
  });

  app.decorateRequest("principal", null);

  app.addHook("onRequest", async (req, reply) => {
    if (!isLoopbackHost(req.headers.host)) {
      return sendError(reply, 403, "bad_host", "Host header must be a loopback address");
    }
    if (!isAllowedOrigin(req.headers.origin, req.headers.host, config.allowedOrigins)) {
      return sendError(reply, 403, "bad_origin", "Cross-origin requests are not allowed");
    }
    if (req.url === "/healthz") return;
    const token = bearerToken(req.headers.authorization);
    const principal = token ? await deps.verifier.verify(token) : null;
    if (!principal) {
      return sendError(reply, 401, "unauthorized", "A valid speckit-rest bearer token is required");
    }
    req.principal = principal;
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof SandboxHttpError) {
      return sendError(reply, error.status, error.code, error.message, error.details);
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return sendError(reply, status, "bad_request", error instanceof Error ? error.message : "Bad request");
    }
    req.log.error({ err: error }, "unhandled sandbox service error");
    return sendError(reply, 500, "internal_error", "Internal sandbox service error");
  });

  const requireWrite = (req: FastifyRequest) => {
    if (!req.principal || !canWrite(req.principal)) {
      throw new SandboxHttpError(
        403,
        "forbidden",
        req.principal?.isServerReadonly
          ? "speckit-rest is running in read-only mode"
          : "A write or admin token is required",
      );
    }
  };

  const requireAdmin = (req: FastifyRequest) => {
    if (!req.principal || !isAdmin(req.principal)) {
      throw new SandboxHttpError(
        403,
        "forbidden",
        req.principal?.isServerReadonly
          ? "speckit-rest is running in read-only mode"
          : "An admin token is required",
      );
    }
  };

  app.get("/healthz", async () => ({ ok: true }));

  const guards = { requireWrite, requireAdmin };
  registerSandboxRoutes(app, sdk, guards);
  registerAdminRoutes(app, sdk, guards);

  return { app, sdk };
}
