import { SpecKitRestError, type BrowserClientOptions } from "./browser.js";
import type {
  FileDiffDocument,
  FileTreeSnapshot,
  IdeDiffQuery,
  IdeFileQuery,
  IdeHealthResponse,
  IdeSearchQuery,
  IdeTreeQuery,
  ProjectCodeSnapshot,
  ProjectSearchResponse,
  ReadOnlyFileDocument,
} from "./ide-types.js";

export type BrowserIdeClientOptions = BrowserClientOptions;

const enc = (s: string) => encodeURIComponent(s);

function appendBool(params: URLSearchParams, key: string, value: boolean | undefined): void {
  if (value !== undefined) params.set(key, value ? "true" : "false");
}

function appendString(params: URLSearchParams, key: string, value: string | undefined): void {
  if (value !== undefined && value !== "") params.set(key, value);
}

/**
 * Browser-safe typed HTTP client targeting the dedicated `speckit-ide` read-only service
 * (default baseUrl `""` routes via Vite `/v1/ide` proxy, or an explicit URL from Studio Settings).
 */
export class BrowserIdeClient {
  public readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: BrowserIdeClientOptions) {
    this.baseUrl = (opts.baseUrl ?? "").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async requestJson<T>(pathWithQuery: string, opts: { skipAuth?: boolean; signal?: AbortSignal } = {}): Promise<T> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (!opts.skipAuth && this.apiKey) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    const res = await this.fetchImpl(`${this.baseUrl}${pathWithQuery}`, {
      method: "GET",
      headers,
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = null;
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new SpecKitRestError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? (text || res.statusText || `HTTP ${res.status}`),
        parsed ?? text,
      );
    }
    return parsed as T;
  }

  async health(signal?: AbortSignal): Promise<IdeHealthResponse> {
    return this.requestJson<IdeHealthResponse>("/healthz", { skipAuth: true, signal });
  }

  async getSummary(
    projectId: string,
    opts: { commitLimit?: number; signal?: AbortSignal } = {},
  ): Promise<ProjectCodeSnapshot> {
    const q = new URLSearchParams();
    if (opts.commitLimit !== undefined) q.set("commitLimit", String(opts.commitLimit));
    const qs = q.toString();
    const res = await this.requestJson<{ ok: true; snapshot: ProjectCodeSnapshot }>(
      `/v1/ide/projects/${enc(projectId)}/summary${qs ? `?${qs}` : ""}`,
      { signal: opts.signal },
    );
    return res.snapshot;
  }

  async getTree(
    projectId: string,
    query: IdeTreeQuery = {},
    signal?: AbortSignal,
  ): Promise<FileTreeSnapshot> {
    const q = new URLSearchParams();
    appendString(q, "mode", query.mode);
    appendBool(q, "includeIgnored", query.includeIgnored);
    appendString(q, "scope", query.scope);
    appendString(q, "stage", query.stage);
    appendString(q, "baseRef", query.baseRef);
    appendString(q, "commitSha", query.commitSha);
    const qs = q.toString();
    const res = await this.requestJson<{ ok: true; tree: FileTreeSnapshot }>(
      `/v1/ide/projects/${enc(projectId)}/tree${qs ? `?${qs}` : ""}`,
      { signal },
    );
    return res.tree;
  }

  async getFile(
    projectId: string,
    query: IdeFileQuery,
    signal?: AbortSignal,
  ): Promise<ReadOnlyFileDocument> {
    const q = new URLSearchParams();
    q.set("path", query.path);
    appendString(q, "ref", query.ref);
    appendBool(q, "revealSecret", query.revealSecret);
    appendBool(q, "force", query.force);
    const res = await this.requestJson<{ ok: true; file: ReadOnlyFileDocument }>(
      `/v1/ide/projects/${enc(projectId)}/file?${q.toString()}`,
      { signal },
    );
    return res.file;
  }

  async getDiff(
    projectId: string,
    query: IdeDiffQuery,
    signal?: AbortSignal,
  ): Promise<FileDiffDocument> {
    const q = new URLSearchParams();
    q.set("path", query.path);
    appendString(q, "scope", query.scope);
    appendString(q, "stage", query.stage);
    appendString(q, "baseRef", query.baseRef);
    appendString(q, "commitSha", query.commitSha);
    appendBool(q, "revealSecret", query.revealSecret);
    appendBool(q, "force", query.force);
    const res = await this.requestJson<{ ok: true; diff: FileDiffDocument }>(
      `/v1/ide/projects/${enc(projectId)}/diff?${q.toString()}`,
      { signal },
    );
    return res.diff;
  }

  async search(
    projectId: string,
    query: IdeSearchQuery,
    signal?: AbortSignal,
  ): Promise<ProjectSearchResponse> {
    const q = new URLSearchParams();
    q.set("q", query.q);
    appendBool(q, "isRegex", query.isRegex);
    appendBool(q, "isCaseSensitive", query.isCaseSensitive);
    appendBool(q, "isWholeWord", query.isWholeWord);
    appendString(q, "includeGlob", query.includeGlob);
    appendString(q, "excludeGlob", query.excludeGlob);
    if (query.maxMatches !== undefined) q.set("maxMatches", String(query.maxMatches));
    const res = await this.requestJson<{ ok: true; search: ProjectSearchResponse }>(
      `/v1/ide/projects/${enc(projectId)}/search?${q.toString()}`,
      { signal },
    );
    return res.search;
  }

  buildRawImageUrl(
    projectId: string,
    query: { path: string; ref?: string; revealSecret?: boolean },
  ): string {
    const q = new URLSearchParams();
    q.set("path", query.path);
    appendString(q, "ref", query.ref);
    appendBool(q, "revealSecret", query.revealSecret);
    return `${this.baseUrl}/v1/ide/projects/${enc(projectId)}/raw?${q.toString()}`;
  }

  /** Fetches raw image bytes with Bearer auth and returns a Blob (for safe object-URL rendering). */
  async fetchRawImageBlob(
    projectId: string,
    query: { path: string; ref?: string; revealSecret?: boolean },
    signal?: AbortSignal,
  ): Promise<Blob> {
    const url = this.buildRawImageUrl(projectId, query);
    const headers: Record<string, string> = {};
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;
    const res = await this.fetchImpl(url, { method: "GET", headers, ...(signal ? { signal } : {}) });
    if (!res.ok) {
      throw new SpecKitRestError(res.status, `http_${res.status}`, `Image load failed (HTTP ${res.status})`);
    }
    return res.blob();
  }
}
