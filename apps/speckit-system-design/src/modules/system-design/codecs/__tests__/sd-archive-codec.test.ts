import { describe, expect, it } from "vitest";
import {
  MAX_ARCHIVE_BYTES,
  SD_ARCHIVE_FORMAT,
  SD_ARCHIVE_VERSION,
  type CanonicalSystemDesignDocument,
} from "../../sd.types.js";
import {
  buildArchiveFilename,
  buildProjectArchive,
  mergeArchiveIntoDocument,
  parseAndValidateArchive,
  remapArchiveForProject,
} from "../sd-archive-codec.js";

function makeRichDocument(): CanonicalSystemDesignDocument {
  const now = "2026-12-14T02:00:00.000Z";
  return {
    projectId: "orig-payments",
    name: "Global Payments",
    description: "Multi-region clearing platform",
    profiles: ["web_saas", "enterprise_on_prem"],
    revision: 4,
    boundedContexts: [
      { id: "bc_1", key: "payments", name: "Payments", description: "Core ledger", owner: "Core Team", colorToken: "blue", createdAt: now, updatedAt: now },
    ],
    trustBoundaries: [
      { id: "tb_1", key: "pci_zone", name: "PCI Zone", securityTier: "restricted", description: "Cardholder zone", colorToken: "amber", createdAt: now, updatedAt: now },
    ],
    elements: [
      {
        id: "el_sys",
        key: "payments_sys",
        name: "Payments Platform",
        kind: "system",
        subtype: "saas_platform",
        customStereotype: "Clearing Core",
        parentElementId: null,
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "Go",
        responsibility: "Coordinates settlements",
        owner: "Platform",
        criticality: "critical",
        tags: ["pci", "tier-1"],
        notes: "# Platform Notes",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_api",
        key: "checkout_api",
        name: "Checkout API",
        kind: "container",
        subtype: "service",
        customStereotype: "SWIFT Gateway",
        parentElementId: "el_sys",
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "NestJS",
        responsibility: "Accepts checkout calls",
        owner: "Payments",
        criticality: "high",
        tags: ["public-edge"],
        notes: "Handles idempotency",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "el_db",
        key: "ledger_db",
        name: "Ledger DB",
        kind: "container",
        subtype: "database",
        customStereotype: "",
        parentElementId: "el_sys",
        boundedContextId: "bc_1",
        trustBoundaryId: "tb_1",
        technology: "PostgreSQL",
        responsibility: "Stores double-entry ledger",
        owner: "Data",
        criticality: "critical",
        tags: ["acid"],
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    relationships: [
      {
        id: "rel_1",
        key: "api_to_db",
        sourceElementId: "el_api",
        targetElementId: "el_db",
        label: "Writes ledger entries",
        communicationMode: "sync",
        protocol: "TLS/SQL",
        authMechanism: "mTLS",
        encryptionNote: "TLS 1.3",
        dataClassification: "pci",
        latencyBudgetMs: 15,
        throughputNote: "5k TPS",
        notes: "Prepared statements only",
        createdAt: now,
        updatedAt: now,
      },
    ],
    deploymentNodes: [
      {
        id: "dn_root",
        key: "prod_dc",
        parentNodeId: null,
        name: "Primary DC",
        nodeKind: "on_prem_datacenter",
        environment: "production",
        technology: "Bare Metal",
        trustBoundaryId: "tb_1",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "dn_cluster",
        key: "k8s_prod",
        parentNodeId: "dn_root",
        name: "K8s Prod",
        nodeKind: "cluster",
        environment: "production",
        technology: "Kubernetes",
        trustBoundaryId: "tb_1",
        notes: "",
        createdAt: now,
        updatedAt: now,
      },
    ],
    deploymentPlacements: [
      { id: "dp_1", deploymentNodeId: "dn_cluster", elementId: "el_api", replicas: 4, scalingMode: "horizontal_auto", redundancyNote: "Multi-AZ", createdAt: now, updatedAt: now },
    ],
    runtimeFlows: [
      {
        id: "flow_1",
        key: "capture_payment",
        name: "Capture Payment",
        description: "End-to-end payment capture",
        boundedContextId: "bc_1",
        steps: [
          {
            id: "fstep_1",
            flowId: "flow_1",
            stepOrder: 1,
            stepLabel: "1",
            stepType: "sequential",
            sourceElementId: "el_api",
            targetElementId: "el_db",
            relationshipId: "rel_1",
            description: "Persist capture transaction",
            conditionLabel: "",
            payloadSummary: "{ amount, currency }",
            failureModeNote: "Retry with idempotency key",
            createdAt: now,
            updatedAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
    nfrs: [
      {
        id: "nfr_1",
        key: "p99_latency",
        category: "latency",
        title: "Checkout P99 Latency",
        targetMetric: "< 200ms",
        priority: "must",
        rationale: "Conversion impact",
        verificationApproach: "Load test",
        linkedElementIds: ["el_api"],
        createdAt: now,
        updatedAt: now,
      },
    ],
    capacityEstimates: [
      {
        id: "cap_1",
        key: "checkout_load",
        name: "Checkout Traffic",
        workloadModel: "user_traffic",
        inputs: { dau: 1_000_000, requestsPerUserPerDay: 5 },
        computedMetrics: { peakRps: 250 },
        dau: 1_000_000,
        requestsPerUserPerDay: 5,
        readWriteRatio: "5:1",
        peakMultiplier: 4,
        avgRequestKb: 2,
        avgResponseKb: 8,
        avgRecordKb: 4,
        retentionYears: 7,
        cacheHotRatio: 0.2,
        computedAvgRps: 58,
        computedPeakRps: 232,
        computedIngressMbps: 1,
        computedEgressMbps: 4,
        computedDailyStorageGb: 20,
        computedTotalStorageGb: 51100,
        computedCacheGb: 4,
        notes: "7-year financial retention",
        createdAt: now,
        updatedAt: now,
      },
    ],
    adrs: [
      {
        id: "adr_1",
        adrNumber: 1,
        title: "Initial Single-Region Ledger",
        status: "superseded",
        context: "Early MVP",
        decision: "Single DB",
        consequences: "Simple ops",
        supersededByAdrId: "adr_2",
        linkedElementIds: ["el_db"],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "adr_2",
        adrNumber: 2,
        title: "Active-Active Ledger Replication",
        status: "accepted",
        context: "Global expansion",
        decision: "Synchronous quorum",
        consequences: "Higher write latency",
        supersededByAdrId: null,
        linkedElementIds: ["el_db", "el_api"],
        createdAt: now,
        updatedAt: now,
      },
    ],
    diagnosticWaivers: [
      {
        id: "waiv_1",
        code: "CRITICAL_SPOF",
        entityType: "element",
        entityId: "el_db",
        rationale: "Managed standby cluster handles failover",
        adrId: "adr_2",
        createdAt: now,
        updatedAt: now,
      },
    ],
    views: [
      {
        id: "view_1",
        key: "containers",
        name: "Container View",
        viewType: "container",
        scopeElementId: "el_sys",
        boundedContextId: "bc_1",
        flowId: null,
        density: "compact",
        activePerspective: "security",
        nodeCount: 2,
        isGridVisible: false,
        isSnapToGrid: false,
        viewport: { x: 145.5, y: -88.25, zoom: 1.15 },
        nodes: [
          { id: "vn_1", targetKind: "element", elementId: "el_api", deploymentNodeId: null, x: 120, y: 240, width: 260, height: 110, isCollapsed: false },
          { id: "vn_2", targetKind: "element", elementId: "el_db", deploymentNodeId: null, x: 520, y: 240, width: 240, height: 100, isCollapsed: true },
        ],
        frames: [
          { id: "vf_1", frameKind: "trust_boundary", boundedContextId: null, trustBoundaryId: "tb_1", label: "PCI Perimeter", colorToken: "amber", x: 80, y: 180, width: 760, height: 240, isCollapsed: false },
        ],
        notes: [
          { id: "vnt_1", text: "Audit quarterly", colorToken: "amber", x: 880, y: 200, width: 200, height: 90 },
        ],
        createdAt: now,
        updatedAt: now,
      },
    ],
  };
}

describe("sd-archive-codec", () => {
  it("should build a portable archive with complete inventory and zero local paths or session handles", () => {
    const doc = makeRichDocument();
    const archive = buildProjectArchive({
      doc,
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-14T02:00:00.000Z",
      snapshots: [
        {
          label: "v1-baseline",
          revision: 2,
          author: "user",
          createdAt: "2026-12-12T00:00:00.000Z",
          updatedAt: "2026-12-12T00:00:00.000Z",
          document: doc,
        },
      ],
      proposals: [
        {
          title: "Add Redis cache",
          rationale: "Reduce DB read load",
          source: "mcp_agent",
          baseRevision: 4,
          status: "pending",
          operations: [{ op: "create_element", key: "redis", name: "Redis", kind: "container", subtype: "cache" }],
          validation: {
            valid: true,
            errors: [],
            warnings: [],
            postApplyDiagnosticsSummary: { errors: 0, warnings: 0, waived: 1 },
            diagnosticsDelta: { errorsDelta: 0, warningsDelta: 0 },
          },
          blastRadius: {
            isDestructive: false,
            affectedElementKeys: ["redis"],
            affectedRelationshipKeys: [],
            affectedViewKeys: [],
            affectedFlowKeys: [],
            affectedDeploymentNodeKeys: [],
            affectedNfrKeys: [],
            affectedAdrNumbers: [],
            summary: "Adds 1 element",
          },
          appliedRevision: null,
          createdAt: "2026-12-14T01:00:00.000Z",
          updatedAt: "2026-12-14T01:00:00.000Z",
        },
      ],
      excludedConversationCount: 3,
      studioServiceVersion: "0.1.0",
      nowIso: "2026-12-14T02:30:00.000Z",
    });

    expect(archive.format).toBe(SD_ARCHIVE_FORMAT);
    expect(archive.archiveVersion).toBe(SD_ARCHIVE_VERSION);
    expect(archive.inventory).toMatchObject({
      boundedContexts: 1,
      trustBoundaries: 1,
      elements: 3,
      relationships: 1,
      deploymentNodes: 2,
      deploymentPlacements: 1,
      runtimeFlows: 1,
      runtimeFlowSteps: 1,
      views: 1,
      viewNodes: 2,
      viewFrames: 1,
      viewNotes: 1,
      nfrs: 1,
      capacityEstimates: 1,
      adrs: 2,
      diagnosticWaivers: 1,
      snapshots: 1,
      proposals: 1,
    });
    expect(archive.exclusions.aiConversationsExcluded).toBe(true);
    expect(archive.exclusions.excludedConversationCount).toBe(3);

    const raw = JSON.stringify(archive);
    expect(raw).not.toContain("workspacePath");
    expect(raw).not.toContain("gatewaySessionId");
    expect(raw).not.toContain("harnessSessionId");
    expect(raw).not.toContain("conversationId");
    expect((archive.snapshots[0]!.document as Record<string, unknown>).projectId).toBeUndefined();
    expect(buildArchiveFilename("Global Payments Platform!", "gp", "2026-12-14T02:30:00.000Z")).toBe(
      "global-payments-platform-20261214.sdproj.json",
    );
  });

  it("should remap all IDs including ADR superseding chains, views/layouts, and historical snapshots with deleted entities", () => {
    const doc = makeRichDocument();
    const olderSnapDoc = structuredClone(doc);
    olderSnapDoc.elements.push({
      id: "el_removed_later",
      key: "legacy_proxy",
      name: "Legacy Proxy",
      kind: "container",
      subtype: "api_gateway",
      customStereotype: "",
      parentElementId: "el_sys",
      boundedContextId: "bc_1",
      trustBoundaryId: null,
      technology: "NGINX",
      responsibility: "Deprecated",
      owner: "Ops",
      criticality: "low",
      tags: [],
      notes: "",
      createdAt: doc.elements[0]!.createdAt,
      updatedAt: doc.elements[0]!.updatedAt,
    });

    const archive = buildProjectArchive({
      doc,
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-14T02:00:00.000Z",
      snapshots: [
        {
          label: "older-with-deleted-node",
          revision: 1,
          author: "user",
          createdAt: "2026-12-11T00:00:00.000Z",
          updatedAt: "2026-12-11T00:00:00.000Z",
          document: olderSnapDoc,
        },
      ],
      proposals: [],
      excludedConversationCount: 0,
      studioServiceVersion: "0.1.0",
    });

    const parsed = parseAndValidateArchive(JSON.stringify(archive), {
      existingProjectNames: new Set(["global payments"]),
    });
    expect(parsed.preview.valid).toBe(true);
    expect(parsed.preview.project.hasNameCollision).toBe(true);
    expect(parsed.preview.project.suggestedName).toBe("Global Payments (Imported)");

    const remapped = remapArchiveForProject(parsed.archive!, "global-payments-imported", "Global Payments (Imported)", 1);
    expect(remapped.document.projectId).toBe("global-payments-imported");

    // Verify all IDs are fresh and cross-references stay aligned
    const newSys = remapped.document.elements.find((e) => e.key === "payments_sys")!;
    const newApi = remapped.document.elements.find((e) => e.key === "checkout_api")!;
    const newDb = remapped.document.elements.find((e) => e.key === "ledger_db")!;
    expect(newSys.id).not.toBe("el_sys");
    expect(newApi.parentElementId).toBe(newSys.id);

    const adr1 = remapped.document.adrs.find((a) => a.adrNumber === 1)!;
    const adr2 = remapped.document.adrs.find((a) => a.adrNumber === 2)!;
    expect(adr1.supersededByAdrId).toBe(adr2.id);

    const waiver = remapped.document.diagnosticWaivers?.[0]!;
    expect(waiver.entityId).toBe(newDb.id);
    expect(waiver.adrId).toBe(adr2.id);

    const view = remapped.document.views[0]!;
    expect(view.viewport).toEqual({ x: 145.5, y: -88.25, zoom: 1.15 });
    expect(view.scopeElementId).toBe(newSys.id);
    expect(view.nodes.find((n) => n.elementId === newApi.id)).toMatchObject({ x: 120, y: 240, width: 260, height: 110 });
    expect(view.frames[0]!.trustBoundaryId).toBe(remapped.document.trustBoundaries[0]!.id);
    expect(view.notes[0]!.text).toBe("Audit quarterly");

    // Historical snapshot retains deleted entity with fresh ID and target projectId
    const snapDoc = remapped.snapshots[0]!.document;
    expect(snapDoc.projectId).toBe("global-payments-imported");
    const removedEl = snapDoc.elements.find((e) => e.key === "legacy_proxy")!;
    expect(removedEl.id).not.toBe("el_removed_later");
    expect(removedEl.parentElementId).toBe(newSys.id);
  });

  it("should losslessly merge incoming updates without stripping metadata or clobbering existing views", () => {
    const existing = makeRichDocument();
    const incomingDoc = makeRichDocument();
    incomingDoc.elements[1]!.customStereotype = "ISO-20022 Gateway";
    incomingDoc.elements[1]!.tags = ["iso-20022", "tier-1"];
    incomingDoc.elements[1]!.notes = "Updated compliance note";
    incomingDoc.views.push({
      id: "view_2",
      key: "deployment_prod",
      name: "Prod Deployment",
      viewType: "deployment",
      scopeElementId: null,
      boundedContextId: null,
      flowId: null,
      density: "full",
      activePerspective: "none",
      nodeCount: 1,
      isGridVisible: true,
      isSnapToGrid: true,
      viewport: { x: 10, y: 20, zoom: 1 },
      nodes: [{ id: "vn_d", targetKind: "deployment_node", elementId: null, deploymentNodeId: "dn_cluster", x: 50, y: 60, width: 300, height: 180, isCollapsed: false }],
      frames: [],
      notes: [],
      createdAt: existing.views[0]!.createdAt,
      updatedAt: existing.views[0]!.updatedAt,
    });

    const incomingArchive = buildProjectArchive({
      doc: incomingDoc,
      createdAt: existing.elements[0]!.createdAt,
      updatedAt: existing.elements[0]!.updatedAt,
      snapshots: [],
      proposals: [],
      excludedConversationCount: 0,
      studioServiceVersion: "0.1.0",
    });

    const { mergedDocument, addedViewsCount } = mergeArchiveIntoDocument(existing, incomingArchive);
    const mergedApi = mergedDocument.elements.find((e) => e.key === "checkout_api")!;
    expect(mergedApi.customStereotype).toBe("ISO-20022 Gateway");
    expect(mergedApi.tags).toEqual(["iso-20022", "tier-1"]);
    expect(mergedApi.notes).toBe("Updated compliance note");
    expect(addedViewsCount).toBe(1);
    expect(mergedDocument.views).toHaveLength(2);
    expect(mergedDocument.views[0]!.viewport).toEqual(existing.views[0]!.viewport);
    expect(mergedDocument.views[1]!.key).toBe("deployment_prod");
    expect(mergedDocument.views[1]!.nodes[0]!.deploymentNodeId).toBe(existing.deploymentNodes[1]!.id);
  });

  it("should normalize legacy schemaVersion 2 JSON exports with a compatibility notice", () => {
    const legacyDoc = { schemaVersion: 2, ...makeRichDocument() };
    const parsed = parseAndValidateArchive(JSON.stringify(legacyDoc));
    expect(parsed.preview.valid).toBe(true);
    expect(parsed.preview.detectedFormat).toBe("legacy_json_v2");
    expect(parsed.preview.compatibilityNotices.length).toBeGreaterThan(0);
    expect(parsed.archive?.views).toHaveLength(1);
    expect(parsed.archive?.model.elements).toHaveLength(3);
  });

  it("should reject unsupported future versions, corrupted JSON, oversized payloads, cycles, duplicates, and dangling endpoints", () => {
    // 1. Corrupted JSON
    const badJson = parseAndValidateArchive("{ not valid json");
    expect(badJson.preview.valid).toBe(false);
    expect(badJson.fatalErrorCode).toBe("invalid_json");

    // 2. Unsupported future version
    const future = parseAndValidateArchive(
      JSON.stringify({ format: SD_ARCHIVE_FORMAT, archiveVersion: 99, project: { name: "Future" }, model: {} }),
    );
    expect(future.preview.valid).toBe(false);
    expect(future.fatalErrorCode).toBe("unsupported_archive_version");
    expect(future.preview.errors[0]!.message).toContain("99");

    // 3. Oversized payload
    const huge = " ".repeat(MAX_ARCHIVE_BYTES + 16);
    const oversized = parseAndValidateArchive(huge);
    expect(oversized.preview.valid).toBe(false);
    expect(oversized.fatalErrorCode).toBe("archive_too_large");

    // 4. Circular element hierarchy + duplicate key + dangling relationship endpoint
    const brokenDoc = makeRichDocument();
    brokenDoc.elements[0]!.parentElementId = "el_sys"; // self-cycle!
    brokenDoc.elements.push({ ...brokenDoc.elements[2]!, id: "el_dup_key" }); // duplicate key ledger_db
    brokenDoc.relationships.push({
      ...brokenDoc.relationships[0]!,
      id: "rel_broken",
      key: "broken_rel",
      targetElementId: "el_missing_999",
    });
    // Missing optional reference on view frame -> should warn and null, not crash
    brokenDoc.views[0]!.frames[0]!.boundedContextId = "bc_nonexistent";

    const brokenArchive = buildProjectArchive({
      doc: brokenDoc,
      createdAt: "2026-12-10T00:00:00.000Z",
      updatedAt: "2026-12-14T00:00:00.000Z",
      snapshots: [],
      proposals: [],
      excludedConversationCount: 0,
      studioServiceVersion: "0.1.0",
    });

    const brokenRes = parseAndValidateArchive(JSON.stringify(brokenArchive));
    expect(brokenRes.preview.valid).toBe(false);
    const errorCodes = new Set(brokenRes.preview.errors.map((e) => e.code));
    expect(errorCodes.has("circular_element_hierarchy")).toBe(true);
    expect(errorCodes.has("duplicate_key")).toBe(true);
    expect(errorCodes.has("dangling_relationship_endpoint")).toBe(true);
    expect(brokenRes.preview.warnings.some((w) => w.code === "missing_optional_reference")).toBe(true);
  });
});
