import type { CanonicalSystemDesignDocument } from "@speckit-studio/client/browser";
import mermaid from "mermaid";
import { describe, expect, it } from "vitest";
import {
  buildSdMermaid,
  resolveElementIdFromMermaidTarget,
  sanitizeSdMermaidId,
} from "../sd-mermaid";

const now = "2026-12-11T00:00:00.000Z";

function makeSampleModel(): CanonicalSystemDesignDocument {
  return {
    projectId: "connect-platform",
    name: "Connect Platform",
    description: "Merchant & Agency platform",
    revision: 4,
    boundedContexts: [
      {
        id: "bc_core",
        key: "core",
        name: "Core Platform",
        description: "",
        owner: "Platform Team",
        colorToken: "blue",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "bc_ext",
        key: "partners",
        name: "External Partners",
        description: "",
        owner: "Partner Team",
        colorToken: "slate",
        createdAt: now,
        updatedAt: now,
      },
    ],
    trustBoundaries: [
      {
        id: "tb_vpc",
        key: "internal_vpc",
        name: "Internal Core VPC",
        securityTier: "internal",
        description: "",
        colorToken: "blue",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "tb_ext",
        key: "external_partners",
        name: "External Partners",
        securityTier: "external",
        description: "",
        colorToken: "amber",
        createdAt: now,
        updatedAt: now,
      },
    ],
    elements: [
      {
        id: "el_user",
        key: "merchant_user",
        name: "Merchant User",
        kind: "actor",
        subtype: "default",
        parentElementId: null,
        boundedContextId: "bc_core",
        trustBoundaryId: null,
        technology: "Web Browser",
        responsibility: "Manages products & commissions",
        owner: "Product",
        criticality: "medium",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_gw",
        key: "api_gateway",
        name: "API Gateway",
        kind: "container",
        subtype: "api_gateway",
        parentElementId: null,
        boundedContextId: "bc_core",
        trustBoundaryId: "tb_vpc",
        technology: "Envoy / Kong",
        responsibility: "Auth & routing",
        owner: "Platform",
        criticality: "critical",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_srv",
        key: "platform_server",
        name: 'Platform "Core" Server',
        kind: "container",
        subtype: "service",
        parentElementId: null,
        boundedContextId: "bc_core",
        trustBoundaryId: "tb_vpc",
        technology: "Python / Django",
        responsibility: "Core API & workflows",
        owner: "Core Team",
        criticality: "critical",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_db",
        key: "core_db",
        name: "Platform PostgreSQL",
        kind: "container",
        subtype: "database",
        parentElementId: null,
        boundedContextId: "bc_core",
        trustBoundaryId: "tb_vpc",
        technology: "PostgreSQL 16 HA",
        responsibility: "Primary transactional store",
        owner: "DBA",
        criticality: "critical",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_q",
        key: "job_queue",
        name: "Async Job Queue",
        kind: "container",
        subtype: "queue",
        parentElementId: null,
        boundedContextId: "bc_core",
        trustBoundaryId: "tb_vpc",
        technology: "SQS FIFO",
        responsibility: "Durable outbox jobs",
        owner: "Platform",
        criticality: "high",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_ext",
        key: "kyc_provider",
        name: "KYC Verification Provider",
        kind: "external_system",
        subtype: "default",
        parentElementId: null,
        boundedContextId: "bc_ext",
        trustBoundaryId: "tb_ext",
        technology: "REST API",
        responsibility: "Verifies individual & merchant KYC",
        owner: "Vendor",
        criticality: "high",
        tags: [],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    relationships: [
      {
        id: "rel_1",
        key: "user_to_gw",
        sourceElementId: "el_user",
        targetElementId: "el_gw",
        label: "Submits requests | portal",
        communicationMode: "sync",
        protocol: "HTTPS",
        authMechanism: "OAuth2",
        encryptionNote: "TLS 1.3",
        dataClassification: "internal",
        latencyBudgetMs: 120,
        throughputNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rel_2",
        key: "gw_to_srv",
        sourceElementId: "el_gw",
        targetElementId: "el_srv",
        label: "Routes API calls",
        communicationMode: "sync",
        protocol: "gRPC",
        authMechanism: "mTLS",
        encryptionNote: "",
        dataClassification: "internal",
        latencyBudgetMs: 50,
        throughputNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rel_3",
        key: "srv_to_db",
        sourceElementId: "el_srv",
        targetElementId: "el_db",
        label: "Persists merchant profiles",
        communicationMode: "sync",
        protocol: "PostgreSQL TLS",
        authMechanism: "IAM",
        encryptionNote: "",
        dataClassification: "pii",
        latencyBudgetMs: 20,
        throughputNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rel_4",
        key: "srv_to_q",
        sourceElementId: "el_srv",
        targetElementId: "el_q",
        label: "Enqueues async jobs",
        communicationMode: "async",
        protocol: "AWS SQS TLS",
        authMechanism: "IAM",
        encryptionNote: "",
        dataClassification: "internal",
        latencyBudgetMs: null,
        throughputNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "rel_5",
        key: "srv_to_kyc",
        sourceElementId: "el_srv",
        targetElementId: "el_ext",
        label: "Initiates KYC checks",
        communicationMode: "streaming",
        protocol: "HTTPS/REST",
        authMechanism: "mTLS",
        encryptionNote: "",
        dataClassification: "pii",
        latencyBudgetMs: 500,
        throughputNote: "",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    deploymentNodes: [
      {
        id: "dn_k8s",
        key: "eks_prod",
        parentNodeId: null,
        name: "EKS Production Cluster",
        nodeKind: "cluster",
        environment: "prod",
        technology: "Kubernetes",
        trustBoundaryId: "tb_vpc",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    deploymentPlacements: [
      {
        id: "dp_1",
        deploymentNodeId: "dn_k8s",
        elementId: "el_srv",
        replicas: 3,
        scalingMode: "horizontal_auto",
        redundancyNote: "Multi-AZ",
        createdAt: now,
        updatedAt: now,
      },
    ],
    runtimeFlows: [
      {
        id: "flow_onboard",
        key: "merchant_onboarding",
        name: "Merchant Onboarding",
        description: "End-to-end KYC onboarding flow",
        boundedContextId: "bc_core",
        steps: [
          {
            id: "step_1",
            flowId: "flow_onboard",
            stepOrder: 1,
            stepLabel: "1",
            stepType: "sequential",
            sourceElementId: "el_user",
            targetElementId: "el_gw",
            relationshipId: "rel_1",
            description: "Submit onboarding application",
            conditionLabel: "",
            payloadSummary: "",
            failureModeNote: "",
            createdAt: now,
            updatedAt: now,
          },
          {
            id: "step_2",
            flowId: "flow_onboard",
            stepOrder: 2,
            stepLabel: "2",
            stepType: "async",
            sourceElementId: "el_srv",
            targetElementId: "el_q",
            relationshipId: "rel_4",
            description: "Dispatch KYC verification job",
            conditionLabel: "valid docs",
            payloadSummary: "",
            failureModeNote: "",
            createdAt: now,
            updatedAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
    nfrs: [],
    capacityEstimates: [],
    adrs: [],
    views: [
      {
        id: "v_container",
        key: "container_view",
        name: "Container Architecture",
        viewType: "container",
        scopeElementId: null,
        boundedContextId: null,
        flowId: null,
        density: "auto",
        activePerspective: "none",
        nodeCount: 6,
        isGridVisible: true,
        isSnapToGrid: true,
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [],
        frames: [],
        notes: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "v_flow",
        key: "flow_view",
        name: "Flow: Merchant Onboarding",
        viewType: "flow",
        scopeElementId: null,
        boundedContextId: null,
        flowId: "flow_onboard",
        density: "auto",
        activePerspective: "none",
        nodeCount: 4,
        isGridVisible: true,
        isSnapToGrid: true,
        viewport: { x: 0, y: 0, zoom: 1 },
        nodes: [],
        frames: [],
        notes: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

describe("System Design to Mermaid generator", () => {
  it("should generate valid Mermaid v12 flowchart syntax with shapes, subgraphs, arrow styles, and selection", () => {
    const model = makeSampleModel();

    const res = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      activeView: model.views[0],
      syntax: "flowchart",
      direction: "LR",
      groupBy: "trust_boundary",
      density: "full",
      labelMode: "compact",
      selectedElementId: "el_srv",
    });

    expect(res.syntax).toBe("flowchart");
    expect(res.elementCount).toBe(6);
    expect(res.relationshipCount).toBe(5);
    expect(res.code).toContain("flowchart LR");
    expect(res.code).toContain('subgraph grp_tb_internal_vpc["Internal Core VPC (internal)"]');
    expect(res.code).toContain('merchant_user(["Merchant User');
    expect(res.code).toContain('api_gateway{{"API Gateway');
    expect(res.code).toContain('core_db[("Platform PostgreSQL');
    expect(res.code).toContain('job_queue[["Async Job Queue');
    expect(res.code).toContain('kyc_provider["KYC Verification Provider');
    // Quotes and pipes in names/labels are safely escaped
    expect(res.code).toContain("Platform 'Core' Server");
    expect(res.code).toContain('merchant_user -->|"Submits requests / portal [HTTPS]"| api_gateway');
    // Async uses dotted arrow; streaming uses thick arrow
    expect(res.code).toContain('platform_server -.->|"Enqueues async jobs [AWS SQS TLS]"| job_queue');
    expect(res.code).toContain('platform_server ==>|"Initiates KYC checks [HTTPS/REST]"| kyc_provider');
    expect(res.code).toContain("class kyc_provider sdExternal");
    expect(res.code).toContain("class platform_server sdSelected");
  });

  it("should respect TB direction, label modes (protocol, full, hover), minimal density, and bounded_context/deployment grouping", () => {
    const model = makeSampleModel();

    const protoRes = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      syntax: "flowchart",
      direction: "TB",
      groupBy: "deployment",
      density: "minimal",
      labelMode: "protocol",
    });
    expect(protoRes.code).toContain("flowchart TB");
    expect(protoRes.code).toContain('subgraph grp_dn_eks_prod["EKS Production Cluster (prod)"]');
    expect(protoRes.code).toContain('platform_server("Platform \'Core\' Server")');
    expect(protoRes.code).toContain('platform_server -->|"PostgreSQL TLS"| core_db');
    expect(protoRes.code).toContain('platform_server ==>|"HTTPS/REST [zone]"| kyc_provider');

    const noLabelRes = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      syntax: "flowchart",
      groupBy: "bounded_context",
      labelMode: "none",
    });
    expect(noLabelRes.code).toContain('subgraph grp_bc_core["Core Platform"]');
    expect(noLabelRes.code).toContain("api_gateway --> platform_server");
    expect(noLabelRes.code).not.toContain('|"');
  });

  it("should generate valid Mermaid C4Container diagrams with boundaries", () => {
    const model = makeSampleModel();

    const res = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      activeView: model.views[0],
      syntax: "c4",
      groupBy: "trust_boundary",
    });

    expect(res.syntax).toBe("c4");
    expect(res.code).toContain("C4Container");
    expect(res.code).toContain('Boundary(bnd_tb_internal_vpc, "Internal Core VPC (internal)") {');
    expect(res.code).toContain('Person(merchant_user, "Merchant User"');
    expect(res.code).toContain('ContainerDb(core_db, "Platform PostgreSQL"');
    expect(res.code).toContain('ContainerQueue(job_queue, "Async Job Queue"');
    expect(res.code).toContain('System_Ext(kyc_provider, "KYC Verification Provider"');
    expect(res.code).toContain('Rel(platform_server, core_db, "Persists merchant profiles", "PostgreSQL TLS")');
  });

  it("should generate valid parseable Mermaid sequenceDiagram for runtime flows and highlight active step", async () => {
    mermaid.initialize({ startOnLoad: false, securityLevel: "loose" });
    const model = makeSampleModel();
    const flow = model.runtimeFlows[0]!;

    const res = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      activeView: model.views[1],
      activeFlow: flow,
      activeFlowStepIndex: 1,
      syntax: "sequence",
    });

    expect(res.syntax).toBe("sequence");
    expect(res.code).toContain("sequenceDiagram");
    expect(res.code).toContain("autonumber");
    expect(res.code).toContain("actor merchant_user as Merchant User");
    expect(res.code).toContain("participant job_queue as Async Job Queue");
    expect(res.code).toContain("merchant_user->>api_gateway: Submit onboarding application");
    expect(res.code).toContain("rect rgba(59, 130, 246, 0.14)");
    expect(res.code).toContain("platform_server-->>job_queue: [valid docs] Dispatch KYC verification job");

    expect(Boolean(await mermaid.parse(res.code))).toBe(true);
  });

  it("should fall back from sequence to flowchart when no active flow steps exist and scope by focusedElementIds", () => {
    const model = makeSampleModel();
    const res = buildSdMermaid(model, {
      elements: model.elements,
      relationships: model.relationships,
      syntax: "sequence",
      activeFlow: null,
      focusedElementIds: new Set(["el_gw", "el_srv"]),
    });

    expect(res.syntax).toBe("flowchart");
    expect(res.elementCount).toBe(2);
    expect(res.relationshipCount).toBe(1);
    expect(res.code).toContain("api_gateway");
    expect(res.code).toContain("platform_server");
    expect(res.code).not.toContain("core_db");
  });

  it("should return empty code when no elements are visible", () => {
    const model = makeSampleModel();
    const res = buildSdMermaid(model, { elements: [], relationships: [] });
    expect(res.code).toBe("");
    expect(res.elementCount).toBe(0);
    expect(res.relationshipCount).toBe(0);
  });

  it("should sanitize reserved keywords and leading digits in Mermaid node IDs", () => {
    expect(sanitizeSdMermaidId("end")).toBe("end_el");
    expect(sanitizeSdMermaidId("subgraph")).toBe("subgraph_el");
    expect(sanitizeSdMermaidId("123-service")).toBe("el_123_service");
    expect(sanitizeSdMermaidId("api.gateway/v2")).toBe("api_gateway_v2");
  });

  it("should resolve canonical element IDs from Mermaid SVG DOM targets including prefix collisions", () => {
    const map = {
      api: "el_api",
      api_gateway: "el_gw",
      merchant_user: "el_user",
    };

    const makeEl = (attrs: Record<string, string>, parent: Element | null = null) =>
      ({
        tagName: "g",
        parentElement: parent,
        getAttribute: (k: string) => attrs[k] ?? null,
      }) as unknown as Element;

    const flowchartGroup = makeEl({ id: "flowchart-api_gateway-14" });
    const labelChild = makeEl({}, flowchartGroup);
    expect(resolveElementIdFromMermaidTarget(labelChild, map)).toBe("el_gw");

    const dataIdNode = makeEl({ "data-id": "api" });
    expect(resolveElementIdFromMermaidTarget(dataIdNode, map)).toBe("el_api");

    const seqActor = makeEl({ name: "merchant_user" });
    expect(resolveElementIdFromMermaidTarget(seqActor, map)).toBe("el_user");

    const unrelated = makeEl({ id: "edgePaths" });
    expect(resolveElementIdFromMermaidTarget(unrelated, map)).toBeNull();
  });
});
