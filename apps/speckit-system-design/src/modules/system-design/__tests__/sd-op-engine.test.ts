import { describe, expect, it } from "vitest";
import { computeCapacityMetrics } from "../sd-capacity.service.js";
import { applySystemDesignOperations } from "../sd-op-engine.js";
import { SdValidatorService } from "../sd-validator.service.js";
import type { CanonicalSystemDesignDocument } from "../sd.types.js";

function emptyDoc(): CanonicalSystemDesignDocument {
  return {
    projectId: "demo",
    name: "Demo",
    description: "",
    profiles: [],
    revision: 1,
    boundedContexts: [],
    trustBoundaries: [],
    elements: [],
    relationships: [],
    deploymentNodes: [],
    deploymentPlacements: [],
    runtimeFlows: [],
    nfrs: [],
    capacityEstimates: [],
    adrs: [],
    diagnosticWaivers: [],
    views: [],
  };
}

describe("US2 & US5: SdOpEngine, SdCapacityService & 10-rule SdValidatorService", () => {
  it("should execute C4 hierarchy, relationships, deployment placements, flows, NFRs, capacity, and ADRs with clean Undo inverse ops", () => {
    const base = emptyDoc();
    const res = applySystemDesignOperations(base, [
      { op: "create_bounded_context", key: "payments", name: "Payments", owner: "Core Payments" },
      { op: "create_trust_boundary", key: "public_edge", name: "Public Internet", securityTier: "public" },
      { op: "create_trust_boundary", key: "private_vpc", name: "Private VPC", securityTier: "internal" },
      { op: "create_element", key: "customer", name: "Customer", kind: "actor", trustBoundaryKeyOrId: "public_edge" },
      { op: "create_element", key: "commerce_sys", name: "Commerce System", kind: "system", boundedContextKeyOrId: "payments" },
      { op: "create_element", key: "api_gw", name: "API Gateway", kind: "container", subtype: "api_gateway", parentKeyOrId: "commerce_sys", trustBoundaryKeyOrId: "private_vpc", technology: "Envoy", owner: "Platform", criticality: "critical" },
      { op: "create_element", key: "order_svc", name: "Order Service", kind: "container", subtype: "service", parentKeyOrId: "commerce_sys", boundedContextKeyOrId: "payments", trustBoundaryKeyOrId: "private_vpc", technology: "Go", owner: "Orders", criticality: "high" },
      { op: "create_element", key: "order_ctrl", name: "Order Controller", kind: "component", parentKeyOrId: "order_svc", technology: "Go HTTP" },
      { op: "create_relationship", key: "cust_to_gw", sourceKeyOrId: "customer", targetKeyOrId: "api_gw", label: "Submits order", protocol: "HTTPS/REST", authMechanism: "OAuth2 JWT", encryptionNote: "TLS 1.3" },
      { op: "create_relationship", key: "gw_to_order", sourceKeyOrId: "api_gw", targetKeyOrId: "order_svc", label: "Routes order", protocol: "gRPC", authMechanism: "mTLS", encryptionNote: "TLS 1.3" },
      { op: "create_deployment_node", key: "eks_prod", name: "EKS Production", nodeKind: "cluster", environment: "production" },
      { op: "upsert_deployment_placement", deploymentNodeKeyOrId: "eks_prod", elementKeyOrId: "api_gw", replicas: 3, scalingMode: "horizontal_auto" },
      { op: "create_flow", key: "checkout", name: "Checkout Flow", steps: [{ sourceKeyOrId: "customer", targetKeyOrId: "api_gw", description: "POST /orders" }, { sourceKeyOrId: "api_gw", targetKeyOrId: "order_svc", description: "CreateOrder RPC" }] },
      { op: "create_nfr", key: "nfr_lat", category: "latency", title: "Checkout P99", targetMetric: "< 250ms", linkedElementKeys: ["api_gw", "order_svc"] },
      { op: "upsert_capacity_estimate", key: "cap_orders", name: "Order Traffic", dau: 1_000_000, requestsPerUserPerDay: 10, readWriteRatio: "9:1", peakMultiplier: 3, avgRequestKb: 4, avgResponseKb: 16, avgRecordKb: 8, retentionYears: 5, cacheHotRatio: 0.2 },
      { op: "create_adr", title: "Use gRPC for internal calls", status: "accepted", context: "Low latency", decision: "Use gRPC", consequences: "Schema governance", linkedElementKeys: ["api_gw", "order_svc"] },
    ]);

    expect(res.errors).toEqual([]);
    expect(res.nextDocument.elements).toHaveLength(5);
    expect(res.nextDocument.runtimeFlows[0]?.steps).toHaveLength(2);
    expect(res.nextDocument.capacityEstimates[0]?.computedPeakRps).toBeGreaterThan(300);
    expect(res.nextDocument.adrs[0]?.adrNumber).toBe(1);

    // Applying inverse operations returns cleanly to empty canonical state
    const undone = applySystemDesignOperations(res.nextDocument, res.inverseOperations);
    expect(undone.errors).toEqual([]);
    expect(undone.nextDocument.elements).toHaveLength(0);
    expect(undone.nextDocument.relationships).toHaveLength(0);
    expect(undone.nextDocument.runtimeFlows).toHaveLength(0);
    expect(undone.nextDocument.adrs).toHaveLength(0);
  });

  it("should reject invalid C4 hierarchy and ADR self-superseding cycles", () => {
    const base = emptyDoc();
    const res = applySystemDesignOperations(base, [
      { op: "create_element", key: "svc", name: "Service", kind: "container", subtype: "service" },
      { op: "create_element", key: "comp", name: "Comp", kind: "component", parentKeyOrId: "svc" },
      { op: "create_element", key: "bad_sys", name: "Bad System", kind: "system", parentKeyOrId: "comp" },
      { op: "create_adr", adrNumber: 1, title: "First", status: "accepted" },
      { op: "update_adr", idOrNumber: 1, status: "superseded", supersededByAdrNumber: 1 },
    ]);
    expect(res.errors).toHaveLength(2);
    expect(res.errors[0]?.message).toContain("Invalid C4 hierarchy");
    expect(res.errors[1]?.message).toContain("cannot supersede itself");
  });

  it("should deterministically compute capacity metrics and detect seeded architecture diagnostic rules", () => {
    const cap = computeCapacityMetrics({
      dau: 8_640_000,
      requestsPerUserPerDay: 10,
      readWriteRatio: "9:1",
      peakMultiplier: 5,
      avgRequestKb: 2,
      avgResponseKb: 10,
      avgRecordKb: 4,
      retentionYears: 1,
      cacheHotRatio: 0.2,
    });
    expect(cap.computedAvgRps).toBe(1000);
    expect(cap.computedPeakRps).toBe(5000);
    expect(cap.computedIngressMbps).toBe(80);
    expect(cap.computedEgressMbps).toBe(400);

    const seeded = applySystemDesignOperations(emptyDoc(), [
      { op: "create_trust_boundary", key: "pub", name: "Public", securityTier: "public" },
      { op: "create_trust_boundary", key: "priv", name: "Private", securityTier: "restricted" },
      { op: "create_element", key: "user", name: "User", kind: "actor", trustBoundaryKeyOrId: "pub" },
      { op: "create_element", key: "orders_db", name: "Orders DB", kind: "container", subtype: "database", trustBoundaryKeyOrId: "priv", criticality: "critical" },
      { op: "create_element", key: "svc_a", name: "Service A", kind: "container", subtype: "service", criticality: "high" },
      { op: "create_element", key: "svc_b", name: "Service B", kind: "container", subtype: "service" },
      { op: "create_element", key: "orphan", name: "Orphan Service", kind: "container", subtype: "worker" },
      { op: "create_relationship", key: "bad_pub_db", sourceKeyOrId: "user", targetKeyOrId: "orders_db", label: "Direct SQL", communicationMode: "sync" },
      { op: "create_relationship", key: "a_to_b", sourceKeyOrId: "svc_a", targetKeyOrId: "svc_b", label: "Calls B", communicationMode: "sync", protocol: "gRPC" },
      { op: "create_relationship", key: "b_to_a", sourceKeyOrId: "svc_b", targetKeyOrId: "svc_a", label: "Calls A", communicationMode: "sync", protocol: "gRPC" },
    ]).nextDocument;

    const validator = new SdValidatorService();
    const diags = validator.validate(seeded);
    const codes = new Set(diags.map((d) => d.code));
    expect(codes.has("PUBLIC_TO_DATASTORE")).toBe(true);
    expect(codes.has("TRUST_BOUNDARY_UNSECURED")).toBe(true);
    expect(codes.has("CIRCULAR_SYNC_DEPENDENCY")).toBe(true);
    expect(codes.has("CRITICAL_SPOF")).toBe(true);
    expect(codes.has("ORPHAN_ELEMENT")).toBe(true);
    expect(codes.has("MISSING_PROTOCOL")).toBe(true);
    expect(codes.has("MISSING_OWNER_CRITICAL")).toBe(true);
  });
});
