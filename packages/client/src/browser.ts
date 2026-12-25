import { createErdClient } from "./erd.js";
import { isDictationSessionId, streamDictationEventsRequest } from "./dictation.js";
import {
  isSpeechPlaybackId,
  speechJsonRequest,
  synthesizeSpeechRequest,
  type SpeechCapabilities,
  type SpeechPlaybackResponse,
  type SpeechReleaseResponse,
} from "./speech.js";
import type {
  AssessStage,
  BugStage,
  CreateFeatureShareInput,
  CreateFeatureShareResponse,
  DictationCancelResponse,
  DictationCapabilities,
  DictationEventHandlers,
  DictationModelsResponse,
  DictationStartResponse,
  DictationStopResponse,
  Envelope,
  GroupDeletionPreview,
  GroupInfo,
  GroupMemberInfo,
  JobAccepted,
  JobView,
  FolderListing,
  ListFeatureSharesResponse,
  ProjectInfo,
  ProjectPathCheck,
  ProjectSandboxSettings,
  ProjectSettings,
  RevokeFeatureShareResponse,
  SddDispatchOptions,
  SddPhase,
  SddSession,
  ServerInfo,
  SharedFeatureContext,
  SharedFeatureDocument,
} from "./types.js";

export class SpecKitRestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message);
    this.name = "SpecKitRestError";
  }
}

export interface BrowserClientOptions {
  /** Base URL of speckit-rest (empty string = same-origin / Vite proxy). */
  baseUrl?: string;
  /** API key sent via `Authorization: Bearer <api-key>`. */
  apiKey: string;
  /** Custom fetch implementation (defaults to global fetch). */
  fetch?: typeof fetch;
}

const FINISHED_STATUSES = new Set(["succeeded", "failed", "cancelled", "timeout", "interrupted"]);
const enc = (s: string) => encodeURIComponent(s);
const encPath = (p: string) => p.split("/").map(encodeURIComponent).join("/");

/**
 * Browser-safe (zero Node.js builtins) typed HTTP client for `speckit-rest`.
 */
export class BrowserSpecKitRestClient {
  public readonly baseUrl: string;
  protected readonly apiKey: string;
  protected readonly fetchImpl: typeof fetch;

  constructor(opts: BrowserClientOptions) {
    this.baseUrl = (opts.baseUrl ?? "").replace(/\/+$/, "");
    this.apiKey = opts.apiKey;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  buildUrl(routePath: string, query?: Record<string, string | number | boolean | undefined>): string {
    const cleanPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    const qs = new URLSearchParams();
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined) qs.set(k, String(v));
      }
    }
    const suffix = [...qs].length ? `?${qs.toString()}` : "";
    return `${this.baseUrl}${cleanPath}${suffix}`;
  }

  async request<T = unknown>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    routePath: string,
    opts: { query?: Record<string, string | number | boolean | undefined>; body?: unknown } = {},
  ): Promise<T> {
    const url = this.buildUrl(routePath, opts.query);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: "application/json",
    };
    const init: RequestInit = { method, headers };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opts.body);
    }

    const res = await this.fetchImpl(url, init);
    const text = await res.text();
    let parsed: unknown = undefined;
    try {
      parsed = text ? (JSON.parse(text) as unknown) : undefined;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new SpecKitRestError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? `HTTP ${res.status} on ${method} ${routePath}`,
        parsed,
      );
    }
    return parsed as T;
  }

  /** Stream Server-Sent Events for a job using `fetch` (so the Authorization header is sent). */
  async streamJobEvents(
    jobId: string,
    handlers: {
      onStatus?: (job: JobView) => void;
      onLog?: (chunk: { stream: string; text: string; replay?: boolean }) => void;
      onDone?: (job: JobView) => void;
    },
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await this.fetchImpl(this.buildUrl(`/v1/jobs/${enc(jobId)}/events`), {
      method: "GET",
      headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "text/event-stream" },
      signal,
    });
    if (!res.ok || !res.body) {
      throw new SpecKitRestError(res.status, "sse_failed", `Failed to stream job ${jobId} (HTTP ${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "message";

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let dataLine = "";
        currentEvent = "message";
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) currentEvent = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine) as unknown;
          if (currentEvent === "status") handlers.onStatus?.(parsed as JobView);
          else if (currentEvent === "log") handlers.onLog?.(parsed as { stream: string; text: string; replay?: boolean });
          else if (currentEvent === "done") handlers.onDone?.(parsed as JobView);
        } catch {
          /* ignore malformed event */
        }
      }
    }
  }

  // ---- System, Projects & Jobs --------------------------------------------------------
  serverInfo() {
    return this.request<ServerInfo>("GET", "/v1/server");
  }

  listCommands() {
    return this.request<{ ok: true; readonly: boolean; commands: { id: string; method: "GET" | "POST" | "PUT" | "DELETE"; path: string; cli: string; risk: string; long: boolean; summary: string }[] }>(
      "GET",
      "/v1/commands",
    );
  }

  listProjects() {
    return this.request<{ ok: true; projects: ProjectInfo[] }>("GET", "/v1/projects");
  }

  registerProject(fullPath: string, id?: string) {
    return this.request<{ ok: true; created: boolean; project: ProjectInfo }>("POST", "/v1/projects/register", {
      body: { path: fullPath, ...(id ? { id } : {}) },
    });
  }

  /** Resolves a path and reports whether `registerProject` would accept it, without adding it. */
  validateProjectPath(fullPath: string, id?: string) {
    return this.request<{ ok: true } & ProjectPathCheck>("POST", "/v1/projects/validate", {
      body: { path: fullPath, ...(id ? { id } : {}) },
    });
  }

  /** Lists the subfolders of `folderPath` (the server's home folder when omitted). */
  listFolders(folderPath?: string) {
    return this.request<{ ok: true } & FolderListing>("GET", "/v1/folders", {
      query: folderPath ? { path: folderPath } : {},
    });
  }

  /** Opens the server host's folder dialog; resolves to null when the user cancels. */
  pickFolder(startPath?: string) {
    return this.request<{ ok: true; path: string | null }>("POST", "/v1/folders/pick", {
      body: startPath ? { startPath } : {},
    });
  }

  unregisterProject(projectId: string) {
    return this.request<{ ok: true; unregistered: string }>("DELETE", `/v1/projects/${enc(projectId)}/registration`);
  }

  // ---- Project Groups -----------------------------------------------------------
  listGroups() {
    return this.request<{ ok: true; groupsDir: string | null; groups: GroupInfo[] }>("GET", "/v1/groups");
  }

  getGroup(groupId: string) {
    return this.request<{ ok: true; group: GroupInfo }>("GET", `/v1/groups/${enc(groupId)}`);
  }

  createGroup(input: { name: string; id?: string; description?: string }) {
    return this.request<{ ok: true; group: GroupInfo }>("POST", "/v1/groups", { body: input });
  }

  updateGroup(groupId: string, patch: { name?: string; description?: string | null }) {
    return this.request<{ ok: true; group: GroupInfo }>("PATCH", `/v1/groups/${enc(groupId)}`, { body: patch });
  }

  getGroupDeletionPreview(groupId: string) {
    return this.request<{ ok: true; preview: GroupDeletionPreview }>(
      "GET",
      `/v1/groups/${enc(groupId)}/deletion-preview`,
    );
  }

  deleteGroup(groupId: string, opts: { confirm: true }) {
    return this.request<{ ok: true; deleted: true; groupId: string; unlinkedMembers: string[] }>(
      "DELETE",
      `/v1/groups/${enc(groupId)}`,
      { body: opts },
    );
  }

  linkGroupMember(groupId: string, input: { path: string; alias?: string }) {
    return this.request<{ ok: true; group: GroupInfo; member: GroupMemberInfo }>(
      "POST",
      `/v1/groups/${enc(groupId)}/members`,
      { body: input },
    );
  }

  updateGroupMember(groupId: string, alias: string, patch: { alias?: string; path?: string }) {
    return this.request<{ ok: true; group: GroupInfo; member: GroupMemberInfo }>(
      "PATCH",
      `/v1/groups/${enc(groupId)}/members/${enc(alias)}`,
      { body: patch },
    );
  }

  repairGroupMember(groupId: string, alias: string) {
    return this.request<{ ok: true; group: GroupInfo; member: GroupMemberInfo }>(
      "POST",
      `/v1/groups/${enc(groupId)}/members/${enc(alias)}/repair`,
    );
  }

  unlinkGroupMember(groupId: string, alias: string) {
    return this.request<{ ok: true; group: GroupInfo; unlinked: true; alias: string }>(
      "DELETE",
      `/v1/groups/${enc(groupId)}/members/${enc(alias)}`,
    );
  }

  initGroupSpecify(
    groupId: string,
    opts: { integration?: string; integrations?: string[]; script?: "sh" | "ps" | "py" } = {},
  ) {
    return this.request<{ ok: true; group: GroupInfo; stdout: string; stderr: string }>(
      "POST",
      `/v1/groups/${enc(groupId)}/init`,
      { body: opts },
    );
  }

  syncGroupSkill(groupId: string) {
    return this.request<{ ok: true; group: GroupInfo }>("POST", `/v1/groups/${enc(groupId)}/skill/sync`);
  }

  listJobs(limit = 50) {
    return this.request<{ ok: true; jobs: JobView[] }>("GET", "/v1/jobs", { query: { limit } });
  }

  getJob(id: string) {
    return this.request<{ ok: true; job: JobView }>("GET", `/v1/jobs/${enc(id)}`);
  }

  cancelJob(id: string) {
    return this.request<{ ok: true; cancelled: boolean; job: JobView }>("DELETE", `/v1/jobs/${enc(id)}`);
  }

  async waitForJob(id: string, opts: { pollMs?: number; timeoutMs?: number } = {}): Promise<JobView> {
    const pollMs = opts.pollMs ?? 250;
    const deadline = Date.now() + (opts.timeoutMs ?? 10 * 60_000);
    for (;;) {
      const { job } = await this.getJob(id);
      if (FINISHED_STATUSES.has(job.status)) return job;
      if (Date.now() > deadline) {
        throw new SpecKitRestError(504, "job_wait_timeout", `Job ${id} did not finish in time (status: ${job.status})`);
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  // ---- Daily SDD ----------------------------------------------------------------------
  sddStatus(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/sdd/status`);
  }

  readConstitution(projectId: string) {
    return this.request<{ ok: true; path: string; content: string }>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/constitution`,
    );
  }

  writeConstitution(projectId: string, content: string) {
    return this.request<{ ok: true; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/sdd/constitution`,
      { body: { content } },
    );
  }

  listFeatures(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/sdd/features`);
  }

  getFeature(projectId: string, feature: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}`,
    );
  }

  createFeature(projectId: string, body: Record<string, unknown>) {
    return this.request<Envelope>("POST", `/v1/projects/${enc(projectId)}/sdd/features`, { body });
  }

  setActiveFeature(projectId: string, feature: string) {
    return this.request<{ ok: true; activeFeature: string; feature_directory: string }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/sdd/active-feature`,
      { body: { feature } },
    );
  }

  readFeatureFile(projectId: string, feature: string, filePath: string) {
    return this.request<{ ok: true; feature: string; path: string; content: string }>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/files/${encPath(filePath)}`,
    );
  }

  writeFeatureFile(projectId: string, feature: string, filePath: string, content: string) {
    return this.request<{ ok: true; feature: string; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/files/${encPath(filePath)}`,
      { body: { content } },
    );
  }

  setupPlan(projectId: string, feature: string, persist = false) {
    return this.request<Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/setup-plan`,
      { body: { persist } },
    );
  }

  setupTasks(projectId: string, feature: string, persist = false) {
    return this.request<Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/setup-tasks`,
      { body: { persist } },
    );
  }

  prerequisites(
    projectId: string,
    feature: string,
    query: { require_spec?: boolean; require_tasks?: boolean; include_tasks?: boolean; paths_only?: boolean; template?: string } = {},
  ) {
    return this.request<Envelope>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/prerequisites`,
      { query },
    );
  }

  resolveTemplate(projectId: string, name: string) {
    return this.request<Envelope>("GET", `/v1/projects/${enc(projectId)}/sdd/templates/${enc(name)}`);
  }

  runSddPhase(projectId: string, phase: SddPhase, body: SddDispatchOptions = {}) {
    return this.request<JobAccepted | Envelope>("POST", `/v1/projects/${enc(projectId)}/sdd/${phase}`, { body });
  }

  runSddCommand(projectId: string, command: string, body: SddDispatchOptions = {}) {
    return this.request<JobAccepted | Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/sdd/commands/${enc(command)}`,
      { body },
    );
  }

  runPrompt(projectId: string, body: Omit<SddDispatchOptions, "args"> & { prompt: string }) {
    return this.request<JobAccepted | Envelope>("POST", `/v1/projects/${enc(projectId)}/sdd/prompt`, { body });
  }

  listSessions(projectId: string) {
    return this.request<{ ok: true; sessions: SddSession[] }>("GET", `/v1/projects/${enc(projectId)}/sdd/sessions`);
  }

  getSession(projectId: string, sessionId: string) {
    return this.request<{ ok: true; session: SddSession }>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/sessions/${enc(sessionId)}`,
    );
  }

  createSession(projectId: string, body: Record<string, unknown>) {
    return this.request<Record<string, unknown>>("POST", `/v1/projects/${enc(projectId)}/sdd/sessions`, { body });
  }

  replySession(projectId: string, sessionId: string, body: Record<string, unknown>) {
    return this.request<Record<string, unknown>>(
      "POST",
      `/v1/projects/${enc(projectId)}/sdd/sessions/${enc(sessionId)}/reply`,
      { body },
    );
  }

  deleteSession(projectId: string, sessionId: string) {
    return this.request<{ ok: true; deleted: string }>(
      "DELETE",
      `/v1/projects/${enc(projectId)}/sdd/sessions/${enc(sessionId)}`,
    );
  }

  // ---- Bugs, Assessments & Config -----------------------------------------------------
  listBugs(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/bugs`);
  }

  readBugFile(projectId: string, slug: string, filePath: string) {
    return this.request<{ ok: true; slug: string; path: string; content: string }>(
      "GET",
      `/v1/projects/${enc(projectId)}/bugs/${enc(slug)}/files/${encPath(filePath)}`,
    );
  }

  writeBugFile(projectId: string, slug: string, filePath: string, content: string) {
    return this.request<{ ok: true; slug: string; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/bugs/${enc(slug)}/files/${encPath(filePath)}`,
      { body: { content } },
    );
  }

  runBugStage(projectId: string, slug: string, stage: BugStage, body: SddDispatchOptions = {}) {
    return this.request<JobAccepted | Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/bugs/${enc(slug)}/${stage}`,
      { body },
    );
  }

  listAssessments(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/assessments`);
  }

  readAssessmentFile(projectId: string, slug: string, filePath: string) {
    return this.request<{ ok: true; slug: string; path: string; content: string }>(
      "GET",
      `/v1/projects/${enc(projectId)}/assessments/${enc(slug)}/files/${encPath(filePath)}`,
    );
  }

  writeAssessmentFile(projectId: string, slug: string, filePath: string, content: string) {
    return this.request<{ ok: true; slug: string; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/assessments/${enc(slug)}/files/${encPath(filePath)}`,
      { body: { content } },
    );
  }

  runAssessmentStage(projectId: string, slug: string, stage: AssessStage, body: SddDispatchOptions = {}) {
    return this.request<JobAccepted | Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/assessments/${enc(slug)}/${stage}`,
      { body },
    );
  }

  getProjectConfig(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/config/project`);
  }

  readHooks(projectId: string) {
    return this.request<{ ok: true; path: string; exists: boolean; content: string }>(
      "GET",
      `/v1/projects/${enc(projectId)}/config/hooks`,
    );
  }

  writeHooks(projectId: string, content: string) {
    return this.request<{ ok: true; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/config/hooks`,
      { body: { content } },
    );
  }

  readExtensionConfig(projectId: string, extensionId: string) {
    return this.request<Record<string, unknown>>(
      "GET",
      `/v1/projects/${enc(projectId)}/config/extensions/${enc(extensionId)}`,
    );
  }

  writeExtensionConfig(projectId: string, extensionId: string, content: string) {
    return this.request<{ ok: true; extension: string; path: string; bytes: number }>(
      "PUT",
      `/v1/projects/${enc(projectId)}/config/extensions/${enc(extensionId)}`,
      { body: { content } },
    );
  }

  // ---- Project Settings ---------------------------------------------------------
  getProjectSettings(projectId: string) {
    return this.request<{ ok: true; settings: ProjectSettings }>("GET", `/v1/projects/${enc(projectId)}/settings`);
  }

  patchProjectSettings(projectId: string, sandbox: Partial<ProjectSandboxSettings>) {
    return this.request<{ ok: true; settings: ProjectSettings }>("PATCH", `/v1/projects/${enc(projectId)}/settings`, {
      body: { sandbox },
    });
  }

  // ---- Verify -------------------------------------------------------------------
  verifyTargets(projectId: string) {
    return this.request<Record<string, unknown>>("GET", `/v1/projects/${enc(projectId)}/verify/targets`);
  }

  verifyRun(projectId: string, target: string, sync = false) {
    return this.request<JobAccepted | Envelope>(
      "POST",
      `/v1/projects/${enc(projectId)}/verify/${enc(target)}`,
      { body: { sync } },
    );
  }

  // ---- Feature Share Links (Owner Management) -----------------------------------
  listFeatureShares(projectId: string, feature: string): Promise<ListFeatureSharesResponse> {
    return this.request<ListFeatureSharesResponse>(
      "GET",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/shares`,
    );
  }

  createFeatureShare(
    projectId: string,
    feature: string,
    body: CreateFeatureShareInput = {},
  ): Promise<CreateFeatureShareResponse> {
    return this.request<CreateFeatureShareResponse>(
      "POST",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/shares`,
      { body },
    );
  }

  revokeFeatureShare(
    projectId: string,
    feature: string,
    shareId: string,
    opts: { confirm: true },
  ): Promise<RevokeFeatureShareResponse> {
    return this.request<RevokeFeatureShareResponse>(
      "DELETE",
      `/v1/projects/${enc(projectId)}/sdd/features/${enc(feature)}/shares/${enc(shareId)}`,
      { query: { confirm: opts.confirm } },
    );
  }

  // ---- ERD & Schema Designer ----------------------------------------------------
  private get erdClient() {
    return createErdClient(this);
  }

  listErdProjects() { return this.erdClient.listErdProjects(); }
  createErdProject(input: Parameters<ReturnType<typeof createErdClient>["createErdProject"]>[0]) { return this.erdClient.createErdProject(input); }
  getErdProject(projectId: string) { return this.erdClient.getErdProject(projectId); }
  updateErdProject(projectId: string, patch: Parameters<ReturnType<typeof createErdClient>["updateErdProject"]>[1]) { return this.erdClient.updateErdProject(projectId, patch); }
  duplicateErdProject(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["duplicateErdProject"]>[1]) { return this.erdClient.duplicateErdProject(projectId, input); }
  getErdProjectDeletionPreview(projectId: string) { return this.erdClient.getErdProjectDeletionPreview(projectId); }
  deleteErdProject(projectId: string, confirm = false) { return this.erdClient.deleteErdProject(projectId, confirm); }
  getErdSchema(projectId: string, opts?: Parameters<ReturnType<typeof createErdClient>["getErdSchema"]>[1]) { return this.erdClient.getErdSchema(projectId, opts); }
  searchErdSchema(projectId: string, opts: Parameters<ReturnType<typeof createErdClient>["searchErdSchema"]>[1]) { return this.erdClient.searchErdSchema(projectId, opts); }
  getErdTableNeighborhood(projectId: string, tableId: string, hops: 1 | 2 = 1) { return this.erdClient.getErdTableNeighborhood(projectId, tableId, hops); }
  previewErdImpact(projectId: string, operations: Parameters<ReturnType<typeof createErdClient>["previewErdImpact"]>[1]) { return this.erdClient.previewErdImpact(projectId, operations); }
  applyErdSchemaBatch(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["applyErdSchemaBatch"]>[1]) { return this.erdClient.applyErdSchemaBatch(projectId, input); }
  getErdDiagnostics(projectId: string) { return this.erdClient.getErdDiagnostics(projectId); }
  listErdDiagrams(projectId: string) { return this.erdClient.listErdDiagrams(projectId); }
  createErdDiagram(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["createErdDiagram"]>[1]) { return this.erdClient.createErdDiagram(projectId, input); }
  getErdDiagram(projectId: string, diagramId: string) { return this.erdClient.getErdDiagram(projectId, diagramId); }
  saveErdDiagram(projectId: string, diagramId: string, payload: Parameters<ReturnType<typeof createErdClient>["saveErdDiagram"]>[2]) { return this.erdClient.saveErdDiagram(projectId, diagramId, payload); }
  duplicateErdDiagram(projectId: string, diagramId: string, name: string) { return this.erdClient.duplicateErdDiagram(projectId, diagramId, name); }
  deleteErdDiagram(projectId: string, diagramId: string) { return this.erdClient.deleteErdDiagram(projectId, diagramId); }
  listErdSnapshots(projectId: string) { return this.erdClient.listErdSnapshots(projectId); }
  createErdSnapshot(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["createErdSnapshot"]>[1]) { return this.erdClient.createErdSnapshot(projectId, input); }
  diffErdSnapshots(projectId: string, from: string, to = "current") { return this.erdClient.diffErdSnapshots(projectId, from, to); }
  restoreErdSnapshot(projectId: string, snapshotId: string, input: Parameters<ReturnType<typeof createErdClient>["restoreErdSnapshot"]>[2]) { return this.erdClient.restoreErdSnapshot(projectId, snapshotId, input); }
  deleteErdSnapshot(projectId: string, snapshotId: string, confirm = false) { return this.erdClient.deleteErdSnapshot(projectId, snapshotId, confirm); }
  previewErdImport(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["previewErdImport"]>[1]) { return this.erdClient.previewErdImport(projectId, input); }
  applyErdImport(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["applyErdImport"]>[1]) { return this.erdClient.applyErdImport(projectId, input); }
  exportErdSchema(projectId: string, opts: Parameters<ReturnType<typeof createErdClient>["exportErdSchema"]>[1]) { return this.erdClient.exportErdSchema(projectId, opts); }
  listErdProposals(projectId: string, status?: Parameters<ReturnType<typeof createErdClient>["listErdProposals"]>[1]) { return this.erdClient.listErdProposals(projectId, status); }
  stageErdProposal(projectId: string, input: Parameters<ReturnType<typeof createErdClient>["stageErdProposal"]>[1]) { return this.erdClient.stageErdProposal(projectId, input); }
  applyErdProposal(projectId: string, proposalId: string, input: Parameters<ReturnType<typeof createErdClient>["applyErdProposal"]>[2]) { return this.erdClient.applyErdProposal(projectId, proposalId, input); }
  rejectErdProposal(projectId: string, proposalId: string, reason?: string) { return this.erdClient.rejectErdProposal(projectId, proposalId, reason); }
  erdInfo() { return this.erdClient.erdInfo(); }
  listAllErdConversations(opts?: Parameters<ReturnType<typeof createErdClient>["listAllErdConversations"]>[0]) { return this.erdClient.listAllErdConversations(opts); }
  listErdConversations(projectId: string, opts?: Parameters<ReturnType<typeof createErdClient>["listErdConversations"]>[1]) { return this.erdClient.listErdConversations(projectId, opts); }
  createErdConversation(projectId: string, input?: Parameters<ReturnType<typeof createErdClient>["createErdConversation"]>[1]) { return this.erdClient.createErdConversation(projectId, input); }
  updateErdConversation(projectId: string, conversationId: string, patch: Parameters<ReturnType<typeof createErdClient>["updateErdConversation"]>[2]) { return this.erdClient.updateErdConversation(projectId, conversationId, patch); }
  deleteErdConversation(projectId: string, conversationId: string, confirm = false) { return this.erdClient.deleteErdConversation(projectId, conversationId, confirm); }

  // ---- Dictation bridge (local Hex desktop) ------------------------------------
  private assertDictationSessionId(sessionId: string): void {
    if (!isDictationSessionId(sessionId)) {
      throw new SpecKitRestError(400, "dictation_protocol_error", "Invalid dictation session id");
    }
  }

  getDictationCapabilities(): Promise<DictationCapabilities> {
    return this.request<DictationCapabilities>("GET", "/v1/dictation/capabilities");
  }

  getDictationModels(): Promise<DictationModelsResponse> {
    return this.request<DictationModelsResponse>("GET", "/v1/dictation/models");
  }

  setDictationModel(model: string): Promise<DictationModelsResponse> {
    return this.request<DictationModelsResponse>("POST", "/v1/dictation/model", { body: { model } });
  }

  startDictation(): Promise<DictationStartResponse> {
    return this.request<DictationStartResponse>("POST", "/v1/dictation/sessions");
  }

  stopDictation(sessionId: string): Promise<DictationStopResponse> {
    this.assertDictationSessionId(sessionId);
    return this.request<DictationStopResponse>(
      "POST",
      `/v1/dictation/sessions/${encodeURIComponent(sessionId)}/stop`,
    );
  }

  async cancelDictation(
    sessionId: string,
    options: { keepalive?: boolean; signal?: AbortSignal } = {},
  ): Promise<DictationCancelResponse> {
    this.assertDictationSessionId(sessionId);
    const url = this.buildUrl(`/v1/dictation/sessions/${encodeURIComponent(sessionId)}/cancel`);
    const init: RequestInit = {
      method: "POST",
      headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "application/json" },
    };
    if (options.keepalive) init.keepalive = true;
    if (options.signal) init.signal = options.signal;
    const res = await this.fetchImpl(url, init);
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = text ? (JSON.parse(text) as unknown) : undefined;
    } catch {
      parsed = text;
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new SpecKitRestError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? `HTTP ${res.status} on POST /v1/dictation/sessions/cancel`,
        parsed,
      );
    }
    return parsed as DictationCancelResponse;
  }

  streamDictationEvents(
    sessionId: string,
    handlers: DictationEventHandlers,
    signal?: AbortSignal,
  ): Promise<void> {
    this.assertDictationSessionId(sessionId);
    return streamDictationEventsRequest(
      {
        url: this.buildUrl(`/v1/dictation/sessions/${encodeURIComponent(sessionId)}/events`),
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: "text/event-stream",
        },
        fetchImpl: this.fetchImpl,
        makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      },
      handlers,
      signal,
    );
  }

  // ---- Local Kokoro speech (read-aloud) ---------------------------------------
  private assertSpeechPlaybackId(playbackId: string): void {
    if (!isSpeechPlaybackId(playbackId)) {
      throw new SpecKitRestError(400, "speech_protocol_error", "Invalid speech playback id");
    }
  }

  getSpeechCapabilities(signal?: AbortSignal): Promise<SpeechCapabilities> {
    return speechJsonRequest<SpeechCapabilities>({
      url: this.buildUrl("/v1/speech/capabilities"),
      method: "GET",
      apiKey: this.apiKey,
      fetchImpl: this.fetchImpl,
      makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      signal,
    });
  }

  acquireSpeechPlayback(signal?: AbortSignal): Promise<SpeechPlaybackResponse> {
    return speechJsonRequest<SpeechPlaybackResponse>({
      url: this.buildUrl("/v1/speech/playback"),
      method: "POST",
      apiKey: this.apiKey,
      fetchImpl: this.fetchImpl,
      makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      signal,
    });
  }

  renewSpeechPlayback(playbackId: string, signal?: AbortSignal): Promise<SpeechPlaybackResponse> {
    this.assertSpeechPlaybackId(playbackId);
    return speechJsonRequest<SpeechPlaybackResponse>({
      url: this.buildUrl(`/v1/speech/playback/${encodeURIComponent(playbackId)}/renew`),
      method: "POST",
      apiKey: this.apiKey,
      fetchImpl: this.fetchImpl,
      makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      signal,
    });
  }

  releaseSpeechPlayback(
    playbackId: string,
    options: { keepalive?: boolean; signal?: AbortSignal } = {},
  ): Promise<SpeechReleaseResponse> {
    this.assertSpeechPlaybackId(playbackId);
    return speechJsonRequest<SpeechReleaseResponse>({
      url: this.buildUrl(`/v1/speech/playback/${encodeURIComponent(playbackId)}/release`),
      method: "POST",
      apiKey: this.apiKey,
      fetchImpl: this.fetchImpl,
      makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      ...(options.keepalive ? { keepalive: true } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  }

  synthesizeSpeechSegment(
    playbackId: string,
    text: string,
    options: { signal?: AbortSignal; voice?: string; speed?: number } = {},
  ): Promise<ArrayBuffer> {
    return synthesizeSpeechRequest({
      url: this.buildUrl("/v1/speech/synthesize"),
      apiKey: this.apiKey,
      playbackId,
      text,
      fetchImpl: this.fetchImpl,
      makeError: (status, code, message, body) => new SpecKitRestError(status, code, message, body),
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.voice !== undefined ? { voice: options.voice } : {}),
      ...(options.speed !== undefined ? { speed: options.speed } : {}),
    });
  }
}

export interface BrowserShareClientOptions {
  /** Base URL of speckit-rest (empty string = same-origin / Vite proxy). */
  baseUrl?: string;
  /** Unique feature share token sent via `X-Share-Token`. */
  shareToken: string;
  /** Custom fetch implementation (defaults to global fetch). */
  fetch?: typeof fetch;
}

/**
 * Tokenless (no API key) browser-safe read-only client for shared feature views.
 */
export class BrowserShareClient {
  public readonly baseUrl: string;
  private readonly shareToken: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: BrowserShareClientOptions) {
    this.baseUrl = (opts.baseUrl ?? "").replace(/\/+$/, "");
    this.shareToken = opts.shareToken;
    this.fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  private async getJson<T>(routePath: string): Promise<T> {
    const cleanPath = routePath.startsWith("/") ? routePath : `/${routePath}`;
    const res = await this.fetchImpl(`${this.baseUrl}${cleanPath}`, {
      method: "GET",
      headers: {
        "X-Share-Token": this.shareToken,
        Accept: "application/json",
      },
    });
    const text = await res.text();
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = text;
    }
    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: { code?: string; message?: string } }).error
          : undefined;
      throw new SpecKitRestError(
        res.status,
        errObj?.code ?? `http_${res.status}`,
        errObj?.message ?? res.statusText ?? `HTTP ${res.status}`,
        parsed,
      );
    }
    return parsed as T;
  }

  getSharedFeature(): Promise<{ ok: true; shared: SharedFeatureContext }> {
    return this.getJson<{ ok: true; shared: SharedFeatureContext }>("/v1/shared/feature");
  }

  readSharedFeatureFile(filePath: string): Promise<{ ok: true } & SharedFeatureDocument> {
    return this.getJson<{ ok: true } & SharedFeatureDocument>(`/v1/shared/feature/files/${encPath(filePath)}`);
  }
}

export {
  BrowserAcpDelegationClient,
  type BrowserAcpDelegationClientOptions,
} from "./acp-browser-client.js";
export { BrowserErdClient, type BrowserErdClientOptions } from "./erd-client.js";
export {
  BrowserSystemDesignClient,
  fetchSharedSystemDesignCanvas,
  unlockSharedSystemDesignCanvas,
  type BrowserSystemDesignClientOptions,
} from "./system-design-client.js";
export { BrowserIdeClient, type BrowserIdeClientOptions } from "./ide-client.js";
export type * from "./ide-types.js";
export type * from "./types.js";
export {
  ERD_ARCHIVE_FORMAT,
  ERD_ARCHIVE_SCHEMA_VERSION,
  ERD_ARCHIVE_VERSION,
  MAX_ERD_ARCHIVE_BYTES,
} from "./erd-types.js";
export type * from "./erd-types.js";
export * from "./system-design-taxonomy.js";
export {
  MAX_SD_ARCHIVE_BYTES,
  SD_ARCHIVE_FORMAT,
  SD_ARCHIVE_SCHEMA_VERSION,
  SD_ARCHIVE_VERSION,
} from "./system-design.types.js";
export type * from "./system-design.types.js";
