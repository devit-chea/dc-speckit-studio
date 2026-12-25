import type {
  AcpRegistrySearchEntry,
  AgentListing,
  CreateLocalAgentInput,
  GatewayEvent,
  HarnessUsageSnapshot,
  InstallRegistryAgentInput,
  ProbedHarnessOptions,
  PromptImageInput,
  QuestionResponse,
  SandboxExportSummary,
  SandboxMode,
  SandboxRuntime,
  SessionSummary,
  UpdateAgentConfigInput,
  UpgradeRegistryAgentInput,
} from "./types";

const REQUEST_TIMEOUT_MS = 120_000;
/** SSE event name the gateway sends once it has replayed a session's backlog. */
const REPLAYED_EVENT = "replayed";

export interface ReplayedMarker {
  /** Last replayed seq; NaN when the gateway sent something unexpected. */
  seq: number;
  /** The run the replay belongs to; null when the session isn't running. */
  runId: string | null;
}

/** The "replayed" marker, validated: it comes from the network. */
export function parseReplayedMarker(data: string): ReplayedMarker {
  const parsed = JSON.parse(data) as { seq?: unknown; runId?: unknown };
  return {
    seq: typeof parsed.seq === "number" && Number.isFinite(parsed.seq) ? parsed.seq : Number.NaN,
    runId: typeof parsed.runId === "string" ? parsed.runId : null,
  };
}

export class GatewayError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** The gateway's `error.details`, e.g. per-field messages for `invalid_answer`. */
    readonly details: Record<string, unknown> | null = null,
  ) {
    super(message);
  }
}

/**
 * Client for the speckit-acp gateway. An empty base URL means same-origin
 * (`/v1/acp` through the Vite proxy); the bearer token is the speckit-rest one.
 */
export class AcpGatewayClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly token: string,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  listAgents(opts: boolean | { refresh?: boolean; includeDisabled?: boolean } = false) {
    const normalized = typeof opts === "boolean" ? { refresh: opts, includeDisabled: false } : opts;
    const params = new URLSearchParams();
    if (normalized.refresh) params.set("refresh", "1");
    if (normalized.includeDisabled) params.set("includeDisabled", "1");
    const qs = params.toString();
    return this.request<{ agents: AgentListing[]; hasSpeckitTools: boolean }>(
      "GET",
      `/v1/acp/agents${qs ? `?${qs}` : ""}`,
    );
  }

  /** Search the official ACP Registry catalog via the gateway. */
  searchAcpRegistry(opts: { query?: string; refresh?: boolean; limit?: number; signal?: AbortSignal } = {}) {
    const params = new URLSearchParams();
    if (opts.query?.trim()) params.set("q", opts.query.trim());
    if (opts.refresh) params.set("refresh", "1");
    if (opts.limit !== undefined) params.set("limit", String(opts.limit));
    const qs = params.toString();
    return this.request<{ agents: AcpRegistrySearchEntry[] }>(
      "GET",
      `/v1/acp/registry/search${qs ? `?${qs}` : ""}`,
      undefined,
      opts.signal,
    );
  }

  /** Install an agent from the official ACP Registry. */
  installRegistryAgent(input: InstallRegistryAgentInput) {
    return this.request<{ agent: AgentListing }>("POST", "/v1/acp/agents/registry/install", input);
  }

  /** Upgrade (or force-reinstall) an installed ACP Registry agent to the latest registry version. */
  upgradeRegistryAgent(agentId: string, input: UpgradeRegistryAgentInput = {}) {
    return this.request<{
      agent: AgentListing;
      previousVersion: string | null;
      currentVersion: string;
      upgraded: boolean;
    }>("POST", `/v1/acp/agents/${encodeURIComponent(agentId)}/upgrade`, input);
  }

  /** Register a custom local ACP agent command. */
  createLocalAgent(input: CreateLocalAgentInput) {
    return this.request<{ agent: AgentListing }>("POST", "/v1/acp/agents", input);
  }

  /** Update a configured agent's settings (e.g., enable/disable or override command). */
  updateAgentConfig(agentId: string, input: UpdateAgentConfigInput) {
    return this.request<{ agent: AgentListing }>(
      "PATCH",
      `/v1/acp/agents/${encodeURIComponent(agentId)}`,
      input,
    );
  }

  /** Uninstall a registry agent or remove a custom local agent configuration. */
  deleteAgentConfig(agentId: string) {
    return this.request<{ ok: true; managedBinaryRemoved: boolean }>(
      "DELETE",
      `/v1/acp/agents/${encodeURIComponent(agentId)}`,
    );
  }

  /** Ephemerally probe a harness's available modes, models, effort levels, and capabilities without starting a session. */
  probeAgentOptions(
    agentId: string,
    projectId: string,
    options: { model?: string; refresh?: boolean; signal?: AbortSignal } = {},
  ) {
    const params = new URLSearchParams({ projectId });
    if (options.model) params.set("model", options.model);
    if (options.refresh) params.set("refresh", "1");
    return this.request<{ options: ProbedHarnessOptions }>(
      "GET",
      `/v1/acp/agents/${encodeURIComponent(agentId)}/options?${params.toString()}`,
      undefined,
      options.signal,
    );
  }

  getSandboxRuntime(refresh = false) {
    const q = refresh ? "?refresh=1" : "";
    return this.request<{ sandbox: SandboxRuntime }>("GET", `/v1/acp/sandbox${q}`);
  }

  /**
   * With a project: its live sessions and history, newest first.
   * Without a project: live sessions across visible projects, or live + history when `includeHistory` is true.
   */
  listSessions(projectId?: string, opts?: { includeHistory?: boolean }) {
    const query = projectId
      ? `?projectId=${encodeURIComponent(projectId)}`
      : opts?.includeHistory
        ? "?includeHistory=true"
        : "";
    return this.request<{ sessions: SessionSummary[] }>("GET", `/v1/acp/sessions${query}`);
  }

  createSession(input: {
    agentId: string;
    projectId: string;
    withSpeckitTools: boolean;
    sandbox?: { mode: SandboxMode };
    launchOptions?: Record<string, boolean>;
    initialModeId?: string;
    initialConfigOptions?: Record<string, string | boolean>;
    restoreAgentSessionId?: string;
  }) {
    return this.request<{ session: SessionSummary }>("POST", "/v1/acp/sessions", input);
  }

  exportBranch(sessionId: string, branch: string) {
    return this.request<{ export: SandboxExportSummary; session: SessionSummary }>(
      "POST",
      `/v1/acp/sessions/${encodeURIComponent(sessionId)}/export`,
      { branch },
    );
  }

  prompt(
    sessionId: string,
    text: string,
    images?: PromptImageInput[],
    options?: { autoTitle?: boolean; intent?: "prompt" | "steer" },
  ) {
    const body = {
      text,
      ...(images && images.length > 0 ? { images } : {}),
      ...(options?.autoTitle !== undefined ? { autoTitle: options.autoTitle } : {}),
      ...(options?.intent !== undefined ? { intent: options.intent } : {}),
    };
    return this.request<{ accepted: true; mode?: "turn" | "steer" }>(
      "POST",
      `/v1/acp/sessions/${encodeURIComponent(sessionId)}/prompt`,
      body,
    );
  }

  cancel(sessionId: string) {
    return this.request<{ ok: true }>("POST", `/v1/acp/sessions/${encodeURIComponent(sessionId)}/cancel`);
  }

  respondPermission(sessionId: string, requestId: string, optionId: string | null) {
    const path = `/v1/acp/sessions/${encodeURIComponent(sessionId)}/permissions/${encodeURIComponent(requestId)}`;
    return this.request<{ ok: true }>("POST", path, optionId === null ? {} : { optionId });
  }

  /** Answer an agent question; rejects with `invalid_answer` (details.fields) or `question_closed`. */
  respondQuestion(sessionId: string, questionId: string, response: QuestionResponse) {
    const path = `/v1/acp/sessions/${encodeURIComponent(sessionId)}/questions/${encodeURIComponent(questionId)}`;
    return this.request<{ ok: true }>("POST", path, response);
  }

  setMode(sessionId: string, modeId: string) {
    return this.request<{ ok: true }>("POST", `/v1/acp/sessions/${encodeURIComponent(sessionId)}/mode`, { modeId });
  }

  setConfigOption(sessionId: string, configId: string, value: string | boolean) {
    return this.request<{ ok: true }>("POST", `/v1/acp/sessions/${encodeURIComponent(sessionId)}/config`, {
      configId,
      value,
    });
  }

  /** Stop the agent and keep the session as read-only history. */
  endSession(sessionId: string) {
    return this.request<{ session: SessionSummary }>("POST", `/v1/acp/sessions/${encodeURIComponent(sessionId)}/close`);
  }

  renameSession(sessionId: string, title: string) {
    return this.request<{ session: SessionSummary }>("PATCH", `/v1/acp/sessions/${encodeURIComponent(sessionId)}`, {
      title,
    });
  }

  /** Generate a fresh concise title on demand without interrupting an active turn. */
  regenerateSessionTitle(sessionId: string) {
    return this.request<{ session: SessionSummary }>(
      "POST",
      `/v1/acp/sessions/${encodeURIComponent(sessionId)}/title/regenerate`,
      {},
    );
  }

  /** Permanently delete a session and its transcript (stopping its agent if it is still running). */
  /** Archiving a running session ends it; unarchiving never restarts it. */
  setSessionArchived(sessionId: string, isArchived: boolean) {
    return this.request<{ session: SessionSummary }>("PATCH", `/v1/acp/sessions/${encodeURIComponent(sessionId)}`, {
      isArchived,
    });
  }

  /** `agentHistoryDeleted` is false when the agent kept its own copy of the conversation. */
  deleteSession(sessionId: string, opts: { discard?: boolean } = {}) {
    const q = opts.discard ? "?discard=true" : "";
    return this.request<{ ok: true; agentHistoryDeleted?: boolean }>(
      "DELETE",
      `/v1/acp/sessions/${encodeURIComponent(sessionId)}${q}`,
    );
  }

  /** Start the session's agent again and reopen its conversation (needs a write token). Idempotent. */
  reopenSession(sessionId: string) {
    return this.request<{ session: SessionSummary }>("POST", `/v1/acp/sessions/${encodeURIComponent(sessionId)}/reopen`);
  }

  /**
   * Streams gateway events after `afterSeq` until the signal aborts or the server closes.
   * `onReplayed` fires once the gateway has sent the backlog; later events are live.
   */
  async streamEvents(
    sessionId: string,
    afterSeq: number,
    handlers: { onEvent: (event: GatewayEvent) => void; onReplayed: (marker: ReplayedMarker) => void },
    signal: AbortSignal,
  ): Promise<void> {
    const url = `${this.baseUrl}/v1/acp/sessions/${encodeURIComponent(sessionId)}/events?after=${afterSeq}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${this.token}`, Accept: "text/event-stream" },
      signal,
    });
    if (!res.ok || !res.body) throw await toError(res);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
      let boundary: number;
      while ((boundary = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const lines = block.split(/\r?\n/);
        const eventName = lines.find((line) => line.startsWith("event:"))?.slice(6).trim() ?? "message";
        const data = lines
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("");
        if (!data) continue;
        if (eventName === REPLAYED_EVENT) handlers.onReplayed(parseReplayedMarker(data));
        else handlers.onEvent(JSON.parse(data) as GatewayEvent);
      }
    }
  }

  /** Fetch current cached/persisted usage snapshots for all registered harnesses. */
  getHarnessUsage(options: { refresh?: boolean } = {}) {
    const query = options.refresh ? "?refresh=1" : "";
    return this.request<{ harnesses: HarnessUsageSnapshot[] }>("GET", `/v1/acp/usage${query}`);
  }

  /** Fetch or force-refresh usage telemetry for a single harness. */
  getAgentUsage(agentId: string, options: { refresh?: boolean } = {}) {
    const query = options.refresh ? "?refresh=1" : "";
    return this.request<{ usage: HarnessUsageSnapshot }>("GET", `/v1/acp/usage/${encodeURIComponent(agentId)}${query}`);
  }

  /** List delegated tasks, optionally filtered by parent session or project. */
  listDelegations(filter: { parentSessionId?: string; projectId?: string } = {}, signal?: AbortSignal) {
    const params = new URLSearchParams();
    if (filter.parentSessionId) params.set("parentSessionId", filter.parentSessionId);
    if (filter.projectId) params.set("projectId", filter.projectId);
    const qs = params.toString();
    return this.request<{ tasks: import("@speckit-studio/contracts/acp").DelegatedTaskResult[] }>(
      "GET",
      `/v1/acp/delegations${qs ? `?${qs}` : ""}`,
      undefined,
      signal,
    );
  }

  /** Fetch a single delegated task by ID. */
  getDelegation(taskId: string, signal?: AbortSignal) {
    return this.request<{ task: import("@speckit-studio/contracts/acp").DelegatedTaskResult }>(
      "GET",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}`,
      undefined,
      signal,
    );
  }

  /** Cancel a running delegated task. */
  cancelDelegation(taskId: string, signal?: AbortSignal) {
    return this.request<{ result: import("@speckit-studio/contracts/acp").DelegatedTaskCancelResult }>(
      "POST",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}/cancel`,
      undefined,
      signal,
    );
  }

  private async request<T>(method: string, path: string, body?: unknown, externalSignal?: AbortSignal): Promise<T> {
    const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = externalSignal ? AbortSignal.any([timeoutSignal, externalSignal]) : timeoutSignal;
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal,
    });
    if (!res.ok) throw await toError(res);
    return (await res.json()) as T;
  }
}

async function toError(res: Response): Promise<GatewayError> {
  const fallback = `Agent gateway returned HTTP ${res.status}`;
  try {
    const parsed = (await res.json()) as { error?: { code?: string; message?: string; details?: unknown } };
    const details = parsed.error?.details;
    return new GatewayError(
      res.status,
      parsed.error?.code ?? `http_${res.status}`,
      parsed.error?.message ?? fallback,
      details !== null && typeof details === "object" ? (details as Record<string, unknown>) : null,
    );
  } catch {
    const hint = res.status === 502 || res.status === 504 ? " — is speckit-acp running on 127.0.0.1:8766?" : "";
    return new GatewayError(res.status, `http_${res.status}`, fallback + hint);
  }
}
