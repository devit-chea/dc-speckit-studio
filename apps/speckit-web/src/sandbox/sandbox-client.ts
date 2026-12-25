import type {
  AddNetworkPolicyRuleInput,
  CreateSandboxInput,
  GlobalPolicyPreset,
  SandboxExecInput,
  SandboxExecResult,
  SandboxExportResult,
  SandboxGitCommitResult,
  SandboxGitDiffResult,
  SandboxGitFetchResult,
  SandboxGitState,
  SandboxHarnessInfo,
  SandboxInfo,
  SandboxInspectInfo,
  SandboxPolicyRule,
  SandboxPortMapping,
  SandboxPruneResult,
  SandboxRuntimeStatus,
  SandboxSecretSummary,
  SandboxSettingRecord,
  SandboxUnexportedCheck,
} from "./types";

const REQUEST_TIMEOUT_MS = 60_000;

export class SandboxApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "SandboxApiError";
  }
}

/**
 * Browser client for the speckit-sandbox HTTP service.
 * An empty baseUrl means same-origin (`/v1/sandbox` via the Vite dev proxy).
 */
export class SandboxServiceClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly token: string,
    private readonly fetchImpl?: typeof fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  getRuntime(refresh = false) {
    const q = refresh ? "?refresh=1" : "";
    return this.request<{ runtime: SandboxRuntimeStatus }>("GET", `/v1/sandbox/runtime${q}`);
  }

  listHarnesses() {
    return this.request<{ harnesses: SandboxHarnessInfo[] }>("GET", "/v1/sandbox/harnesses");
  }

  listSandboxes() {
    return this.request<{ sandboxes: SandboxInfo[] }>("GET", "/v1/sandbox/sandboxes");
  }

  inspectSandbox(name: string) {
    return this.request<{ sandbox: SandboxInspectInfo }>(
      "GET",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}`,
    );
  }

  createSandbox(input: CreateSandboxInput) {
    return this.request<{ ok: true; name: string }>("POST", "/v1/sandbox/sandboxes", input);
  }

  stopSandbox(name: string) {
    return this.request<{ ok: true; name: string; status: string }>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/stop`,
    );
  }

  removeSandbox(name: string) {
    return this.request<{ ok: true; name: string; status: string }>(
      "DELETE",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}`,
    );
  }

  pruneSandboxes(opts: { dryRun?: boolean; until?: string } = {}) {
    return this.request<SandboxPruneResult>("POST", "/v1/sandbox/sandboxes/prune", opts);
  }

  execInSandbox(name: string, input: SandboxExecInput) {
    return this.request<SandboxExecResult>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/exec`,
      input,
    );
  }

  listPorts(name: string) {
    return this.request<{ ports: SandboxPortMapping[] }>(
      "GET",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/ports`,
    );
  }

  publishPorts(name: string, specs: string[]) {
    return this.request<{ ports: SandboxPortMapping[] }>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/ports`,
      { specs },
    );
  }

  unpublishPorts(name: string, specs: string[]) {
    return this.request<{ ok: true }>(
      "DELETE",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/ports`,
      { specs },
    );
  }

  getGitState(name: string, cwd: string) {
    const q = `?cwd=${encodeURIComponent(cwd)}`;
    return this.request<{ git: SandboxGitState }>(
      "GET",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/git${q}`,
    );
  }

  getGitDiff(name: string, cwd: string, staged = false) {
    const params = new URLSearchParams({ cwd });
    if (staged) params.set("staged", "1");
    return this.request<SandboxGitDiffResult>(
      "GET",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/git/diff?${params.toString()}`,
    );
  }

  commitGitChanges(name: string, input: { cwd: string; message: string; authorName?: string; authorEmail?: string }) {
    return this.request<{ ok: true; commit: SandboxGitCommitResult }>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/git/commit`,
      input,
    );
  }

  fetchGitRemote(name: string, hostRepoPath: string) {
    return this.request<SandboxGitFetchResult>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/git/fetch`,
      { hostRepoPath },
    );
  }

  exportBranch(
    name: string,
    input: { hostRepoPath: string; branch: string; sourceRef?: string; force?: boolean; commitMessage?: string },
  ) {
    return this.request<{ ok: true; export: SandboxExportResult }>(
      "POST",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/export`,
      input,
    );
  }

  checkUnexportedChanges(name: string, cwd: string, lastExportCommit?: string) {
    const params = new URLSearchParams({ cwd });
    if (lastExportCommit) params.set("lastExportCommit", lastExportCommit);
    return this.request<SandboxUnexportedCheck>(
      "GET",
      `/v1/sandbox/sandboxes/${encodeURIComponent(name)}/changes?${params.toString()}`,
    );
  }

  getPolicy(sandbox?: string) {
    const q = sandbox ? `?sandbox=${encodeURIComponent(sandbox)}` : "";
    return this.request<{ globalPreset: GlobalPolicyPreset; rules: SandboxPolicyRule[] }>(
      "GET",
      `/v1/sandbox/policy${q}`,
    );
  }

  addNetworkPolicyRule(input: AddNetworkPolicyRuleInput) {
    return this.request<{ ok: true; decision: "allow" | "deny"; resource: string; sandbox?: string }>(
      "POST",
      "/v1/sandbox/policy/network",
      input,
    );
  }

  removeNetworkPolicyRule(id: string, sandbox?: string) {
    const q = sandbox ? `?sandbox=${encodeURIComponent(sandbox)}` : "";
    return this.request<{ ok: true; id: string }>(
      "DELETE",
      `/v1/sandbox/policy/network/${encodeURIComponent(id)}${q}`,
    );
  }

  listSecrets(opts: { sandbox?: string; global?: boolean } = {}) {
    const params = new URLSearchParams();
    if (opts.sandbox) params.set("sandbox", opts.sandbox);
    if (opts.global) params.set("global", "1");
    const q = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<{ secrets: SandboxSecretSummary[] }>("GET", `/v1/sandbox/secrets${q}`);
  }

  setSecret(service: string, value: string, sandbox?: string) {
    return this.request<{ ok: true; service: string; sandbox?: string }>(
      "PUT",
      `/v1/sandbox/secrets/${encodeURIComponent(service)}`,
      { value, ...(sandbox ? { sandbox } : {}) },
    );
  }

  removeSecret(service: string, sandbox?: string) {
    const q = sandbox ? `?sandbox=${encodeURIComponent(sandbox)}` : "";
    return this.request<{ ok: true; service: string }>(
      "DELETE",
      `/v1/sandbox/secrets/${encodeURIComponent(service)}${q}`,
    );
  }

  listSettings() {
    return this.request<{ settings: SandboxSettingRecord[] }>("GET", "/v1/sandbox/settings");
  }

  getSetting(key: string) {
    return this.request<{ setting: SandboxSettingRecord }>(
      "GET",
      `/v1/sandbox/settings/${encodeURIComponent(key)}`,
    );
  }

  updateSetting(key: string, value: string | null) {
    return this.request<{ ok: true; key: string; value?: string; unset?: true }>(
      "PATCH",
      `/v1/sandbox/settings/${encodeURIComponent(key)}`,
      { value },
    );
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const fetchFn = this.fetchImpl ?? globalThis.fetch;
      const res = await fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: controller.signal,
      });
      const text = await res.text();
      let json: Record<string, unknown> | null = null;
      if (text) {
        try {
          json = JSON.parse(text) as Record<string, unknown>;
        } catch {
          json = null;
        }
      }
      if (!res.ok) {
        const err = (json?.error as Record<string, unknown> | undefined) ?? undefined;
        const code = typeof err?.code === "string" ? err.code : `http_${res.status}`;
        const message =
          typeof err?.message === "string"
            ? err.message
            : text.trim() || `Sandbox service request failed (${res.status})`;
        const details =
          err?.details && typeof err.details === "object" && !Array.isArray(err.details)
            ? (err.details as Record<string, unknown>)
            : null;
        throw new SandboxApiError(res.status, code, message, details);
      }
      return (json ?? {}) as T;
    } catch (err) {
      if (err instanceof SandboxApiError) throw err;
      if (err instanceof Error && err.name === "AbortError") {
        throw new SandboxApiError(408, "timeout", "Sandbox service request timed out");
      }
      throw new SandboxApiError(
        0,
        "network_error",
        err instanceof Error ? err.message : "Could not reach speckit-sandbox",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}

export function formatSandboxError(err: unknown): string {
  if (err instanceof SandboxApiError) {
    const hint = typeof err.details?.hint === "string" ? ` — ${err.details.hint}` : "";
    const statusPart = err.status > 0 ? `, HTTP ${err.status}` : "";
    return `${err.message}${hint} (${err.code}${statusPart})`;
  }
  return err instanceof Error ? err.message : String(err);
}
