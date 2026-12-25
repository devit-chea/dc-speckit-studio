import type {
  BlastRadiusSummary,
  CanonicalSchemaDocument,
  ChangeProposalDocument,
  CreateErdConversationInput,
  ErdArchiveImportCounts,
  ErdArchivePreview,
  ErdConversationSummary,
  ErdDeletionPreview,
  ErdDiagnostic,
  ErdExportFormat,
  ErdExportResult,
  ErdImportFormat,
  ErdImportPreview,
  ErdProjectArchiveV1,
  ErdProjectSummary,
  ErdSearchHit,
  ErdServerInfo,
  ErdTableNeighborhood,
  ProposalSource,
  ProposalStatus,
  SchemaDiff,
  SchemaMutationOp,
  SchemaSnapshotSummary,
  SubDiagramDocument,
  SubDiagramMode,
  SubDiagramSummary,
  UpdateErdConversationInput,
} from "./erd-types.js";

export interface ErdRequester {
  request<T = unknown>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    routePath: string,
    opts?: { query?: Record<string, string | number | boolean | undefined>; body?: unknown },
  ): Promise<T>;
}

const enc = (s: string) => encodeURIComponent(s);

export function createErdClient(req: ErdRequester) {
  return {
    erdInfo() {
      return req.request<ErdServerInfo>("GET", "/v1/erd/info");
    },
    listErdProjects() {
      return req.request<{ ok: true; projects: ErdProjectSummary[] }>("GET", "/v1/erd/projects");
    },
    createErdProject(input: { name: string; description?: string; id?: string }) {
      return req.request<{
        ok: true;
        project: ErdProjectSummary;
        schema: CanonicalSchemaDocument;
        defaultDiagram: SubDiagramDocument;
      }>("POST", "/v1/erd/projects", { body: input });
    },
    getErdProject(projectId: string) {
      return req.request<{ ok: true; project: ErdProjectSummary; diagrams: SubDiagramSummary[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}`,
      );
    },
    updateErdProject(projectId: string, patch: { name?: string; description?: string }) {
      return req.request<{ ok: true; project: ErdProjectSummary }>(
        "PATCH",
        `/v1/erd/projects/${enc(projectId)}`,
        { body: patch },
      );
    },
    duplicateErdProject(projectId: string, input: { name: string; id?: string }) {
      return req.request<{ ok: true; project: ErdProjectSummary; schema: CanonicalSchemaDocument }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/duplicate`,
        { body: input },
      );
    },
    getErdProjectDeletionPreview(projectId: string) {
      return req.request<{ ok: true; preview: ErdDeletionPreview }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/deletion-preview`,
      );
    },
    deleteErdProject(projectId: string, confirm = false) {
      return req.request<{ ok: true; projectId: string; deleted: true }>(
        "DELETE",
        `/v1/erd/projects/${enc(projectId)}`,
        { query: confirm ? { confirm: true } : undefined },
      );
    },
    getErdSchema(projectId: string, opts?: { domainId?: string; namespaceId?: string }) {
      return req.request<{ ok: true; schema: CanonicalSchemaDocument }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/schema`,
        { query: opts },
      );
    },
    searchErdSchema(
      projectId: string,
      opts: { q?: string; domainId?: string; namespaceId?: string; tag?: string; limit?: number },
    ) {
      return req.request<{ ok: true; hits: ErdSearchHit[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/search`,
        { query: opts },
      );
    },
    getErdTableNeighborhood(projectId: string, tableId: string, hops: 1 | 2 = 1) {
      return req.request<{ ok: true; neighborhood: ErdTableNeighborhood }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/tables/${enc(tableId)}/neighborhood`,
        { query: { hops } },
      );
    },
    previewErdImpact(projectId: string, operations: SchemaMutationOp[]) {
      return req.request<{ ok: true; blastRadius: BlastRadiusSummary }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/impact-preview`,
        { body: { operations } },
      );
    },
    applyErdSchemaBatch(
      projectId: string,
      input: { expectedRevision: number; operations: SchemaMutationOp[]; confirm?: boolean },
    ) {
      return req.request<{
        ok: true;
        revision: number;
        schema: CanonicalSchemaDocument;
        diagnostics: ErdDiagnostic[];
        inverseOperations: SchemaMutationOp[];
      }>("PATCH", `/v1/erd/projects/${enc(projectId)}/schema/batch`, { body: input });
    },
    getErdDiagnostics(projectId: string) {
      return req.request<{
        ok: true;
        revision: number;
        summary: { errors: number; warnings: number };
        diagnostics: ErdDiagnostic[];
      }>("GET", `/v1/erd/projects/${enc(projectId)}/diagnostics`);
    },
    listErdDiagrams(projectId: string) {
      return req.request<{ ok: true; diagrams: SubDiagramSummary[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/diagrams`,
      );
    },
    createErdDiagram(
      projectId: string,
      input: { name: string; description?: string; mode?: SubDiagramMode; domainIds?: string[]; tableIds?: string[] },
    ) {
      return req.request<{ ok: true; diagram: SubDiagramDocument }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/diagrams`,
        { body: input },
      );
    },
    getErdDiagram(projectId: string, diagramId: string) {
      return req.request<{ ok: true; diagram: SubDiagramDocument }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/diagrams/${enc(diagramId)}`,
      );
    },
    saveErdDiagram(
      projectId: string,
      diagramId: string,
      payload: Omit<SubDiagramDocument, "id" | "projectId" | "createdAt" | "updatedAt">,
    ) {
      return req.request<{ ok: true; diagram: SubDiagramDocument }>(
        "PUT",
        `/v1/erd/projects/${enc(projectId)}/diagrams/${enc(diagramId)}`,
        { body: payload },
      );
    },
    duplicateErdDiagram(projectId: string, diagramId: string, name: string) {
      return req.request<{ ok: true; diagram: SubDiagramDocument }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/diagrams/${enc(diagramId)}/duplicate`,
        { body: { name } },
      );
    },
    deleteErdDiagram(projectId: string, diagramId: string) {
      return req.request<{ ok: true; deleted: true; diagramId: string; fallbackDiagram?: SubDiagramSummary }>(
        "DELETE",
        `/v1/erd/projects/${enc(projectId)}/diagrams/${enc(diagramId)}`,
      );
    },
    listErdSnapshots(projectId: string) {
      return req.request<{ ok: true; snapshots: SchemaSnapshotSummary[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/snapshots`,
      );
    },
    createErdSnapshot(projectId: string, input: { name: string; description?: string }) {
      return req.request<{ ok: true; snapshot: SchemaSnapshotSummary }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/snapshots`,
        { body: input },
      );
    },
    diffErdSnapshots(projectId: string, from: string, to = "current") {
      return req.request<{ ok: true; diff: SchemaDiff }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/snapshots/diff`,
        { query: { from, to } },
      );
    },
    restoreErdSnapshot(projectId: string, snapshotId: string, input: { expectedRevision: number; confirm?: boolean }) {
      return req.request<{
        ok: true;
        revision: number;
        schema: CanonicalSchemaDocument;
        backupSnapshot: SchemaSnapshotSummary;
      }>("POST", `/v1/erd/projects/${enc(projectId)}/snapshots/${enc(snapshotId)}/restore`, { body: input });
    },
    deleteErdSnapshot(projectId: string, snapshotId: string, confirm = false) {
      return req.request<{ ok: true; deleted: true; snapshotId: string }>(
        "DELETE",
        `/v1/erd/projects/${enc(projectId)}/snapshots/${enc(snapshotId)}`,
        { query: confirm ? { confirm: true } : undefined },
      );
    },
    previewErdImport(projectId: string, input: { format: ErdImportFormat; mode: "merge" | "replace"; content: string }) {
      return req.request<{ ok: true; preview: ErdImportPreview }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/import/preview`,
        { body: input },
      );
    },
    applyErdImport(
      projectId: string,
      input: {
        format: ErdImportFormat;
        mode: "merge" | "replace";
        content: string;
        expectedRevision: number;
        confirm?: boolean;
      },
    ) {
      return req.request<{
        ok: true;
        revision: number;
        schema: CanonicalSchemaDocument;
        diagrams: SubDiagramSummary[];
        warnings: string[];
      }>("POST", `/v1/erd/projects/${enc(projectId)}/import/apply`, { body: input });
    },
    exportErdSchema(
      projectId: string,
      opts: { format: ErdExportFormat; domainId?: string; diagramId?: string },
    ) {
      return req.request<{ ok: true } & ErdExportResult>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/export`,
        { query: opts },
      );
    },
    exportErdProjectArchive(projectId: string) {
      return req.request<{
        ok: true;
        filename: string;
        mimeType: string;
        archive: ErdProjectArchiveV1;
      }>("GET", `/v1/erd/projects/${enc(projectId)}/archive`);
    },
    previewErdProjectImport(input: { content: string; name?: string }) {
      return req.request<{ ok: true; preview: ErdArchivePreview }>(
        "POST",
        "/v1/erd/projects/import/preview",
        { body: input },
      );
    },
    importErdProject(input: { content: string; name?: string; id?: string }) {
      return req.request<{
        ok: true;
        project: ErdProjectSummary;
        schema: CanonicalSchemaDocument;
        diagrams: SubDiagramSummary[];
        imported: ErdArchiveImportCounts;
        warnings: string[];
      }>("POST", "/v1/erd/projects/import", { body: input });
    },
    importErdArchiveIntoProject(
      projectId: string,
      input: {
        content: string;
        mode: "merge" | "replace";
        expectedRevision: number;
        confirmDestructive?: boolean;
      },
    ) {
      return req.request<{
        ok: true;
        project: ErdProjectSummary;
        revision: number;
        schema: CanonicalSchemaDocument;
        diagrams: SubDiagramSummary[];
        imported: ErdArchiveImportCounts;
        checkpointSnapshotId: string;
        warnings: string[];
      }>("POST", `/v1/erd/projects/${enc(projectId)}/archive/import`, { body: input });
    },
    listErdProposals(projectId: string, status?: ProposalStatus) {
      return req.request<{ ok: true; proposals: ChangeProposalDocument[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/proposals`,
        { query: status ? { status } : undefined },
      );
    },
    stageErdProposal(
      projectId: string,
      input: {
        title: string;
        rationale?: string;
        conversationId?: string | null;
        sessionId?: string | null;
        source?: ProposalSource;
        operations: SchemaMutationOp[];
      },
    ) {
      return req.request<{ ok: true; proposal: ChangeProposalDocument }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/proposals`,
        { body: input },
      );
    },
    applyErdProposal(
      projectId: string,
      proposalId: string,
      input: { expectedRevision: number; selectedOperationIndexes?: number[]; confirm?: boolean },
    ) {
      return req.request<{
        ok: true;
        proposal: ChangeProposalDocument;
        revision: number;
        schema: CanonicalSchemaDocument;
        diagrams: SubDiagramSummary[];
        diagnostics: ErdDiagnostic[];
        inverseOperations: SchemaMutationOp[];
      }>("POST", `/v1/erd/projects/${enc(projectId)}/proposals/${enc(proposalId)}/apply`, { body: input });
    },
    rejectErdProposal(projectId: string, proposalId: string, reason?: string) {
      return req.request<{ ok: true; proposal: ChangeProposalDocument }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/proposals/${enc(proposalId)}/reject`,
        { body: reason ? { reason } : {} },
      );
    },
    listAllErdConversations(opts?: { includeArchived?: boolean; limitPerProject?: number }) {
      return req.request<{ ok: true; conversations: ErdConversationSummary[] }>(
        "GET",
        "/v1/erd/conversations",
        { query: opts },
      );
    },
    listErdConversations(projectId: string, opts?: { includeArchived?: boolean; limit?: number }) {
      return req.request<{ ok: true; conversations: ErdConversationSummary[] }>(
        "GET",
        `/v1/erd/projects/${enc(projectId)}/conversations`,
        { query: opts },
      );
    },
    createErdConversation(projectId: string, input: CreateErdConversationInput = {}) {
      return req.request<{ ok: true; conversation: ErdConversationSummary }>(
        "POST",
        `/v1/erd/projects/${enc(projectId)}/conversations`,
        { body: input },
      );
    },
    updateErdConversation(projectId: string, conversationId: string, patch: UpdateErdConversationInput) {
      return req.request<{ ok: true; conversation: ErdConversationSummary }>(
        "PATCH",
        `/v1/erd/projects/${enc(projectId)}/conversations/${enc(conversationId)}`,
        { body: patch },
      );
    },
    deleteErdConversation(projectId: string, conversationId: string, confirm = false) {
      return req.request<{ ok: true; deletedId: string }>(
        "DELETE",
        `/v1/erd/projects/${enc(projectId)}/conversations/${enc(conversationId)}`,
        { query: confirm ? { confirm: true } : undefined },
      );
    },
  };
}
