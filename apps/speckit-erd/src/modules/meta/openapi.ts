import { ERD_VERSION } from "../../common/tokens.js";

export function buildErdOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Spec Kit Studio — ERD Persistence Service",
      version: ERD_VERSION,
      description:
        "Dedicated NestJS + Drizzle SQLite backend for isolated ERD schema projects, sub-diagrams, snapshots, human-gated AI Change Proposals, and multi-conversation harness session persistence.",
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
        },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/healthz": { get: { summary: "Service liveness probe", security: [] } },
      "/v1/erd/info": { get: { summary: "Authenticated ERD service metadata" } },
      "/v1/erd/projects": {
        get: { summary: "List all isolated ERD projects" },
        post: { summary: "Create an isolated ERD project" },
      },
      "/v1/erd/projects/import/preview": {
        post: { summary: "Validate and preview a Portable ERD Project Archive (.erdproj.json) or legacy schema JSON" },
      },
      "/v1/erd/projects/import": {
        post: { summary: "Atomically import a Portable ERD Project Archive as a new isolated project" },
      },
      "/v1/erd/projects/{projectId}": {
        get: { summary: "Get ERD project details & sub-diagrams" },
        patch: { summary: "Rename or update ERD project metadata" },
        delete: { summary: "Delete ERD project (requires confirm=true)" },
      },
      "/v1/erd/projects/{projectId}/archive": {
        get: { summary: "Export an entire ERD Design project as a self-contained Portable ERD Project Archive (.erdproj.json)" },
      },
      "/v1/erd/projects/{projectId}/archive/import": {
        post: { summary: "Replace or non-destructively merge a Portable ERD Project Archive into an existing project (creates pre-import safety checkpoint)" },
      },
      "/v1/erd/projects/{projectId}/duplicate": { post: { summary: "Deep-clone ERD project schema & diagrams" } },
      "/v1/erd/projects/{projectId}/schema": { get: { summary: "Get canonical schema document" } },
      "/v1/erd/projects/{projectId}/schema/operations": { post: { summary: "Apply transactional schema operations" } },
      "/v1/erd/projects/{projectId}/search": { get: { summary: "Search tables, columns, domains, enums, notes" } },
      "/v1/erd/projects/{projectId}/tables/{tableIdOrName}/neighborhood": {
        get: { summary: "Get 1-hop or 2-hop table neighborhood" },
      },
      "/v1/erd/projects/{projectId}/diagnostics": { get: { summary: "Run schema quality diagnostics" } },
      "/v1/erd/projects/{projectId}/diagrams": {
        get: { summary: "List sub-diagrams" },
        post: { summary: "Create sub-diagram" },
      },
      "/v1/erd/projects/{projectId}/diagrams/{diagramId}": {
        get: { summary: "Get sub-diagram document" },
        put: { summary: "Save sub-diagram layout" },
        delete: { summary: "Delete sub-diagram" },
      },
      "/v1/erd/projects/{projectId}/proposals": {
        get: { summary: "List AI Change Proposals" },
        post: { summary: "Stage AI Change Proposal (non-mutating)" },
      },
      "/v1/erd/projects/{projectId}/proposals/{proposalId}/apply": { post: { summary: "Apply staged proposal" } },
      "/v1/erd/projects/{projectId}/proposals/{proposalId}/reject": { post: { summary: "Reject staged proposal" } },
      "/v1/erd/projects/{projectId}/snapshots": {
        get: { summary: "List revision snapshots" },
        post: { summary: "Create revision snapshot" },
      },
      "/v1/erd/projects/{projectId}/snapshots/{snapshotId}/diff": { get: { summary: "Diff snapshot against schema" } },
      "/v1/erd/projects/{projectId}/snapshots/{snapshotId}/restore": { post: { summary: "Restore schema snapshot" } },
      "/v1/erd/projects/{projectId}/import": { post: { summary: "Import DBML / SQL / JSON into project" } },
      "/v1/erd/projects/{projectId}/export": {
        get: {
          summary: "Export DBML / SQL / Markdown / JSON / .drawio (full project or scoped by diagramId/domainId)",
          parameters: [
            {
              name: "format",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["sql", "dbml", "markdown", "json", "drawio"], default: "dbml" },
            },
            {
              name: "diagramId",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Scope export to a sub-diagram across all formats; all-mode diagrams export the full project.",
            },
            {
              name: "domainId",
              in: "query",
              required: false,
              schema: { type: "string" },
              description: "Scope export to a specific domain (intersected with diagramId if both are provided).",
            },
          ],
        },
      },
      "/v1/erd/conversations": { get: { summary: "Bulk-list active conversations across ERD projects" } },
      "/v1/erd/projects/{projectId}/conversations": {
        get: { summary: "List conversations for one ERD project" },
        post: { summary: "Create or upsert an ERD conversation & harness session binding" },
      },
      "/v1/erd/projects/{projectId}/conversations/{conversationId}": {
        patch: { summary: "Update conversation title, harness session ID, status, or archive state" },
        delete: { summary: "Delete ERD conversation (requires confirm=true when session bound)" },
      },
    },
  };
}
