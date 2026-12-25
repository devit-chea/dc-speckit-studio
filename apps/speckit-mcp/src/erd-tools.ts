import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrowserErdClient, SpecKitRestClient } from "@speckit-studio/client";
import { SpecKitRestError } from "@speckit-studio/client";
import { ERD_ID_RE, type SchemaMutationOp } from "@speckit-studio/contracts/erd";
import { z } from "zod";

const projectIdSchema = z
  .string()
  .regex(ERD_ID_RE, "Invalid ERD projectId")
  .describe("Isolated ERD Schema Project ID");

export const ERD_SKILL_URI = "skill://erd-schema-designer/SKILL.md";
export const ERD_OPERATIONS_REF_URI = "skill://erd-schema-designer/references/operations-schema.md";

export const SCHEMA_MUTATION_OP_NAMES = [
  "create_namespace",
  "update_namespace",
  "delete_namespace",
  "create_domain",
  "update_domain",
  "delete_domain",
  "create_enum",
  "update_enum",
  "delete_enum",
  "create_table",
  "update_table",
  "delete_table",
  "add_column",
  "update_column",
  "reorder_columns",
  "delete_column",
  "create_index",
  "update_index",
  "delete_index",
  "create_constraint",
  "delete_constraint",
  "create_relationship",
  "update_relationship",
  "delete_relationship",
  "create_sub_diagram",
  "update_sub_diagram",
] as const;

const erdOperationSchema = z
  .looseObject({
    op: z
      .enum(SCHEMA_MUTATION_OP_NAMES)
      .describe(`Schema mutation operation discriminator. Read ${ERD_OPERATIONS_REF_URI} for exact fields per op.`),
  })
  .describe(`Structured SchemaMutationOp object. See ${ERD_OPERATIONS_REF_URI} for full per-operation fields and examples.`);

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const STAGE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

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

export function registerErdTools(
  server: McpServer,
  client: Pick<
    BrowserErdClient | SpecKitRestClient,
    "getErdProject" | "getErdSchema" | "getErdDiagnostics" | "searchErdSchema" | "getErdTableNeighborhood" | "stageErdProposal"
  >,
  readonly: boolean,
): void {
  server.registerTool(
    "erd_get_summary",
    {
      description:
        "Return compact summary of an isolated ERD Schema Project (revision, namespaces, domains, sub-diagrams, table/relationship counts, diagnostic counts) safe for 1,000+ table schemas.",
      inputSchema: { projectId: projectIdSchema },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) =>
      runTool(async () => {
        const [detail, schemaRes, diagRes] = await Promise.all([
          client.getErdProject(projectId),
          client.getErdSchema(projectId),
          client.getErdDiagnostics(projectId),
        ]);
        const s = schemaRes.schema;
        return {
          project: detail.project,
          revision: s.revision,
          namespaces: s.namespaces.map((n) => ({ id: n.id, name: n.name })),
          domains: s.domains.map((d) => ({
            id: d.id,
            name: d.name,
            colorToken: d.colorToken,
            tableCount: s.tables.filter((t) => t.domainId === d.id).length,
          })),
          enums: s.enums.map((e) => ({ id: e.id, name: e.name, values: e.values })),
          diagrams: detail.diagrams,
          diagnosticsSummary: diagRes.summary,
        };
      }),
  );

  server.registerTool(
    "erd_search_schema",
    {
      description:
        "Search tables, columns, relationships, indexes, enums, domains, and notes across an ERD Schema Project (up to 1,000+ tables).",
      inputSchema: {
        projectId: projectIdSchema,
        query: z.string().min(1).max(200).describe("Search term"),
        domainId: z.string().optional(),
        namespaceId: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, query, domainId, namespaceId, limit }) =>
      runTool(() => client.searchErdSchema(projectId, { q: query, domainId, namespaceId, limit: limit ?? 30 })),
  );

  server.registerTool(
    "erd_get_table_neighborhood",
    {
      description:
        "Inspect full table details (columns, keys, indexes, constraints) plus its 1-hop or 2-hop connected neighbor tables and foreign-key relationships.",
      inputSchema: {
        projectId: projectIdSchema,
        tableIdOrName: z.string().min(1).max(128),
        hops: z.union([z.literal(1), z.literal(2)]).optional(),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, tableIdOrName, hops }) =>
      runTool(() => client.getErdTableNeighborhood(projectId, tableIdOrName, hops ?? 1)),
  );

  server.registerTool(
    "erd_list_diagnostics",
    {
      description:
        "List production schema quality diagnostics (missing PKs, unindexed FKs, FK type mismatches, cycles, orphans) for an ERD Schema Project.",
      inputSchema: {
        projectId: projectIdSchema,
        severity: z.enum(["error", "warning"]).optional(),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, severity }) =>
      runTool(async () => {
        const res = await client.getErdDiagnostics(projectId);
        return {
          revision: res.revision,
          summary: res.summary,
          diagnostics: severity ? res.diagnostics.filter((d) => d.severity === severity) : res.diagnostics,
        };
      }),
  );

  if (!readonly) {
    server.registerTool(
      "erd_propose_changes",
      {
        description:
          `Stage a structured, validated ChangeProposal (Schema Diff) for human review and approval in Studio. NEVER mutates canonical schema directly. Read MCP skill resources ${ERD_SKILL_URI} and ${ERD_OPERATIONS_REF_URI} first for the exact SchemaMutationOp format, ID cross-referencing rules, and zero-warning checklist.`,
        inputSchema: {
          projectId: projectIdSchema,
          title: z.string().min(1).max(160).describe("Short human-readable summary of the proposed schema change"),
          rationale: z.string().max(4000).optional().describe("Why this schema change is needed"),
          conversationId: z.string().max(128).optional().describe("Active ERD Studio conversation ID, if provided"),
          sessionId: z.string().max(128).optional(),
          operations: z
            .array(erdOperationSchema)
            .min(1)
            .max(2000)
            .describe(
              `Ordered SchemaMutationOp items (1-2000). Pass explicit IDs (tbl_*, col_*, dom_*) when referencing newly created entities later in the batch. Full spec: ${ERD_OPERATIONS_REF_URI}`,
            ),
        },
        annotations: STAGE_ANNOTATIONS,
      },
      ({ projectId, title, rationale, conversationId, sessionId, operations }) =>
        runTool(() =>
          client.stageErdProposal(projectId, {
            title,
            rationale: rationale ?? "",
            conversationId: conversationId ?? null,
            sessionId: sessionId ?? null,
            source: "mcp_agent",
            operations: operations as unknown as SchemaMutationOp[],
          }),
        ),
    );
  }
}
