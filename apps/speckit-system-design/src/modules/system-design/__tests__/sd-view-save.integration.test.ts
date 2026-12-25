import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";

const KEY = "sk_sd_test_views_key";
const AUTH = { authorization: `Bearer ${KEY}` };

describe("SdViewService.save node/frame/note ID isolation", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  it("should not fail with SQLITE_CONSTRAINT_PRIMARYKEY when saving two views that share an element with colliding client-supplied node IDs", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const createRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Order Platform" },
    });
    expect(createRes.statusCode).toBe(201);
    const projectId = createRes.json().project.id as string;
    const views = createRes.json().views as Array<{ id: string; key: string; viewType: string }>;
    const contextView = views.find((v) => v.viewType === "context");
    const containerView = views.find((v) => v.viewType === "container");
    expect(contextView).toBeDefined();
    expect(containerView).toBeDefined();

    const batchRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/model/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [
          { op: "create_element", key: "customer", name: "Customer", kind: "actor", subtype: "human_user" },
          { op: "create_element", key: "platform", name: "Order Platform", kind: "system", subtype: "saas_platform" },
        ],
      },
    });
    expect(batchRes.statusCode).toBe(200);
    const elements = batchRes.json().model.elements as Array<{ id: string; key: string }>;
    const customerId = elements.find((e) => e.key === "customer")!.id;
    const platformId = elements.find((e) => e.key === "platform")!.id;

    // View 1 (Container L2) saves layout first with client-supplied deterministic node IDs
    const saveContainerRes = await fastify.inject({
      method: "PUT",
      url: `/v1/system-design/projects/${projectId}/views/${containerView!.id}`,
      headers: AUTH,
      payload: {
        nodes: [
          { id: `vnode_${customerId}`, targetKind: "element", elementId: customerId, deploymentNodeId: null, x: 100, y: 120 },
          { id: `vnode_${platformId}`, targetKind: "element", elementId: platformId, deploymentNodeId: null, x: 420, y: 120 },
        ],
      },
    });
    expect(saveContainerRes.statusCode).toBe(200);
    const savedContainerNodes = saveContainerRes.json().view.nodes as Array<{ id: string; elementId: string }>;
    expect(savedContainerNodes).toHaveLength(2);

    // View 2 (System Context L1) changes arrangement and saves with the same client-supplied IDs
    const saveContextRes = await fastify.inject({
      method: "PUT",
      url: `/v1/system-design/projects/${projectId}/views/${contextView!.id}`,
      headers: AUTH,
      payload: {
        nodes: [
          { id: `vnode_${customerId}`, targetKind: "element", elementId: customerId, deploymentNodeId: null, x: 64, y: 200 },
          { id: `vnode_${platformId}`, targetKind: "element", elementId: platformId, deploymentNodeId: null, x: 384, y: 200 },
        ],
      },
    });
    expect(saveContextRes.statusCode).toBe(200);
    const savedContextNodes = saveContextRes.json().view.nodes as Array<{ id: string; elementId: string }>;
    expect(savedContextNodes).toHaveLength(2);

    // Ensure both views have disjoint node IDs and both persisted cleanly
    const containerIds = new Set(savedContainerNodes.map((n) => n.id));
    for (const node of savedContextNodes) {
      expect(containerIds.has(node.id)).toBe(false);
    }

    // Re-saving System Context L1 with its own returned IDs preserves those IDs
    const resaveContextRes = await fastify.inject({
      method: "PUT",
      url: `/v1/system-design/projects/${projectId}/views/${contextView!.id}`,
      headers: AUTH,
      payload: {
        nodes: savedContextNodes.map((n, idx) => ({
          id: n.id,
          targetKind: "element",
          elementId: n.elementId,
          deploymentNodeId: null,
          x: 80 + idx * 300,
          y: 240,
        })),
      },
    });
    expect(resaveContextRes.statusCode).toBe(200);
    expect((resaveContextRes.json().view.nodes as Array<{ id: string }>).map((n) => n.id)).toEqual(
      savedContextNodes.map((n) => n.id),
    );
  });

  it("should deduplicate colliding client-supplied frame and note IDs across views and within a single payload", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const createRes = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Notes & Frames Project" },
    });
    expect(createRes.statusCode).toBe(201);
    const projectId = createRes.json().project.id as string;
    const [viewA, viewB] = createRes.json().views as Array<{ id: string }>;

    const saveARes = await fastify.inject({
      method: "PUT",
      url: `/v1/system-design/projects/${projectId}/views/${viewA!.id}`,
      headers: AUTH,
      payload: {
        frames: [
          { id: "vframe_dup", frameKind: "custom", label: "Frame 1", colorToken: "blue", x: 0, y: 0, width: 320, height: 200 },
          { id: "vframe_dup", frameKind: "custom", label: "Frame 2", colorToken: "amber", x: 400, y: 0, width: 320, height: 200 },
        ],
        notes: [
          { id: "vnote_dup", text: "Note 1", colorToken: "amber", x: 10, y: 10, width: 220, height: 100 },
          { id: "vnote_dup", text: "Note 2", colorToken: "amber", x: 250, y: 10, width: 220, height: 100 },
        ],
      },
    });
    expect(saveARes.statusCode).toBe(200);
    expect(saveARes.json().view.frames).toHaveLength(2);
    expect(saveARes.json().view.notes).toHaveLength(2);

    const viewAFrameId = saveARes.json().view.frames[0].id as string;
    const viewANoteId = saveARes.json().view.notes[0].id as string;

    // View B tries to save using View A's frame/note IDs
    const saveBRes = await fastify.inject({
      method: "PUT",
      url: `/v1/system-design/projects/${projectId}/views/${viewB!.id}`,
      headers: AUTH,
      payload: {
        frames: [
          { id: viewAFrameId, frameKind: "custom", label: "Other Frame", colorToken: "blue", x: 0, y: 0, width: 320, height: 200 },
        ],
        notes: [
          { id: viewANoteId, text: "Other Note", colorToken: "amber", x: 10, y: 10, width: 220, height: 100 },
        ],
      },
    });
    expect(saveBRes.statusCode).toBe(200);
    expect(saveBRes.json().view.frames[0].id).not.toBe(viewAFrameId);
    expect(saveBRes.json().view.notes[0].id).not.toBe(viewANoteId);
  });
});
