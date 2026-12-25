type Schema = Record<string, unknown>;

export const OPENAPI_BEARER = [{ bearerAuth: [] }];

export function buildStaticOpenApiPaths(opts: {
  sddCommands: ReadonlyArray<{ slug: string; command: string; summary: string }>;
  bugStages: readonly string[];
  assessStages: readonly string[];
}): Record<string, Record<string, Schema>> {
  const bearer = OPENAPI_BEARER;
  const ok = (description: string) => ({ "200": { description } });
  const projParam = { name: "projectId", in: "path", required: true, schema: { type: "string" } };
  const featParam = { name: "feature", in: "path", required: true, schema: { type: "string" } };

  const dispatchProps: Record<string, Schema> = {
    args: { type: "string", description: "Arguments / natural-language instructions for the slash command" },
    feature: { type: "string", description: "Target feature directory slug under specs/" },
    integration: { type: "string", description: "Coding-agent integration override (default: auto)" },
    model: { type: "string" },
    reasoning_effort: { type: "string" },
    context_size: { type: "string" },
    capture: { type: "boolean", description: "Capture CLI stdout/stderr into step output (default: true unless stream=true)" },
    stream: { type: "boolean", description: "Stream live agent output chunk-by-chunk over SSE /v1/jobs/{id}/events" },
    timeout: { type: "integer", description: "Step timeout in seconds (5-3600)" },
    sync: { type: "boolean", description: "Wait synchronously instead of returning 202 with a job id" },
  };
  const dispatchResponses = {
    "200": { description: "Completed synchronously", content: { "application/json": { schema: { $ref: "#/components/schemas/Envelope" } } } },
    "202": { description: "Accepted as background job", content: { "application/json": { schema: { $ref: "#/components/schemas/JobAccepted" } } } },
    "403": { description: "Read-only mode" },
    "409": { description: "Not a Spec Kit project" },
  };

  const promptProps: Record<string, Schema> = { ...dispatchProps, prompt: { type: "string", description: "Prompt to send to the coding agent" } };
  delete promptProps["args"];

  const paths: Record<string, Record<string, Schema>> = {
    "/healthz": { get: { summary: "Liveness probe (no auth)", security: [], responses: ok("OK") } },
    "/v1/commands": { get: { summary: "List every exposed command", security: bearer, responses: ok("OK") } },
    "/v1/projects": {
      get: { summary: "List registered .specify projects (plus any explicitly configured root projects)", security: bearer, responses: ok("OK") },
    },
    "/v1/projects/register": {
      post: {
        operationId: "projects.register",
        summary: "Add an existing Spec Kit project by full absolute file path (validates .specify at root)",
        tags: ["system"],
        "x-speckit-risk": "write",
        security: bearer,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["path"],
                properties: {
                  path: { type: "string", description: "Absolute directory path containing a .specify folder at its root" },
                  id: { type: "string", description: "Optional custom project ID" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Project registered" }, "200": { description: "Already registered" }, "422": { description: "Missing .specify directory at root" } },
      },
    },
    "/v1/projects/validate": {
      post: {
        operationId: "projects.validate",
        summary: "Dry-run registration: resolve a path (~, symlinks) and report whether it can be added",
        tags: ["system"],
        "x-speckit-risk": "write",
        security: bearer,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["path"],
                properties: {
                  path: { type: "string", description: "Absolute or ~-relative directory path" },
                  id: { type: "string", description: "Optional custom project ID" },
                },
              },
            },
          },
        },
        responses: ok('Check result: status is "ready", "already_added" or "invalid" (with a problem)'),
      },
    },
    "/v1/folders": {
      get: {
        operationId: "folders.list",
        summary: "List the visible subfolders of a folder (home by default), marking Spec Kit projects",
        tags: ["system"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [{ name: "path", in: "query", required: false, schema: { type: "string" } }],
        responses: ok("Folder listing"),
      },
    },
    "/v1/folders/pick": {
      post: {
        operationId: "folders.pick",
        summary: "Open the server host's native folder dialog and return the chosen folder (null on cancel)",
        tags: ["system"],
        "x-speckit-risk": "write",
        security: bearer,
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: { startPath: { type: "string", description: "Folder the dialog opens at" } },
              },
            },
          },
        },
        responses: {
          ...ok("Chosen folder, or null when cancelled"),
          "409": { description: "A folder dialog is already open" },
          "501": { description: "No native folder dialog on this host" },
        },
      },
    },
    "/v1/projects/{projectId}/registration": {
      delete: {
        operationId: "projects.unregister",
        summary: "Unregister a manually added full-path project (does not delete files)",
        tags: ["system"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [{ name: "projectId", in: "path", required: true, schema: { type: "string" } }],
        responses: ok("Unregistered"),
      },
    },
    "/v1/jobs": { get: { summary: "List recent jobs", security: bearer, responses: ok("OK") } },
    "/v1/jobs/{id}": {
      get: { summary: "Get a job (with log tail and result)", security: bearer, responses: ok("OK") },
      delete: { summary: "Cancel a running job", security: bearer, responses: ok("Cancellation requested") },
    },
    "/v1/jobs/{id}/events": {
      get: { summary: "Server-sent events: status, log, done", security: bearer, responses: ok("text/event-stream") },
    },
    "/v1/projects/{projectId}/sdd/commands/{command}": {
      post: {
        operationId: "sdd.command",
        summary: "Dispatch any installed Spec Kit slash command (core or extension)",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam, { name: "command", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: false,
          content: { "application/json": { schema: { type: "object", additionalProperties: false, properties: dispatchProps } } },
        },
        responses: dispatchResponses,
      },
    },
    "/v1/projects/{projectId}/sdd/prompt": {
      post: {
        operationId: "sdd.prompt",
        summary: "Send an ad-hoc prompt to the project's coding agent",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["prompt"], properties: promptProps } } },
        },
        responses: dispatchResponses,
      },
    },
    "/v1/projects/{projectId}/sdd/status": {
      get: { operationId: "sdd.status", summary: "Project SDD dashboard (constitution, active feature, features & task counts)", tags: ["sdd"], parameters: [projParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/constitution": {
      get: { operationId: "sdd.constitution.read", summary: "Read .specify/memory/constitution.md", tags: ["sdd"], parameters: [projParam], responses: ok("OK") },
      put: {
        operationId: "sdd.constitution.write",
        summary: "Write .specify/memory/constitution.md",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["content"], properties: { content: { type: "string" } } } } } },
        responses: ok("Updated"),
      },
    },
    "/v1/projects/{projectId}/sdd/active-feature": {
      put: {
        operationId: "sdd.activeFeature.set",
        summary: "Set the active feature in .specify/feature.json",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["feature"], properties: { feature: { type: "string" } } } } } },
        responses: ok("Updated"),
      },
    },
    "/v1/projects/{projectId}/sdd/features": {
      get: { operationId: "sdd.features.list", summary: "List feature directories under specs/", tags: ["sdd"], parameters: [projParam], responses: ok("OK") },
      post: {
        operationId: "sdd.features.create",
        summary: "Create a new feature via create-new-feature.sh --json",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["description"],
                properties: {
                  description: { type: "string" },
                  short_name: { type: "string" },
                  number: { type: "integer" },
                  timestamp: { type: "boolean" },
                  allow_existing_branch: { type: "boolean" },
                  dry_run: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Feature created" }, "200": { description: "Dry run result" } },
      },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}": {
      get: { operationId: "sdd.features.get", summary: "Show one feature, its files, and parsed tasks.md items", tags: ["sdd"], parameters: [projParam, featParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/files/{filePath}": {
      get: { operationId: "sdd.files.read", summary: "Read a file inside specs/{feature}/", tags: ["sdd"], parameters: [projParam, featParam, { name: "filePath", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
      put: {
        operationId: "sdd.files.write",
        summary: "Write or update a file inside specs/{feature}/",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam, featParam, { name: "filePath", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["content"], properties: { content: { type: "string" } } } } } },
        responses: ok("Updated"),
      },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/setup-plan": {
      post: { operationId: "sdd.features.setupPlan", summary: "Run setup-plan.sh --json for a feature", tags: ["sdd"], "x-speckit-risk": "write", parameters: [projParam, featParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/setup-tasks": {
      post: { operationId: "sdd.features.setupTasks", summary: "Run setup-tasks.sh --json for a feature", tags: ["sdd"], "x-speckit-risk": "write", parameters: [projParam, featParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/prerequisites": {
      get: { operationId: "sdd.features.prerequisites", summary: "Run check-prerequisites.sh --json for a feature", tags: ["sdd"], parameters: [projParam, featParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/templates/{name}": {
      get: { operationId: "sdd.templates.resolve", summary: "Resolve composed template via resolve-template script", tags: ["sdd"], parameters: [projParam, { name: "name", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/sdd/sessions": {
      get: { operationId: "sdd.sessions.list", summary: "List multi-turn SDD sessions", tags: ["sdd"], parameters: [projParam], responses: ok("OK") },
      post: {
        operationId: "sdd.sessions.create",
        summary: "Start a multi-turn SDD session (e.g. for /speckit.clarify)",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: { required: false, content: { "application/json": { schema: { type: "object", properties: { command: { type: "string" }, message: { type: "string" }, feature: { type: "string" }, integration: { type: "string" }, model: { type: "string" }, stream: { type: "boolean" }, sync: { type: "boolean" } } } } } },
        responses: dispatchResponses,
      },
    },
    "/v1/projects/{projectId}/sdd/sessions/{sessionId}": {
      get: { operationId: "sdd.sessions.get", summary: "Get one SDD session and its turns", tags: ["sdd"], parameters: [projParam, { name: "sessionId", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
      delete: { operationId: "sdd.sessions.delete", summary: "Delete an SDD session", tags: ["sdd"], "x-speckit-risk": "write", parameters: [projParam, { name: "sessionId", in: "path", required: true, schema: { type: "string" } }], responses: ok("Deleted") },
    },
    "/v1/projects/{projectId}/sdd/sessions/{sessionId}/reply": {
      post: {
        operationId: "sdd.sessions.reply",
        summary: "Send the next user turn / answers to an SDD session",
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam, { name: "sessionId", in: "path", required: true, schema: { type: "string" } }],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["message"], properties: { message: { type: "string" }, stream: { type: "boolean" }, sync: { type: "boolean" } } } } } },
        responses: dispatchResponses,
      },
    },
    "/v1/projects/{projectId}/bugs": {
      get: { operationId: "bugs.list", summary: "List bugs in .specify/bugs/", tags: ["bugs"], parameters: [projParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/bugs/{slug}": {
      get: { operationId: "bugs.get", summary: "Show one bug and its artifacts", tags: ["bugs"], parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/bugs/{slug}/files/{filePath}": {
      get: { operationId: "bugs.files.read", summary: "Read a file inside .specify/bugs/{slug}/", tags: ["bugs"], parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }, { name: "filePath", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
      put: { operationId: "bugs.files.write", summary: "Write a file inside .specify/bugs/{slug}/", tags: ["bugs"], "x-speckit-risk": "write", parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }, { name: "filePath", in: "path", required: true, schema: { type: "string" } }], responses: ok("Updated") },
    },
    "/v1/projects/{projectId}/assessments": {
      get: { operationId: "assessments.list", summary: "List idea assessments in .specify/assessments/", tags: ["assessments"], parameters: [projParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/assessments/{slug}": {
      get: { operationId: "assessments.get", summary: "Show one assessment and its artifacts", tags: ["assessments"], parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/assessments/{slug}/files/{filePath}": {
      get: { operationId: "assessments.files.read", summary: "Read a file inside .specify/assessments/{slug}/", tags: ["assessments"], parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }, { name: "filePath", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
      put: { operationId: "assessments.files.write", summary: "Write a file inside .specify/assessments/{slug}/", tags: ["assessments"], "x-speckit-risk": "write", parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }, { name: "filePath", in: "path", required: true, schema: { type: "string" } }], responses: ok("Updated") },
    },
    "/v1/projects/{projectId}/config/project": {
      get: { operationId: "config.project", summary: "Read project .specify config files", tags: ["config"], parameters: [projParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/config/hooks": {
      get: { operationId: "config.hooks.read", summary: "Read .specify/extensions.yml", tags: ["config"], parameters: [projParam], responses: ok("OK") },
      put: { operationId: "config.hooks.write", summary: "Update .specify/extensions.yml", tags: ["config"], "x-speckit-risk": "write", parameters: [projParam], responses: ok("Updated") },
    },
    "/v1/projects/{projectId}/config/extensions/{extensionId}": {
      get: { operationId: "config.extension.read", summary: "Read extension config YAML", tags: ["config"], parameters: [projParam, { name: "extensionId", in: "path", required: true, schema: { type: "string" } }], responses: ok("OK") },
      put: { operationId: "config.extension.write", summary: "Update extension config YAML", tags: ["config"], "x-speckit-risk": "write", parameters: [projParam, { name: "extensionId", in: "path", required: true, schema: { type: "string" } }], responses: ok("Updated") },
    },
    "/v1/projects/{projectId}/verify/targets": {
      get: { operationId: "verify.targets", summary: "Auto-detect safe project test/build/lint targets", tags: ["verify"], parameters: [projParam], responses: ok("OK") },
    },
    "/v1/projects/{projectId}/verify/{target}": {
      post: { operationId: "verify.run", summary: "Run a detected verification target (async job with live SSE logs)", tags: ["verify"], "x-speckit-risk": "write", parameters: [projParam, { name: "target", in: "path", required: true, schema: { type: "string" } }], responses: dispatchResponses },
    },
    "/v1/projects/{projectId}/settings": {
      get: { operationId: "projects.settings.get", summary: "Read per-project sandbox settings (defaults when unset)", tags: ["projects"], parameters: [projParam], responses: ok("Project settings") },
      patch: {
        operationId: "projects.settings.patch",
        summary: "Update per-project sandbox settings (atomic partial patch)",
        tags: ["projects"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["sandbox"],
                properties: {
                  sandbox: {
                    type: "object",
                    properties: {
                      isDefaultEnabled: { type: "boolean" },
                      defaultMode: { type: "string", enum: ["shared", "clone"] },
                      denyNetwork: { type: "array", maxItems: 50, items: { type: "string" } },
                      isJobsSandboxed: { type: "boolean" },
                    },
                  },
                },
              },
            },
          },
        },
        responses: { ...ok("Updated project settings"), "400": { description: "Invalid input" }, "403": { description: "Forbidden" } },
      },
    },
    "/v1/groups": {
      get: { operationId: "groups.list", summary: "List managed Project Groups with live member link health and managed agent skill status", tags: ["groups"], responses: ok("Group list") },
      post: {
        operationId: "groups.create",
        summary: "Create a managed Project Group workspace directory",
        tags: ["groups"],
        "x-speckit-risk": "write",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name"],
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 120 },
                  id: { type: "string" },
                  description: { type: "string", maxLength: 500 },
                },
              },
            },
          },
        },
        responses: { "201": { description: "Group created" }, "400": { description: "Invalid input" }, "409": { description: "ID conflict" }, "503": { description: "Groups storage unconfigured" } },
      },
    },
    "/v1/groups/{groupId}": {
      get: { operationId: "groups.get", summary: "Get one Project Group, live member link health, and managed agent skill status", tags: ["groups"], parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }], responses: ok("Group detail") },
      patch: {
        operationId: "groups.update",
        summary: "Rename a Project Group or update its description",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  name: { type: "string", minLength: 1, maxLength: 120 },
                  description: { type: ["string", "null"], maxLength: 500 },
                },
              },
            },
          },
        },
        responses: ok("Group updated"),
      },
      delete: {
        operationId: "groups.delete",
        summary: "Delete a Project Group (requires confirm=true; unlinks symlinks only and never deletes external targets)",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [
          { name: "groupId", in: "path", required: true, schema: { type: "string" } },
          { name: "confirm", in: "query", required: false, schema: { type: "boolean" } },
        ],
        requestBody: { required: false, content: { "application/json": { schema: { type: "object", properties: { confirm: { type: "boolean" } } } } } },
        responses: { "200": { description: "Group deleted" }, "400": { description: "Confirmation required" }, "404": { description: "Unknown group" } },
      },
    },
    "/v1/groups/{groupId}/deletion-preview": {
      get: { operationId: "groups.deletionPreview", summary: "Inspect user-owned files, Studio-managed skill entries, and symlinked external members before deleting a group", tags: ["groups"], parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }], responses: ok("Deletion preview") },
    },
    "/v1/groups/{groupId}/skill/sync": {
      post: {
        operationId: "groups.syncSkill",
        summary: "Synchronize or repair the Studio-managed project-group-workspace Agent Skill and live members reference on disk",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Group workspace skill synchronized" },
          "403": { description: "Read-only mode" },
          "404": { description: "Unknown group" },
          "409": { description: "Unexpected symlink or file entry at managed skill path" },
          "422": { description: "Skill sync failed due to filesystem permissions or I/O error" },
          "503": { description: "Groups storage unconfigured" },
        },
      },
    },
    "/v1/groups/{groupId}/members": {
      post: {
        operationId: "groups.linkMember",
        summary: "Link a local project folder into a Project Group as a subdirectory symlink",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["path"], properties: { path: { type: "string" }, alias: { type: "string" } } } } },
        },
        responses: { "201": { description: "Member linked" }, "400": { description: "Invalid path/alias or cyclic target" }, "403": { description: "Path not allowed" }, "404": { description: "Unknown group or target" }, "409": { description: "Alias or target conflict" }, "422": { description: "Symlink not permitted" } },
      },
    },
    "/v1/groups/{groupId}/members/{alias}": {
      patch: {
        operationId: "groups.updateMember",
        summary: "Rename a member symlink alias and/or relink to a new target path",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [
          { name: "groupId", in: "path", required: true, schema: { type: "string" } },
          { name: "alias", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { alias: { type: "string" }, path: { type: "string" } } } } } },
        responses: ok("Member updated"),
      },
      delete: {
        operationId: "groups.unlinkMember",
        summary: "Unlink a member symlink from a Project Group without touching the external target directory",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [
          { name: "groupId", in: "path", required: true, schema: { type: "string" } },
          { name: "alias", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Member unlinked" }, "404": { description: "Unknown group or member" }, "409": { description: "Unexpected non-symlink on disk" } },
      },
    },
    "/v1/groups/{groupId}/members/{alias}/repair": {
      post: {
        operationId: "groups.repairMember",
        summary: "Recreate a missing or drifted member symlink on disk",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [
          { name: "groupId", in: "path", required: true, schema: { type: "string" } },
          { name: "alias", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { "200": { description: "Member link repaired" }, "404": { description: "Unknown group or member" }, "409": { description: "Unexpected non-symlink on disk" }, "422": { description: "Target missing or symlink not permitted" } },
      },
    },
    "/v1/groups/{groupId}/init": {
      post: {
        operationId: "groups.initSpecify",
        summary: "Initialize an optional .specify workspace inside the Project Group root using specify init",
        tags: ["groups"],
        "x-speckit-risk": "write",
        parameters: [{ name: "groupId", in: "path", required: true, schema: { type: "string" } }],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  integration: { type: "string", description: "Single or comma-separated Spec Kit integration key(s)" },
                  integrations: { type: "array", items: { type: "string" }, description: "One or more Spec Kit integration keys to install" },
                  script: { enum: ["sh", "ps", "py"] },
                },
              },
            },
          },
        },
        responses: { "200": { description: "Initialized" }, "400": { description: "Invalid input" }, "404": { description: "Unknown group" }, "409": { description: "Already initialized" }, "502": { description: "Init failed" }, "503": { description: "specify CLI unavailable" }, "504": { description: "Init timed out" } },
      },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/shares": {
      get: {
        operationId: "shares.list",
        summary: "List share links for a specific feature",
        tags: ["shares"],
        security: bearer,
        parameters: [projParam, featParam],
        responses: {
          "200": { description: "Share links for feature" },
          "404": { description: "Unknown project or feature" },
        },
      },
      post: {
        operationId: "shares.create",
        summary: "Create a unique read-only share link for a specific feature",
        tags: ["shares"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [projParam, featParam],
        requestBody: {
          required: false,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                properties: {
                  label: { type: "string", minLength: 1, maxLength: 100 },
                  expiresInHours: { type: ["integer", "null"], minimum: 1, maximum: 8760 },
                },
              },
            },
          },
        },
        responses: {
          "201": { description: "Share link created" },
          "400": { description: "Invalid input" },
          "403": { description: "Read-only mode" },
          "404": { description: "Unknown project or feature" },
          "409": { description: "Not a project or active share limit exceeded" },
        },
      },
    },
    "/v1/projects/{projectId}/sdd/features/{feature}/shares/{shareId}": {
      delete: {
        operationId: "shares.revoke",
        summary: "Immediately revoke a feature share link (requires confirm=true)",
        tags: ["shares"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [
          projParam,
          featParam,
          { name: "shareId", in: "path", required: true, schema: { type: "string" } },
          { name: "confirm", in: "query", required: true, schema: { type: "boolean" } },
        ],
        responses: {
          "200": { description: "Share link revoked" },
          "400": { description: "Confirmation required" },
          "403": { description: "Read-only mode" },
          "404": { description: "Unknown share link" },
        },
      },
    },
    "/v1/shared/feature": {
      get: {
        operationId: "shared.getFeature",
        summary: "Get live read-only context for the shared feature via X-Share-Token",
        tags: ["shares"],
        security: [{ shareTokenAuth: [] }],
        responses: {
          "200": { description: "Shared feature context" },
          "404": { description: "Shared view unavailable or expired" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/shared/feature/files/{path}": {
      get: {
        operationId: "shared.readFile",
        summary: "Read a single file within the shared feature directory via X-Share-Token",
        tags: ["shares"],
        security: [{ shareTokenAuth: [] }],
        parameters: [{ name: "path", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Shared feature document contents" },
          "400": { description: "Invalid or out-of-scope file path" },
          "404": { description: "Shared view unavailable or document not found" },
          "413": { description: "File exceeds maximum size" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/mcp": {
      post: { operationId: "mcp.rpc", summary: "HTTP JSON-RPC 2.0 bridge to the read-only `specify mcp` stdio server", tags: ["mcp"], responses: ok("JSON-RPC response") },
    },
    "/v1/server": {
      get: { operationId: "server.info", summary: "Server status, detected specify version, roots, and authenticated API key identity", tags: ["system"], responses: ok("OK") },
    },
    "/v1/dictation/capabilities": {
      get: {
        operationId: "dictation.capabilities",
        summary: "Probe local Hex desktop dictation availability (bounded 2 s probe)",
        tags: ["dictation"],
        security: bearer,
        responses: {
          "200": {
            description: "Availability result (available true/false)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DictationCapability" } } },
          },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/dictation/models": {
      get: {
        operationId: "dictation.models.list",
        summary: "List Hex speech models, current selection, and switch availability",
        tags: ["dictation"],
        security: bearer,
        responses: {
          "200": {
            description: "Model catalog (available true/false)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DictationModelsResponse" } } },
          },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/dictation/model": {
      post: {
        operationId: "dictation.models.select",
        summary: "Switch the running Hex dictation model to an installed model",
        tags: ["dictation"],
        "x-speckit-risk": "write",
        security: bearer,
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["model"],
                properties: { model: { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$" } },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Selected model catalog",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DictationModelsResponse" } } },
          },
          "400": { description: "Invalid model id" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin or read-only mode)" },
          "409": { description: "Dictation busy or model not installed" },
          "502": { description: "Model switch failed" },
          "503": { description: "Hex unavailable" },
        },
      },
    },
    "/v1/dictation/sessions": {
      post: {
        operationId: "dictation.sessions.start",        summary: "Start the single active local Hex dictation session",
        tags: ["dictation"],
        "x-speckit-risk": "write",
        security: bearer,
        responses: {
          "201": {
            description: "Session started",
            content: { "application/json": { schema: { $ref: "#/components/schemas/DictationSessionResponse" } } },
          },
          "400": { description: "Invalid request" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin or read-only mode)" },
          "409": { description: "Another dictation is already in progress" },
          "502": { description: "Dictation failed" },
          "503": { description: "Dictation or microphone unavailable" },
          "504": { description: "Hex did not start recording in time" },
        },
      },
    },
    "/v1/dictation/sessions/{id}/events": {
      get: {
        operationId: "dictation.sessions.events",
        summary: "Server-Sent Events stream of dictation state, throttled input levels, and terminal result/error/cancelled",
        tags: ["dictation"],
        security: bearer,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        responses: {
          "200": { description: "text/event-stream JSON events (message type field discriminator)", content: { "text/event-stream": { schema: { type: "string" } } } },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "404": { description: "Unknown/expired dictation session" },
        },
      },
    },
    "/v1/dictation/sessions/{id}/stop": {
      post: {
        operationId: "dictation.sessions.stop",
        summary: "Stop recording and transcribe via the SSE stream (idempotent while active)",
        tags: ["dictation"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        responses: {
          "200": { description: "Session already terminated (tombstone)" },
          "202": { description: "Stop accepted; transcribing" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin or read-only mode)" },
          "404": { description: "Unknown/expired dictation session" },
        },
      },
    },
    "/v1/dictation/sessions/{id}/cancel": {
      post: {
        operationId: "dictation.sessions.cancel",
        summary: "Cancel dictation and discard pending/late results (idempotent)",
        tags: ["dictation"],
        "x-speckit-risk": "write",
        security: bearer,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        responses: {
          "200": { description: "Cancellation result (cancelled true/false)" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin or read-only mode)" },
          "404": { description: "Unknown/expired dictation session" },
        },
      },
    },
    "/v1/speech/capabilities": {
      get: {
        operationId: "speech.capabilities",
        summary: "Probe local Kokoro speech model availability (bounded 2 s filesystem check, no model download)",
        tags: ["speech"],
        security: bearer,
        responses: {
          "200": {
            description: "Availability result (available true/false)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/SpeechCapabilities" } } },
          },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/speech/playback": {
      post: {
        operationId: "speech.playback.acquire",
        summary: "Acquire the single active in-memory read-aloud playback lease (30 s TTL)",
        tags: ["speech"],
        security: bearer,
        responses: {
          "201": {
            description: "Playback lease acquired",
            content: { "application/json": { schema: { $ref: "#/components/schemas/SpeechPlaybackResponse" } } },
          },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "409": { description: "Another Studio window is currently reading aloud (speech_busy)" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/speech/playback/{id}/renew": {
      post: {
        operationId: "speech.playback.renew",
        summary: "Extend the active playback lease by 30 s",
        tags: ["speech"],
        security: bearer,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        responses: {
          "200": {
            description: "Playback lease renewed",
            content: { "application/json": { schema: { $ref: "#/components/schemas/SpeechPlaybackResponse" } } },
          },
          "400": { description: "Malformed playback id" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "404": { description: "Unknown or expired playback lease" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/speech/playback/{id}/release": {
      post: {
        operationId: "speech.playback.release",
        summary: "Release the playback lease (idempotent)",
        tags: ["speech"],
        security: bearer,
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        responses: {
          "200": {
            description: "Release result (released true/false; idempotent)",
            content: { "application/json": { schema: { $ref: "#/components/schemas/SpeechReleaseResponse" } } },
          },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "429": { description: "Rate limit exceeded" },
        },
      },
    },
    "/v1/speech/synthesize": {
      post: {
        operationId: "speech.synthesize",
        summary: "Synthesize one speech segment locally with Kokoro and return 24 kHz mono PCM16 audio",
        tags: ["speech"],
        security: bearer,
        parameters: [{ name: "x-speech-playback-id", in: "header", required: true, schema: { type: "string", pattern: "^[0-9a-f]{32}$" } }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                additionalProperties: false,
                required: ["text"],
                properties: {
                  text: { type: "string", minLength: 1, maxLength: 2000 },
                  voice: { type: "string", maxLength: 32, description: "Optional Kokoro voice id (default af_heart)" },
                  speed: { type: "number", minimum: 0.5, maximum: 2, description: "Optional speaking speed (default 1)" },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Raw little-endian signed 16-bit mono PCM at 24,000 Hz",
            headers: {
              "Content-Type": { schema: { type: "string", enum: ["audio/L16; rate=24000; channels=1"] } },
              "Cache-Control": { schema: { type: "string", enum: ["no-store"] } },
            },
            content: { "audio/L16": { schema: { type: "string", format: "binary" } } },
          },
          "400": { description: "Invalid request or text too long (speech_text_too_long)" },
          "401": { description: "Missing or invalid API key" },
          "403": { description: "Forbidden (bad origin)" },
          "409": { description: "Playback lease missing/expired (speech_session_not_found) or synthesis busy (speech_busy)" },
          "429": { description: "Rate limit exceeded" },
          "500": { description: "Kokoro inference failed (speech_failed)" },
          "503": { description: "Model missing or runtime unavailable (speech_model_missing / speech_unavailable)" },
          "504": { description: "Synthesis timed out (speech_timeout)" },
        },
      },
    },
    "/docs": {
      get: { operationId: "docs.ui", summary: "Scalar API Reference & integrated API Client (no auth)", security: [], tags: ["system"], responses: ok("text/html") },
    },
  };

  for (const item of opts.sddCommands) {
    paths[`/v1/projects/{projectId}/sdd/${item.slug}`] = {
      post: {
        operationId: `sdd.${item.slug}`,
        summary: item.summary,
        description: `Dispatches \`/${item.command}\` through the project's configured coding-agent integration.`,
        tags: ["sdd"],
        "x-speckit-risk": "write",
        parameters: [projParam],
        requestBody: {
          required: false,
          content: { "application/json": { schema: { type: "object", additionalProperties: false, properties: dispatchProps } } },
        },
        responses: dispatchResponses,
      },
    };
  }

  for (const stage of opts.bugStages) {
    paths[`/v1/projects/{projectId}/bugs/{slug}/${stage}`] = {
      post: { operationId: `bugs.${stage}`, summary: `Dispatch /speckit.bug.${stage} for slug`, tags: ["bugs"], "x-speckit-risk": "write", parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }], responses: dispatchResponses },
    };
  }
  for (const stage of opts.assessStages) {
    paths[`/v1/projects/{projectId}/assessments/{slug}/${stage}`] = {
      post: { operationId: `assessments.${stage}`, summary: `Dispatch /speckit.assess.${stage} for slug`, tags: ["assessments"], "x-speckit-risk": "write", parameters: [projParam, { name: "slug", in: "path", required: true, schema: { type: "string" } }], responses: dispatchResponses },
    };
  }

  return paths;
}

export const OPENAPI_COMPONENTS_SCHEMAS: Record<string, Schema> = {
  Envelope: {
    type: "object",
    required: ["ok", "command", "argv", "exitCode", "format", "durationMs"],
    properties: {
      ok: { type: "boolean" },
      command: { type: "string" },
      argv: { type: "array", items: { type: "string" } },
      exitCode: { type: ["integer", "null"] },
      format: { enum: ["json", "text"] },
      data: {},
      stdout: { type: "string" },
      stderr: { type: "string" },
      error: {
        type: "object",
        properties: { code: { type: "string" }, message: { type: "string" }, details: {} },
      },
      durationMs: { type: "number" },
      truncated: { type: "boolean" },
    },
  },
  JobAccepted: {
    type: "object",
    properties: {
      ok: { type: "boolean" },
      job: { type: "object" },
      links: { type: "object", properties: { self: { type: "string" }, events: { type: "string" } } },
    },
  },
  GroupMemberInfo: {
    type: "object",
    required: ["alias", "path", "projectId", "isStandaloneRegistered", "hasSpecify", "health", "addedAt"],
    properties: {
      alias: { type: "string" },
      path: { type: "string" },
      projectId: { type: ["string", "null"] },
      isStandaloneRegistered: { type: "boolean" },
      hasSpecify: { type: "boolean" },
      health: { enum: ["healthy", "broken_target", "missing_link", "inaccessible", "drifted_link", "unexpected_entry"] },
      healthMessage: { type: "string" },
      addedAt: { type: "string" },
    },
  },
  GroupSkillInfo: {
    type: "object",
    required: ["name", "version", "status", "paths", "catalogUri"],
    properties: {
      name: { type: "string" },
      version: { type: "string" },
      status: { enum: ["synced", "missing", "outdated", "error"] },
      message: { type: "string" },
      paths: { type: "array", items: { type: "string" } },
      catalogUri: { type: "string" },
      lastSyncedAt: { type: "string" },
    },
  },
  GroupInfo: {
    type: "object",
    required: ["id", "name", "path", "initialized", "members", "skill", "createdAt", "updatedAt"],
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      description: { type: "string" },
      path: { type: "string" },
      initialized: { type: "boolean" },
      members: { type: "array", items: { $ref: "#/components/schemas/GroupMemberInfo" } },
      skill: { $ref: "#/components/schemas/GroupSkillInfo" },
      createdAt: { type: "string" },
      updatedAt: { type: "string" },
    },
  },
  GroupDeletionPreview: {
    type: "object",
    required: ["groupId", "groupPath", "hasSpecify", "ownedEntries", "managedEntries", "linkedMembers"],
    properties: {
      groupId: { type: "string" },
      groupPath: { type: "string" },
      hasSpecify: { type: "boolean" },
      ownedEntries: {
        type: "array",
        items: {
          type: "object",
          required: ["name", "kind"],
          properties: { name: { type: "string" }, kind: { enum: ["directory", "file"] } },
        },
      },
      managedEntries: {
        type: "array",
        items: {
          type: "object",
          required: ["name", "kind"],
          properties: { name: { type: "string" }, kind: { enum: ["directory", "file"] } },
        },
      },
      linkedMembers: {
        type: "array",
        items: {
          type: "object",
          required: ["alias", "path"],
          properties: { alias: { type: "string" }, path: { type: "string" } },
        },
      },
    },
  },
  FeatureShareInfo: {
    type: "object",
    required: ["id", "projectId", "feature", "label", "status", "token", "createdBy", "createdAt", "updatedAt", "expiresAt", "revokedAt"],
    properties: {
      id: { type: "string" },
      projectId: { type: "string" },
      feature: { type: "string" },
      label: { type: ["string", "null"] },
      status: { enum: ["active", "expired", "revoked"] },
      token: { type: ["string", "null"] },
      createdBy: { type: "object", required: ["keyId", "name"], properties: { keyId: { type: "string" }, name: { type: "string" } } },
      createdAt: { type: "string" },
      updatedAt: { type: "string" },
      expiresAt: { type: ["string", "null"] },
      revokedAt: { type: ["string", "null"] },
    },
  },
  SharedFeatureContext: {
    type: "object",
    required: ["projectName", "feature", "label", "expiresAt", "files", "defaultFile", "tasks"],
    properties: {
      projectName: { type: "string" },
      feature: { type: "string" },
      label: { type: ["string", "null"] },
      expiresAt: { type: ["string", "null"] },
      files: { type: "array", items: { type: "string" } },
      defaultFile: { type: ["string", "null"] },
      tasks: { type: ["object", "null"] },
    },
  },
  DictationCapability: {
    type: "object",
    required: ["ok", "available", "maxDurationMs", "stopTimeoutMs"],
    properties: {
      ok: { type: "boolean" },
      available: { type: "boolean" },
      reason: { enum: ["hex_not_running", "hex_incompatible", "capture_unavailable", "unavailable"] },
      message: { type: "string" },
      guidance: { type: "string" },
      maxDurationMs: { type: "integer", enum: [300000] },
      stopTimeoutMs: { type: "integer", enum: [55000] },
    },
  },
  DictationSessionResponse: {
    type: "object",
    required: ["ok", "session"],
    properties: {
      ok: { type: "boolean" },
      session: {
        type: "object",
        required: ["id", "state", "startedAt", "maxDurationMs", "stopTimeoutMs"],
        properties: {
          id: { type: "string", pattern: "^[0-9a-f]{32}$" },
          state: { enum: ["recording"] },
          startedAt: { type: "number" },
          maxDurationMs: { type: "integer", enum: [300000] },
          stopTimeoutMs: { type: "integer", enum: [55000] },
        },
      },
    },
  },
  DictationModelInfo: {
    type: "object",
    required: ["id", "name", "installed", "selected", "languages"],
    properties: {
      id: { type: "string" },
      name: { type: "string" },
      installed: { type: "boolean" },
      selected: { type: "boolean" },
      languages: { type: "array", items: { type: "string" } },
      size: { type: "string" },
      source: { type: "string" },
      supportsLanguageDetection: { type: "boolean" },
      architecture: { type: "string" },
    },
  },
  DictationModelsResponse: {
    type: "object",
    required: ["ok", "available", "models", "selected", "canSelect", "busy", "preparing"],
    properties: {
      ok: { type: "boolean" },
      available: { type: "boolean" },
      reason: { enum: ["hex_not_running", "hex_incompatible", "capture_unavailable", "unavailable"] },
      message: { type: "string" },
      guidance: { type: "string" },
      models: { type: "array", items: { $ref: "#/components/schemas/DictationModelInfo" } },
      selected: {
        type: ["object", "null"],
        properties: { model: { type: "string" }, name: { type: "string" }, language: { type: "string" } },
      },
      canSelect: { type: "boolean" },
      busy: { type: "boolean" },
      preparing: { type: "boolean" },
    },
  },
  SpeechCapabilities: {
    type: "object",
    required: ["ok", "available"],
    properties: {
      ok: { type: "boolean" },
      available: { type: "boolean" },
      engine: { enum: ["kokoro"] },
      model: { type: "string" },
      voice: { type: "string" },
      speed: { type: "number" },
      sampleRate: { type: "integer", enum: [24000] },
      dtype: { enum: ["q8"] },
      reason: { enum: ["speech_model_missing", "speech_unavailable"] },
      guidance: { type: "string" },
    },
  },
  SpeechPlaybackResponse: {
    type: "object",
    required: ["ok", "playback"],
    properties: {
      ok: { type: "boolean" },
      playback: {
        type: "object",
        required: ["id", "expiresAt", "expiresAtIso"],
        properties: {
          id: { type: "string", pattern: "^[0-9a-f]{32}$" },
          expiresAt: { type: "number", description: "Lease expiry epoch milliseconds" },
          expiresAtIso: { type: "string", description: "Lease expiry ISO timestamp" },
        },
      },
    },
  },
  SpeechReleaseResponse: {
    type: "object",
    required: ["ok", "released"],
    properties: { ok: { type: "boolean" }, released: { type: "boolean" } },
  },
};
