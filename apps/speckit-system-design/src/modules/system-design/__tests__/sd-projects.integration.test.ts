import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";

const KEY = "sk_sd_test_projects_key";
const AUTH = { authorization: `Bearer ${KEY}` };

describe("US1: System Design Projects CRUD, isolation, duplication & confirmation guards", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  it("should create isolated projects with default views, duplicate without conversations, and require confirm=true on delete", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();

    const createA = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Global Payments", description: "Multi-region checkout" },
    });
    expect(createA.statusCode).toBe(201);
    const projectA = createA.json().project;
    expect(projectA.workspaceId).toBe(`sysdesign:${projectA.id}`);
    expect(createA.json().views).toHaveLength(2);

    const createB = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name: "Telemetry Pipeline" },
    });
    expect(createB.statusCode).toBe(201);
    const projectB = createB.json().project;

    // Add element + conversation to A, verify B stays completely isolated
    await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectA.id}/model/batch`,
      headers: AUTH,
      payload: {
        expectedRevision: 1,
        operations: [{ op: "create_element", key: "checkout_api", name: "Checkout API", kind: "container", subtype: "service" }],
      },
    });
    await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectA.id}/conversations`,
      headers: AUTH,
      payload: { title: "Payments Chat" },
    });

    const modelB = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectB.id}/model`,
      headers: AUTH,
    });
    expect(modelB.json().model.elements).toHaveLength(0);

    // Duplicate A -> clones elements/views, excludes conversations
    const dupRes = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectA.id}/duplicate`,
      headers: AUTH,
      payload: { name: "Global Payments v2" },
    });
    expect(dupRes.statusCode).toBe(201);
    const dupId = dupRes.json().project.id;
    expect(dupRes.json().model.elements).toHaveLength(1);
    const dupConvs = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${dupId}/conversations`,
      headers: AUTH,
    });
    expect(dupConvs.json().conversations).toHaveLength(0);

    // Delete preview + confirm=true gate
    const previewRes = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectA.id}/deletion-preview`,
      headers: AUTH,
    });
    expect(previewRes.statusCode).toBe(200);
    expect(previewRes.json().preview.counts.elements).toBe(1);

    const noConfirm = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${projectA.id}`,
      headers: AUTH,
    });
    expect(noConfirm.statusCode).toBe(400);
    expect(noConfirm.json().error.code).toBe("confirmation_required");

    const confirmed = await fastify.inject({
      method: "DELETE",
      url: `/v1/system-design/projects/${projectA.id}?confirm=true`,
      headers: AUTH,
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().deleted).toBe(true);

    // Project B and duplicate remain intact
    const listRes = await fastify.inject({ method: "GET", url: "/v1/system-design/projects", headers: AUTH });
    expect(listRes.json().projects.map((p: { id: string }) => p.id)).toEqual(
      expect.arrayContaining([projectB.id, dupId]),
    );
  });
});
