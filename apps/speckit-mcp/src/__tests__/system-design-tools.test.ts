import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  SpecKitRestClient,
  SpecKitSystemDesignClient,
  type ArchitectureViewSummary,
  type CanonicalSystemDesignDocument,
  type SdDiagnostic,
  type SdElementNeighborhood,
  type SdProjectSummary,
  type SdProposalDocument,
  type SdSearchHit,
} from "@speckit-studio/client";
import { describe, expect, it, vi } from "vitest";
import { loadMcpConfig } from "../config.js";
import { createMcpServer } from "../server.js";
import { SKILL_INDEX_URI } from "../skills.js";
import {
  SD_OPERATIONS_REF_URI,
  SD_SKILL_URI,
  SYSTEM_DESIGN_MUTATION_OP_NAMES,
} from "../system-design-tools.js";

const TOKEN = "d".repeat(48);
const PROJECT_ID = "payments-arch";
const NOW = "2026-04-01T00:00:00.000Z";

function createFixtureState() {
  const project: SdProjectSummary = {
    id: PROJECT_ID,
    name: "Payments Architecture",
    description: "Core checkout and payments platform",
    profiles: ["web_saas"],
    revision: 4,
    workspaceId: `sysdesign:${PROJECT_ID}`,
    workspacePath: `/tmp/sd-state/workspaces/${PROJECT_ID}`,
    counts: {
      elements: 3,
      relationships: 2,
      views: 1,
      flows: 1,
      nfrs: 1,
      capacityEstimates: 1,
      adrs: 1,
      conversations: 1,
    },
    createdAt: NOW,
    updatedAt: NOW,
  };

  const views: ArchitectureViewSummary[] = [
    {
      id: "view_container_1",
      key: "container_main",
      name: "Container Overview",
      viewType: "container",
      scopeElementId: "el_sys",
      boundedContextId: "bc_1",
      flowId: null,
      density: "auto",
      activePerspective: "default",
      nodeCount: 3,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ];

  const model: CanonicalSystemDesignDocument = {
    projectId: PROJECT_ID,
    name: project.name,
    description: project.description,
    profiles: ["web_saas"],
    revision: 4,
    boundedContexts: [
      {
        id: "bc_1",
        key: "bc_orders",
        name: "Orders",
        description: "Checkout and order fulfillment",
        owner: "Checkout Team",
        colorToken: "blue",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    trustBoundaries: [
      {
        id: "tb_1",
        key: "tb_internal",
        name: "Internal VPC",
        securityTier: "internal",
        description: "Private service mesh",
        colorToken: "teal",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    elements: [
      {
        id: "el_actor",
        key: "customer",
        name: "Customer",
        kind: "actor",
        subtype: "default",
        customStereotype: "",
        parentElementId: null,
        boundedContextId: null,
        trustBoundaryId: null,
        technology: "",
        responsibility: "Submits checkout orders",
        owner: "",
        criticality: "medium",
        tags: [],
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "el_gw",
        key: "api_gateway",
        name: "API Gateway",
        kind: "container",
        subtype: "api_gateway",
        customStereotype: "",
        parentElementId: null,
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "Envoy",
        responsibility: "Edge routing and JWT verification",
        owner: "Edge Team",
        criticality: "critical",
        tags: ["edge"],
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "el_orders",
        key: "order_service",
        name: "Order Service",
        kind: "container",
        subtype: "service",
        customStereotype: "",
        parentElementId: null,
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "TypeScript / Fastify",
        responsibility: "Manages order lifecycle",
        owner: "Checkout Team",
        criticality: "critical",
        tags: ["core"],
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    relationships: [
      {
        id: "rel_1",
        key: "rel_customer_gw",
        sourceElementId: "el_actor",
        targetElementId: "el_gw",
        label: "Submits checkout request",
        communicationMode: "sync",
        protocol: "HTTPS/REST",
        authMechanism: "OAuth2 JWT",
        encryptionNote: "TLS 1.3",
        dataClassification: "pii",
        latencyBudgetMs: 200,
        throughputNote: "2,000 RPS",
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "rel_2",
        key: "rel_gw_orders",
        sourceElementId: "el_gw",
        targetElementId: "el_orders",
        label: "Forwards order RPC",
        communicationMode: "sync",
        protocol: "gRPC",
        authMechanism: "mTLS",
        encryptionNote: "TLS 1.3",
        dataClassification: "pii",
        latencyBudgetMs: 100,
        throughputNote: "2,000 RPS",
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    deploymentNodes: [],
    deploymentPlacements: [],
    runtimeFlows: [
      {
        id: "flow_1",
        key: "flow_checkout",
        name: "Checkout Flow",
        description: "End-to-end order submission",
        boundedContextId: "bc_1",
        steps: [
          {
            id: "step_2",
            flowId: "flow_1",
            stepOrder: 2,
            stepLabel: "2",
            stepType: "sequential",
            sourceElementId: "el_gw",
            targetElementId: "el_orders",
            relationshipId: "rel_2",
            description: "Call Order Service",
            conditionLabel: "",
            payloadSummary: "CreateOrderRequest",
            failureModeNote: "Retry once on 503",
            createdAt: NOW,
            updatedAt: NOW,
          },
          {
            id: "step_1",
            flowId: "flow_1",
            stepOrder: 1,
            stepLabel: "1",
            stepType: "sequential",
            sourceElementId: "el_actor",
            targetElementId: "el_gw",
            relationshipId: "rel_1",
            description: "POST /v1/orders",
            conditionLabel: "",
            payloadSummary: "CheckoutPayload",
            failureModeNote: "Return 429 on rate limit",
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    nfrs: [
      {
        id: "nfr_1",
        key: "nfr_p99",
        category: "latency",
        title: "Checkout p99",
        targetMetric: "<= 250ms",
        priority: "must",
        rationale: "Keep conversion high",
        verificationApproach: "k6 load test",
        linkedElementIds: ["el_gw", "el_orders"],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    capacityEstimates: [
      {
        id: "cap_1",
        key: "cap_checkout",
        name: "Checkout Workload",
        workloadModel: "user_traffic",
        inputs: { dau: 100_000, requestsPerUserPerDay: 5 },
        computedMetrics: { avgRps: 5.79, peakRps: 23.15 },
        dau: 100_000,
        requestsPerUserPerDay: 5,
        readWriteRatio: "4:1",
        peakMultiplier: 4,
        avgRequestKb: 2,
        avgResponseKb: 8,
        avgRecordKb: 1,
        retentionYears: 5,
        cacheHotRatio: 0.2,
        computedAvgRps: 5.79,
        computedPeakRps: 23.15,
        computedIngressMbps: 0.37,
        computedEgressMbps: 1.48,
        computedDailyStorageGb: 0.1,
        computedTotalStorageGb: 182.5,
        computedCacheGb: 0.02,
        notes: "",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    adrs: [
      {
        id: "adr_1",
        adrNumber: 1,
        title: "Use gRPC for internal checkout RPCs",
        status: "accepted",
        context: "Need typed low-latency contracts.",
        decision: "Adopt gRPC over mTLS.",
        consequences: "Requires protobuf schema governance.",
        supersededByAdrId: null,
        linkedElementIds: ["el_gw", "el_orders"],
        createdAt: NOW,
        updatedAt: NOW,
      },
    ],
    diagnosticWaivers: [],
    views: [],
  };

  const diagnostics: SdDiagnostic[] = [
    {
      id: "diag_err_1",
      code: "PUBLIC_TO_DATASTORE",
      severity: "error",
      message: "Direct public access to datastore",
      entityType: "relationship",
      entityId: "rel_bad",
      entityKey: "rel_bad",
      suggestion: "Route through API Gateway",
    },
    {
      id: "diag_warn_1",
      code: "CRITICAL_SPOF",
      severity: "warning",
      message: "Critical container API Gateway has no redundant deployment placement",
      entityType: "element",
      entityId: "el_gw",
      entityKey: "api_gateway",
      suggestion: "Add >= 2 replicas or horizontal_auto placement",
    },
  ];

  const neighborhood: SdElementNeighborhood = {
    revision: 4,
    centerElement: model.elements[1]!,
    parent: null,
    children: [],
    neighbors: [model.elements[0]!, model.elements[2]!],
    relationships: model.relationships,
    placements: [],
    flows: [{ id: "flow_1", key: "flow_checkout", name: "Checkout Flow", stepNumbers: [1, 2] }],
    nfrs: model.nfrs,
    adrs: model.adrs,
    diagnostics: [diagnostics[1]!],
  };

  const searchHits: SdSearchHit[] = [
    {
      entityType: "element",
      id: "el_orders",
      key: "order_service",
      name: "Order Service",
      kind: "container",
      snippet: "Manages order lifecycle",
    },
  ];

  const stagedPayloads: Array<Record<string, unknown>> = [];
  const calledPaths: string[] = [];

  const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
    const parsed = new URL(String(url));
    const method = (init?.method ?? "GET").toUpperCase();
    calledPaths.push(`${method} ${parsed.pathname}${parsed.search}`);

    if (method === "GET" && parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}`) {
      return new Response(
        JSON.stringify({ ok: true, project, views, diagnosticsSummary: { errors: 1, warnings: 1 } }),
        { status: 200 },
      );
    }
    if (method === "GET" && parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}/model`) {
      return new Response(JSON.stringify({ ok: true, model }), { status: 200 });
    }
    if (method === "GET" && parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}/diagnostics`) {
      return new Response(
        JSON.stringify({ ok: true, revision: 4, summary: { errors: 1, warnings: 1 }, diagnostics }),
        { status: 200 },
      );
    }
    if (method === "GET" && parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}/search`) {
      return new Response(
        JSON.stringify({ ok: true, revision: 4, totalMatches: searchHits.length, matches: searchHits }),
        { status: 200 },
      );
    }
    if (
      method === "GET" &&
      parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}/elements/api_gateway/neighborhood`
    ) {
      return new Response(JSON.stringify({ ok: true, neighborhood }), { status: 200 });
    }
    if (method === "POST" && parsed.pathname === `/v1/system-design/projects/${PROJECT_ID}/proposals`) {
      const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      stagedPayloads.push(body);
      const proposal: SdProposalDocument = {
        id: "prop_sd_001",
        projectId: PROJECT_ID,
        conversationId: (body["conversationId"] as string | null) ?? null,
        sessionId: (body["sessionId"] as string | null) ?? null,
        title: String(body["title"] ?? ""),
        rationale: String(body["rationale"] ?? ""),
        source: (body["source"] as "mcp_agent") ?? "mcp_agent",
        baseRevision: 4,
        status: "pending",
        operations: (body["operations"] as SdProposalDocument["operations"]) ?? [],
        validation: {
          valid: true,
          errors: [],
          warnings: [],
          postApplyDiagnosticsSummary: { errors: 0, warnings: 0 },
          diagnosticsDelta: { errorsDelta: -1, warningsDelta: -1 },
        },
        blastRadius: {
          isDestructive: false,
          affectedElementKeys: ["order_db"],
          affectedRelationshipKeys: [],
          affectedViewKeys: [],
          affectedFlowKeys: [],
          affectedDeploymentNodeKeys: [],
          affectedNfrKeys: [],
          affectedAdrNumbers: [],
          summary: "Adds 1 element (non-destructive).",
        },
        appliedRevision: null,
        createdAt: NOW,
        updatedAt: NOW,
      };
      return new Response(JSON.stringify({ ok: true, proposal }), { status: 201 });
    }

    return new Response(JSON.stringify({ error: { code: "not_found", message: `Unhandled ${method} ${parsed.pathname}` } }), {
      status: 404,
    });
  });

  return { mockFetch, stagedPayloads, calledPaths };
}

async function connectMcp(opts: { readonly?: boolean; mockFetch: typeof fetch }) {
  // Intentionally point restClient at an unreachable URL to verify sd_* tools route through systemDesignClient!
  const restClient = new SpecKitRestClient({ baseUrl: "http://127.0.0.1:1", apiKey: TOKEN });
  const systemDesignClient = new SpecKitSystemDesignClient({
    baseUrl: "http://127.0.0.1:8769",
    apiKey: TOKEN,
    fetch: opts.mockFetch,
  });
  const mcpServer = createMcpServer({
    client: restClient,
    systemDesignClient,
    readonly: opts.readonly,
  });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: "sd-test-host", version: "1.0.0" });
  await Promise.all([mcpServer.connect(serverTransport), mcpClient.connect(clientTransport)]);
  return {
    mcpClient,
    close: async () => {
      await mcpClient.close();
      await mcpServer.close();
    },
  };
}

function parseToolJson(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as { type: string; text: string }[];
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

describe("System Design MCP Tools & Bundled Agent Skill — T041", () => {
  it("should default systemDesignUrl to http://127.0.0.1:8769 and honor env overrides & API key fallback", () => {
    const defaults = loadMcpConfig({});
    expect(defaults.systemDesignUrl).toBe("http://127.0.0.1:8769");

    const custom = loadMcpConfig({
      SPECKIT_SYSTEM_DESIGN_URL: "http://127.0.0.1:9769/",
      SPECKIT_SYSTEM_DESIGN_API_KEY: "sd-only-key",
    });
    expect(custom.systemDesignUrl).toBe("http://127.0.0.1:9769");
    expect(custom.apiKey).toBe("sd-only-key");
  });

  it("should execute all 7 sd_* tools and stage proposals without mutating canonical architecture", async () => {
    const { mockFetch, stagedPayloads, calledPaths } = createFixtureState();
    const { mcpClient, close } = await connectMcp({ mockFetch });

    try {
      // 1. sd_get_summary
      const summary = parseToolJson(
        await mcpClient.callTool({ name: "sd_get_summary", arguments: { projectId: PROJECT_ID } }),
      );
      expect((summary["project"] as { id: string }).id).toBe(PROJECT_ID);
      expect(summary["revision"]).toBe(4);
      expect(summary["elementCountsByKind"]).toEqual({
        actor: 1,
        system: 0,
        container: 2,
        component: 0,
        external_system: 0,
      });
      expect(summary["nfrCount"]).toBe(1);
      expect(summary["capacityEstimateCount"]).toBe(1);
      expect((summary["flowSummaries"] as Array<{ key: string; stepCount: number }>)[0]).toMatchObject({
        key: "flow_checkout",
        stepCount: 2,
      });
      expect((summary["adrSummaries"] as Array<{ adrNumber: number }>)[0]?.adrNumber).toBe(1);
      expect(summary["diagnosticsSummary"]).toEqual({ errors: 1, warnings: 1 });

      // 2. sd_search_architecture
      const search = parseToolJson(
        await mcpClient.callTool({
          name: "sd_search_architecture",
          arguments: { projectId: PROJECT_ID, query: "order", kind: "container", limit: 10 },
        }),
      );
      expect(search["totalMatches"]).toBe(1);
      expect((search["matches"] as Array<{ key: string }>)[0]?.key).toBe("order_service");

      // 3. sd_get_element_neighborhood
      const hood = parseToolJson(
        await mcpClient.callTool({
          name: "sd_get_element_neighborhood",
          arguments: { projectId: PROJECT_ID, elementIdOrKey: "api_gateway", hops: 2 },
        }),
      );
      expect((hood["centerElement"] as { key: string }).key).toBe("api_gateway");
      expect((hood["neighbors"] as unknown[]).length).toBe(2);
      expect(calledPaths).toContain(`GET /v1/system-design/projects/${PROJECT_ID}/elements/api_gateway/neighborhood?hops=2`);

      // 4. sd_get_flow (resolves ordered steps with source/target elements & relationships)
      const flowRes = parseToolJson(
        await mcpClient.callTool({
          name: "sd_get_flow",
          arguments: { projectId: PROJECT_ID, flowIdOrKey: "flow_checkout" },
        }),
      );
      expect((flowRes["flow"] as { key: string }).key).toBe("flow_checkout");
      const steps = flowRes["steps"] as Array<{
        stepOrder: number;
        sourceElement: { key: string } | null;
        targetElement: { key: string } | null;
        relationship: { key: string } | null;
      }>;
      expect(steps.map((s) => s.stepOrder)).toEqual([1, 2]);
      expect(steps[0]?.sourceElement?.key).toBe("customer");
      expect(steps[0]?.targetElement?.key).toBe("api_gateway");
      expect(steps[0]?.relationship?.key).toBe("rel_customer_gw");

      const missingFlow = await mcpClient.callTool({
        name: "sd_get_flow",
        arguments: { projectId: PROJECT_ID, flowIdOrKey: "nonexistent_flow" },
      });
      expect(missingFlow.isError).toBe(true);

      // 5. sd_list_governance (all + section filtering)
      const govAll = parseToolJson(
        await mcpClient.callTool({ name: "sd_list_governance", arguments: { projectId: PROJECT_ID } }),
      );
      expect((govAll["nfrs"] as unknown[]).length).toBe(1);
      expect((govAll["capacityEstimates"] as unknown[]).length).toBe(1);
      expect((govAll["adrs"] as unknown[]).length).toBe(1);

      const govAdrs = parseToolJson(
        await mcpClient.callTool({ name: "sd_list_governance", arguments: { projectId: PROJECT_ID, section: "adrs" } }),
      );
      expect((govAdrs["nfrs"] as unknown[]).length).toBe(0);
      expect((govAdrs["capacityEstimates"] as unknown[]).length).toBe(0);
      expect((govAdrs["adrs"] as unknown[]).length).toBe(1);

      // 6. sd_list_diagnostics (all + severity filtering)
      const diagsAll = parseToolJson(
        await mcpClient.callTool({ name: "sd_list_diagnostics", arguments: { projectId: PROJECT_ID } }),
      );
      expect((diagsAll["diagnostics"] as unknown[]).length).toBe(2);

      const diagsErrors = parseToolJson(
        await mcpClient.callTool({
          name: "sd_list_diagnostics",
          arguments: { projectId: PROJECT_ID, severity: "error" },
        }),
      );
      expect((diagsErrors["diagnostics"] as Array<{ code: string }>).map((d) => d.code)).toEqual([
        "PUBLIC_TO_DATASTORE",
      ]);

      // 7. sd_propose_changes (stages pending proposal; NEVER calls /model/batch)
      const staged = parseToolJson(
        await mcpClient.callTool({
          name: "sd_propose_changes",
          arguments: {
            projectId: PROJECT_ID,
            title: "Add Orders PostgreSQL",
            rationale: "Persist checkout orders durably",
            conversationId: "sd_conv_1",
            sessionId: "gw_sd_1",
            operations: [
              {
                op: "create_element",
                key: "order_db",
                name: "Orders PostgreSQL",
                kind: "container",
                subtype: "database",
              },
            ],
          },
        }),
      );
      expect(staged["proposalId"]).toBe("prop_sd_001");
      expect(staged["status"]).toBe("pending");
      expect(staged["baseRevision"]).toBe(4);
      expect((staged["validation"] as { valid: boolean; postApplyDiagnosticsDelta: unknown }).valid).toBe(true);
      expect(
        (staged["validation"] as { postApplyDiagnosticsDelta: { errorsDelta: number; warningsDelta: number } })
          .postApplyDiagnosticsDelta,
      ).toEqual({ errorsDelta: -1, warningsDelta: -1 });
      expect(stagedPayloads).toHaveLength(1);
      expect(stagedPayloads[0]?.["source"]).toBe("mcp_agent");
      expect(stagedPayloads[0]?.["conversationId"]).toBe("sd_conv_1");
      expect(calledPaths.some((p) => p.includes("/model/batch"))).toBe(false);

      // Unknown mutation op fails MCP schema validation cleanly
      const badOp = await mcpClient.callTool({
        name: "sd_propose_changes",
        arguments: {
          projectId: PROJECT_ID,
          title: "Invalid op test",
          operations: [{ op: "add_service", key: "bad" }],
        },
      });
      expect(badOp.isError).toBe(true);
    } finally {
      await close();
    }
  });

  it("should omit sd_propose_changes while keeping all 6 read-only sd_* tools in readonly mode", async () => {
    const { mockFetch } = createFixtureState();
    const { mcpClient, close } = await connectMcp({ readonly: true, mockFetch });
    try {
      const names = (await mcpClient.listTools()).tools.map((t) => t.name);
      expect(names).toContain("sd_get_summary");
      expect(names).toContain("sd_search_architecture");
      expect(names).toContain("sd_get_element_neighborhood");
      expect(names).toContain("sd_get_flow");
      expect(names).toContain("sd_list_governance");
      expect(names).toContain("sd_list_diagnostics");
      expect(names).not.toContain("sd_propose_changes");
    } finally {
      await close();
    }
  });

  it("should expose skill://system-design-studio/SKILL.md and references/operations-schema.md with all 35 ops", async () => {
    const { mockFetch } = createFixtureState();
    const { mcpClient, close } = await connectMcp({ mockFetch });
    try {
      const instructions = mcpClient.getInstructions();
      expect(instructions).toBeDefined();
      expect(instructions).toContain(SD_SKILL_URI);

      const { resources } = await mcpClient.listResources();
      const uris = resources.map((r) => r.uri);
      expect(uris).toContain(SD_SKILL_URI);
      expect(uris).toContain(SD_OPERATIONS_REF_URI);

      const indexRes = await mcpClient.readResource({ uri: SKILL_INDEX_URI });
      const indexDoc = JSON.parse((indexRes.contents[0] as { text: string }).text) as {
        skills: Array<{ name: string; uri: string; allowedTools: string[] }>;
      };
      const sdSkill = indexDoc.skills.find((s) => s.name === "system-design-studio");
      expect(sdSkill).toBeDefined();
      expect(sdSkill?.uri).toBe(SD_SKILL_URI);

      const { tools } = await mcpClient.listTools();
      const toolNames = new Set(tools.map((t) => t.name));
      for (const allowedTool of sdSkill!.allowedTools) {
        expect(toolNames.has(allowedTool)).toBe(true);
      }

      const proposeTool = tools.find((t) => t.name === "sd_propose_changes");
      expect(proposeTool?.description).toContain(SD_SKILL_URI);
      expect(proposeTool?.description).toContain(SD_OPERATIONS_REF_URI);
      const opEnum = (
        proposeTool?.inputSchema as {
          properties?: { operations?: { items?: { properties?: { op?: { enum?: string[] } } } } };
        }
      ).properties?.operations?.items?.properties?.op?.enum;
      expect(opEnum).toEqual([...SYSTEM_DESIGN_MUTATION_OP_NAMES]);
      expect(SYSTEM_DESIGN_MUTATION_OP_NAMES).toHaveLength(35);

      const skillMd = (await mcpClient.readResource({ uri: SD_SKILL_URI })).contents[0] as {
        text: string;
        mimeType?: string;
      };
      expect(skillMd.mimeType).toBe("text/markdown");
      expect(skillMd.text).toContain("name: system-design-studio");
      expect(skillMd.text).toContain("[[element:<key>]]");
      expect(skillMd.text).toContain("[[flow:<key>]]");
      expect(skillMd.text).toContain("[[adr:<number>]]");
      for (const code of [
        "PUBLIC_TO_DATASTORE",
        "TRUST_BOUNDARY_UNSECURED",
        "CIRCULAR_SYNC_DEPENDENCY",
        "CRITICAL_SPOF",
        "ORPHAN_ELEMENT",
        "BROKEN_FLOW_REFERENCE",
        "INVALID_HIERARCHY",
        "MISSING_PROTOCOL",
        "MISSING_OWNER_CRITICAL",
        "DUPLICATE_KEY",
      ]) {
        expect(skillMd.text).toContain(code);
      }

      const opsRef = (await mcpClient.readResource({ uri: SD_OPERATIONS_REF_URI })).contents[0] as { text: string };
      for (const opName of SYSTEM_DESIGN_MUTATION_OP_NAMES) {
        expect(opsRef.text).toContain(`\`${opName}\``);
      }
    } finally {
      await close();
    }
  });
});
