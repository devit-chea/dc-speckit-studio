import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";
import { SD_ARCHIVE_FORMAT } from "../sd.types.js";

const KEY = "sk_sd_archive_integration_key";
const AUTH = { authorization: `Bearer ${KEY}` };

async function createPopulatedProject(fastify: ReturnType<ReturnType<SystemDesignApp["getHttpAdapter"]>["getInstance"]>) {
  const createRes = await fastify.inject({
    method: "POST",
    url: "/v1/system-design/projects",
    headers: AUTH,
    payload: {
      name: "Core Banking Hub",
      description: "Hybrid on-prem + cloud banking platform",
      profiles: ["web_saas", "enterprise_on_prem"],
    },
  });
  expect(createRes.statusCode).toBe(201);
  const projectId = createRes.json().project.id as string;

  // Populate canonical model, deployment, runtime flow, NFR, capacity, ADR chain, waiver
  const batchRes = await fastify.inject({
    method: "POST",
    url: `/v1/system-design/projects/${projectId}/model/batch`,
    headers: AUTH,
    payload: {
      expectedRevision: 1,
      operations: [
        { op: "create_bounded_context", key: "ledger", name: "Core Ledger", owner: "Core Team", colorToken: "blue" },
        { op: "create_trust_boundary", key: "enclave", name: "Banking Enclave", securityTier: "restricted", colorToken: "amber" },
        {
          op: "create_element",
          key: "banking_sys",
          name: "Banking System",
          kind: "system",
          subtype: "enterprise_system",
          customStereotype: "ISO-20022 Core",
          boundedContextKeyOrId: "ledger",
          trustBoundaryKeyOrId: "enclave",
          tags: ["tier-0", "regulated"],
          notes: "Core system notes",
        },
        {
          op: "create_element",
          key: "clearing_api",
          name: "Clearing API",
          kind: "container",
          subtype: "service",
          customStereotype: "SWIFT Gateway",
          parentKeyOrId: "banking_sys",
          boundedContextKeyOrId: "ledger",
          trustBoundaryKeyOrId: "enclave",
          technology: "Go",
          owner: "Clearing",
          criticality: "critical",
          tags: ["swift"],
          notes: "Handles settlement messages",
        },
        {
          op: "create_element",
          key: "ledger_db",
          name: "Ledger DB",
          kind: "container",
          subtype: "database",
          parentKeyOrId: "banking_sys",
          boundedContextKeyOrId: "ledger",
          trustBoundaryKeyOrId: "enclave",
          technology: "PostgreSQL",
          owner: "DBA",
          criticality: "critical",
        },
        {
          op: "create_relationship",
          key: "api_writes_db",
          sourceKeyOrId: "clearing_api",
          targetKeyOrId: "ledger_db",
          label: "Commits settlement",
          communicationMode: "sync",
          protocol: "TLS/SQL",
          dataClassification: "financial_regulated",
        },
        {
          op: "create_deployment_node",
          key: "onprem_dc",
          name: "Primary On-Prem DC",
          nodeKind: "on_prem_datacenter",
          environment: "production",
          trustBoundaryKeyOrId: "enclave",
        },
        {
          op: "upsert_deployment_placement",
          deploymentNodeKeyOrId: "onprem_dc",
          elementKeyOrId: "clearing_api",
          replicas: 3,
          scalingMode: "active_active",
        },
        {
          op: "create_flow",
          key: "settle_wire",
          name: "Settle Wire Transfer",
          boundedContextKeyOrId: "ledger",
          steps: [
            {
              stepOrder: 1,
              stepType: "sequential",
              sourceKeyOrId: "clearing_api",
              targetKeyOrId: "ledger_db",
              relationshipKeyOrId: "api_writes_db",
              description: "Record double-entry ledger commit",
              payloadSummary: "wire_id, amount",
            },
          ],
        },
        {
          op: "create_nfr",
          key: "rpo_zero",
          category: "reliability_dr",
          title: "Zero Data Loss",
          targetMetric: "RPO = 0",
          priority: "must",
          linkedElementKeys: ["ledger_db"],
        },
        {
          op: "upsert_capacity_estimate",
          key: "wire_volume",
          name: "Daily Wire Volume",
          workloadModel: "user_traffic",
          dau: 500_000,
          requestsPerUserPerDay: 4,
          peakMultiplier: 5,
        },
        {
          op: "create_adr",
          adrNumber: 1,
          title: "Single DC Deployment",
          status: "superseded",
          context: "Initial launch",
          decision: "Single DC",
          linkedElementKeys: ["ledger_db"],
        },
        {
          op: "create_adr",
          adrNumber: 2,
          title: "Active-Active Dual DC",
          status: "accepted",
          context: "Regulatory resilience",
          decision: "Synchronous dual DC",
          linkedElementKeys: ["ledger_db", "clearing_api"],
        },
        {
          op: "update_adr",
          idOrNumber: 1,
          supersededByAdrNumber: 2,
        },
        {
          op: "upsert_diagnostic_waiver",
          code: "CRITICAL_SPOF",
          entityType: "element",
          entityKeyOrId: "ledger_db",
          rationale: "Hardware synchronous replication active",
          adrIdOrNumber: 2,
        },
      ],
    },
  });
  expect(batchRes.statusCode).toBe(200);
  const model = batchRes.json().model;
  const apiEl = model.elements.find((e: { key: string }) => e.key === "clearing_api");
  const dbEl = model.elements.find((e: { key: string }) => e.key === "ledger_db");
  const tb = model.trustBoundaries[0];
  const containerView = model.views.find((v: { key: string }) => v.key === "containers");

  // Customize canvas layout (exact coordinates, frame, sticky note, viewport)
  const saveViewRes = await fastify.inject({
    method: "PUT",
    url: `/v1/system-design/projects/${projectId}/views/${containerView.id}`,
    headers: AUTH,
    payload: {
      density: "compact",
      activePerspective: "security",
      isGridVisible: false,
      isSnapToGrid: false,
      viewport: { x: 210.5, y: -95.25, zoom: 1.25 },
      nodes: [
        { targetKind: "element", elementId: apiEl.id, x: 111, y: 222, width: 250, height: 120, isCollapsed: false },
        { targetKind: "element", elementId: dbEl.id, x: 444, y: 222, width: 230, height: 115, isCollapsed: true },
      ],
      frames: [
        { frameKind: "trust_boundary", trustBoundaryId: tb.id, label: "Enclave Perimeter", colorToken: "amber", x: 75, y: 175, width: 650, height: 220, isCollapsed: false },
      ],
      notes: [
        { text: "SOC2 scope verified", colorToken: "amber", x: 760, y: 190, width: 210, height: 95 },
      ],
    },
  });
  expect(saveViewRes.statusCode).toBe(200);

  // Create a Version Snapshot, a Proposal, and a local AI Conversation
  const snapRes = await fastify.inject({
    method: "POST",
    url: `/v1/system-design/projects/${projectId}/snapshots`,
    headers: AUTH,
    payload: { label: "v1-architecture-review", author: "user" },
  });
  expect(snapRes.statusCode).toBe(201);

  const propRes = await fastify.inject({
    method: "POST",
    url: `/v1/system-design/projects/${projectId}/proposals`,
    headers: AUTH,
    payload: {
      title: "Add Audit Queue",
      rationale: "Async compliance logging",
      sessionId: "local_session_secret_123",
      operations: [{ op: "create_element", key: "audit_queue", name: "Audit Queue", kind: "container", subtype: "queue" }],
    },
  });
  expect(propRes.statusCode).toBe(201);

  const convRes = await fastify.inject({
    method: "POST",
    url: `/v1/system-design/projects/${projectId}/conversations`,
    headers: AUTH,
    payload: { title: "Local Design Chat", gatewaySessionId: "gw_local_999", harnessSessionId: "hr_local_888" },
  });
  expect(convRes.statusCode).toBe(201);

  return { projectId };
}

describe("System Design Whole-Project Archive Export & Import", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  it("should export an entire project and losslessly import it as a new isolated standalone project (US1 + US2)", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const { projectId } = await createPopulatedProject(fastify);

    // 1. Export full archive
    const exportRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectId}/archive`,
      headers: AUTH,
    });
    expect(exportRes.statusCode).toBe(200);
    const { filename, archive } = exportRes.json();
    expect(filename).toMatch(/^core-banking-hub-\d{8}\.sdproj\.json$/);
    expect(archive.format).toBe(SD_ARCHIVE_FORMAT);
    expect(archive.inventory.elements).toBe(3);
    expect(archive.inventory.views).toBe(3);
    expect(archive.inventory.viewNodes).toBe(2);
    expect(archive.inventory.viewFrames).toBe(1);
    expect(archive.inventory.viewNotes).toBe(1);
    expect(archive.inventory.snapshots).toBe(1);
    expect(archive.inventory.proposals).toBe(1);
    expect(archive.exclusions.aiConversationsExcluded).toBe(true);
    expect(archive.exclusions.excludedConversationCount).toBe(1);

    const rawArchive = JSON.stringify(archive);
    expect(rawArchive).not.toContain("workspacePath");
    expect(rawArchive).not.toContain("gw_local_999");
    expect(rawArchive).not.toContain("hr_local_888");
    expect(rawArchive).not.toContain("local_session_secret_123");

    // 2. Preview standalone import (detects collision with existing "Core Banking Hub")
    const previewRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import/preview",
      headers: AUTH,
      payload: { content: rawArchive },
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().preview.valid).toBe(true);
    expect(previewRes.json().preview.project.hasNameCollision).toBe(true);
    expect(previewRes.json().preview.project.suggestedName).toBe("Core Banking Hub (Imported)");

    // 3. Import as new standalone project
    const importRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import",
      headers: AUTH,
      payload: { content: rawArchive },
    });
    expect(importRes.statusCode).toBe(201);
    const importedId = importRes.json().project.id as string;
    expect(importedId).not.toBe(projectId);
    expect(importRes.json().project.name).toBe("Core Banking Hub (Imported)");

    // Verify 100% lossless restoration of model, views/coords/frames/notes/viewports, ADR chain, waivers
    const importedModel = importRes.json().model;
    expect(importedModel.profiles).toEqual(["web_saas", "enterprise_on_prem"]);
    expect(importedModel.elements).toHaveLength(3);
    const impApi = importedModel.elements.find((e: { key: string }) => e.key === "clearing_api");
    expect(impApi.customStereotype).toBe("SWIFT Gateway");
    expect(impApi.tags).toEqual(["swift"]);

    const impView = importedModel.views.find((v: { key: string }) => v.key === "containers");
    expect(impView.viewport).toEqual({ x: 210.5, y: -95.25, zoom: 1.25 });
    expect(impView.density).toBe("compact");
    expect(impView.activePerspective).toBe("security");
    expect(impView.isGridVisible).toBe(false);
    expect(impView.nodes).toHaveLength(2);
    expect(impView.nodes.find((n: { elementId: string }) => n.elementId === impApi.id)).toMatchObject({ x: 111, y: 222, width: 250, height: 120 });
    expect(impView.frames[0]).toMatchObject({ label: "Enclave Perimeter", x: 75, y: 175, width: 650, height: 220 });
    expect(impView.notes[0]).toMatchObject({ text: "SOC2 scope verified", x: 760, y: 190 });

    const impAdr1 = importedModel.adrs.find((a: { adrNumber: number }) => a.adrNumber === 1);
    const impAdr2 = importedModel.adrs.find((a: { adrNumber: number }) => a.adrNumber === 2);
    expect(impAdr1.supersededByAdrId).toBe(impAdr2.id);
    expect(importedModel.diagnosticWaivers[0].adrId).toBe(impAdr2.id);

    // Verify imported snapshots are browsable & diffable, proposals preserved without auto-apply, conversations empty
    const impSnaps = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${importedId}/snapshots`, headers: AUTH });
    expect(impSnaps.json().snapshots).toHaveLength(1);
    expect(impSnaps.json().snapshots[0].label).toBe("v1-architecture-review");
    const snapDiff = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${importedId}/snapshots/diff?from=${impSnaps.json().snapshots[0].id}&to=current`,
      headers: AUTH,
    });
    expect(snapDiff.statusCode).toBe(200);
    expect(snapDiff.json().diff.elements.added).toHaveLength(0);

    const impProps = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${importedId}/proposals`, headers: AUTH });
    expect(impProps.json().proposals).toHaveLength(1);
    expect(impProps.json().proposals[0].status).toBe("pending");
    expect(impProps.json().proposals[0].sessionId).toBeNull();

    const impConvs = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${importedId}/conversations`, headers: AUTH });
    expect(impConvs.json().conversations).toHaveLength(0);

    // Deleting imported project leaves original untouched
    const delRes = await fastify.inject({ method: "DELETE", url: `/v1/system-design/projects/${importedId}?confirm=true`, headers: AUTH });
    expect(delRes.statusCode).toBe(200);
    const origCheck = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${projectId}/model`, headers: AUTH });
    expect(origCheck.statusCode).toBe(200);
    expect(origCheck.json().model.elements).toHaveLength(3);
  });

  it("should support in-place Replace (with auto safety checkpoint, revision guard, scope guard) and lossless Merge (US3)", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const { projectId } = await createPopulatedProject(fastify);
    const exportRes = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${projectId}/archive`, headers: AUTH });
    const rawArchive = JSON.stringify(exportRes.json().archive);

    // Create target project with its own distinct element
    const targetRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Target Project" },
    });
    const targetId = targetRes.json().project.id as string;
    await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/model/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [{ op: "create_element", key: "local_only", name: "Local Only Service", kind: "container", subtype: "service" }],
      },
    });

    // Guard 1: scopedViewId blocks replace
    const scopedFail = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: rawArchive, mode: "replace", expectedRevision: 2, confirmDestructive: true, scopedViewId: "view_x" },
    });
    expect(scopedFail.statusCode).toBe(400);
    expect(scopedFail.json().error.code).toBe("partial_scope_replace_forbidden");

    // Guard 2: confirmDestructive required
    const confirmFail = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: rawArchive, mode: "replace", expectedRevision: 2, confirmDestructive: false },
    });
    expect(confirmFail.statusCode).toBe(400);
    expect(confirmFail.json().error.code).toBe("confirmation_required");

    // Guard 3: stale revision -> 409
    const staleFail = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: rawArchive, mode: "replace", expectedRevision: 1, confirmDestructive: true },
    });
    expect(staleFail.statusCode).toBe(409);
    expect(staleFail.json().error.code).toBe("revision_conflict");

    // Non-destructive merge preserves local_only and adds incoming entities with full metadata
    const mergeRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: rawArchive, mode: "merge", expectedRevision: 2 },
    });
    expect(mergeRes.statusCode).toBe(200);
    expect(mergeRes.json().checkpointSnapshot).toBeNull();
    expect(mergeRes.json().model.elements.map((e: { key: string }) => e.key)).toContain("local_only");
    expect(mergeRes.json().model.elements.map((e: { key: string }) => e.key)).toContain("clearing_api");

    // Replace Entire Project -> auto creates pre-replace safety checkpoint and replaces state
    const replaceRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/archive/import`,
      headers: AUTH,
      payload: { content: rawArchive, mode: "replace", expectedRevision: mergeRes.json().revision, confirmDestructive: true },
    });
    expect(replaceRes.statusCode).toBe(200);
    const checkpoint = replaceRes.json().checkpointSnapshot;
    expect(checkpoint).toBeTruthy();
    expect(checkpoint.label).toContain("Pre-import safety checkpoint");
    expect(replaceRes.json().model.elements.map((e: { key: string }) => e.key)).not.toContain("local_only");

    // Restoring checkpoint brings back local_only cleanly!
    const restoreRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${targetId}/snapshots/${checkpoint.id}/restore`,
      headers: AUTH,
      payload: { confirm: true },
    });
    expect(restoreRes.statusCode).toBe(200);
    expect(restoreRes.json().model.elements.map((e: { key: string }) => e.key)).toContain("local_only");
  });

  it("should import legacy schemaVersion 2 JSON cleanly, ignore external paths, and leave zero rows on invalid archives (US4)", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const { projectId } = await createPopulatedProject(fastify);
    const legacyExport = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectId}/export?format=json`,
      headers: AUTH,
    });
    expect(legacyExport.statusCode).toBe(200);
    const legacyObj = JSON.parse(legacyExport.json().export.content) as Record<string, unknown>;
    legacyObj.workspacePath = "/etc/passwd/malicious";

    const legacyImport = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import",
      headers: AUTH,
      payload: { content: JSON.stringify(legacyObj), name: "Legacy Restored" },
    });
    expect(legacyImport.statusCode).toBe(201);
    expect(legacyImport.json().preview.detectedFormat).toBe("legacy_json_v2");
    expect(legacyImport.json().project.workspacePath).not.toContain("/etc/passwd");
    expect(legacyImport.json().model.elements).toHaveLength(3);

    const beforeCount = (await fastify.inject({ method: "GET", url: "/v1/system-design/projects", headers: AUTH })).json().projects.length;

    // Corrupted + unsupported version must fail and leave zero new projects
    const badRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import",
      headers: AUTH,
      payload: { content: JSON.stringify({ format: SD_ARCHIVE_FORMAT, archiveVersion: 99, project: { name: "X" }, model: {} }) },
    });
    expect(badRes.statusCode).toBe(400);
    expect(badRes.json().error.code).toBe("unsupported_archive_version");

    const afterCount = (await fastify.inject({ method: "GET", url: "/v1/system-design/projects", headers: AUTH })).json().projects.length;
    expect(afterCount).toBe(beforeCount);
  });

  it("should enforce readonly mode (export allowed, mutating import rejected 403) and round-trip 200+ elements under 5s (US5)", async () => {
    // 1. Scale benchmark (210 elements, 5 views, 5 snapshots)
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const createRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Enterprise Scale Platform" },
    });
    const projectId = createRes.json().project.id as string;

    const ops = [];
    for (let i = 0; i < 210; i++) {
      ops.push({ op: "create_element", key: `svc_${i}`, name: `Service ${i}`, kind: "container", subtype: "service" });
    }
    for (let i = 0; i < 100; i++) {
      ops.push({ op: "create_relationship", key: `rel_${i}`, sourceKeyOrId: `svc_${i}`, targetKeyOrId: `svc_${i + 1}`, label: "calls" });
    }
    for (let v = 0; v < 3; v++) {
      ops.push({ op: "create_view", key: `domain_${v}`, name: `Domain View ${v}`, viewType: "custom" });
    }
    const batchRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/model/batch`,
      headers: AUTH,
      payload: { expectedRevision: 1, operations: ops },
    });
    expect(batchRes.statusCode).toBe(200);

    for (let s = 1; s <= 5; s++) {
      await fastify.inject({
        method: "POST",
        url: `/v1/system-design/projects/${projectId}/snapshots`,
        headers: AUTH,
        payload: { label: `Milestone ${s}` },
      });
    }

    const startMs = Date.now();
    const expRes = await fastify.inject({ method: "GET", url: `/v1/system-design/projects/${projectId}/archive`, headers: AUTH });
    expect(expRes.statusCode).toBe(200);
    const raw = JSON.stringify(expRes.json().archive);

    const impRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import",
      headers: AUTH,
      payload: { content: raw, name: "Enterprise Scale Clone" },
    });
    const elapsedMs = Date.now() - startMs;
    expect(impRes.statusCode).toBe(201);
    expect(impRes.json().importedCounts).toMatchObject({ elements: 210, relationships: 100, views: 5, snapshots: 5 });
    expect(elapsedMs).toBeLessThan(5000);

    // 2. Readonly mode enforcement
    const roApp = await buildSystemDesignApp({ stateDir: null, apiKey: KEY, readonly: true });
    apps.push(roApp);
    const roFastify = roApp.getHttpAdapter().getInstance();

    const roImport = await roFastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/import",
      headers: AUTH,
      payload: { content: raw },
    });
    expect(roImport.statusCode).toBe(403);
    expect(roImport.json().error.code).toBe("readonly_mode");

    const roInPlace = await roFastify.inject({
      method: "POST",
      url: "/v1/system-design/projects/any-project/archive/import",
      headers: AUTH,
      payload: { content: raw, mode: "merge", expectedRevision: 1 },
    });
    expect(roInPlace.statusCode).toBe(403);
    expect(roInPlace.json().error.code).toBe("readonly_mode");

    // GET /archive is NOT blocked by readonly guard (returns 404 only because in-memory DB has no projects)
    const roExport = await roFastify.inject({
      method: "GET",
      url: "/v1/system-design/projects/nonexistent/archive",
      headers: AUTH,
    });
    expect(roExport.statusCode).toBe(404);
  });
});
