import { IDE_VERSION } from "../../common/tokens.js";

export function buildIdeOpenApiDocument(): Record<string, unknown> {
  const bearerSecurity = [{ bearerAuth: [] }];
  const projectIdParam = {
    name: "projectId",
    in: "path",
    required: true,
    schema: { type: "string" },
    description: "Registered flat project identifier from speckit-rest",
  };
  const errorResponse = (description: string) => ({
    description,
    content: {
      "application/json": {
        schema: {
          type: "object",
          properties: {
            ok: { type: "boolean", enum: [false] },
            error: {
              type: "object",
              properties: {
                code: { type: "string" },
                message: { type: "string" },
                details: {},
              },
              required: ["code", "message"],
            },
          },
          required: ["ok", "error"],
        },
      },
    },
  });

  return {
    openapi: "3.1.0",
    info: {
      title: "Spec Kit Studio — Read-Only Online IDE API (speckit-ide)",
      version: IDE_VERSION,
      description:
        "Dedicated stateless read-only API for exploring flat project source trees, searching code, and reviewing multi-scope Git diffs.",
    },
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer" },
      },
    },
    paths: {
      "/healthz": {
        get: {
          summary: "Service health & host capabilities",
          responses: {
            "200": { description: "Healthy read-only IDE service status" },
          },
        },
      },
      "/v1/ide/projects/{projectId}/summary": {
        get: {
          summary: "Get flat project code snapshot summary (branch, refs, recent commits, working stats)",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            {
              name: "commitLimit",
              in: "query",
              schema: { type: "integer", minimum: 1, maximum: 100, default: 30 },
            },
          ],
          responses: {
            "200": { description: "ProjectCodeSnapshot" },
            "400": errorResponse("Invalid query or virtual Project Group ID (group_not_supported)"),
            "401": errorResponse("Unauthorized"),
            "404": errorResponse("Project not found"),
          },
        },
      },
      "/v1/ide/projects/{projectId}/tree": {
        get: {
          summary: "Get path-first file tree for Explorer or Changes mode",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            { name: "mode", in: "query", schema: { type: "string", enum: ["explorer", "changes"], default: "explorer" } },
            { name: "includeIgnored", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "scope", in: "query", schema: { type: "string", enum: ["working", "branch", "commit"], default: "working" } },
            { name: "stage", in: "query", schema: { type: "string", enum: ["all", "staged", "unstaged"], default: "all" } },
            { name: "baseRef", in: "query", schema: { type: "string" } },
            { name: "commitSha", in: "query", schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "FileTreeSnapshot" },
            "400": errorResponse("Invalid query or group_not_supported"),
            "401": errorResponse("Unauthorized"),
            "404": errorResponse("Project not found"),
          },
        },
      },
      "/v1/ide/projects/{projectId}/file": {
        get: {
          summary: "Read a single project file (live disk or historical Git ref) with secret-file masking",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            { name: "path", in: "query", required: true, schema: { type: "string" } },
            { name: "ref", in: "query", schema: { type: "string" } },
            { name: "revealSecret", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "force", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
          ],
          responses: {
            "200": { description: "ReadOnlyFileDocument" },
            "400": errorResponse("Invalid query"),
            "401": errorResponse("Unauthorized"),
            "403": errorResponse("Path outside project root or .git blocked"),
            "404": errorResponse("Project or file not found"),
          },
        },
      },
      "/v1/ide/projects/{projectId}/raw": {
        get: {
          summary: "Stream a safe allowlisted image preview with sandboxed CSP headers",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            { name: "path", in: "query", required: true, schema: { type: "string" } },
            { name: "ref", in: "query", schema: { type: "string" } },
            { name: "revealSecret", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
          ],
          responses: {
            "200": { description: "Raw image bytes with sandbox CSP & nosniff headers" },
            "403": errorResponse("Path outside project or secret masked"),
            "404": errorResponse("File not found"),
            "413": errorResponse("Image exceeds 10 MB cap"),
            "415": errorResponse("Unsupported non-image media type"),
          },
        },
      },
      "/v1/ide/projects/{projectId}/diff": {
        get: {
          summary: "Get single-file unified diff and inline context for Working, Branch, or Commit scope",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            { name: "path", in: "query", required: true, schema: { type: "string" } },
            { name: "scope", in: "query", schema: { type: "string", enum: ["working", "branch", "commit"], default: "working" } },
            { name: "stage", in: "query", schema: { type: "string", enum: ["all", "staged", "unstaged"], default: "all" } },
            { name: "baseRef", in: "query", schema: { type: "string" } },
            { name: "commitSha", in: "query", schema: { type: "string" } },
            { name: "revealSecret", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "force", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
          ],
          responses: {
            "200": { description: "FileDiffDocument" },
            "400": errorResponse("Invalid query or not_a_git_repo"),
            "403": errorResponse("Path outside project"),
            "404": errorResponse("Project or diff target not found"),
          },
        },
      },
      "/v1/ide/projects/{projectId}/search": {
        get: {
          summary: "Full-text literal or regex search across the live working directory (secrets excluded)",
          security: bearerSecurity,
          parameters: [
            projectIdParam,
            { name: "q", in: "query", required: true, schema: { type: "string", minLength: 1, maxLength: 256 } },
            { name: "isRegex", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "isCaseSensitive", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "isWholeWord", in: "query", schema: { type: "string", enum: ["true", "false"], default: "false" } },
            { name: "includeGlob", in: "query", schema: { type: "string", maxLength: 200 } },
            { name: "excludeGlob", in: "query", schema: { type: "string", maxLength: 200 } },
            { name: "maxMatches", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 200 } },
          ],
          responses: {
            "200": { description: "ProjectSearchResponse" },
            "400": errorResponse("Invalid query or invalid_regex"),
            "401": errorResponse("Unauthorized"),
            "404": errorResponse("Project not found"),
          },
        },
      },
    },
  };
}
