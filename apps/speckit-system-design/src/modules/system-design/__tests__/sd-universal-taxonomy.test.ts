import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { openSdDatabase } from "../../../db/database.js";
import { exportDsl, parseDslImport } from "../codecs/dsl-codec.js";
import { exportJsonDocument, parseJsonImport } from "../codecs/json-codec.js";
import { exportMarkdownRfc } from "../codecs/markdown-rfc-codec.js";
import { computeMultiModelCapacity } from "../sd-capacity.service.js";
import { applySystemDesignOperations } from "../sd-op-engine.js";
import { SdValidatorService } from "../sd-validator.service.js";
import type { CanonicalSystemDesignDocument } from "../sd.types.js";

function emptyDoc(): CanonicalSystemDesignDocument {
  return {
    projectId: "hybrid-demo",
    name: "Hybrid Field Banking & Telemetry",
    description: "Offline-first mobile + on-prem HA banking core + IoT + AI",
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

describe("003-universal-system-design: Taxonomy, Flexible Hierarchy, Diagnostics, Waivers, 5-Model Capacity & Codecs", () => {
  it("allows container->container and component->component nesting while blocking cycles and level inversions", () => {
    const validator = new SdValidatorService();
    const res = applySystemDesignOperations(emptyDoc(), [
      { op: "create_element", key: "mobile_app", name: "Field Mobile App", kind: "container", subtype: "mobile_app", technology: "Flutter", owner: "Mobile Team", criticality: "critical" },
      { op: "create_element", key: "local_db", name: "Encrypted SQLite", kind: "container", subtype: "embedded_db", parentKeyOrId: "mobile_app", technology: "SQLCipher", owner: "Mobile Team", criticality: "high" },
      { op: "create_element", key: "core_srv", name: "Core Ledger Server", kind: "container", subtype: "service", customStereotype: "SWIFT Ledger", technology: "Java 21", owner: "Core Team", criticality: "critical" },
      { op: "create_element", key: "mod_settlement", name: "Settlement Module", kind: "component", subtype: "domain_service", parentKeyOrId: "core_srv", technology: "Java" },
      { op: "create_element", key: "mod_fx", name: "FX Rate Engine", kind: "component", subtype: "domain_service", parentKeyOrId: "mod_settlement", technology: "Java" },
    ]);

    expect(res.errors).toEqual([]);
    const hierarchyErrors = validator.validate(res.nextDocument).filter((d) => d.code === "INVALID_HIERARCHY");
    expect(hierarchyErrors).toEqual([]);

    // Reject parent cycle
    const cycleRes = applySystemDesignOperations(res.nextDocument, [
      { op: "update_element", keyOrId: "mod_settlement", parentKeyOrId: "mod_fx" },
    ]);
    expect(cycleRes.errors.length).toBe(1);
    expect(cycleRes.errors[0]!.message).toContain("Circular parent containment");

    // Reject invalid inversion (system inside component)
    const invRes = applySystemDesignOperations(res.nextDocument, [
      { op: "create_element", key: "bad_sys", name: "Bad System", kind: "system", parentKeyOrId: "mod_fx" },
    ]);
    expect(invRes.errors.length).toBe(1);
    expect(invRes.errors[0]!.message).toContain("Invalid C4 hierarchy");
  });

  it("eliminates false-positive diagnostics on client/embedded/local-store/bidirectional systems while preserving real defect detection and audited waivers", () => {
    const validator = new SdValidatorService();
    const res = applySystemDesignOperations(emptyDoc(), [
      { op: "update_project_profiles", profiles: ["mobile_desktop_offline", "enterprise_on_prem", "realtime_gaming_p2p"] },
      { op: "create_element", key: "agent_user", name: "Field Agent", kind: "actor", subtype: "human_user" },
      { op: "create_element", key: "partner", name: "Partner Bank", kind: "external_system", subtype: "partner_b2b" },
      { op: "create_element", key: "mobile_app", name: "Field Mobile", kind: "container", subtype: "mobile_app", technology: "Flutter", owner: "Mobile", criticality: "critical" },
      { op: "create_element", key: "local_db", name: "Local SQLite", kind: "container", subtype: "embedded_db", parentKeyOrId: "mobile_app", technology: "SQLite", owner: "Mobile", criticality: "critical" },
      { op: "create_element", key: "ingress_queue", name: "Partner Ingress Broker", kind: "container", subtype: "queue", technology: "Kafka", owner: "Platform", criticality: "high" },
      { op: "create_element", key: "hsm_unit", name: "Hardware Security Module", kind: "container", subtype: "hsm_security", technology: "Thales Luna", owner: "Security", criticality: "critical" },
      { op: "create_element", key: "sync_hub", name: "Real-Time Sync Hub", kind: "container", subtype: "service", technology: "Go", owner: "Platform", criticality: "high" },
      // Valid local on-device access -> no PUBLIC_TO_DATASTORE
      { op: "create_relationship", key: "rel_local", sourceKeyOrId: "agent_user", targetKeyOrId: "local_db", label: "Reads cached prospects", communicationMode: "local_ipc", protocol: "SQLite" },
      // Valid authenticated B2B broker ingress -> no PUBLIC_TO_DATASTORE
      { op: "create_relationship", key: "rel_partner_q", sourceKeyOrId: "partner", targetKeyOrId: "ingress_queue", label: "Publishes clearing events", communicationMode: "async", protocol: "AMQPS", authMechanism: "mTLS", encryptionNote: "TLS 1.3" },
      // Bidirectional real-time loop -> no CIRCULAR_SYNC_DEPENDENCY
      { op: "create_relationship", key: "rel_bi_1", sourceKeyOrId: "mobile_app", targetKeyOrId: "sync_hub", label: "BiDi state stream", communicationMode: "bidirectional", protocol: "WebSocket" },
      { op: "create_relationship", key: "rel_bi_2", sourceKeyOrId: "sync_hub", targetKeyOrId: "mobile_app", label: "Push updates", communicationMode: "bidirectional", protocol: "WebSocket" },
      { op: "create_relationship", key: "rel_hsm", sourceKeyOrId: "sync_hub", targetKeyOrId: "hsm_unit", label: "Signs payloads", communicationMode: "sync", protocol: "PKCS#11" },
      { op: "create_deployment_node", key: "onprem_dc", name: "Bank Private DC", nodeKind: "on_prem_datacenter", environment: "production" },
      { op: "upsert_deployment_placement", deploymentNodeKeyOrId: "onprem_dc", elementKeyOrId: "hsm_unit", replicas: 1, scalingMode: "fixed" },
      { op: "create_adr", adrNumber: 1, title: "Single Licensed HSM with 4h Cold Spare", status: "accepted", decision: "Use cold spare" },
    ]);

    expect(res.errors).toEqual([]);
    const beforeWaiver = validator.validateWithWaivers(res.nextDocument);
    // Zero false positives on mobile_app, local_db, ingress_queue, or bidirectional links
    expect(beforeWaiver.diagnostics.some((d) => d.entityKey === "mobile_app" && d.code === "CRITICAL_SPOF")).toBe(false);
    expect(beforeWaiver.diagnostics.some((d) => d.entityKey === "local_db" && d.code === "CRITICAL_SPOF")).toBe(false);
    expect(beforeWaiver.diagnostics.some((d) => d.code === "PUBLIC_TO_DATASTORE")).toBe(false);
    expect(beforeWaiver.diagnostics.some((d) => d.code === "CIRCULAR_SYNC_DEPENDENCY")).toBe(false);
    // Genuine SPOF on critical hsm_unit with fixed replicas=1 IS still detected
    expect(beforeWaiver.diagnostics.some((d) => d.entityKey === "hsm_unit" && d.code === "CRITICAL_SPOF")).toBe(true);

    // Waive the intentional HSM SPOF linked to ADR-1
    const waivedRes = applySystemDesignOperations(res.nextDocument, [
      {
        op: "upsert_diagnostic_waiver",
        code: "CRITICAL_SPOF",
        entityType: "element",
        entityKeyOrId: "hsm_unit",
        rationale: "Single licensed HSM appliance with documented 4-hour cold-swap SLA.",
        adrIdOrNumber: 1,
      },
    ]);
    expect(waivedRes.errors).toEqual([]);
    const afterWaiver = validator.validateWithWaivers(waivedRes.nextDocument);
    expect(afterWaiver.diagnostics.some((d) => d.entityKey === "hsm_unit" && d.code === "CRITICAL_SPOF")).toBe(false);
    expect(afterWaiver.waivedDiagnostics.length).toBe(1);
    expect(afterWaiver.summary.waived).toBe(1);

    // Deleting hsm_unit cascades cleanup of its waiver
    const delRes = applySystemDesignOperations(waivedRes.nextDocument, [{ op: "delete_element", keyOrId: "hsm_unit" }]);
    expect(delRes.nextDocument.diagnosticWaivers?.length).toBe(0);
  });

  it("computes deterministic, finite derived metrics across all 5 capacity workload models including zero boundaries", () => {
    const userTraffic = computeMultiModelCapacity("user_traffic", { dau: 100_000, requestsPerUserPerDay: 20, peakMultiplier: 4 });
    expect(userTraffic.computedMetrics.avgRps).toBeGreaterThan(0);
    expect(userTraffic.legacyComputed.computedPeakRps).toBe(userTraffic.computedMetrics.peakRps);

    const eventStream = computeMultiModelCapacity("event_stream", { activeProducers: 50_000, eventsPerProducerPerHour: 120, burstMultiplier: 3, avgEventKb: 2, retentionDays: 14, replicationFactor: 3 });
    expect(eventStream.computedMetrics.avgEventsPerSec).toBeGreaterThan(1000);
    expect(eventStream.computedMetrics.totalReplicatedGb).toBeGreaterThan(eventStream.computedMetrics.dailyRawGb!);

    const batch = computeMultiModelCapacity("batch_pipeline", { recordsPerRun: 10_000_000, avgRecordKb: 1, runsPerDay: 2, batchWindowMinutes: 30, retentionDays: 90, processingAmplification: 2 });
    expect(batch.computedMetrics.volumePerRunGb).toBeGreaterThan(0);
    expect(batch.computedMetrics.recordsPerSecDuringWindow).toBeGreaterThan(5000);

    const ai = computeMultiModelCapacity("ai_llm_inference", { requestsPerMinute: 300, avgInputTokens: 2000, avgOutputTokens: 500, peakMultiplier: 3, avgLatencySeconds: 3, costPer1kInputUsd: 0.003, costPer1kOutputUsd: 0.015 });
    expect(ai.computedMetrics.peakTokensPerSec).toBeGreaterThan(10_000);
    expect(ai.computedMetrics.estimatedMonthlyCostUsd).toBeGreaterThan(0);

    const embedded = computeMultiModelCapacity("client_embedded", { localStorageQuotaMb: 256, ramBudgetMb: 128, offlineHoursMax: 48, eventsPerHourOffline: 20, avgSyncPayloadKb: 32, syncIntervalMinutes: 15 });
    expect(embedded.computedMetrics.maxOfflineBacklogMb).toBe(30);
    expect(embedded.computedMetrics.quotaUtilizationPct).toBeCloseTo(11.72, 1);

    // Zero / edge boundary safety
    const zeroSafe = computeMultiModelCapacity("batch_pipeline", { recordsPerRun: 0, batchWindowMinutes: 0, runsPerDay: 0 });
    for (const val of Object.values(zeroSafe.computedMetrics)) {
      expect(Number.isFinite(val)).toBe(true);
    }
  });

  it("losslessly round-trips profiles, custom stereotypes, nested containers, multi-model capacity, and waivers via JSON v2 and DSL", () => {
    const built = applySystemDesignOperations(emptyDoc(), [
      { op: "update_project_profiles", profiles: ["mobile_desktop_offline", "ai_ml_agentic"] },
      { op: "create_element", key: "app", name: "Field App", kind: "container", subtype: "mobile_app", customStereotype: "Offline Field Client", technology: "Flutter", owner: "Mobile", criticality: "critical" },
      { op: "create_element", key: "local_store", name: "SQLCipher DB", kind: "container", subtype: "embedded_db", parentKeyOrId: "app", technology: "SQLCipher", owner: "Mobile", criticality: "high" },
      { op: "create_element", key: "llm", name: "Copilot LLM", kind: "container", subtype: "llm_runtime", technology: "vLLM", owner: "AI", criticality: "critical" },
      { op: "create_relationship", key: "rel_sync", sourceKeyOrId: "app", targetKeyOrId: "llm", label: "Sends summaries", communicationMode: "offline_sync", protocol: "HTTPS", dataClassification: "financial_regulated" },
      { op: "upsert_capacity_estimate", key: "cap_ai", name: "Copilot LLM Load", workloadModel: "ai_llm_inference", inputs: { requestsPerMinute: 60, avgInputTokens: 1000, avgOutputTokens: 400, peakMultiplier: 2, avgLatencySeconds: 3, costPer1kInputUsd: 0.002, costPer1kOutputUsd: 0.01 } },
      { op: "create_adr", adrNumber: 2, title: "Single GPU Node for Pilot", status: "accepted", decision: "Pilot on single H100" },
      { op: "upsert_diagnostic_waiver", code: "CRITICAL_SPOF", entityType: "element", entityKeyOrId: "llm", rationale: "Pilot phase single GPU host", adrIdOrNumber: 2 },
    ]);
    expect(built.errors).toEqual([]);

    // JSON v2 round-trip
    const jsonText = exportJsonDocument(built.nextDocument);
    expect(jsonText).toContain('"schemaVersion": 2');
    const jsonPreview = parseJsonImport(jsonText);
    const jsonRebuilt = applySystemDesignOperations(emptyDoc(), jsonPreview.operations);
    expect(jsonRebuilt.errors).toEqual([]);
    expect(jsonRebuilt.nextDocument.profiles).toEqual(["mobile_desktop_offline", "ai_ml_agentic"]);
    expect(jsonRebuilt.nextDocument.elements.find((e) => e.key === "app")?.customStereotype).toBe("Offline Field Client");
    expect(jsonRebuilt.nextDocument.capacityEstimates[0]?.workloadModel).toBe("ai_llm_inference");
    expect(jsonRebuilt.nextDocument.diagnosticWaivers?.length).toBe(1);

    // DSL round-trip
    const dslText = exportDsl(built.nextDocument);
    expect(dslText).toContain("profiles mobile_desktop_offline,ai_ml_agentic");
    expect(dslText).toContain('stereotype="Offline Field Client"');
    expect(dslText).toContain("model=ai_llm_inference");
    expect(dslText).toContain("waive CRITICAL_SPOF element llm");
    const dslPreview = parseDslImport(dslText);
    expect(dslPreview.skippedStatements).toEqual([]);
    const dslRebuilt = applySystemDesignOperations(emptyDoc(), dslPreview.operations);
    expect(dslRebuilt.errors).toEqual([]);
    expect(dslRebuilt.nextDocument.diagnosticWaivers?.length).toBe(1);

    // Markdown RFC includes profiles, multi-model capacity, and waivers
    const rfc = exportMarkdownRfc(built.nextDocument);
    expect(rfc).toContain("mobile_desktop_offline, ai_ml_agentic");
    expect(rfc).toContain("«Offline Field Client»");
    expect(rfc).toContain("`ai_llm_inference`");
    expect(rfc).toContain("## 9. Reviewed Diagnostic Waivers");
  });

  it("upgrades an existing 0000_initial SQLite database cleanly through 0001_universal_system_design without data loss", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "sd-mig-test-"));
    try {
      const dbPath = path.join(tmpDir, "system-design.db");
      const rawSql = fs.readFileSync(
        path.resolve(import.meta.dirname, "../../../../drizzle/0000_initial.sql"),
        "utf8",
      );
      const rawSqlite = new Database(dbPath);
      for (const stmt of rawSql.split("--> statement-breakpoint")) {
        const s = stmt.trim();
        if (s) rawSqlite.exec(s);
      }
      // Record 0000_initial in __drizzle_migrations with its exact journal timestamp
      rawSqlite.exec(
        "CREATE TABLE IF NOT EXISTS __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);",
      );
      rawSqlite
        .prepare("INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)")
        .run("legacy_0000", 1796994500336);
      rawSqlite
        .prepare(
          "INSERT INTO sd_projects (id, name, description, revision, workspace_path, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run("legacy-proj", "Legacy App", "Pre-migration", 1, "/tmp/legacy", "2026-12-11T00:00:00Z", "2026-12-11T00:00:00Z");
      rawSqlite.close();

      // Open via openSdDatabase -> applies 0001_universal_system_design cleanly
      const upgraded = openSdDatabase(tmpDir);
      const proj = upgraded.sqlite
        .prepare("SELECT id, profiles_json FROM sd_projects WHERE id = ?")
        .get("legacy-proj") as { id: string; profiles_json: string };
      expect(proj.profiles_json).toBe("[]");
      const waiverTable = upgraded.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'sd_diagnostic_waivers'")
        .get() as { name: string } | undefined;
      expect(waiverTable?.name).toBe("sd_diagnostic_waivers");
      upgraded.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
