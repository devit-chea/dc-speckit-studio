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
import { defaultApiKeyPath, readApiKeyFile } from "./client.js";

export interface AcpDelegationClientOptions {
  baseUrl?: string;
  apiKey?: string;
  apiKeyFile?: string;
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
 * Typed HTTP client for speckit-acp's cross-harness delegation endpoints.
 */
export class AcpDelegationClient {
  readonly baseUrl: string;
  private readonly apiKey?: string;
  private readonly apiKeyFile: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: AcpDelegationClientOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? "http://127.0.0.1:8766").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.apiKeyFile = opts.apiKeyFile ?? defaultApiKeyPath();
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  private resolveToken(): string {
    if (this.apiKey) return this.apiKey;
    const fromFile = readApiKeyFile(this.apiKeyFile);
    if (!fromFile) {
      throw new SpecKitRestError(
        401,
        "missing_api_key",
        `No API key provided and key file not found at ${this.apiKeyFile}`,
      );
    }
    return fromFile;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = this.resolveToken();
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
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

  async capabilities(opts: { refresh?: boolean } = {}): Promise<OrchestratorCapabilitiesResult> {
    const qs = opts.refresh ? "?refresh=true" : "";
    const data = await this.request<{ agents: RawAgentListing[]; hasSpeckitTools: boolean }>(
      "GET",
      `/v1/acp/agents${qs}`,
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

  async delegateTask(input: DelegateTaskInput): Promise<DelegatedTaskResult> {
    const data = await this.request<{ task: DelegatedTaskResult }>("POST", "/v1/acp/delegations", input);
    return data.task;
  }

  async getTask(taskId: string): Promise<DelegatedTaskResult> {
    const data = await this.request<{ task: DelegatedTaskResult }>(
      "GET",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}`,
    );
    return data.task;
  }

  async listTasks(filter: { parentSessionId?: string; projectId?: string } = {}): Promise<DelegatedTaskResult[]> {
    const params = new URLSearchParams();
    if (filter.parentSessionId) params.set("parentSessionId", filter.parentSessionId);
    if (filter.projectId) params.set("projectId", filter.projectId);
    const qs = params.toString();
    const data = await this.request<{ tasks: DelegatedTaskResult[] }>(
      "GET",
      `/v1/acp/delegations${qs ? `?${qs}` : ""}`,
    );
    return data.tasks;
  }

  async cancelTask(taskId: string): Promise<DelegatedTaskCancelResult> {
    const data = await this.request<{ result: DelegatedTaskCancelResult }>(
      "POST",
      `/v1/acp/delegations/${encodeURIComponent(taskId)}/cancel`,
    );
    return data.result;
  }
}
