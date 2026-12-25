import type { SandboxSdk } from "@speckit-studio/sandbox-sdk";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  mapSbxError,
  optionalEnvMap,
  requireIdentifier,
  requireSandboxName,
  requireSingleLine,
  requireStringArray,
  SandboxHttpError,
} from "../validation.js";

export interface RouteGuards {
  requireWrite(req: FastifyRequest): void;
  requireAdmin(req: FastifyRequest): void;
}

export function registerSandboxRoutes(app: FastifyInstance, sdk: SandboxSdk, guards: RouteGuards): void {
  app.get<{ Querystring: { refresh?: string } }>("/v1/sandbox/runtime", async (req) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    return { runtime: await sdk.runtime.get({ refresh }) };
  });

  app.get("/v1/sandbox/harnesses", async () => ({ harnesses: sdk.harnesses.list() }));

  app.get("/v1/sandbox/sandboxes", async () => {
    try {
      return { sandboxes: await sdk.sandboxes.list() };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.get<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name", async (req) => {
    const name = requireSandboxName(req.params.name);
    try {
      const sandbox = await sdk.sandboxes.inspect(name);
      return { sandbox };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post("/v1/sandbox/sandboxes", async (req, reply) => {
    guards.requireWrite(req);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const name = requireSandboxName(body.name);
    const kit = requireIdentifier(body.kit, "kit");
    const workspaces =
      body.workspaces === undefined ? [] : requireStringArray(body.workspaces, "workspaces", { min: 0, max: 16 });
    const clone = body.clone === undefined ? false : Boolean(body.clone);
    if (clone && workspaces.length === 0) {
      throw new SandboxHttpError(400, "invalid_input", "clone mode requires at least one workspace path");
    }
    const denyNetwork = body.denyNetwork === undefined ? undefined : requireStringArray(body.denyNetwork, "denyNetwork");
    const kitMixins = body.kitMixins === undefined ? undefined : requireStringArray(body.kitMixins, "kitMixins");
    const env = optionalEnvMap(body.env);
    try {
      await sdk.sandboxes.create({ name, kit, workspaces, clone, denyNetwork, kitMixins, env });
      return reply.code(201).send({ ok: true, name });
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/stop", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    try {
      await sdk.sandboxes.stop(name);
      return { ok: true, name, status: "stopped" };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.delete<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    try {
      await sdk.sandboxes.remove(name);
      return { ok: true, name, status: "removed" };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post("/v1/sandbox/sandboxes/prune", async (req) => {
    guards.requireAdmin(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const dryRun = Boolean(body.dryRun);
    const until = body.until === undefined ? undefined : requireSingleLine(body.until, "until", 64);
    try {
      const result = await sdk.sandboxes.prune({ dryRun, force: !dryRun, until });
      return { ok: true, ...result };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/exec", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const command = requireStringArray(body.command, "command", { min: 1, max: 64 });
    const workdir = body.workdir === undefined ? undefined : requireSingleLine(body.workdir, "workdir", 1024);
    const env = optionalEnvMap(body.env);
    const timeoutMs =
      body.timeoutMs === undefined
        ? undefined
        : typeof body.timeoutMs === "number" && Number.isInteger(body.timeoutMs) && body.timeoutMs >= 500 && body.timeoutMs <= 300_000
          ? body.timeoutMs
          : (() => {
              throw new SandboxHttpError(400, "invalid_input", "timeoutMs must be an integer between 500 and 300000");
            })();
    try {
      const result = await sdk.sandboxes.exec(name, command, { workdir, env, timeoutMs });
      return { ok: true, ...result };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.get<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/ports", async (req) => {
    const name = requireSandboxName(req.params.name);
    try {
      return { ports: await sdk.sandboxes.portsList(name) };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/ports", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    const specs = requireStringArray(body?.specs, "specs", { min: 1, max: 16, maxItemLen: 64 });
    try {
      return { ports: await sdk.sandboxes.portsPublish(name, specs) };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.delete<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/ports", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    const specs = requireStringArray(body?.specs, "specs", { min: 1, max: 16, maxItemLen: 64 });
    try {
      await sdk.sandboxes.portsUnpublish(name, specs);
      return { ok: true };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.get<{ Params: { name: string }; Querystring: { cwd?: string; lastExportCommit?: string } }>(
    "/v1/sandbox/sandboxes/:name/changes",
    async (req) => {
      const name = requireSandboxName(req.params.name);
      const cwd = requireSingleLine(req.query.cwd, "cwd", 1024);
      const lastExportCommit = req.query.lastExportCommit
        ? requireSingleLine(req.query.lastExportCommit, "lastExportCommit", 64)
        : null;
      try {
        return await sdk.clone.checkUnexportedChanges(name, cwd, lastExportCommit);
      } catch (err) {
        throw mapSbxError(err);
      }
    },
  );

  app.get<{ Params: { name: string }; Querystring: { cwd?: string } }>("/v1/sandbox/sandboxes/:name/git", async (req) => {
    const name = requireSandboxName(req.params.name);
    const cwd = requireSingleLine(req.query.cwd, "cwd", 1024);
    try {
      return { git: await sdk.clone.inspectGitState(name, cwd) };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.get<{ Params: { name: string }; Querystring: { cwd?: string; staged?: string } }>(
    "/v1/sandbox/sandboxes/:name/git/diff",
    async (req) => {
      const name = requireSandboxName(req.params.name);
      const cwd = requireSingleLine(req.query.cwd, "cwd", 1024);
      const staged = req.query.staged === "1" || req.query.staged === "true";
      try {
        return await sdk.clone.diff(name, cwd, { staged });
      } catch (err) {
        throw mapSbxError(err);
      }
    },
  );

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/git/commit", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const cwd = requireSingleLine(body.cwd, "cwd", 1024);
    const message = requireSingleLine(body.message, "message", 200);
    const authorName =
      body.authorName === undefined ? undefined : requireSingleLine(body.authorName, "authorName", 128);
    const authorEmail =
      body.authorEmail === undefined ? undefined : requireSingleLine(body.authorEmail, "authorEmail", 128);
    try {
      const commit = await sdk.clone.commitChanges({
        sandboxName: name,
        repoPath: cwd,
        message,
        authorName,
        authorEmail,
      });
      return { ok: true, commit };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/git/fetch", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const hostRepoPath = requireSingleLine(body.hostRepoPath, "hostRepoPath", 1024);
    try {
      const fetched = await sdk.clone.fetchRemote(name, hostRepoPath);
      return { ok: true, ...fetched };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post<{ Params: { name: string } }>("/v1/sandbox/sandboxes/:name/export", async (req) => {
    guards.requireWrite(req);
    const name = requireSandboxName(req.params.name);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const hostRepoPath = requireSingleLine(body.hostRepoPath, "hostRepoPath", 1024);
    const branch = requireSingleLine(body.branch, "branch", 200);
    const sourceRef =
      body.sourceRef === undefined ? undefined : requireSingleLine(body.sourceRef, "sourceRef", 200);
    const force = Boolean(body.force);
    const commitMessage =
      body.commitMessage === undefined ? undefined : requireSingleLine(body.commitMessage, "commitMessage", 200);
    try {
      const exported = await sdk.clone.exportBranch({
        sandboxName: name,
        hostRepoPath,
        branch,
        sourceRef,
        force,
        commitMessage,
      });
      return { ok: true, export: exported };
    } catch (err) {
      throw mapSbxError(err);
    }
  });

  app.post("/v1/sandbox/reap", async (req) => {
    guards.requireAdmin(req);
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new SandboxHttpError(400, "invalid_input", "Request body must be a JSON object");
    }
    const prefix = requireSingleLine(body.prefix, "prefix", 64);
    const liveNames = body.liveNames === undefined ? [] : requireStringArray(body.liveNames, "liveNames");
    const registeredNames =
      body.registeredNames === undefined ? [] : requireStringArray(body.registeredNames, "registeredNames");
    const removeRegistered = Boolean(body.removeRegistered);
    try {
      const report = await sdk.reap({
        prefix,
        liveNames: new Set(liveNames),
        registeredNames: new Set(registeredNames),
        removeRegistered,
      });
      return { ok: true, report };
    } catch (err) {
      throw mapSbxError(err);
    }
  });
}
