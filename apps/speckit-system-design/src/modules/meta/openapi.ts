import { SD_VERSION } from "../../common/tokens.js";

export function buildSystemDesignOpenApiDocument() {
  return {
    openapi: "3.1.0",
    info: {
      title: "Spec Kit System Design Studio API",
      version: SD_VERSION,
      description:
        "Dedicated NestJS + Drizzle SQLite service for isolated C4/Flow/Deployment/ADR/NFR System Design projects and agentic human-gated proposals.",
    },
    servers: [{ url: "http://127.0.0.1:8769" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/healthz": { get: { summary: "Service liveness check", security: [] } },
      "/v1/system-design/info": { get: { summary: "Service version, readonly status, and counts" } },
      "/v1/system-design/projects": {
        get: { summary: "List isolated System Design projects" },
        post: { summary: "Create an isolated System Design project" },
      },
      "/v1/system-design/projects/import/preview": {
        post: { summary: "Validate and preview a Portable Project Archive (.sdproj.json) or legacy JSON export" },
      },
      "/v1/system-design/projects/import": {
        post: { summary: "Atomically import a Portable Project Archive as a new isolated System Design project" },
      },
      "/v1/system-design/projects/{projectId}": {
        get: { summary: "Get project metadata and views" },
        patch: { summary: "Update project metadata" },
        delete: { summary: "Delete project (confirm=true required)" },
      },
      "/v1/system-design/projects/{projectId}/archive": {
        get: { summary: "Export an entire System Design project (model, views/layouts, governance, snapshots, proposals) as a Portable Project Archive" },
      },
      "/v1/system-design/projects/{projectId}/archive/import": {
        post: { summary: "Replace (with automatic pre-replace safety checkpoint) or losslessly merge a Portable Project Archive into an existing project" },
      },
      "/v1/system-design/projects/{projectId}/model": {
        get: { summary: "Fetch canonical System Design model" },
      },
      "/v1/system-design/projects/{projectId}/model/batch": {
        post: { summary: "Atomically apply validated SystemDesignMutationOp operations" },
      },
      "/v1/system-design/projects/{projectId}/diagnostics": {
        get: { summary: "Run 10-rule architecture diagnostics" },
      },
      "/v1/system-design/projects/{projectId}/proposals": {
        get: { summary: "List staged Change Proposals" },
        post: { summary: "Stage a human-gated Change Proposal" },
      },
      "/v1/system-design/projects/{projectId}/conversations": {
        get: { summary: "List persisted AI conversations" },
        post: { summary: "Create a persisted AI conversation" },
      },
      "/v1/system-design/projects/{projectId}/shares": {
        get: { summary: "List read-only canvas share links for a System Design project" },
        post: { summary: "Create a read-only canvas share link with optional expiration and password protection" },
      },
      "/v1/system-design/projects/{projectId}/shares/{shareId}": {
        delete: { summary: "Revoke a canvas share link immediately and invalidate active viewer sessions (confirm=true required)" },
      },
      "/v1/system-design/shared/{token}": {
        get: {
          summary: "Fetch sanitized read-only shared System Design canvas (or password gate status); accepts optional X-SD-Share-Session header",
          security: [],
        },
      },
      "/v1/system-design/shared/{token}/unlock": {
        post: {
          summary: "Verify password for a password-protected shared canvas and issue a bounded viewer session token",
          security: [],
        },
      },
    },
  };
}
