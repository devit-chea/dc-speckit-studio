import { BrowserSpecKitRestClient, SpecKitRestError, type BrowserClientOptions } from "./browser.js";
import { createSystemDesignClient } from "./system-design.js";
import type {
  SharedSystemDesignCanvasResponse,
  UnlockSdCanvasShareResponse,
} from "./system-design.types.js";

export type BrowserSystemDesignClientOptions = BrowserClientOptions;

type SdMethods = ReturnType<typeof createSystemDesignClient>;

/**
 * Browser-safe typed HTTP client targeting the dedicated `speckit-system-design` service
 * (default baseUrl `""` routes via Vite `/v1/system-design` proxy, or an explicit URL from Studio Settings).
 */
export class BrowserSystemDesignClient {
  private readonly transport: BrowserSpecKitRestClient;
  private readonly methods: SdMethods;
  public readonly baseUrl: string;

  constructor(opts: BrowserSystemDesignClientOptions) {
    this.transport = new BrowserSpecKitRestClient(opts);
    this.baseUrl = this.transport.baseUrl;
    this.methods = createSystemDesignClient(this.transport);
  }

  systemDesignInfo() { return this.methods.systemDesignInfo(); }
  listSystemDesignProjects() { return this.methods.listSystemDesignProjects(); }
  createSystemDesignProject(input: Parameters<SdMethods["createSystemDesignProject"]>[0]) { return this.methods.createSystemDesignProject(input); }
  getSystemDesignProject(projectId: string) { return this.methods.getSystemDesignProject(projectId); }
  updateSystemDesignProject(projectId: string, patch: Parameters<SdMethods["updateSystemDesignProject"]>[1]) { return this.methods.updateSystemDesignProject(projectId, patch); }
  duplicateSystemDesignProject(projectId: string, input: Parameters<SdMethods["duplicateSystemDesignProject"]>[1]) { return this.methods.duplicateSystemDesignProject(projectId, input); }
  getSystemDesignDeletionPreview(projectId: string) { return this.methods.getSystemDesignDeletionPreview(projectId); }
  deleteSystemDesignProject(projectId: string, confirm = false) { return this.methods.deleteSystemDesignProject(projectId, confirm); }
  getSystemDesignModel(projectId: string, opts?: Parameters<SdMethods["getSystemDesignModel"]>[1]) { return this.methods.getSystemDesignModel(projectId, opts); }
  applySystemDesignBatch(projectId: string, input: Parameters<SdMethods["applySystemDesignBatch"]>[1]) { return this.methods.applySystemDesignBatch(projectId, input); }
  previewSystemDesignImpact(projectId: string, operations: Parameters<SdMethods["previewSystemDesignImpact"]>[1]) { return this.methods.previewSystemDesignImpact(projectId, operations); }
  searchSystemDesign(projectId: string, opts: Parameters<SdMethods["searchSystemDesign"]>[1]) { return this.methods.searchSystemDesign(projectId, opts); }
  getSystemDesignElementNeighborhood(projectId: string, elementIdOrKey: string, hops: 1 | 2 = 1) { return this.methods.getSystemDesignElementNeighborhood(projectId, elementIdOrKey, hops); }
  getSystemDesignDiagnostics(projectId: string) { return this.methods.getSystemDesignDiagnostics(projectId); }
  listSystemDesignViews(projectId: string) { return this.methods.listSystemDesignViews(projectId); }
  createSystemDesignView(projectId: string, input: Parameters<SdMethods["createSystemDesignView"]>[1]) { return this.methods.createSystemDesignView(projectId, input); }
  getSystemDesignView(projectId: string, viewId: string) { return this.methods.getSystemDesignView(projectId, viewId); }
  saveSystemDesignView(projectId: string, viewId: string, payload: Parameters<SdMethods["saveSystemDesignView"]>[2]) { return this.methods.saveSystemDesignView(projectId, viewId, payload); }
  duplicateSystemDesignView(projectId: string, viewId: string, name: string) { return this.methods.duplicateSystemDesignView(projectId, viewId, name); }
  deleteSystemDesignView(projectId: string, viewId: string) { return this.methods.deleteSystemDesignView(projectId, viewId); }
  listSystemDesignSnapshots(projectId: string) { return this.methods.listSystemDesignSnapshots(projectId); }
  createSystemDesignSnapshot(projectId: string, input: Parameters<SdMethods["createSystemDesignSnapshot"]>[1]) { return this.methods.createSystemDesignSnapshot(projectId, input); }
  diffSystemDesignSnapshots(projectId: string, from: string, to = "current") { return this.methods.diffSystemDesignSnapshots(projectId, from, to); }
  restoreSystemDesignSnapshot(projectId: string, snapshotId: string, input: Parameters<SdMethods["restoreSystemDesignSnapshot"]>[2]) { return this.methods.restoreSystemDesignSnapshot(projectId, snapshotId, input); }
  listSystemDesignProposals(projectId: string, status?: Parameters<SdMethods["listSystemDesignProposals"]>[1]) { return this.methods.listSystemDesignProposals(projectId, status); }
  stageSystemDesignProposal(projectId: string, input: Parameters<SdMethods["stageSystemDesignProposal"]>[1]) { return this.methods.stageSystemDesignProposal(projectId, input); }
  applySystemDesignProposal(projectId: string, proposalId: string, input?: Parameters<SdMethods["applySystemDesignProposal"]>[2]) { return this.methods.applySystemDesignProposal(projectId, proposalId, input); }
  rejectSystemDesignProposal(projectId: string, proposalId: string, reason?: string) { return this.methods.rejectSystemDesignProposal(projectId, proposalId, reason); }
  exportSystemDesign(projectId: string, opts: Parameters<SdMethods["exportSystemDesign"]>[1]) { return this.methods.exportSystemDesign(projectId, opts); }
  exportSystemDesignArchive(projectId: string) { return this.methods.exportSystemDesignArchive(projectId); }
  previewSystemDesignProjectImport(input: Parameters<SdMethods["previewSystemDesignProjectImport"]>[0]) { return this.methods.previewSystemDesignProjectImport(input); }
  importSystemDesignProject(input: Parameters<SdMethods["importSystemDesignProject"]>[0]) { return this.methods.importSystemDesignProject(input); }
  importSystemDesignArchiveIntoProject(projectId: string, input: Parameters<SdMethods["importSystemDesignArchiveIntoProject"]>[1]) { return this.methods.importSystemDesignArchiveIntoProject(projectId, input); }
  previewSystemDesignImport(projectId: string, input: Parameters<SdMethods["previewSystemDesignImport"]>[1]) { return this.methods.previewSystemDesignImport(projectId, input); }
  applySystemDesignImport(projectId: string, input: Parameters<SdMethods["applySystemDesignImport"]>[1]) { return this.methods.applySystemDesignImport(projectId, input); }
  listAllSystemDesignConversations(opts?: Parameters<SdMethods["listAllSystemDesignConversations"]>[0]) { return this.methods.listAllSystemDesignConversations(opts); }
  listSystemDesignConversations(projectId: string, opts?: Parameters<SdMethods["listSystemDesignConversations"]>[1]) { return this.methods.listSystemDesignConversations(projectId, opts); }
  createSystemDesignConversation(projectId: string, input?: Parameters<SdMethods["createSystemDesignConversation"]>[1]) { return this.methods.createSystemDesignConversation(projectId, input); }
  updateSystemDesignConversation(projectId: string, conversationId: string, patch: Parameters<SdMethods["updateSystemDesignConversation"]>[2]) { return this.methods.updateSystemDesignConversation(projectId, conversationId, patch); }
  deleteSystemDesignConversation(projectId: string, conversationId: string, confirm = false) { return this.methods.deleteSystemDesignConversation(projectId, conversationId, confirm); }
  listSystemDesignShares(projectId: string) { return this.methods.listSystemDesignShares(projectId); }
  createSystemDesignShare(projectId: string, input?: Parameters<SdMethods["createSystemDesignShare"]>[1]) { return this.methods.createSystemDesignShare(projectId, input); }
  revokeSystemDesignShare(projectId: string, shareId: string, opts?: Parameters<SdMethods["revokeSystemDesignShare"]>[2]) { return this.methods.revokeSystemDesignShare(projectId, shareId, opts); }
}

async function parsePublicSdResponse<T>(res: Response, method: string, routePath: string): Promise<T> {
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

/**
 * Unauthenticated browser-safe fetch for a public System Design canvas share link.
 * Never attaches workspace Bearer credentials; optionally sends `X-SD-Share-Session` for unlocked password shares.
 */
export async function fetchSharedSystemDesignCanvas(
  baseUrl: string,
  token: string,
  opts: { sessionToken?: string; signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<SharedSystemDesignCanvasResponse> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const routePath = `/v1/system-design/shared/${encodeURIComponent(token)}`;
  const fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.sessionToken) {
    headers["X-SD-Share-Session"] = opts.sessionToken;
  }
  const res = await fetchImpl(`${cleanBase}${routePath}`, {
    method: "GET",
    headers,
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  return parsePublicSdResponse<SharedSystemDesignCanvasResponse>(res, "GET", routePath);
}

/**
 * Unauthenticated browser-safe unlock call for a password-protected System Design canvas share link.
 */
export async function unlockSharedSystemDesignCanvas(
  baseUrl: string,
  token: string,
  password: string,
  opts: { signal?: AbortSignal; fetch?: typeof fetch } = {},
): Promise<UnlockSdCanvasShareResponse> {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const routePath = `/v1/system-design/shared/${encodeURIComponent(token)}/unlock`;
  const fetchImpl = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const res = await fetchImpl(`${cleanBase}${routePath}`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ password }),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  return parsePublicSdResponse<UnlockSdCanvasShareResponse>(res, "POST", routePath);
}
