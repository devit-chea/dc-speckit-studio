import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import {
  acpAgentIdSchema,
  createLocalAgentInputSchema,
  delegateTaskInputSchema,
  installRegistryAgentInputSchema,
  updateAgentConfigInputSchema,
  upgradeRegistryAgentInputSchema,
} from "@speckit-studio/contracts/acp";
import { SbxCli, type SandboxRuntimeProbe } from "@speckit-studio/sandbox-sdk";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from "fastify";
import { AcpRegistryClient } from "./acp-registry.js";
import { AgentCatalogService } from "./agent-catalog.js";
import { AgentAvailabilityCache, type AgentListing, type AgentSpec } from "./agents.js";
import { bearerToken, canWrite, isAllowedOrigin, isLoopbackHost, type Principal, type TokenVerifier } from "./auth.js";
import type { GatewayConfig } from "./config.js";
import { DelegationManager } from "./delegation.js";
import { getLaunchOptionsForAgent, InvalidLaunchOptionsError, validateLaunchOptions } from "./harness-options.js";
import { HarnessOptionsProbe } from "./harness-probe.js";
import { PROMPT_BODY_LIMIT_BYTES, validatePromptImages } from "./images.js";
import type { ProjectResolver } from "./projects.js";
import type { GatewayEvent, QuestionResponse, QuestionValue, SandboxMode, SessionSummary } from "./protocol.js";
import { openRegistryDatabase } from "./registry/database.js";
import { isSessionId, SessionRegistry } from "./registry/session-registry.js";
import { SandboxReaper } from "./sandbox/reaper.js";
import { SteerRejectedError, type AgentConnector } from "./session.js";
import { GatewayError, SessionManager } from "./sessions.js";
import type { UsageCommandRunner } from "./usage/exec.js";
import { HarnessUsageService } from "./usage/service.js";
import { HarnessUsageStore } from "./usage/store.js";

const SSE_PING_MS = 15_000;
const MAX_BODY_BYTES = 256 * 1024;

export interface GatewayDeps {
  config: GatewayConfig;
  agents: AgentSpec[];
  verifier: TokenVerifier;
  projects: ProjectResolver;
  connector: AgentConnector;
  /** Report availability; tests force every agent available. */
  isAgentAvailable?: (spec: AgentSpec) => boolean | Promise<boolean>;
  logger?: FastifyServerOptions["logger"];
  /** How long a delete waits for the agent to delete its own conversation (tests use a short one). */
  agentDeleteTimeoutMs?: number;
  /** Optional sandbox runtime overrides (tests inject fake-sbx CLI). */
  sbxCli?: SbxCli;
  sandboxRuntime?: SandboxRuntimeProbe;
  /** Optional usage CLI runner override (tests inject deterministic fixture runners). */
  usageCommandRunner?: UsageCommandRunner;
  /** Optional ACP Registry client override (tests inject mocked fetch/installer). */
  acpRegistryClient?: AcpRegistryClient;
}

export interface Gateway {
  app: FastifyInstance;
  sessions: SessionManager;
  reaper: SandboxReaper;
  usage: HarnessUsageService;
  delegations: DelegationManager;
  catalog: AgentCatalogService;
}

declare module "fastify" {
  interface FastifyRequest {
    principal: Principal | null;
  }
}

function sendError(reply: FastifyReply, status: number, code: string, message: string, details?: Record<string, unknown>) {
  return reply.code(status).send({ error: details ? { code, message, details } : { code, message } });
}

/** Answers are small; this bounds what an answer can make the gateway parse and hold. */
const QUESTION_BODY_LIMIT_BYTES = 256 * 1024;

/** Shape-check a question response; per-field validation happens against the question itself. */
function parseQuestionResponse(body: unknown): QuestionResponse {
  const raw = (body ?? {}) as { action?: unknown; content?: unknown };
  if (raw.action === "decline" || raw.action === "cancel") return { action: raw.action };
  if (raw.action !== "accept") throw new GatewayError(400, "invalid_input", "action must be accept, decline or cancel");
  if (raw.content === undefined) return { action: "accept" };
  if (raw.content === null || typeof raw.content !== "object" || Array.isArray(raw.content)) {
    throw new GatewayError(400, "invalid_input", "content must be an object");
  }
  return { action: "accept", content: raw.content as Record<string, QuestionValue> };
}

function requireWrite(req: FastifyRequest): void {
  if (!req.principal || !canWrite(req.principal)) {
    throw new GatewayError(403, "forbidden", "Starting or driving agents needs a write token on a writable server");
  }
}

function stringField(body: unknown, key: string, maxLength: number): string | undefined {
  const value = (body as Record<string, unknown> | null)?.[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
    throw new GatewayError(400, "invalid_input", `${key} must be a non-empty string of at most ${maxLength} characters`);
  }
  return value;
}

const TITLE_MAX_CHARS = 120;
// Titles are shown on one line; reject line breaks and other control characters.
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** A session rename: 1–120 characters after trimming, single line (data-model.md AgentSession.title). */
function titleField(body: unknown): string {
  const raw = (body as Record<string, unknown> | null)?.title;
  const title = typeof raw === "string" ? raw.trim() : "";
  if (title.length === 0 || title.length > TITLE_MAX_CHARS || CONTROL_CHARS.test(title)) {
    throw new GatewayError(400, "invalid_input", `title must be 1-${TITLE_MAX_CHARS} characters on one line`);
  }
  return title;
}

/** `isArchived` from a PATCH body: undefined when absent, 400 when not a boolean. */
function archivedField(body: unknown): boolean | undefined {
  const value = (body as Record<string, unknown> | null)?.isArchived;
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") throw new GatewayError(400, "invalid_input", "isArchived must be a boolean");
  return value;
}

/** Accepts only values the agent itself offered for this option. */
function isValidConfigValue(option: SessionConfigOption, value: unknown): value is string | boolean {
  if (option.type === "boolean") return typeof value === "boolean";
  if (typeof value !== "string") return false;
  return option.options.some((entry) =>
    "group" in entry ? entry.options.some((o) => o.value === value) : entry.value === value,
  );
}

function isTerminal(event: GatewayEvent): boolean {
  return event.type === "status" && (event.status === "closed" || event.status === "failed");
}

function parseAgentIdParam(raw: string): string {
  const parsed = acpAgentIdSchema.safeParse(raw);
  if (!parsed.success) {
    throw new GatewayError(400, "invalid_input", "agentId must be a valid agent identifier");
  }
  return parsed.data;
}

function parseBody<T>(
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } } },
  raw: unknown,
  fallbackMessage: string,
): T {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    throw new GatewayError(400, "invalid_input", parsed.error.issues[0]?.message ?? fallbackMessage, {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return parsed.data;
}

/** Agent-side rejections of a settings change surface as 502 with the agent's message. */
async function callAgent(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    throw new GatewayError(502, "agent_rejected", error instanceof Error ? error.message : String(error));
  }
}

export function buildGateway(deps: GatewayDeps): Gateway {
  const { config } = deps;
  // SSE streams never end on their own: without forceCloseConnections, close() would wait forever.
  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: MAX_BODY_BYTES, forceCloseConnections: true });
  const errorLog = (message: string, details: Record<string, unknown> = {}) => app.log.error(details, message);
  const infoLog = (message: string, details: Record<string, unknown> = {}) => app.log.info(details, message);
  // Opening applies pending migrations; it throws (stopping startup) rather than run with an empty registry.
  const registryDb = openRegistryDatabase(config.stateDir);
  app.addHook("onClose", async () => registryDb.close());
  const registryClient = deps.acpRegistryClient ?? new AcpRegistryClient({ stateDir: config.stateDir, log: errorLog });
  const catalog = new AgentCatalogService({
    db: registryDb.db,
    builtinAgents: deps.agents,
    registryClient,
  });
  const agentById = catalog.map;
  const registry = new SessionRegistry(registryDb.db);
  const sbxCli = deps.sbxCli ?? new SbxCli({ bin: config.sbxBin });
  const sandboxRuntime = deps.sandboxRuntime ?? sbxCli.sdk.runtime;
  const availabilityCache = new AgentAvailabilityCache();
  const isAvailable = (spec: AgentSpec, opts: { refresh?: boolean } = {}) =>
    deps.isAgentAvailable ? Promise.resolve(deps.isAgentAvailable(spec)) : availabilityCache.isAvailable(spec, opts);
  const formatAgentListing = async (spec: AgentSpec, opts: { refresh?: boolean } = {}): Promise<AgentListing> => {
    const source = spec.source ?? "builtin";
    const updateInfo = catalog.getRegistryUpdateInfo(spec);
    return {
      ...spec,
      source,
      enabled: spec.enabled !== false,
      canUninstall: source !== "builtin",
      isAvailable: await isAvailable(spec, opts),
      canSandbox: Boolean(spec.sandbox),
      launchOptions: getLaunchOptionsForAgent(spec),
      ...(source === "registry"
        ? {
            latestVersion: updateInfo.latestVersion,
            updateAvailable: updateInfo.updateAvailable,
          }
        : {}),
    };
  };
  const usageStore = new HarnessUsageStore(registryDb.db);
  const optionsProbe = new HarnessOptionsProbe({
    connector: deps.connector,
    log: infoLog,
  });
  app.addHook("onClose", async () => optionsProbe.close());
  const usage = new HarnessUsageService({
    agents: agentById,
    store: usageStore,
    runCommand: deps.usageCommandRunner,
    isAgentAvailable: deps.isAgentAvailable ? (spec) => isAvailable(spec) : undefined,
    timeoutMs: config.usageTimeoutMs,
    cacheTtlMs: config.usageCacheTtlMs,
    cooldownMs: config.usageCooldownMs,
    log: infoLog,
  });
  const sessions = new SessionManager(
    config,
    deps.connector,
    registry,
    agentById,
    errorLog,
    deps.agentDeleteTimeoutMs,
    { cli: sbxCli, runtimeStatus: sandboxRuntime },
    infoLog,
    (agentId, payload) => usage.recordPassiveTelemetry(agentId, payload),
  );
  const reaper = new SandboxReaper({
    cli: sbxCli,
    registry,
    isLiveSession: (id) => Boolean(sessions.findLive(id)),
    log: errorLog,
  });
  const delegations = new DelegationManager({
    sessions,
    agentById,
    isAvailable: (spec) => isAvailable(spec),
    resolveProject: async (token, projectId) => {
      const resolved = await deps.projects.resolve(token, projectId);
      return resolved ? { id: resolved.id, cwd: resolved.path, workspaceKind: resolved.kind ?? "project" } : null;
    },
    hasSpeckitTools: config.mcpCliPath !== null,
    log: errorLog,
  });

  app.decorateRequest("principal", null);

  /**
   * The session (live or history) if the caller can see its project. Invisible sessions
   * answer 404 exactly like unknown ones, so ids in other projects are not revealed.
   */
  async function requireVisibleSession(req: FastifyRequest<{ Params: { id: string } }>): Promise<SessionSummary> {
    const { id } = req.params;
    if (!isSessionId(id)) throw new GatewayError(400, "invalid_input", "Session id must be a UUID");
    const summary = sessions.summary(id);
    const project = await deps.projects.resolve(req.principal!.token, summary.projectId);
    if (!project) throw new GatewayError(404, "session_not_found", `Unknown session ${id}`);
    return summary;
  }

  app.addHook("onRequest", async (req, reply) => {
    if (!isLoopbackHost(req.headers.host)) return sendError(reply, 403, "bad_host", "Host header must be a loopback address");
    if (!isAllowedOrigin(req.headers.origin, req.headers.host, config.allowedOrigins)) {
      return sendError(reply, 403, "bad_origin", "Cross-origin requests are not allowed");
    }
    if (req.url === "/healthz") return;
    const token = bearerToken(req.headers.authorization);
    const principal = token ? await deps.verifier.verify(token) : null;
    if (!principal) return sendError(reply, 401, "unauthorized", "A valid speckit-rest bearer token is required");
    req.principal = principal;
  });

  app.setErrorHandler((error, req, reply) => {
    if (error instanceof GatewayError) return sendError(reply, error.status, error.code, error.message, error.details);
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return sendError(reply, status, "bad_request", error instanceof Error ? error.message : "Bad request");
    }
    req.log.error({ err: error }, "unhandled gateway error");
    return sendError(reply, 500, "internal_error", "Internal gateway error");
  });

  app.get("/healthz", async () => ({ ok: true }));

  app.get<{ Querystring: { refresh?: string; includeDisabled?: string } }>("/v1/acp/agents", async (req) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const includeDisabled = req.query.includeDisabled === "1" || req.query.includeDisabled === "true";
    if (refresh) {
      await catalog.refreshRegistryIndexBestEffort();
    }
    const agents = await Promise.all(
      catalog.listSpecs({ includeDisabled }).map((spec) => formatAgentListing(spec, { refresh })),
    );
    return {
      agents,
      hasSpeckitTools: config.mcpCliPath !== null,
    };
  });

  app.get<{ Querystring: { q?: string; refresh?: string; limit?: string } }>("/v1/acp/registry/search", async (req) => {
    const query = typeof req.query.q === "string" ? req.query.q.slice(0, 200) : undefined;
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    let limit: number | undefined;
    if (req.query.limit !== undefined && req.query.limit !== "") {
      const parsedLimit = Number(req.query.limit);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1) {
        throw new GatewayError(400, "invalid_input", "limit must be a positive integer");
      }
      limit = parsedLimit;
    }
    try {
      const agents = await catalog.searchRegistry({ query, refresh, limit });
      return { agents };
    } catch (error) {
      if (error instanceof GatewayError) throw error;
      throw new GatewayError(
        502,
        "registry_unavailable",
        error instanceof Error ? error.message : "Failed to fetch ACP Registry",
      );
    }
  });

  app.post("/v1/acp/agents/registry/install", async (req, reply) => {
    requireWrite(req);
    const input = parseBody(installRegistryAgentInputSchema, req.body, "Invalid registry agent install request");
    const spec = await catalog.installFromRegistry(input);
    availabilityCache.invalidate(spec.id);
    optionsProbe.invalidate(spec.id);
    const agent = await formatAgentListing(spec, { refresh: true });
    return reply.code(201).send({ agent });
  });

  app.post<{ Params: { agentId: string } }>("/v1/acp/agents/:agentId/upgrade", async (req) => {
    requireWrite(req);
    const agentId = parseAgentIdParam(req.params.agentId);
    const input = parseBody(
      upgradeRegistryAgentInputSchema,
      req.body ?? {},
      "Invalid registry agent upgrade request",
    );
    const result = await catalog.upgradeFromRegistry(agentId, input);
    availabilityCache.invalidate(result.spec.id);
    optionsProbe.invalidate(result.spec.id);
    const agent = await formatAgentListing(result.spec, { refresh: true });
    return {
      agent,
      previousVersion: result.previousVersion,
      currentVersion: result.currentVersion,
      upgraded: result.upgraded,
    };
  });

  app.post("/v1/acp/agents", async (req, reply) => {
    requireWrite(req);
    const input = parseBody(createLocalAgentInputSchema, req.body, "Invalid local agent configuration");
    const spec = catalog.createLocal(input);
    availabilityCache.invalidate(spec.id);
    optionsProbe.invalidate(spec.id);
    const agent = await formatAgentListing(spec, { refresh: true });
    return reply.code(201).send({ agent });
  });

  app.patch<{ Params: { agentId: string } }>("/v1/acp/agents/:agentId", async (req) => {
    requireWrite(req);
    const agentId = parseAgentIdParam(req.params.agentId);
    const input = parseBody(updateAgentConfigInputSchema, req.body, "Invalid agent update request");
    const spec = catalog.update(agentId, input);
    availabilityCache.invalidate(spec.id);
    optionsProbe.invalidate(spec.id);
    const agent = await formatAgentListing(spec, { refresh: true });
    return { agent };
  });

  app.delete<{ Params: { agentId: string } }>("/v1/acp/agents/:agentId", async (req) => {
    requireWrite(req);
    const agentId = parseAgentIdParam(req.params.agentId);
    const { managedBinaryRemoved } = await catalog.remove(agentId);
    availabilityCache.invalidate(agentId);
    optionsProbe.invalidate(agentId);
    return { ok: true, managedBinaryRemoved };
  });

  app.get<{ Params: { agentId: string }; Querystring: { projectId?: string; model?: string; refresh?: string } }>(
    "/v1/acp/agents/:agentId/options",
    async (req) => {
      const agentId = parseAgentIdParam(req.params.agentId);
      const spec = agentById.get(agentId);
      if (!spec) throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
      if (spec.enabled === false) {
        throw new GatewayError(409, "agent_disabled", `${spec.label} is disabled`);
      }
      const projectId = stringField(req.query, "projectId", 200);
      if (!projectId) throw new GatewayError(400, "invalid_input", "projectId is required");
      const project = await deps.projects.resolve(req.principal!.token, projectId);
      if (!project) throw new GatewayError(404, "project_not_found", `Unknown project ${projectId}`);
      if (!(await isAvailable(spec))) {
        throw new GatewayError(409, "agent_unavailable", `${spec.label} is not installed (${spec.command} not on PATH)`);
      }
      const model = stringField(req.query, "model", 160) ?? undefined;
      const refresh = req.query.refresh === "1" || req.query.refresh === "true";
      try {
        const options = await optionsProbe.probe(spec, project.path, { refresh, ...(model ? { model } : {}) });
        return { options };
      } catch (error) {
        throw new GatewayError(
          502,
          "options_probe_failed",
          `Could not inspect ${spec.label} options: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );

  app.get<{ Querystring: { refresh?: string } }>("/v1/acp/sandbox", async (req) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    const status = await sandboxRuntime.get({ refresh });
    return {
      sandbox: {
        isInstalled: status.isInstalled,
        ...(status.version ? { version: status.version } : {}),
        isSignedIn: status.isSignedIn,
        globalPreset: status.globalPreset,
        installHint: status.installHint,
      },
    };
  });

  app.get<{ Querystring: { refresh?: string } }>("/v1/acp/usage", async (req) => {
    const refresh = req.query.refresh === "1" || req.query.refresh === "true";
    return { harnesses: await usage.listUsage({ refresh }) };
  });

  app.get<{ Params: { agentId: string }; Querystring: { refresh?: string } }>(
    "/v1/acp/usage/:agentId",
    async (req) => {
      const agentId = parseAgentIdParam(req.params.agentId);
      if (!agentById.has(agentId)) {
        throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
      }
      const refresh = req.query.refresh === "1" || req.query.refresh === "true";
      return { usage: await usage.getUsage(agentId, { refresh }) };
    },
  );

  app.get<{ Querystring: { projectId?: string; includeHistory?: string } }>("/v1/acp/sessions", async (req) => {
    const projectId = stringField(req.query, "projectId", 200);
    if (projectId) {
      const project = await deps.projects.resolve(req.principal!.token, projectId);
      if (!project) throw new GatewayError(404, "project_not_found", `Unknown project ${projectId}`);
      return { sessions: sessions.listForProject(project.id) };
    }
    const visible = new Set((await deps.projects.listVisible(req.principal!.token)).map((p) => p.id));
    const includeHistory = req.query.includeHistory === "1" || req.query.includeHistory === "true";
    if (includeHistory) {
      return { sessions: sessions.listForProjects([...visible]) };
    }
    // Without a project: live sessions only (busy indicators), limited to projects the caller can see.
    return {
      sessions: sessions
        .list()
        .map((s) => s.summary())
        .filter((s) => visible.has(s.projectId)),
    };
  });

  app.post("/v1/acp/sessions", async (req, reply) => {
    requireWrite(req);
    const agentId = stringField(req.body, "agentId", 64);
    const projectId = stringField(req.body, "projectId", 200);
    if (!agentId || !projectId) throw new GatewayError(400, "invalid_input", "agentId and projectId are required");
    const spec = agentById.get(agentId);
    if (!spec) throw new GatewayError(404, "agent_not_found", `Unknown agent ${agentId}`);
    if (spec.enabled === false) {
      throw new GatewayError(409, "agent_disabled", `${spec.label} is disabled`);
    }
    if (!(await isAvailable(spec))) {
      throw new GatewayError(409, "agent_unavailable", `${spec.label} is not installed (${spec.command} not on PATH)`);
    }
    const project = await deps.projects.resolve(req.principal!.token, projectId);
    if (!project) throw new GatewayError(404, "project_not_found", `Unknown project ${projectId}`);
    const bodyObj = (req.body ?? {}) as {
      withSpeckitTools?: unknown;
      sandbox?: unknown;
      launchOptions?: unknown;
      initialModeId?: unknown;
      initialConfigOptions?: unknown;
      restoreAgentSessionId?: unknown;
    };
    const wantsTools = bodyObj.withSpeckitTools !== false;
    let launchOptions: Record<string, boolean> | undefined;
    try {
      launchOptions = validateLaunchOptions(spec, bodyObj.launchOptions);
    } catch (error) {
      if (error instanceof InvalidLaunchOptionsError) {
        throw new GatewayError(400, "invalid_input", error.message);
      }
      throw error;
    }
    let initialModeId: string | undefined;
    if (bodyObj.initialModeId !== undefined) {
      if (typeof bodyObj.initialModeId !== "string" || !bodyObj.initialModeId.trim() || bodyObj.initialModeId.length > 128) {
        throw new GatewayError(400, "invalid_input", "initialModeId must be a non-empty string");
      }
      initialModeId = bodyObj.initialModeId.trim();
    }
    let initialConfigOptions: Record<string, string | boolean> | undefined;
    if (bodyObj.initialConfigOptions !== undefined) {
      if (
        !bodyObj.initialConfigOptions ||
        typeof bodyObj.initialConfigOptions !== "object" ||
        Array.isArray(bodyObj.initialConfigOptions)
      ) {
        throw new GatewayError(400, "invalid_input", "initialConfigOptions must be an object");
      }
      const entries = Object.entries(bodyObj.initialConfigOptions as Record<string, unknown>);
      if (entries.length > 32) {
        throw new GatewayError(400, "invalid_input", "initialConfigOptions cannot exceed 32 entries");
      }
      const clean: Record<string, string | boolean> = {};
      for (const [k, v] of entries) {
        if (!k || k.length > 128 || (typeof v !== "string" && typeof v !== "boolean")) {
          throw new GatewayError(400, "invalid_input", `Invalid initialConfigOptions entry "${k}"`);
        }
        clean[k] = v;
      }
      if (Object.keys(clean).length > 0) initialConfigOptions = clean;
    }
    let sandboxOpt: { mode: SandboxMode; denyNetwork: string[] } | undefined;
    if (bodyObj.sandbox !== undefined) {
      if (project.kind === "group") {
        throw new GatewayError(
          422,
          "sandbox_unsupported_for_group",
          "Docker Sandbox is not supported for Project Groups yet. Start a host session instead.",
        );
      }
      if (!bodyObj.sandbox || typeof bodyObj.sandbox !== "object" || Array.isArray(bodyObj.sandbox)) {
        throw new GatewayError(400, "invalid_input", "sandbox must be an object with mode");
      }
      const rawMode = (bodyObj.sandbox as { mode?: unknown }).mode;
      if (rawMode !== "shared" && rawMode !== "clone") {
        throw new GatewayError(400, "invalid_input", 'sandbox.mode must be "shared" or "clone"');
      }
      // Deny list always comes from project settings at start time; any client-sent deny list is ignored.
      const settings = deps.projects.getSettings
        ? await deps.projects.getSettings(req.principal!.token, project.id)
        : { isDefaultEnabled: false, defaultMode: "shared" as const, denyNetwork: [], isJobsSandboxed: false };
      sandboxOpt = { mode: rawMode, denyNetwork: settings.denyNetwork };
    }
    let restoreAgentSessionId: string | undefined;
    if (bodyObj.restoreAgentSessionId !== undefined && bodyObj.restoreAgentSessionId !== null) {
      if (
        typeof bodyObj.restoreAgentSessionId !== "string" ||
        !bodyObj.restoreAgentSessionId.trim() ||
        bodyObj.restoreAgentSessionId.length > 256
      ) {
        throw new GatewayError(400, "invalid_input", "restoreAgentSessionId must be a non-empty string (max 256 chars)");
      }
      restoreAgentSessionId = bodyObj.restoreAgentSessionId.trim();
    }
    const session = await sessions.create({
      spec,
      projectId: project.id,
      workspaceKind: project.kind ?? "project",
      cwd: project.path,
      token: req.principal!.token,
      hasSpeckitTools: wantsTools,
      ...(sandboxOpt ? { sandbox: sandboxOpt } : {}),
      ...(launchOptions ? { launchOptions } : {}),
      ...(initialModeId ? { initialModeId } : {}),
      ...(initialConfigOptions ? { initialConfigOptions } : {}),
      ...(restoreAgentSessionId ? { restoreAgentSessionId } : {}),
    });
    return reply.code(201).send({ session: session.summary() });
  });

  app.get<{ Params: { id: string } }>("/v1/acp/sessions/:id", async (req) => {
    await requireVisibleSession(req);
    return { session: await sessions.summaryWithCloneState(req.params.id) };
  });

  app.get<{ Params: { id: string }; Querystring: { after?: string } }>("/v1/acp/sessions/:id/events", async (req, reply) => {
    await requireVisibleSession(req);
    const after = Number(req.query.after ?? 0) || 0;
    const live = sessions.findLive(req.params.id);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const send = (event: GatewayEvent) => res.write(`id: ${event.seq}\nevent: gateway\ndata: ${JSON.stringify(event)}\n\n`);
    // Marks the end of the replay so viewers can render history in one pass instead of as a live stream.
    const sendReplayed = (seq: number, runId: string | null) =>
      res.write(`event: replayed\ndata: ${JSON.stringify({ seq, runId })}\n\n`);
    // Not running: the gateway keeps no transcript (the agent does), so there is nothing to replay.
    // Clients reopen the session first (POST .../reopen), then stream.
    if (!live) {
      sendReplayed(0, null);
      res.end();
      return;
    }
    let lastSent = after;
    const sendOnce = (event: GatewayEvent) => {
      if (event.seq <= lastSent || res.writableEnded) return;
      lastSent = event.seq;
      send(event);
      if (isTerminal(event)) res.end();
    };
    // Subscribe before replaying so nothing emitted in between is missed; sendOnce drops overlap.
    const pendingLive: GatewayEvent[] = [];
    let isReplaying = true;
    const unsubscribe = live.subscribe((event) => (isReplaying ? pendingLive.push(event) : sendOnce(event)));
    for (const event of live.eventsAfter(after)) sendOnce(event);
    isReplaying = false;
    for (const event of pendingLive) sendOnce(event);
    if (!res.writableEnded) sendReplayed(lastSent, live.runId);
    const ping = setInterval(() => res.write(": ping\n\n"), SSE_PING_MS);
    ping.unref();
    res.on("close", () => {
      clearInterval(ping);
      unsubscribe();
    });
  });

  app.post<{ Params: { id: string } }>(
    "/v1/acp/sessions/:id/prompt",
    { bodyLimit: PROMPT_BODY_LIMIT_BYTES },
    async (req, reply) => {
      requireWrite(req);
      await requireVisibleSession(req);
      const session = sessions.get(req.params.id);
      const body = (req.body ?? {}) as { text?: unknown; images?: unknown; autoTitle?: unknown; intent?: unknown };
      let text = "";
      if (body.text !== undefined) {
        if (typeof body.text !== "string" || body.text.length > config.maxPromptChars) {
          throw new GatewayError(
            400,
            "invalid_input",
            `text must be a string of at most ${config.maxPromptChars} characters`,
          );
        }
        text = body.text;
      }
      let autoTitle: boolean | undefined;
      if (body.autoTitle !== undefined) {
        if (typeof body.autoTitle !== "boolean") {
          throw new GatewayError(400, "invalid_input", "autoTitle must be a boolean");
        }
        autoTitle = body.autoTitle;
      }
      if (body.intent !== undefined && body.intent !== "prompt" && body.intent !== "steer") {
        throw new GatewayError(400, "invalid_input", 'intent must be "prompt" or "steer"');
      }
      const validated = validatePromptImages(body.images);
      if (!validated.ok) {
        throw new GatewayError(400, validated.code, validated.message, validated.details);
      }
      if (text.trim().length === 0 && validated.images.length === 0) {
        throw new GatewayError(400, "invalid_input", "Prompt must include text or at least one image");
      }
      const summary = session.summary();
      if (summary.status !== "ready") throw new GatewayError(409, "session_not_ready", "Session is not ready");
      if (validated.images.length > 0 && !session.promptCapabilities().image) {
        throw new GatewayError(
          409,
          "image_not_supported",
          `${summary.agentLabel} does not support image attachments`,
          { agentId: summary.agentId },
        );
      }
      if (summary.isBusy) {
        if (!session.promptCapabilities().steering) {
          throw new GatewayError(409, "turn_in_progress", "Wait for the current turn or cancel it");
        }
        if (session.hasPendingInteractions()) {
          throw new GatewayError(
            409,
            "turn_awaiting_input",
            "Answer the pending permission or question, or cancel the turn, before steering",
          );
        }
        try {
          await session.steer(text, validated.images);
        } catch (error) {
          if (error instanceof SteerRejectedError) {
            throw new GatewayError(409, "steer_rejected", error.message);
          }
          throw error;
        }
        return reply.code(202).send({ accepted: true, mode: "steer" });
      }
      // The turn streams over SSE; the request returns once it is accepted. runTurnPrompt never rejects.
      // Even if the caller passed `intent: "steer"` right as the previous turn ended, start a normal turn seamlessly.
      void session.prompt(text, validated.images, autoTitle !== undefined ? { autoTitle } : undefined);
      return reply.code(202).send({ accepted: true, mode: "turn" });
    },
  );

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/cancel", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    await sessions.cancel(req.params.id);
    await delegations.cancelForParent(req.params.id, {
      reason: "Parent turn cancelled",
      notifyParent: false,
    });
    return { ok: true };
  });

  app.post<{ Params: { id: string; requestId: string } }>(
    "/v1/acp/sessions/:id/permissions/:requestId",
    async (req) => {
      requireWrite(req);
      await requireVisibleSession(req);
      const optionId = stringField(req.body, "optionId", 200) ?? null;
      const isResolved = sessions.get(req.params.id).resolvePermission(req.params.requestId, optionId);
      if (!isResolved) throw new GatewayError(404, "permission_not_found", "No open permission request with that id");
      return { ok: true };
    },
  );

  app.post<{ Params: { id: string; questionId: string } }>(
    "/v1/acp/sessions/:id/questions/:questionId",
    { bodyLimit: QUESTION_BODY_LIMIT_BYTES },
    async (req) => {
      requireWrite(req);
      await requireVisibleSession(req);
      const result = sessions.get(req.params.id).answerQuestion(req.params.questionId, parseQuestionResponse(req.body));
      switch (result.status) {
        case "ok":
          return { ok: true };
        case "not_found":
          throw new GatewayError(404, "question_not_found", "No question with that id in this run");
        case "closed":
          throw new GatewayError(409, "question_closed", `This question is already ${result.outcome}`, { outcome: result.outcome });
        case "unsupported":
          throw new GatewayError(409, "question_unsupported", "This question can only be declined or cancelled");
        case "invalid":
          throw new GatewayError(400, "invalid_answer", "Some answers are not valid", { fields: result.fields });
      }
    },
  );

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/mode", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    const session = sessions.get(req.params.id);
    const modeId = stringField(req.body, "modeId", 200);
    const { modes } = session.config();
    if (!modes) throw new GatewayError(409, "not_supported", "This agent does not offer session modes");
    if (!modeId || !modes.availableModes.some((m) => m.id === modeId)) {
      throw new GatewayError(400, "invalid_input", "modeId must be one of the agent's available modes");
    }
    await callAgent(() => session.setMode(modeId));
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/config", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    const session = sessions.get(req.params.id);
    const configId = stringField(req.body, "configId", 200);
    const value = (req.body as { value?: unknown } | null)?.value;
    const option = session.config().configOptions.find((o) => o.id === configId);
    if (!configId || !option) throw new GatewayError(400, "invalid_input", "configId must be one of the agent's options");
    if (!isValidConfigValue(option, value)) {
      throw new GatewayError(400, "invalid_input", `value is not a valid choice for ${option.name}`);
    }
    await callAgent(() => session.setConfigOption(configId, value));
    return { ok: true };
  });

  app.patch<{ Params: { id: string } }>("/v1/acp/sessions/:id", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    const body = req.body as Record<string, unknown> | null;
    const hasTitle = body?.title !== undefined;
    const isArchived = archivedField(body);
    if (!hasTitle && isArchived === undefined) {
      throw new GatewayError(400, "invalid_input", "Send title, isArchived, or both");
    }
    // Validate everything before changing anything, so a bad field never half-applies.
    const title = hasTitle ? titleField(body) : undefined;
    let summary = sessions.summary(req.params.id);
    if (title !== undefined) summary = sessions.rename(req.params.id, title);
    if (isArchived !== undefined) summary = sessions.setArchived(req.params.id, isArchived);
    return { session: summary };
  });

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/title/regenerate", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    return { session: await sessions.regenerateTitle(req.params.id) };
  });

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/reopen", async (req) => {
    // Starts an agent process, so it needs write access even though it changes no data.
    requireWrite(req);
    const summary = await requireVisibleSession(req);
    const live = sessions.findLive(req.params.id);
    if (live) return { session: live.summary() };
    const spec = agentById.get(summary.agentId);
    if (spec && !(await isAvailable(spec))) {
      throw new GatewayError(503, "agent_unavailable", `${spec.label} is not installed (${spec.command} not on PATH)`);
    }
    // Resolved again (cached briefly) for its current folder; requireVisibleSession already 404s when it's gone.
    const project = await deps.projects.resolve(req.principal!.token, summary.projectId);
    if (!project) throw new GatewayError(404, "project_not_found", `Unknown project ${summary.projectId}`);
    const run = await sessions.reopen(req.params.id, req.principal!.token, project.path);
    return { session: run.summary() };
  });

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/export", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    const branch = stringField(req.body, "branch", 200);
    if (!branch) throw new GatewayError(400, "invalid_input", "branch is required");
    return sessions.exportBranch(req.params.id, branch);
  });

  app.post<{ Params: { id: string } }>("/v1/acp/sessions/:id/close", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    await delegations.cancelForParent(req.params.id, {
      reason: "Parent session stopped",
      notifyParent: false,
    });
    return { session: await sessions.close(req.params.id) };
  });

  app.delete<{ Params: { id: string }; Querystring: { discard?: string } }>("/v1/acp/sessions/:id", async (req) => {
    requireWrite(req);
    await requireVisibleSession(req);
    const discard = req.query.discard === "true" || req.query.discard === "1";
    const removed = await sessions.remove(req.params.id, {
      discard,
      beforeRemove: async () => {
        await delegations.cancelForParent(req.params.id, {
          reason: "Parent session deleted",
          notifyParent: false,
        });
      },
    });
    delegations.forgetSessions([req.params.id, ...removed.deletedChildSessionIds]);
    return {
      ok: true,
      agentHistoryDeleted: removed.agentHistoryDeleted,
      ...(removed.deletedChildSessionIds.length > 0
        ? { deletedChildSessionIds: removed.deletedChildSessionIds }
        : {}),
    };
  });

  app.get<{ Querystring: { parentSessionId?: string; projectId?: string } }>("/v1/acp/delegations", async (req) => {
    const parentSessionId = stringField(req.query, "parentSessionId", 64) ?? undefined;
    const projectId = stringField(req.query, "projectId", 200) ?? undefined;
    const all = delegations.list({
      ...(parentSessionId ? { parentSessionId } : {}),
      ...(projectId ? { projectId } : {}),
    });
    const visible = await Promise.all(
      all.map(async (task) => ((await deps.projects.resolve(req.principal!.token, task.projectId)) ? task : null)),
    );
    return { tasks: visible.filter((t): t is NonNullable<typeof t> => t !== null) };
  });

  app.post("/v1/acp/delegations", async (req, reply) => {
    requireWrite(req);
    const parsed = delegateTaskInputSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new GatewayError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Invalid delegation request", {
        issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const task = await delegations.delegate({
      token: req.principal!.token,
      input: parsed.data,
    });
    return reply.code(201).send({ task });
  });

  app.get<{ Params: { taskId: string } }>("/v1/acp/delegations/:taskId", async (req) => {
    if (!isSessionId(req.params.taskId)) {
      throw new GatewayError(400, "invalid_input", "taskId must be a UUID");
    }
    const task = delegations.get(req.params.taskId);
    const project = await deps.projects.resolve(req.principal!.token, task.projectId);
    if (!project) throw new GatewayError(404, "task_not_found", `Unknown delegated task ${req.params.taskId}`);
    return { task };
  });

  app.post<{ Params: { taskId: string } }>("/v1/acp/delegations/:taskId/cancel", async (req) => {
    requireWrite(req);
    if (!isSessionId(req.params.taskId)) {
      throw new GatewayError(400, "invalid_input", "taskId must be a UUID");
    }
    const existing = delegations.get(req.params.taskId);
    const project = await deps.projects.resolve(req.principal!.token, existing.projectId);
    if (!project) throw new GatewayError(404, "task_not_found", `Unknown delegated task ${req.params.taskId}`);
    return { result: await delegations.cancel(req.params.taskId) };
  });

  // Stop agent processes before connections are torn down, so no harness outlives the gateway.
  app.addHook("preClose", async () => {
    usage.close();
    reaper.stop();
    sessions.closeAll();
  });

  return { app, sessions, reaper, usage, delegations, catalog };
}
