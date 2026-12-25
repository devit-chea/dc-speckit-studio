import type {
  ArchitectureViewDocument,
  ArchitectureViewSummary,
  CanonicalSystemDesignDocument,
  CreateSdCanvasShareInput,
  CreateSdConversationInput,
  SdArchiveImportPreview,
  SdArchiveImportedCounts,
  SdBlastRadius,
  SdCanvasShareInfo,
  SdConversationSummary,
  SdDeletionPreview,
  SdDiagnostic,
  SdDiagnosticsSummary,
  SdElementNeighborhood,
  SdExportFormat,
  SdExportResult,
  SdImportFormat,
  SdImportPreview,
  SdProjectArchive,
  SdProjectSummary,
  SdProposalDocument,
  SdProposalSource,
  SdProposalStatus,
  SdSearchHit,
  SdServerInfo,
  SdSnapshotSummary,
  SdStructuralDiff,
  SystemDesignMutationOp,
  SystemProfile,
  UpdateSdConversationInput,
  ViewDensity,
  ViewFrameLayout,
  ViewNodeLayout,
  ViewNoteLayout,
  ViewType,
  WaivedSdDiagnostic,
} from "./system-design.types.js";

export interface SystemDesignRequester {
  request<T = unknown>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    routePath: string,
    opts?: { query?: Record<string, string | number | boolean | undefined>; body?: unknown },
  ): Promise<T>;
}

const enc = (s: string) => encodeURIComponent(s);

export function createSystemDesignClient(req: SystemDesignRequester) {
  return {
    systemDesignInfo() {
      return req.request<SdServerInfo>("GET", "/v1/system-design/info");
    },
    listSystemDesignProjects() {
      return req.request<{ ok: true; projects: SdProjectSummary[] }>("GET", "/v1/system-design/projects");
    },
    createSystemDesignProject(input: { name: string; description?: string; id?: string; profiles?: SystemProfile[] }) {
      return req.request<{
        ok: true;
        project: SdProjectSummary;
        model: CanonicalSystemDesignDocument;
        views: ArchitectureViewSummary[];
      }>("POST", "/v1/system-design/projects", { body: input });
    },
    getSystemDesignProject(projectId: string) {
      return req.request<{
        ok: true;
        project: SdProjectSummary;
        views: ArchitectureViewSummary[];
        diagnosticsSummary: SdDiagnosticsSummary;
      }>("GET", `/v1/system-design/projects/${enc(projectId)}`);
    },
    updateSystemDesignProject(
      projectId: string,
      patch: { name?: string; description?: string; profiles?: SystemProfile[] },
    ) {
      return req.request<{ ok: true; project: SdProjectSummary }>(
        "PATCH",
        `/v1/system-design/projects/${enc(projectId)}`,
        { body: patch },
      );
    },
    duplicateSystemDesignProject(projectId: string, input: { name: string; id?: string }) {
      return req.request<{ ok: true; project: SdProjectSummary; model: CanonicalSystemDesignDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/duplicate`,
        { body: input },
      );
    },
    getSystemDesignDeletionPreview(projectId: string) {
      return req.request<{ ok: true; preview: SdDeletionPreview }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/deletion-preview`,
      );
    },
    deleteSystemDesignProject(projectId: string, confirm = false) {
      return req.request<{ ok: true; projectId: string; deleted: true }>(
        "DELETE",
        `/v1/system-design/projects/${enc(projectId)}`,
        { query: confirm ? { confirm: true } : undefined },
      );
    },
    getSystemDesignModel(projectId: string, opts?: { viewId?: string; boundedContextId?: string }) {
      return req.request<{ ok: true; model: CanonicalSystemDesignDocument }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/model`,
        { query: opts },
      );
    },
    applySystemDesignBatch(
      projectId: string,
      input: { expectedRevision: number; operations: SystemDesignMutationOp[]; confirmDestructive?: boolean },
    ) {
      return req.request<{
        ok: true;
        revision: number;
        model: CanonicalSystemDesignDocument;
        inverseOperations: SystemDesignMutationOp[];
      }>("POST", `/v1/system-design/projects/${enc(projectId)}/model/batch`, { body: input });
    },
    previewSystemDesignImpact(projectId: string, operations: SystemDesignMutationOp[]) {
      return req.request<{
        ok: true;
        blastRadius: SdBlastRadius;
        diagnostics: SdDiagnostic[];
        diagnosticsSummary: SdDiagnosticsSummary;
      }>("POST", `/v1/system-design/projects/${enc(projectId)}/model/impact`, { body: { operations } });
    },
    searchSystemDesign(
      projectId: string,
      opts: { q: string; kind?: string; boundedContextId?: string; limit?: number },
    ) {
      return req.request<{ ok: true; revision: number; totalMatches: number; matches: SdSearchHit[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/search`,
        { query: opts },
      );
    },
    getSystemDesignElementNeighborhood(projectId: string, elementIdOrKey: string, hops: 1 | 2 = 1) {
      return req.request<{ ok: true; neighborhood: SdElementNeighborhood }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/elements/${enc(elementIdOrKey)}/neighborhood`,
        { query: { hops } },
      );
    },
    getSystemDesignDiagnostics(projectId: string) {
      return req.request<{
        ok: true;
        revision: number;
        summary: SdDiagnosticsSummary;
        diagnostics: SdDiagnostic[];
        waivedDiagnostics?: WaivedSdDiagnostic[];
      }>("GET", `/v1/system-design/projects/${enc(projectId)}/diagnostics`);
    },
    listSystemDesignViews(projectId: string) {
      return req.request<{ ok: true; views: ArchitectureViewSummary[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/views`,
      );
    },
    createSystemDesignView(
      projectId: string,
      input: {
        key?: string;
        name: string;
        viewType: ViewType;
        scopeElementId?: string | null;
        boundedContextId?: string | null;
        flowId?: string | null;
        includeElementIds?: string[];
        includeDeploymentNodeIds?: string[];
      },
    ) {
      return req.request<{ ok: true; view: ArchitectureViewDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/views`,
        { body: input },
      );
    },
    getSystemDesignView(projectId: string, viewId: string) {
      return req.request<{ ok: true; view: ArchitectureViewDocument }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/views/${enc(viewId)}`,
      );
    },
    saveSystemDesignView(
      projectId: string,
      viewId: string,
      payload: {
        name?: string;
        scopeElementId?: string | null;
        boundedContextId?: string | null;
        flowId?: string | null;
        density?: ViewDensity;
        activePerspective?: string;
        isGridVisible?: boolean;
        isSnapToGrid?: boolean;
        viewport?: { x: number; y: number; zoom: number };
        nodes?: Array<Omit<ViewNodeLayout, "id"> & { id?: string }>;
        frames?: Array<Omit<ViewFrameLayout, "id"> & { id?: string }>;
        notes?: Array<Omit<ViewNoteLayout, "id"> & { id?: string }>;
      },
    ) {
      return req.request<{ ok: true; view: ArchitectureViewDocument }>(
        "PUT",
        `/v1/system-design/projects/${enc(projectId)}/views/${enc(viewId)}`,
        { body: payload },
      );
    },
    duplicateSystemDesignView(projectId: string, viewId: string, name: string) {
      return req.request<{ ok: true; view: ArchitectureViewDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/views/${enc(viewId)}/duplicate`,
        { body: { name } },
      );
    },
    deleteSystemDesignView(projectId: string, viewId: string) {
      return req.request<{ ok: true; viewId: string; deleted: true }>(
        "DELETE",
        `/v1/system-design/projects/${enc(projectId)}/views/${enc(viewId)}`,
      );
    },
    listSystemDesignSnapshots(projectId: string) {
      return req.request<{ ok: true; snapshots: SdSnapshotSummary[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/snapshots`,
      );
    },
    createSystemDesignSnapshot(projectId: string, input: { label: string; author?: "user" | "agent" }) {
      return req.request<{ ok: true; snapshot: SdSnapshotSummary }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/snapshots`,
        { body: input },
      );
    },
    diffSystemDesignSnapshots(projectId: string, from: string, to = "current") {
      return req.request<{ ok: true; diff: SdStructuralDiff }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/snapshots/diff`,
        { query: { from, to } },
      );
    },
    restoreSystemDesignSnapshot(projectId: string, snapshotId: string, input: { confirm: boolean }) {
      return req.request<{ ok: true; revision: number; model: CanonicalSystemDesignDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/snapshots/${enc(snapshotId)}/restore`,
        { body: input },
      );
    },
    listSystemDesignProposals(projectId: string, status?: SdProposalStatus) {
      return req.request<{ ok: true; proposals: SdProposalDocument[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/proposals`,
        { query: { status } },
      );
    },
    stageSystemDesignProposal(
      projectId: string,
      input: {
        title: string;
        rationale?: string;
        conversationId?: string | null;
        sessionId?: string | null;
        source?: SdProposalSource;
        operations: SystemDesignMutationOp[];
      },
    ) {
      return req.request<{ ok: true; proposal: SdProposalDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/proposals`,
        { body: input },
      );
    },
    applySystemDesignProposal(
      projectId: string,
      proposalId: string,
      input: { expectedRevision?: number; selectedIndices?: number[]; confirmDestructive?: boolean } = {},
    ) {
      return req.request<{
        ok: true;
        proposal: SdProposalDocument;
        revision: number;
        model: CanonicalSystemDesignDocument;
        inverseOperations: SystemDesignMutationOp[];
      }>("POST", `/v1/system-design/projects/${enc(projectId)}/proposals/${enc(proposalId)}/apply`, { body: input });
    },
    rejectSystemDesignProposal(projectId: string, proposalId: string, reason?: string) {
      return req.request<{ ok: true; proposal: SdProposalDocument }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/proposals/${enc(proposalId)}/reject`,
        { body: reason ? { reason } : {} },
      );
    },
    exportSystemDesign(projectId: string, opts: { format: SdExportFormat; viewId?: string }) {
      return req.request<{ ok: true; export: SdExportResult }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/export`,
        { query: opts },
      );
    },
    exportSystemDesignArchive(projectId: string) {
      return req.request<{ ok: true; filename: string; archive: SdProjectArchive }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/archive`,
      );
    },
    previewSystemDesignProjectImport(input: { content: string; nameOverride?: string }) {
      return req.request<{ ok: true; preview: SdArchiveImportPreview }>(
        "POST",
        "/v1/system-design/projects/import/preview",
        { body: input },
      );
    },
    importSystemDesignProject(input: { content: string; name?: string; id?: string }) {
      return req.request<{
        ok: true;
        project: SdProjectSummary;
        model: CanonicalSystemDesignDocument;
        views: ArchitectureViewSummary[];
        preview: SdArchiveImportPreview;
        importedCounts: SdArchiveImportedCounts;
      }>("POST", "/v1/system-design/projects/import", { body: input });
    },
    importSystemDesignArchiveIntoProject(
      projectId: string,
      input: {
        content: string;
        mode: "merge" | "replace";
        expectedRevision: number;
        confirmDestructive?: boolean;
        scopedViewId?: string | null;
      },
    ) {
      return req.request<{
        ok: true;
        revision: number;
        model: CanonicalSystemDesignDocument;
        preview: SdArchiveImportPreview;
        checkpointSnapshot: SdSnapshotSummary | null;
        importedCounts: SdArchiveImportedCounts;
      }>("POST", `/v1/system-design/projects/${enc(projectId)}/archive/import`, { body: input });
    },
    previewSystemDesignImport(projectId: string, input: { format: SdImportFormat; content: string }) {
      return req.request<{ ok: true; preview: SdImportPreview }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/import/preview`,
        { body: input },
      );
    },
    applySystemDesignImport(
      projectId: string,
      input: {
        format: SdImportFormat;
        content: string;
        mode?: "merge" | "replace";
        scopedViewId?: string | null;
        expectedRevision: number;
        confirmDestructive?: boolean;
      },
    ) {
      return req.request<{
        ok: true;
        revision: number;
        model: CanonicalSystemDesignDocument;
        preview: SdImportPreview;
      }>("POST", `/v1/system-design/projects/${enc(projectId)}/import/apply`, { body: input });
    },
    listAllSystemDesignConversations(opts?: { includeArchived?: boolean }) {
      return req.request<{ ok: true; conversations: SdConversationSummary[] }>(
        "GET",
        "/v1/system-design/conversations",
        { query: opts },
      );
    },
    listSystemDesignConversations(projectId: string, opts?: { includeArchived?: boolean }) {
      return req.request<{ ok: true; conversations: SdConversationSummary[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/conversations`,
        { query: opts },
      );
    },
    createSystemDesignConversation(projectId: string, input: CreateSdConversationInput = {}) {
      return req.request<{ ok: true; conversation: SdConversationSummary }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/conversations`,
        { body: input },
      );
    },
    updateSystemDesignConversation(
      projectId: string,
      conversationId: string,
      patch: UpdateSdConversationInput,
    ) {
      return req.request<{ ok: true; conversation: SdConversationSummary }>(
        "PATCH",
        `/v1/system-design/projects/${enc(projectId)}/conversations/${enc(conversationId)}`,
        { body: patch },
      );
    },
    deleteSystemDesignConversation(projectId: string, conversationId: string, confirm = false) {
      return req.request<{ ok: true; conversationId: string; deleted: true }>(
        "DELETE",
        `/v1/system-design/projects/${enc(projectId)}/conversations/${enc(conversationId)}`,
        { query: confirm ? { confirm: true } : undefined },
      );
    },
    listSystemDesignShares(projectId: string) {
      return req.request<{ ok: true; projectId: string; shares: SdCanvasShareInfo[] }>(
        "GET",
        `/v1/system-design/projects/${enc(projectId)}/shares`,
      );
    },
    createSystemDesignShare(projectId: string, input: CreateSdCanvasShareInput = {}) {
      return req.request<{ ok: true; share: SdCanvasShareInfo }>(
        "POST",
        `/v1/system-design/projects/${enc(projectId)}/shares`,
        { body: input },
      );
    },
    revokeSystemDesignShare(projectId: string, shareId: string, opts: { confirm?: boolean } = {}) {
      return req.request<{ ok: true; share: SdCanvasShareInfo }>(
        "DELETE",
        `/v1/system-design/projects/${enc(projectId)}/shares/${enc(shareId)}`,
        { query: opts.confirm ? { confirm: true } : undefined },
      );
    },
  };
}
