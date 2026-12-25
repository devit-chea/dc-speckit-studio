import {
  MAX_DELEGATE_WAIT_TIMEOUT_MS,
  MAX_DELEGATION_DEPTH,
  type DelegatedTaskCancelResult,
  type DelegatedTaskResult,
  type DelegateTaskInput,
  type HarnessCapabilityEntry,
  type OrchestratorCapabilitiesResult,
} from "@speckit-studio/contracts/acp";
import { SpecKitRestError } from "./browser.js";

export interface BrowserAcpDelegationClientOptions {
  /** Base URL of speckit-acp (empty string = same-origin / Vite proxy). */
  baseUrl?: string;
  /** Bearer API key sent via `Authorization: Bearer <apiKey>`. */
  apiKey: string;
  /** Custom fetch implementation (defaults to global fetch). */
  fetchImpl?: typeof fetch;
}

interface RawAgentListing {
  id: string;
  label: string;
  description: string;
  command: string;
  isAvailable: boolean;
  canSandbox?: boolean;
  supportsSteering?: boolean;
  installHint?: string;
  launchOptions?: HarnessCapabilityEntry["launchOptions"];
}

/**
 * Browser-safe (zero Node.js builtins) typed HTTP client for speckit-acp's
 * cross-harness delegation endpoints.
 */
export class BrowserAcpDelegationClient {
  readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: BrowserAcpDelegationClientOptions) {
    this.baseUrl = (opts.baseUrl ?? "").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(signal ? { signal } : {}),
    });
    const text = await res.text();
    let parsed: unknown = undefined;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string; details?: unknown } }).error
          : undefined;
      throw new SpecKitRestError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? `ACP gateway request failed (${res.status})`,
        errObj?.details ?? parsed,
      );
    }
    return parsed as T;
  }

  async capabilities(opts: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<OrchestratorCapabilitiesResult> {
    const qs = opts.refresh ? "?refresh=true" : "";
    const data = await this.request<{ agents: RawAgentListing[]; hasSpeckitTools: boolean }>(
      "GET",
      `/v1/acp/agents${qs}`,
      undefined,
      opts.signal,
    );
    return {
      harnesses: data.agents.map((agent) => ({
        agentId: agent.id,
        label: agent.label,
        description: agent.description,
        command: agent.command,
        isAvailable: agent.isAvailable,
        canSandbox: Boolean(agent.canSandbox),
        supportsSteering: Boolean(agent.supportsSteering),
        ...(agent.installHint ? { installHint: agent.installHint } : {}),
        launchOptions: agent.launchOptions ?? [],
      })),
      hasSpeckitTools: data.hasSpeckitTools,
      maxWaitTimeoutMs: MAX_DELEGATE_WAIT_TIMEOUT_MS,
      maxDelegationDepth: MAX_DELEGATION_DEPTH,
    };
  }

  async delegateTask(input: DelegateTaskInput, signal?: AbortSignal): Promise<DelegatedTaskResult> {
    const data = await this.request<{ task: DelegatedTaskResult }>("POST", "/v1/acp/delegations", input, signal);
    return data.task;
  }

  async getTask(taskId: string, signal?: AbortSignal): Promise<DelegatedTaskResult> {
    const data = await this.request<{ task: DelegatedTaskResult }>(
      "GET",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}`,
      undefined,
      signal,
    );
    return data.task;
  }

  async listTasks(
    filter: { parentSessionId?: string; projectId?: string } = {},
    signal?: AbortSignal,
  ): Promise<DelegatedTaskResult[]> {
    const params = new URLSearchParams();
    if (filter.parentSessionId) params.set("parentSessionId", filter.parentSessionId);
    if (filter.projectId) params.set("projectId", filter.projectId);
    const qs = params.toString();
    const data = await this.request<{ tasks: DelegatedTaskResult[] }>(
      "GET",
      `/v1/acp/delegations${qs ? `?${qs}` : ""}`,
      undefined,
      signal,
    );
    return data.tasks;
  }

  async cancelTask(taskId: string, signal?: AbortSignal): Promise<DelegatedTaskCancelResult> {
    const data = await this.request<{ result: DelegatedTaskCancelResult }>(
      "POST",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}/cancel`,
      undefined,
      signal,
    );
    return data.result;
  }
}
