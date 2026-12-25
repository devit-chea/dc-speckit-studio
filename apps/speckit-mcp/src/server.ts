import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  AcpDelegationClient,
  BrowserErdClient,
  BrowserSystemDesignClient,
  SpecKitRestClient,
  SpecKitRestError,
  SpecKitSystemDesignClient,
  type SddPhase,
} from "@speckit-studio/client";
import { z } from "zod";
import { buildDelegationServerInstructions, registerDelegationTools } from "./delegation-tools.js";
import { registerErdTools } from "./erd-tools.js";
import { buildSkillsServerInstructions, loadAgentSkills, registerSkillResources } from "./skills.js";
import { registerSystemDesignTools } from "./system-design-tools.js";

export const MCP_VERSION = "0.2.0";

export interface CreateMcpOptions {
  client: SpecKitRestClient;
  /** Optional dedicated ERD client pointing to `apps/speckit-erd`; falls back to `client` when omitted. */
  erdClient?: BrowserErdClient;
  /** Optional dedicated System Design client pointing to `apps/speckit-system-design`. */
  systemDesignClient?: BrowserSystemDesignClient;
  /** Optional ACP delegation client pointing to `apps/speckit-acp` for cross-harness task delegation. */
  acpClient?: AcpDelegationClient;
  /** Optional parent ACP session UUID when speckit-mcp is spawned by speckit-acp. */
  parentSessionId?: string;
  /** When true, write and destructive tools are not registered at all. */
  readonly?: boolean;
  /** Optional custom directory of Agent Skills (`<name>/SKILL.md`); defaults to bundled `skills/`. */
  skillsDir?: string;
}

const okJson = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

const errJson = (err: unknown) => {
  const payload =
    err instanceof SpecKitRestError
      ? { error: { status: err.status, code: err.code, message: err.message, ...(err.body !== undefined ? { details: err.body } : {}) } }
      : { error: { code: "internal_error", message: err instanceof Error ? err.message : String(err) } };
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
  };
};

async function runTool<T>(fn: () => Promise<T>) {
  try {
    return okJson(await fn());
  } catch (err) {
    return errJson(err);
  }
}

const SDD_PHASES = [
  "constitution",
  "specify",
  "clarify",
  "plan",
  "checklist",
  "tasks",
  "analyze",
  "implement",
  "converge",
] as const;

const BUG_STAGES = ["assess", "fix", "test"] as const;
const ASSESS_STAGES = ["intake", "research", "define", "shape", "decide"] as const;

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const WRITE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const DANGER_ANNOTATIONS = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false };

/**
 * Create a full read/write MCP server backed by `speckit-rest` via `@speckit-studio/client`.
 */
export function createMcpServer(opts: CreateMcpOptions): McpServer {
  const { client, erdClient, systemDesignClient, readonly = false, skillsDir } = opts;
  const skills = loadAgentSkills(skillsDir);
  const instructionParts = [
    buildSkillsServerInstructions(skills),
    ...(opts.acpClient ? [buildDelegationServerInstructions({ readonly })] : []),
  ].filter((part): part is string => Boolean(part && part.trim().length > 0));
  const instructions = instructionParts.length > 0 ? instructionParts.join("\n\n") : undefined;

  const server = new McpServer(
    {
      name: "speckit-mcp",
      version: MCP_VERSION,
    },
    ...(instructions ? [{ instructions }] : []),
  );

  // ======================================================================================
  // MCP Resources (bundled Agent Skills + read-only views into Spec Kit projects)
  // ======================================================================================
  registerSkillResources(server, skills);
  server.registerResource(
    "projects",
    "speckit://projects",
    { description: "List of Spec Kit projects under the configured roots", mimeType: "application/json" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await client.listProjects(), null, 2) }],
    }),
  );

  server.registerResource(
    "project-status",
    new ResourceTemplate("speckit://projects/{projectId}/status", { list: undefined }),
    { description: "SDD status dashboard for a project", mimeType: "application/json" },
    async (uri, vars) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: JSON.stringify(await client.sddStatus(String(vars["projectId"])), null, 2),
        },
      ],
    }),
  );

  server.registerResource(
    "project-constitution",
    new ResourceTemplate("speckit://projects/{projectId}/constitution", { list: undefined }),
    { description: "Project .specify/memory/constitution.md", mimeType: "text/markdown" },
    async (uri, vars) => {
      const res = await client.readConstitution(String(vars["projectId"]));
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: res.content }] };
    },
  );

  server.registerResource(
    "feature-file",
    new ResourceTemplate("speckit://projects/{projectId}/features/{feature}/files/{filePath}", { list: undefined }),
    { description: "Read an artifact file under specs/{feature}/", mimeType: "text/markdown" },
    async (uri, vars) => {
      const res = await client.readFeatureFile(
        String(vars["projectId"]),
        String(vars["feature"]),
        String(vars["filePath"]),
      );
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: res.content }] };
    },
  );

  // ======================================================================================
  // System, Projects & Jobs
  // ======================================================================================
  server.registerTool(
    "speckit_server_info",
    { description: "Get speckit-rest server info, specify CLI version, roots, and caller token scope.", annotations: READ_ANNOTATIONS },
    () => runTool(() => client.serverInfo()),
  );

  server.registerTool(
    "speckit_list_projects",
    { description: "List all projects under speckit-rest's configured roots with initialization status.", annotations: READ_ANNOTATIONS },
    () => runTool(() => client.listProjects()),
  );

  server.registerTool(
    "speckit_list_jobs",
    {
      description: "List recent background jobs on speckit-rest.",
      inputSchema: { limit: z.number().int().min(1).max(200).optional() },
      annotations: READ_ANNOTATIONS,
    },
    ({ limit }) => runTool(() => client.listJobs(limit)),
  );

  server.registerTool(
    "speckit_get_job",
    {
      description: "Get status, log tail, and result of a background job.",
      inputSchema: { jobId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ jobId }) => runTool(() => client.getJob(jobId)),
  );

  server.registerTool(
    "speckit_wait_job",
    {
      description: "Poll a background job until it finishes and return the final JobView.",
      inputSchema: {
        jobId: z.string().min(1),
        timeoutMs: z.number().int().min(1000).max(1_800_000).optional(),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ jobId, timeoutMs }) => runTool(() => client.waitForJob(jobId, { ...(timeoutMs ? { timeoutMs } : {}) })),
  );

  if (!readonly) {
    server.registerTool(
      "speckit_register_project",
      {
        description:
          "Add an existing Spec Kit project by full absolute directory path. Validates that a `.specify` directory exists directly at the root of the provided path.",
        inputSchema: {
          path: z.string().min(1).describe("Absolute path to a project directory containing `.specify` at its root."),
          id: z.string().optional().describe("Optional custom project ID."),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ path: fullPath, id }) => runTool(() => client.registerProject(fullPath, id)),
    );

    server.registerTool(
      "speckit_unregister_project",
      {
        description: "Unregister a manually added full-path project (does not delete files on disk).",
        inputSchema: { projectId: z.string().min(1) },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId }) => runTool(() => client.unregisterProject(projectId)),
    );

    server.registerTool(
      "speckit_cancel_job",
      {
        description: "Cancel a running background job and terminate its process tree.",
        inputSchema: { jobId: z.string().min(1) },
        annotations: DANGER_ANNOTATIONS,
      },
      ({ jobId }) => runTool(() => client.cancelJob(jobId)),
    );
  }

  // ======================================================================================
  // Daily SDD (Read + Write)
  // ======================================================================================
  server.registerTool(
    "speckit_sdd_status",
    {
      description: "Get a project's SDD dashboard: constitution status, active feature, feature list, and tasks.md progress counts.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.sddStatus(projectId)),
  );

  server.registerTool(
    "speckit_constitution_read",
    {
      description: "Read .specify/memory/constitution.md for a project.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.readConstitution(projectId)),
  );

  server.registerTool(
    "speckit_features_list",
    {
      description: "List all feature directories under specs/ with active flag and task counts.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.listFeatures(projectId)),
  );

  server.registerTool(
    "speckit_feature_get",
    {
      description: "Get one feature's files and parsed tasks.md checkbox items.",
      inputSchema: { projectId: z.string().min(1), feature: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, feature }) => runTool(() => client.getFeature(projectId, feature)),
  );

  server.registerTool(
    "speckit_feature_file_read",
    {
      description: "Read a file inside specs/{feature}/ (e.g. spec.md, plan.md, tasks.md, contracts/api.md).",
      inputSchema: { projectId: z.string().min(1), feature: z.string().min(1), filePath: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, feature, filePath }) => runTool(() => client.readFeatureFile(projectId, feature, filePath)),
  );

  server.registerTool(
    "speckit_feature_prerequisites",
    {
      description: "Run Spec Kit check-prerequisites script for a feature.",
      inputSchema: {
        projectId: z.string().min(1),
        feature: z.string().min(1),
        require_spec: z.boolean().optional(),
        require_tasks: z.boolean().optional(),
        include_tasks: z.boolean().optional(),
        paths_only: z.boolean().optional(),
        template: z.string().optional(),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, feature, ...query }) => runTool(() => client.prerequisites(projectId, feature, query)),
  );

  server.registerTool(
    "speckit_template_resolve",
    {
      description: "Resolve a Spec Kit template (with preset overrides) via resolve-template.",
      inputSchema: { projectId: z.string().min(1), name: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, name }) => runTool(() => client.resolveTemplate(projectId, name)),
  );

  server.registerTool(
    "speckit_list_groups",
    {
      description:
        "List managed Project Groups and their linked member projects with live link health and managed Agent Skill status. Read skill://project-group-workspace/SKILL.md before browsing symlinked member projects or running commands inside a Project Group.",
      annotations: READ_ANNOTATIONS,
    },
    () => runTool(() => client.listGroups()),
  );

  server.registerTool(
    "speckit_get_group",
    {
      description:
        "Get one Project Group's details, managed path, .specify status, managed Agent Skill status, and linked member health. Read skill://project-group-workspace/SKILL.md before navigating symlinked member projects or running member scripts.",
      inputSchema: { groupId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ groupId }) => runTool(() => client.getGroup(groupId)),
  );

  if (!readonly) {
    server.registerTool(
      "speckit_create_group",
      {
        description: "Create a managed Project Group workspace directory inside Spec Kit Studio's state folder.",
        inputSchema: {
          name: z.string().min(1).max(120),
          id: z.string().min(1).optional(),
          description: z.string().max(500).optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ name, id, description }) =>
        runTool(() =>
          client.createGroup({
            name,
            ...(id ? { id } : {}),
            ...(description !== undefined ? { description } : {}),
          }),
        ),
    );

    server.registerTool(
      "speckit_delete_group",
      {
        description: "Delete a Project Group (unlinks member symlinks only; never deletes external linked repositories).",
        inputSchema: { groupId: z.string().min(1) },
        annotations: DANGER_ANNOTATIONS,
      },
      ({ groupId }) => runTool(() => client.deleteGroup(groupId, { confirm: true })),
    );

    server.registerTool(
      "speckit_link_group_member",
      {
        description: "Link an existing local project directory (with or without .specify) into a Project Group as a symlink.",
        inputSchema: {
          groupId: z.string().min(1),
          path: z.string().min(1),
          alias: z.string().min(1).optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ groupId, path, alias }) =>
        runTool(() => client.linkGroupMember(groupId, { path, ...(alias ? { alias } : {}) })),
    );

    server.registerTool(
      "speckit_unlink_group_member",
      {
        description: "Remove a member symlink from a Project Group without modifying the external project directory.",
        inputSchema: { groupId: z.string().min(1), alias: z.string().min(1) },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ groupId, alias }) => runTool(() => client.unlinkGroupMember(groupId, alias)),
    );

    server.registerTool(
      "speckit_init_group_specify",
      {
        description: "Initialize an optional .specify workspace inside a Project Group root using specify init.",
        inputSchema: {
          groupId: z.string().min(1),
          integration: z.string().min(1).optional(),
          script: z.enum(["sh", "ps", "py"]).optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ groupId, integration, script }) =>
        runTool(() =>
          client.initGroupSpecify(groupId, {
            ...(integration ? { integration } : {}),
            ...(script ? { script } : {}),
          }),
        ),
    );

    server.registerTool(
      "speckit_sync_group_skill",
      {
        description:
          "Synchronize or repair the Studio-managed project-group-workspace Agent Skill and live references/members.md inside a Project Group root.",
        inputSchema: { groupId: z.string().min(1) },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      },
      ({ groupId }) => runTool(() => client.syncGroupSkill(groupId)),
    );
  }

  server.registerTool(
    "speckit_session_get",
    {
      description: "Get a multi-turn SDD session and all conversation turns.",
      inputSchema: { projectId: z.string().min(1), sessionId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, sessionId }) => runTool(() => client.getSession(projectId, sessionId)),
  );

  if (!readonly) {
    server.registerTool(
      "speckit_constitution_write",
      {
        description: "Write or update .specify/memory/constitution.md.",
        inputSchema: { projectId: z.string().min(1), content: z.string() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, content }) => runTool(() => client.writeConstitution(projectId, content)),
    );

    server.registerTool(
      "speckit_feature_create",
      {
        description: "Create a new feature directory via Spec Kit's create-new-feature script.",
        inputSchema: {
          projectId: z.string().min(1),
          description: z.string().min(1),
          short_name: z.string().optional(),
          number: z.number().int().min(0).optional(),
          timestamp: z.boolean().optional(),
          allow_existing_branch: z.boolean().optional(),
          dry_run: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, ...body }) => runTool(() => client.createFeature(projectId, body)),
    );

    server.registerTool(
      "speckit_active_feature_set",
      {
        description: "Switch the active feature recorded in .specify/feature.json.",
        inputSchema: { projectId: z.string().min(1), feature: z.string().min(1) },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, feature }) => runTool(() => client.setActiveFeature(projectId, feature)),
    );

    server.registerTool(
      "speckit_feature_file_write",
      {
        description: "Create or update a file inside specs/{feature}/ (e.g. spec.md, plan.md, tasks.md, contracts/api.md).",
        inputSchema: {
          projectId: z.string().min(1),
          feature: z.string().min(1),
          filePath: z.string().min(1),
          content: z.string(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, feature, filePath, content }) =>
        runTool(() => client.writeFeatureFile(projectId, feature, filePath, content)),
    );

    server.registerTool(
      "speckit_feature_setup_plan",
      {
        description: "Scaffold plan.md for a feature via Spec Kit's setup-plan script.",
        inputSchema: { projectId: z.string().min(1), feature: z.string().min(1), persist: z.boolean().optional() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, feature, persist }) => runTool(() => client.setupPlan(projectId, feature, persist)),
    );

    server.registerTool(
      "speckit_feature_setup_tasks",
      {
        description: "Prepare tasks setup metadata for a feature via Spec Kit's setup-tasks script.",
        inputSchema: { projectId: z.string().min(1), feature: z.string().min(1), persist: z.boolean().optional() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, feature, persist }) => runTool(() => client.setupTasks(projectId, feature, persist)),
    );

    server.registerTool(
      "speckit_sdd_run",
      {
        description:
          "Invoke any core SDD phase (constitution, specify, clarify, plan, checklist, tasks, analyze, implement, converge) or any installed extension slash command (e.g. speckit.bug.assess) through speckit-rest.",
        inputSchema: {
          projectId: z.string().min(1),
          command: z.string().min(1).describe("Either a core phase slug (e.g. 'specify', 'plan') or a full command name ('speckit.bug.assess')."),
          args: z.string().optional(),
          feature: z.string().optional(),
          integration: z.string().optional(),
          model: z.string().optional(),
          stream: z.boolean().optional(),
          wait: z.boolean().optional().describe("Wait for the job to complete before returning."),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, command, wait, ...rest }) =>
        runTool(async () => {
          const isPhase = (SDD_PHASES as readonly string[]).includes(command);
          const res = isPhase
            ? await client.runSddPhase(projectId, command as SddPhase, rest)
            : await client.runSddCommand(projectId, command, rest);
          if (wait && "job" in res) return client.waitForJob(res.job.id);
          return res;
        }),
    );

    server.registerTool(
      "speckit_sdd_prompt",
      {
        description: "Send an ad-hoc prompt to the project's coding agent via speckit-rest.",
        inputSchema: {
          projectId: z.string().min(1),
          prompt: z.string().min(1),
          feature: z.string().optional(),
          integration: z.string().optional(),
          model: z.string().optional(),
          stream: z.boolean().optional(),
          wait: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, wait, ...rest }) =>
        runTool(async () => {
          const res = await client.runPrompt(projectId, rest);
          if (wait && "job" in res) return client.waitForJob(res.job.id);
          return res;
        }),
    );

    server.registerTool(
      "speckit_session_create",
      {
        description: "Start a multi-turn SDD session (e.g. for /speckit.clarify).",
        inputSchema: {
          projectId: z.string().min(1),
          command: z.string().optional(),
          message: z.string().optional(),
          feature: z.string().optional(),
          integration: z.string().optional(),
          model: z.string().optional(),
          sync: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, ...body }) => runTool(() => client.createSession(projectId, body)),
    );

    server.registerTool(
      "speckit_session_reply",
      {
        description: "Send a follow-up user turn / answers to an existing SDD session.",
        inputSchema: {
          projectId: z.string().min(1),
          sessionId: z.string().min(1),
          message: z.string().min(1),
          sync: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, sessionId, ...body }) => runTool(() => client.replySession(projectId, sessionId, body)),
    );
  }

  // ======================================================================================
  // Bugs, Assessments & Config
  // ======================================================================================
  server.registerTool(
    "speckit_bugs_list",
    {
      description: "List bug directories under .specify/bugs/ with stage completion flags.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.listBugs(projectId)),
  );

  server.registerTool(
    "speckit_bug_file_read",
    {
      description: "Read a file inside .specify/bugs/{slug}/ (e.g. assessment.md, fix.md, test.md).",
      inputSchema: { projectId: z.string().min(1), slug: z.string().min(1), filePath: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, slug, filePath }) => runTool(() => client.readBugFile(projectId, slug, filePath)),
  );

  server.registerTool(
    "speckit_assessments_list",
    {
      description: "List idea assessments under .specify/assessments/ with stage completion flags.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.listAssessments(projectId)),
  );

  server.registerTool(
    "speckit_assessment_file_read",
    {
      description: "Read a file inside .specify/assessments/{slug}/.",
      inputSchema: { projectId: z.string().min(1), slug: z.string().min(1), filePath: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, slug, filePath }) => runTool(() => client.readAssessmentFile(projectId, slug, filePath)),
  );

  server.registerTool(
    "speckit_config_project",
    {
      description: "Read project .specify config files (init-options, integration, feature, hooks, catalogs).",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.getProjectConfig(projectId)),
  );

  server.registerTool(
    "speckit_hooks_read",
    {
      description: "Read .specify/extensions.yml hook configuration.",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.readHooks(projectId)),
  );

  server.registerTool(
    "speckit_extension_config_read",
    {
      description: "Read an installed extension's YAML configuration.",
      inputSchema: { projectId: z.string().min(1), extensionId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, extensionId }) => runTool(() => client.readExtensionConfig(projectId, extensionId)),
  );

  if (!readonly) {
    server.registerTool(
      "speckit_bug_file_write",
      {
        description: "Write a file inside .specify/bugs/{slug}/.",
        inputSchema: { projectId: z.string().min(1), slug: z.string().min(1), filePath: z.string().min(1), content: z.string() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, slug, filePath, content }) => runTool(() => client.writeBugFile(projectId, slug, filePath, content)),
    );

    server.registerTool(
      "speckit_bug_run",
      {
        description: "Dispatch a Spec Kit bug workflow stage (assess, fix, test) for a bug slug.",
        inputSchema: {
          projectId: z.string().min(1),
          slug: z.string().min(1),
          stage: z.enum(BUG_STAGES),
          args: z.string().optional(),
          wait: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, slug, stage, wait, args }) =>
        runTool(async () => {
          const res = await client.runBugStage(projectId, slug, stage, { ...(args ? { args } : {}) });
          if (wait && "job" in res) return client.waitForJob(res.job.id);
          return res;
        }),
    );

    server.registerTool(
      "speckit_assessment_file_write",
      {
        description: "Write a file inside .specify/assessments/{slug}/.",
        inputSchema: { projectId: z.string().min(1), slug: z.string().min(1), filePath: z.string().min(1), content: z.string() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, slug, filePath, content }) =>
        runTool(() => client.writeAssessmentFile(projectId, slug, filePath, content)),
    );

    server.registerTool(
      "speckit_assessment_run",
      {
        description: "Dispatch an idea assessment stage (intake, research, define, shape, decide) for a slug.",
        inputSchema: {
          projectId: z.string().min(1),
          slug: z.string().min(1),
          stage: z.enum(ASSESS_STAGES),
          args: z.string().optional(),
          wait: z.boolean().optional(),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, slug, stage, wait, args }) =>
        runTool(async () => {
          const res = await client.runAssessmentStage(projectId, slug, stage, { ...(args ? { args } : {}) });
          if (wait && "job" in res) return client.waitForJob(res.job.id);
          return res;
        }),
    );

    server.registerTool(
      "speckit_hooks_write",
      {
        description: "Update .specify/extensions.yml hook configuration.",
        inputSchema: { projectId: z.string().min(1), content: z.string() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, content }) => runTool(() => client.writeHooks(projectId, content)),
    );

    server.registerTool(
      "speckit_extension_config_write",
      {
        description: "Update an installed extension's YAML configuration.",
        inputSchema: { projectId: z.string().min(1), extensionId: z.string().min(1), content: z.string() },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, extensionId, content }) =>
        runTool(() => client.writeExtensionConfig(projectId, extensionId, content)),
    );
  }

  // ======================================================================================
  // Project Verification
  // ======================================================================================
  server.registerTool(
    "speckit_verify_targets",
    {
      description: "List auto-detected safe verification targets (test, build, lint, typecheck, pytest, go-test, cargo-test).",
      inputSchema: { projectId: z.string().min(1) },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) => runTool(() => client.verifyTargets(projectId)),
  );

  if (!readonly) {
    server.registerTool(
      "speckit_verify_run",
      {
        description: "Run an auto-detected project verification target (test, build, lint, typecheck, etc.).",
        inputSchema: {
          projectId: z.string().min(1),
          target: z.string().min(1),
          wait: z.boolean().optional().describe("Wait for verification job to complete (default true)."),
        },
        annotations: WRITE_ANNOTATIONS,
      },
      ({ projectId, target, wait = true }) =>
        runTool(async () => {
          const res = await client.verifyRun(projectId, target, false);
          if (wait && "job" in res) return client.waitForJob(res.job.id);
          return res;
        }),
    );
  }

  // ======================================================================================
  // Generic access to all 94 wrapped `specify` CLI routes
  // ======================================================================================
  server.registerTool(
    "speckit_cli_list_commands",
    {
      description: "List all 94 wrapped `specify` CLI commands with their HTTP methods, paths, and risk levels.",
      annotations: READ_ANNOTATIONS,
    },
    () => runTool(() => client.listCommands()),
  );

  server.registerTool(
    "speckit_cli_call",
    {
      description:
        "Invoke any `speckit-rest` `/v1/*` endpoint directly (e.g. extensions, presets, bundles, integrations, workflows, artifacts). Honors readonly mode.",
      inputSchema: {
        method: z.enum(readonly ? ["GET"] : ["GET", "POST", "PUT", "DELETE"]),
        path: z.string().startsWith("/v1/").describe("API path starting with /v1/, e.g. /v1/projects/demo/extensions"),
        query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
        body: z.record(z.string(), z.unknown()).optional(),
        wait: z.boolean().optional().describe("If the route returns 202 with a job, poll until completion."),
      },
      annotations: readonly ? READ_ANNOTATIONS : DANGER_ANNOTATIONS,
    },
    ({ method, path: routePath, query, body, wait }) =>
      runTool(async () => {
        if (readonly && method !== "GET") {
          throw new SpecKitRestError(403, "read_only_mode", "speckit-mcp is running in read-only mode");
        }
        const res = await client.request<Record<string, unknown>>(method, routePath, { query, body });
        if (wait && res && typeof res === "object" && "job" in res) {
          const jobObj = res["job"] as { id?: string } | undefined;
          if (jobObj?.id) return client.waitForJob(jobObj.id);
        }
        return res;
      }),
  );

  registerErdTools(server, erdClient ?? client, readonly);

  let resolvedSystemDesignClient: BrowserSystemDesignClient;
  if (systemDesignClient) {
    resolvedSystemDesignClient = systemDesignClient;
  } else {
    try {
      resolvedSystemDesignClient = new SpecKitSystemDesignClient();
    } catch {
      resolvedSystemDesignClient = new BrowserSystemDesignClient({
        baseUrl: (process.env.SPECKIT_SYSTEM_DESIGN_URL || "http://127.0.0.1:8769").replace(/\/+$/, ""),
        apiKey: process.env.SPECKIT_SYSTEM_DESIGN_API_KEY || process.env.SPECKIT_REST_API_KEY || "",
      });
    }
  }
  registerSystemDesignTools(server, resolvedSystemDesignClient, readonly);

  if (opts.acpClient) {
    registerDelegationTools(server, {
      acpClient: opts.acpClient,
      ...(opts.parentSessionId ? { parentSessionId: opts.parentSessionId } : {}),
      readonly,
    });
  }

  return server;
}
