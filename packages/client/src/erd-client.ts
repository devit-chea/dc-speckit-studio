import { BrowserSpecKitRestClient, type BrowserClientOptions } from "./browser.js";
import { createErdClient } from "./erd.js";

export type BrowserErdClientOptions = BrowserClientOptions;

type ErdMethods = ReturnType<typeof createErdClient>;

/**
 * Browser-safe typed HTTP client targeting the dedicated `speckit-erd` service
 * (default baseUrl `""` routes via Vite `/v1/erd` proxy, or an explicit URL from Studio Settings).
 */
export class BrowserErdClient {
  private readonly transport: BrowserSpecKitRestClient;
  private readonly methods: ErdMethods;
  public readonly baseUrl: string;

  constructor(opts: BrowserErdClientOptions) {
    this.transport = new BrowserSpecKitRestClient(opts);
    this.baseUrl = this.transport.baseUrl;
    this.methods = createErdClient(this.transport);
  }

  erdInfo() { return this.methods.erdInfo(); }
  listErdProjects() { return this.methods.listErdProjects(); }
  createErdProject(input: Parameters<ErdMethods["createErdProject"]>[0]) { return this.methods.createErdProject(input); }
  getErdProject(projectId: string) { return this.methods.getErdProject(projectId); }
  updateErdProject(projectId: string, patch: Parameters<ErdMethods["updateErdProject"]>[1]) { return this.methods.updateErdProject(projectId, patch); }
  duplicateErdProject(projectId: string, input: Parameters<ErdMethods["duplicateErdProject"]>[1]) { return this.methods.duplicateErdProject(projectId, input); }
  getErdProjectDeletionPreview(projectId: string) { return this.methods.getErdProjectDeletionPreview(projectId); }
  deleteErdProject(projectId: string, confirm = false) { return this.methods.deleteErdProject(projectId, confirm); }
  getErdSchema(projectId: string, opts?: Parameters<ErdMethods["getErdSchema"]>[1]) { return this.methods.getErdSchema(projectId, opts); }
  searchErdSchema(projectId: string, opts: Parameters<ErdMethods["searchErdSchema"]>[1]) { return this.methods.searchErdSchema(projectId, opts); }
  getErdTableNeighborhood(projectId: string, tableId: string, hops: 1 | 2 = 1) { return this.methods.getErdTableNeighborhood(projectId, tableId, hops); }
  previewErdImpact(projectId: string, operations: Parameters<ErdMethods["previewErdImpact"]>[1]) { return this.methods.previewErdImpact(projectId, operations); }
  applyErdSchemaBatch(projectId: string, input: Parameters<ErdMethods["applyErdSchemaBatch"]>[1]) { return this.methods.applyErdSchemaBatch(projectId, input); }
  getErdDiagnostics(projectId: string) { return this.methods.getErdDiagnostics(projectId); }
  listErdDiagrams(projectId: string) { return this.methods.listErdDiagrams(projectId); }
  createErdDiagram(projectId: string, input: Parameters<ErdMethods["createErdDiagram"]>[1]) { return this.methods.createErdDiagram(projectId, input); }
  getErdDiagram(projectId: string, diagramId: string) { return this.methods.getErdDiagram(projectId, diagramId); }
  saveErdDiagram(projectId: string, diagramId: string, payload: Parameters<ErdMethods["saveErdDiagram"]>[2]) { return this.methods.saveErdDiagram(projectId, diagramId, payload); }
  duplicateErdDiagram(projectId: string, diagramId: string, name: string) { return this.methods.duplicateErdDiagram(projectId, diagramId, name); }
  deleteErdDiagram(projectId: string, diagramId: string) { return this.methods.deleteErdDiagram(projectId, diagramId); }
  listErdSnapshots(projectId: string) { return this.methods.listErdSnapshots(projectId); }
  createErdSnapshot(projectId: string, input: Parameters<ErdMethods["createErdSnapshot"]>[1]) { return this.methods.createErdSnapshot(projectId, input); }
  diffErdSnapshots(projectId: string, from: string, to = "current") { return this.methods.diffErdSnapshots(projectId, from, to); }
  restoreErdSnapshot(projectId: string, snapshotId: string, input: Parameters<ErdMethods["restoreErdSnapshot"]>[2]) { return this.methods.restoreErdSnapshot(projectId, snapshotId, input); }
  deleteErdSnapshot(projectId: string, snapshotId: string, confirm = false) { return this.methods.deleteErdSnapshot(projectId, snapshotId, confirm); }
  previewErdImport(projectId: string, input: Parameters<ErdMethods["previewErdImport"]>[1]) { return this.methods.previewErdImport(projectId, input); }
  applyErdImport(projectId: string, input: Parameters<ErdMethods["applyErdImport"]>[1]) { return this.methods.applyErdImport(projectId, input); }
  exportErdSchema(projectId: string, opts: Parameters<ErdMethods["exportErdSchema"]>[1]) { return this.methods.exportErdSchema(projectId, opts); }
  exportErdProjectArchive(projectId: string) { return this.methods.exportErdProjectArchive(projectId); }
  previewErdProjectImport(input: Parameters<ErdMethods["previewErdProjectImport"]>[0]) { return this.methods.previewErdProjectImport(input); }
  importErdProject(input: Parameters<ErdMethods["importErdProject"]>[0]) { return this.methods.importErdProject(input); }
  importErdArchiveIntoProject(projectId: string, input: Parameters<ErdMethods["importErdArchiveIntoProject"]>[1]) { return this.methods.importErdArchiveIntoProject(projectId, input); }
  listErdProposals(projectId: string, status?: Parameters<ErdMethods["listErdProposals"]>[1]) { return this.methods.listErdProposals(projectId, status); }
  stageErdProposal(projectId: string, input: Parameters<ErdMethods["stageErdProposal"]>[1]) { return this.methods.stageErdProposal(projectId, input); }
  applyErdProposal(projectId: string, proposalId: string, input: Parameters<ErdMethods["applyErdProposal"]>[2]) { return this.methods.applyErdProposal(projectId, proposalId, input); }
  rejectErdProposal(projectId: string, proposalId: string, reason?: string) { return this.methods.rejectErdProposal(projectId, proposalId, reason); }
  listAllErdConversations(opts?: Parameters<ErdMethods["listAllErdConversations"]>[0]) { return this.methods.listAllErdConversations(opts); }
  listErdConversations(projectId: string, opts?: Parameters<ErdMethods["listErdConversations"]>[1]) { return this.methods.listErdConversations(projectId, opts); }
  createErdConversation(projectId: string, input?: Parameters<ErdMethods["createErdConversation"]>[1]) { return this.methods.createErdConversation(projectId, input); }
  updateErdConversation(projectId: string, conversationId: string, patch: Parameters<ErdMethods["updateErdConversation"]>[2]) { return this.methods.updateErdConversation(projectId, conversationId, patch); }
  deleteErdConversation(projectId: string, conversationId: string, confirm = false) { return this.methods.deleteErdConversation(projectId, conversationId, confirm); }
}
