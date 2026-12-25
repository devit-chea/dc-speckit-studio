import type { SandboxSdk } from "@speckit-studio/sandbox-sdk";
import type { FastifyInstance } from "fastify";
import {
  mapSbxError,
  requireIdentifier,
  requireSandboxName,
  requireSingleLine,
  SandboxHttpError,
} from "../validation.js";
import type { RouteGuards } from "./sandboxes.js";

export function registerAdminRoutes(app: FastifyInstance, sdk: SandboxSdk, guards: RouteGuards): void {
  app.get<{ Querystring: { sandbox?: string } }>("/v1/sandbox/policy", async (req) => {
    const sandbox = req.query.sandbox ? requireSandboxName(req.query.sandbox, "sandbox") : undefined;
    try {
      const [globalPreset, rules] = await Promise.all([
        sdk.policy.getGlobalPreset(),
        sdk.policy.list({ sandbox }),
      ]);
      return { globalPreset, rules };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post("/v1/sandbox/policy/network", async (req, reply) => {
    guards.requireWrite(req);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const decision = body.decision;
    if (decision !== "allow" && decision !== "deny") {
      throw new SandboxHttpError(400, "invalid_input", 'decision must be "allow" or "deny"');
    }
    const resource = requireSingleLine(body.resource, "resource", 256);
    const sandbox = body.sandbox === undefined ? undefined : requireSandboxName(body.sandbox, "sandbox");
    const protocol =
      body.protocol === undefined
        ? undefined
        : body.protocol === "tcp" || body.protocol === "udp" || body.protocol === "tcp,udp"
          ? body.protocol
          : (() => {
              throw new SandboxHttpError(400, "invalid_input", 'protocol must be "tcp", "udp", or "tcp,udp"');
            })();
    try {
      if (decision === "allow") await sdk.policy.allowNetwork(resource, { sandbox, protocol });
      else await sdk.policy.denyNetwork(resource, { sandbox, protocol });
      return reply.code(201).send({ ok: true, decision, resource, ...(sandbox ? { sandbox } : {}) });
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.delete<{ Params: { id: string }; Querystring: { sandbox?: string } }>(
    "/v1/sandbox/policy/network/:id",
    async (req) => {
      guards.requireWrite(req);
      const id = requireIdentifier(req.params.id, "id");
      const sandbox = req.query.sandbox ? requireSandboxName(req.query.sandbox, "sandbox") : undefined;
      try {
        await sdk.policy.removeNetwork({ id, sandbox, force: true });
        return { ok: true, id };
      } catch (err) {
        throw mapSbxError(err);
      }
    },
  );

  app.get<{ Querystring: { sandbox?: string; global?: string } }>("/v1/sandbox/secrets", async (req) => {
    const sandbox = req.query.sandbox ? requireSandboxName(req.query.sandbox, "sandbox") : undefined;
    const globalOnly = req.query.global === "1" || req.query.global === "true";
    try {
      return { secrets: await sdk.secrets.list({ sandbox, globalOnly }) };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.put<{ Params: { service: string } }>("/v1/sandbox/secrets/:service", async (req) => {
    guards.requireAdmin(req);
    const service = requireIdentifier(req.params.service, "service");
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const value = requireSingleLine(body.value, "value", 8_192);
    const sandbox = body.sandbox === undefined ? undefined : requireSandboxName(body.sandbox, "sandbox");
    try {
      await sdk.secrets.set(service, value, { sandbox, force: true });
      return { ok: true, service, ...(sandbox ? { sandbox } : {}) };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.delete<{ Params: { service: string }; Querystring: { sandbox?: string } }>(
    "/v1/sandbox/secrets/:service",
    async (req) => {
      guards.requireAdmin(req);
      const service = requireIdentifier(req.params.service, "service");
      const sandbox = req.query.sandbox ? requireSandboxName(req.query.sandbox, "sandbox") : undefined;
      try {
        await sdk.secrets.remove(service, { sandbox, force: true });
        return { ok: true, service };
      } catch (err) {
        throw mapSbxError(err);
      }
    },
  );

  app.get("/v1/sandbox/settings", async () => {
    try {
      return { settings: await sdk.settings.list() };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.get<{ Params: { key: string } }>("/v1/sandbox/settings/:key", async (req) => {
    const key = requireIdentifier(req.params.key, "key");
    try {
      const setting = await sdk.settings.get(key);
      if (!setting) throw new SandboxHttpError(404, "setting_not_found", `Unknown setting ${key}`);
      return { setting };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.patch<{ Params: { key: string } }>("/v1/sandbox/settings/:key", async (req) => {
    guards.requireAdmin(req);
    const key = requireIdentifier(req.params.key, "key");
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body) || !("value" in body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must contain a value field (string or null)");
    }
    try {
      if (body.value === null) {
        await sdk.settings.unset(key);
        return { ok: true, key, unset: true };
      }
      const value = requireSingleLine(body.value, "value", 2_048);
      await sdk.settings.set(key, value);
      return { ok: true, key, value };
    } catch (err) {
      throw mapSbxError(err);
    }
  });
}
