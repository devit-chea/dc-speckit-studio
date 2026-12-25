import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";

const KEY = "sk_sd_test_full_flow_key";
const AUTH = { authorization: `Bearer ${KEY}` };

describe("US2–US6 Backend Integration: Model, Views, Proposals, Conversations, Snapshots & Codecs", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  it("should enforce optimistic revisions, search, 1/2-hop neighborhood, views, proposals, conversations, snapshots & scoped export/import", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const created = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Notification Platform" },
    });
    const pid = created.json().project.id as string;

    // 1. Conversation persistence + harness session binding
    const convRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/conversations`,
      headers: AUTH,
      payload: { title: "Core Architecture", defaultScope: "active_view" },
    });
    expect(convRes.statusCode).toBe(201);
    const convId = convRes.json().conversation.id as string;

    const patchConv = await fastify.inject({
      method: "PATCH",
      url: `/v1/system-design/projects/${pid}/conversations/${convId}`,
      headers: AUTH,
      payload: { gatewaySessionId: "gw_1", harnessSessionId: "h_1", status: "active" },
    });
    expect(patchConv.json().conversation.harnessSessionId).toBe("h_1");

    // 2. Stage human-gated Change Proposal (does NOT mutate canonical state yet)
    const stageRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/proposals`,
      headers: AUTH,
      payload: {
        title: "Bootstrap Notification Services",
        rationale: "Initial L2 container architecture",
        conversationId: convId,
        operations: [
          { op: "create_element", key: "client", name: "Client App", kind: "actor" },
          { op: "create_element", key: "gateway", name: "Edge Gateway", kind: "container", subtype: "api_gateway", technology: "Envoy", owner: "Edge", criticality: "critical" },
          { op: "create_element", key: "dispatch", name: "Dispatch Worker", kind: "container", subtype: "worker", technology: "Go", owner: "Messaging", criticality: "high" },
          { op: "create_relationship", key: "c_to_g", sourceKeyOrId: "client", targetKeyOrId: "gateway", label: "Sends notification", protocol: "HTTPS" },
          { op: "create_relationship", key: "g_to_d", sourceKeyOrId: "gateway", targetKeyOrId: "dispatch", label: "Enqueues job", communicationMode: "async", protocol: "Kafka" },
          { op: "create_flow", key: "send_notif", name: "Send Notification", steps: [{ sourceKeyOrId: "client", targetKeyOrId: "gateway", description: "POST /notify" }, { sourceKeyOrId: "gateway", targetKeyOrId: "dispatch", description: "Publish event", stepType: "async" }] },
          { op: "create_nfr", key: "nfr_tp", category: "throughput", title: "Peak Throughput", targetMetric: "50k msg/sec", linkedElementKeys: ["gateway", "dispatch"] },
          { op: "upsert_capacity_estimate", key: "cap_notif", name: "Daily Notifications", dau: 5_000_000, requestsPerUserPerDay: 20, peakMultiplier: 4 },
          { op: "create_adr", title: "Use Kafka for delivery fanout", status: "accepted", decision: "Adopt Kafka", linkedElementKeys: ["dispatch"] },
        ],
      },
    });
    expect(stageRes.statusCode).toBe(201);
    const propId = stageRes.json().proposal.id as string;
    expect(stageRes.json().proposal.validation.valid).toBe(true);

    // Canonical state still empty before human approval
    const beforeApprove = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/model`,
      headers: AUTH,
    });
    expect(beforeApprove.json().model.elements).toHaveLength(0);

    // Apply proposal atomically
    const applyRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/proposals/${propId}/apply`,
      headers: AUTH,
      payload: {},
    });
    expect(applyRes.statusCode).toBe(200);
    expect(applyRes.json().revision).toBe(2);
    expect(applyRes.json().model.elements).toHaveLength(3);

    // Stale revision conflict (409)
    const staleRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/model/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [{ op: "create_element", key: "extra", name: "Extra", kind: "container" }],
      },
    });
    expect(staleRes.statusCode).toBe(409);
    expect(staleRes.json().error.code).toBe("revision_conflict");

    // 3. Search & 1-hop vs 2-hop neighborhood
    const searchRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/search?q=Kafka`,
      headers: AUTH,
    });
    expect(searchRes.json().totalMatches).toBeGreaterThanOrEqual(2);

    const hop1 = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/elements/client/neighborhood?hops=1`,
      headers: AUTH,
    });
    expect(hop1.json().neighborhood.neighbors.map((n: { key: string }) => n.key)).toEqual(["gateway"]);

    const hop2 = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/elements/client/neighborhood?hops=2`,
      headers: AUTH,
    });
    expect(hop2.json().neighborhood.neighbors.map((n: { key: string }) => n.key).sort()).toEqual(["dispatch", "gateway"]);

    // 4. Scoped View creation & view-scoped exports across all 5 formats
    const els = applyRes.json().model.elements as Array<{ id: string; key: string }>;
    const gwId = els.find((e) => e.key === "gateway")!.id;
    const dispId = els.find((e) => e.key === "dispatch")!.id;

    const viewRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/views`,
      headers: AUTH,
      payload: {
        key: "backend-only",
        name: "Backend Only",
        viewType: "custom",
        includeElementIds: [gwId, dispId],
      },
    });
    expect(viewRes.statusCode).toBe(201);
    const viewId = viewRes.json().view.id as string;

    for (const format of ["sdsl", "mermaid", "markdown", "json", "drawio"] as const) {
      const exp = await fastify.inject({
        method: "GET",
        url: `/v1/system-design/projects/${pid}/export?format=${format}&viewId=${viewId}`,
        headers: AUTH,
      });
      expect(exp.statusCode).toBe(200);
      expect(exp.json().export.scope.mode).toBe("view");
      expect(exp.json().export.scope.elementCount).toBe(2);
      expect(exp.json().export.scope.omittedCrossBoundaryRelationships).toBe(1);
      expect(exp.json().export.filename).toContain("-backend-only.");
      expect(exp.json().export.content).not.toContain("Client App");
    }

    // Partial-scope full replace is blocked
    const blockedReplace = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/import/apply`,
      headers: AUTH,
      payload: {
        format: "sdsl",
        content: 'element only_one "Only One" kind=container',
        mode: "replace",
        scopedViewId: viewId,
        expectedRevision: 2,
        confirmDestructive: true,
      },
    });
    expect(blockedReplace.statusCode).toBe(400);
    expect(blockedReplace.json().error.code).toBe("partial_scope_replace_forbidden");

    // 5. Snapshots, diff & confirmation-gated restore
    const snap1 = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/snapshots`,
      headers: AUTH,
      payload: { label: "v1-initial" },
    });
    const snap1Id = snap1.json().snapshot.id as string;

    await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/model/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 2,
        operations: [{ op: "create_element", key: "cache", name: "Redis Cache", kind: "container", subtype: "cache" }],
      },
    });

    const diffRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${pid}/snapshots/diff?from=${snap1Id}&to=current`,
      headers: AUTH,
    });
    expect(diffRes.json().diff.elements.added).toEqual(["cache"]);

    const restoreNoConfirm = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/snapshots/${snap1Id}/restore`,
      headers: AUTH,
      payload: { confirm: false },
    });
    expect(restoreNoConfirm.statusCode).toBe(400);

    const restoreOk = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${pid}/snapshots/${snap1Id}/restore`,
      headers: AUTH,
      payload: { confirm: true },
    });
    expect(restoreOk.statusCode).toBe(200);
    expect(restoreOk.json().model.elements).toHaveLength(3);

    // 6. Conversation with session history requires confirm=true on delete
    const delConvNoConfirm = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${pid}/conversations/${convId}`,
      headers: AUTH,
    });
    expect(delConvNoConfirm.statusCode).toBe(400);

    const delConvOk = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${pid}/conversations/${convId}?confirm=true`,
      headers: AUTH,
    });
    expect(delConvOk.statusCode).toBe(200);
  });
});
