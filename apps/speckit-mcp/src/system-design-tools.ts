import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BrowserSystemDesignClient } from "@speckit-studio/client";
import { SpecKitRestError } from "@speckit-studio/client";
import {
  SD_ID_RE,
  type ElementKind,
  type SystemDesignMutationOp,
} from "@speckit-studio/contracts/system-design";
import { z } from "zod";

const projectIdSchema = z
  .string()
  .regex(SD_ID_RE, "Invalid System Design projectId")
  .describe("Isolated System Design Project ID");

export const SD_SKILL_URI = "skill://system-design-studio/SKILL.md";
export const SD_OPERATIONS_REF_URI = "skill://system-design-studio/references/operations-schema.md";

export const SYSTEM_DESIGN_MUTATION_OP_NAMES = [
  "create_bounded_context",
  "update_bounded_context",
  "delete_bounded_context",
  "create_trust_boundary",
  "update_trust_boundary",
  "delete_trust_boundary",
  "create_element",
  "update_element",
  "delete_element",
  "create_relationship",
  "update_relationship",
  "delete_relationship",
  "create_deployment_node",
  "update_deployment_node",
  "delete_deployment_node",
  "upsert_deployment_placement",
  "delete_deployment_placement",
  "create_flow",
  "update_flow",
  "replace_flow_steps",
  "delete_flow",
  "create_view",
  "update_view",
  "delete_view",
  "create_nfr",
  "update_nfr",
  "delete_nfr",
  "upsert_capacity_estimate",
  "delete_capacity_estimate",
  "create_adr",
  "update_adr",
  "delete_adr",
  "update_project_profiles",
  "upsert_diagnostic_waiver",
  "delete_diagnostic_waiver",
] as const;

const systemDesignOperationSchema = z
  .looseObject({
    op: z
      .enum(SYSTEM_DESIGN_MUTATION_OP_NAMES)
      .describe(
        `System design mutation operation discriminator. Read ${SD_OPERATIONS_REF_URI} for exact fields per op.`,
      ),
  })
  .describe(
    `Structured SystemDesignMutationOp object. See ${SD_OPERATIONS_REF_URI} for full per-operation fields and examples.`,
  );

const READ_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const STAGE_ANNOTATIONS = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

const okJson = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

const errJson = (err: unknown) => {
  const payload =
    err instanceof SpecKitRestError
      ? {
          error: {
            status: err.status,
            code: err.code,
            message: err.message,
            ...(err.body !== undefined ? { details: err.body } : {}),
          },
        }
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

export type SystemDesignToolsClient = Pick<
  BrowserSystemDesignClient,
  | "getSystemDesignProject"
  | "getSystemDesignModel"
  | "getSystemDesignDiagnostics"
  | "searchSystemDesign"
  | "getSystemDesignElementNeighborhood"
  | "stageSystemDesignProposal"
>;

export function registerSystemDesignTools(
  server: McpServer,
  client: SystemDesignToolsClient,
  readonly: boolean,
): void {
  server.registerTool(
    "sd_get_summary",
    {
      description:
        "Return compact summary of an isolated System Design Project (revision, bounded contexts, trust boundaries, element counts by kind, views, runtime flow summaries, NFR/capacity counts, ADR summaries, diagnostics summary) safe for 250+ element landscapes.",
      inputSchema: { projectId: projectIdSchema },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId }) =>
      runTool(async () => {
        const [detail, modelRes, diagRes] = await Promise.all([
          client.getSystemDesignProject(projectId),
          client.getSystemDesignModel(projectId),
          client.getSystemDesignDiagnostics(projectId),
        ]);
        const m = modelRes.model;
        const elementCountsByKind: Record<ElementKind, number> = {
          actor: 0,
          system: 0,
          container: 0,
          component: 0,
          external_system: 0,
        };
        for (const el of m.elements) {
          elementCountsByKind[el.kind] = (elementCountsByKind[el.kind] ?? 0) + 1;
        }
        return {
          project: detail.project,
          profiles: m.profiles ?? [],
          revision: m.revision,
          boundedContexts: m.boundedContexts.map((bc) => ({
            id: bc.id,
            key: bc.key,
            name: bc.name,
            owner: bc.owner,
            colorToken: bc.colorToken,
            elementCount: m.elements.filter((e) => e.boundedContextId === bc.id).length,
          })),
          trustBoundaries: m.trustBoundaries.map((tb) => ({
            id: tb.id,
            key: tb.key,
            name: tb.name,
            securityTier: tb.securityTier,
            colorToken: tb.colorToken,
            elementCount: m.elements.filter((e) => e.trustBoundaryId === tb.id).length,
          })),
          elementCountsByKind,
          views: detail.views,
          flowSummaries: m.runtimeFlows.map((f) => ({
            id: f.id,
            key: f.key,
            name: f.name,
            description: f.description,
            boundedContextId: f.boundedContextId,
            stepCount: f.steps.length,
          })),
          nfrCount: m.nfrs.length,
          capacityEstimateCount: m.capacityEstimates.length,
          adrSummaries: m.adrs.map((a) => ({
            id: a.id,
            adrNumber: a.adrNumber,
            title: a.title,
            status: a.status,
          })),
          diagnosticsSummary: diagRes.summary,
        };
      }),
  );

  server.registerTool(
    "sd_search_architecture",
    {
      description:
        "Search architecture elements, relationships, deployment nodes, runtime flows, NFRs, capacity estimates, and ADRs across a System Design Project.",
      inputSchema: {
        projectId: projectIdSchema,
        query: z.string().min(1).max(200).describe("Search term"),
        kind: z.string().optional().describe("Optional filter by element kind or entity kind"),
        boundedContextId: z.string().optional().describe("Optional filter by bounded context ID"),
        limit: z.number().int().min(1).max(100).optional().describe("Maximum results to return (default 30)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, query, kind, boundedContextId, limit }) =>
      runTool(async () => {
        const res = await client.searchSystemDesign(projectId, {
          q: query,
          kind,
          boundedContextId,
          limit: limit ?? 30,
        });
        return {
          revision: res.revision,
          totalMatches: res.totalMatches,
          matches: res.matches,
        };
      }),
  );

  server.registerTool(
    "sd_get_element_neighborhood",
    {
      description:
        "Inspect full element metadata, parent/children, deployment placements, linked NFRs & ADRs, participating runtime flows, diagnostics, and 1-hop or 2-hop upstream/downstream connected elements & relationships.",
      inputSchema: {
        projectId: projectIdSchema,
        elementIdOrKey: z.string().min(1).max(128).describe("Canonical element key or ID"),
        hops: z.union([z.literal(1), z.literal(2)]).optional().describe("Graph traversal depth (1 or 2, default 1)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, elementIdOrKey, hops }) =>
      runTool(async () => {
        const res = await client.getSystemDesignElementNeighborhood(projectId, elementIdOrKey, hops ?? 1);
        return res.neighborhood;
      }),
  );

  server.registerTool(
    "sd_get_flow",
    {
      description:
        "Inspect a named Runtime Flow and its ordered steps with resolved source/target elements and relationships.",
      inputSchema: {
        projectId: projectIdSchema,
        flowIdOrKey: z.string().min(1).max(128).describe("Runtime flow canonical key or ID"),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, flowIdOrKey }) =>
      runTool(async () => {
        const { model } = await client.getSystemDesignModel(projectId);
        const flow = model.runtimeFlows.find((f) => f.id === flowIdOrKey || f.key === flowIdOrKey);
        if (!flow) {
          throw new SpecKitRestError(404, "flow_not_found", `Runtime flow "${flowIdOrKey}" not found`);
        }
        const elementById = new Map(model.elements.map((e) => [e.id, e]));
        const relById = new Map(model.relationships.map((r) => [r.id, r]));
        const steps = [...flow.steps]
          .sort((a, b) => a.stepOrder - b.stepOrder)
          .map((step) => {
            const src = elementById.get(step.sourceElementId);
            const tgt = elementById.get(step.targetElementId);
            const rel = step.relationshipId ? relById.get(step.relationshipId) : undefined;
            return {
              id: step.id,
              stepOrder: step.stepOrder,
              stepLabel: step.stepLabel,
              stepType: step.stepType,
              sourceElementId: step.sourceElementId,
              targetElementId: step.targetElementId,
              relationshipId: step.relationshipId,
              sourceElement: src
                ? { id: src.id, key: src.key, name: src.name, kind: src.kind, subtype: src.subtype }
                : null,
              targetElement: tgt
                ? { id: tgt.id, key: tgt.key, name: tgt.name, kind: tgt.kind, subtype: tgt.subtype }
                : null,
              relationship: rel
                ? {
                    id: rel.id,
                    key: rel.key,
                    label: rel.label,
                    communicationMode: rel.communicationMode,
                    protocol: rel.protocol,
                    authMechanism: rel.authMechanism,
                  }
                : null,
              description: step.description,
              conditionLabel: step.conditionLabel,
              payloadSummary: step.payloadSummary,
              failureModeNote: step.failureModeNote,
            };
          });
        return {
          revision: model.revision,
          flow: {
            id: flow.id,
            key: flow.key,
            name: flow.name,
            description: flow.description,
            boundedContextId: flow.boundedContextId,
            createdAt: flow.createdAt,
            updatedAt: flow.updatedAt,
          },
          steps,
        };
      }),
  );

  server.registerTool(
    "sd_list_governance",
    {
      description:
        "Retrieve project NFRs, capacity estimates (inputs and derived metrics), and Architecture Decision Records (ADRs).",
      inputSchema: {
        projectId: projectIdSchema,
        section: z
          .enum(["all", "nfrs", "capacity", "adrs"])
          .optional()
          .describe("Governance section filter (default: 'all')"),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, section }) =>
      runTool(async () => {
        const { model } = await client.getSystemDesignModel(projectId);
        const sec = section ?? "all";
        return {
          revision: model.revision,
          nfrs: sec === "all" || sec === "nfrs" ? model.nfrs : [],
          capacityEstimates: sec === "all" || sec === "capacity" ? model.capacityEstimates : [],
          adrs: sec === "all" || sec === "adrs" ? model.adrs : [],
          diagnosticWaivers: sec === "all" ? (model.diagnosticWaivers ?? []) : [],
        };
      }),
  );

  server.registerTool(
    "sd_list_diagnostics",
    {
      description:
        "List automated structural, security, and reliability diagnostics (public-to-datastore, unsecured trust boundaries, sync cycles, critical SPOFs, orphans, broken flow refs, invalid C4 hierarchy, missing protocol/owner, duplicate keys).",
      inputSchema: {
        projectId: projectIdSchema,
        severity: z.enum(["error", "warning"]).optional(),
        includeWaived: z.boolean().optional().describe("Include waived diagnostics (default true)"),
      },
      annotations: READ_ANNOTATIONS,
    },
    ({ projectId, severity, includeWaived }) =>
      runTool(async () => {
        const res = await client.getSystemDesignDiagnostics(projectId);
        return {
          revision: res.revision,
          summary: res.summary,
          diagnostics: severity ? res.diagnostics.filter((d) => d.severity === severity) : res.diagnostics,
          ...(includeWaived === false ? {} : { waivedDiagnostics: res.waivedDiagnostics ?? [] }),
        };
      }),
  );

  if (!readonly) {
    server.registerTool(
      "sd_propose_changes",
      {
        description:
          `Stage a structured, validated SystemDesignChangeProposal for human review and approval in Studio. NEVER mutates canonical architecture directly. Read MCP skill resources ${SD_SKILL_URI} and ${SD_OPERATIONS_REF_URI} first for the 8-stage workflow, exact SystemDesignMutationOp format, canonical key cross-referencing rules, and 10-rule zero-warning checklist.`,
        inputSchema: {
          projectId: projectIdSchema,
          title: z.string().min(1).max(160).describe("Short human-readable summary of the proposed architecture change"),
          rationale: z.string().max(4000).optional().describe("Why this architecture change is needed"),
          conversationId: z
            .string()
            .max(128)
            .optional()
            .describe("Active System Design Studio conversation ID, if provided"),
          sessionId: z.string().max(128).optional(),
          operations: z
            .array(systemDesignOperationSchema)
            .min(1)
            .max(2000)
            .describe(
              `Ordered SystemDesignMutationOp items (1-2000). Use readable lowercase canonical keys (e.g. api_gateway, order_db, flow_checkout) so later operations in the same batch can cross-reference them deterministically. Full spec: ${SD_OPERATIONS_REF_URI}`,
            ),
        },
        annotations: STAGE_ANNOTATIONS,
      },
      ({ projectId, title, rationale, conversationId, sessionId, operations }) =>
        runTool(async () => {
          const res = await client.stageSystemDesignProposal(projectId, {
            title,
            rationale: rationale ?? "",
            conversationId: conversationId ?? null,
            sessionId: sessionId ?? null,
            source: "mcp_agent",
            operations: operations as unknown as SystemDesignMutationOp[],
          });
          const p = res.proposal;
          return {
            proposalId: p.id,
            status: p.status,
            baseRevision: p.baseRevision,
            validation: {
              valid: p.validation.valid,
              errors: p.validation.errors,
              warnings: p.validation.warnings,
              postApplyDiagnosticsSummary: p.validation.postApplyDiagnosticsSummary,
              postApplyDiagnosticsDelta: p.validation.diagnosticsDelta,
            },
            blastRadius: p.blastRadius,
            proposal: p,
          };
        }),
    );
  }
}
