import { afterEach, describe, expect, it } from "vitest";
import { buildErdApp, type ErdApp } from "../src/bootstrap.js";

const API_KEY = "test-erd-secret-key";
const AUTH = { authorization: `Bearer ${API_KEY}` };

let app: ErdApp | null = null;

afterEach(async () => {
  if (app) {
    await app.close();
    app = null;
  }
});

describe("ERD multi-conversation & harness session ID persistence — US2", () => {
  it("should persist multiple conversations per project with harnessSessionId, enforce strict cross-project isolation, and require confirmation to delete bound conversations", async () => {
    app = await buildErdApp({ stateDir: null, apiKey: API_KEY });
    const server = app.getHttpAdapter().getInstance();

    await server.inject({ method: "POST", url: "/v1/erd/projects", headers: AUTH, payload: { name: "Project A" } });
    await server.inject({ method: "POST", url: "/v1/erd/projects", headers: AUTH, payload: { name: "Project B" } });

    // Create 2 conversations in Project A with distinct harness session IDs
    const c1 = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/project-a/conversations",
      headers: AUTH,
      payload: {
        title: "Authentication Design",
        gatewaySessionId: "gw-a-1",
        harnessSessionId: "oc_harness_auth_001",
        agentId: "opencode",
        agentLabel: "OpenCode",
        status: "ready",
      },
    });
    expect(c1.statusCode).toBe(201);
    const convA1 = c1.json().conversation;
    expect(convA1.harnessSessionId).toBe("oc_harness_auth_001");
    expect(convA1.gatewaySessionId).toBe("gw-a-1");

    const c2 = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/project-a/conversations",
      headers: AUTH,
      payload: {
        title: "Billing & Invoices",
        gatewaySessionId: "gw-a-2",
        harnessSessionId: "oc_harness_billing_002",
        agentId: "opencode",
        agentLabel: "OpenCode",
        status: "ready",
      },
    });
    expect(c2.statusCode).toBe(201);
    const convA2 = c2.json().conversation;

    // Upsert by same gatewaySessionId updates existing record instead of duplicating
    const upsert = await server.inject({
      method: "POST",
      url: "/v1/erd/projects/project-a/conversations",
      headers: AUTH,
      payload: {
        title: "Auth Design Updated",
        gatewaySessionId: "gw-a-1",
        harnessSessionId: "oc_harness_auth_001",
      },
    });
    expect(upsert.statusCode).toBe(201);
    expect(upsert.json().conversation.id).toBe(convA1.id);
    expect(upsert.json().conversation.title).toBe("Auth Design Updated");

    // Create 1 conversation in Project B
    await server.inject({
      method: "POST",
      url: "/v1/erd/projects/project-b/conversations",
      headers: AUTH,
      payload: {
        title: "Analytics Warehouse",
        gatewaySessionId: "gw-b-1",
        harnessSessionId: "claude_analytics_999",
        agentId: "claude",
        agentLabel: "Claude Code",
        status: "ready",
      },
    });

    // Strict per-project isolation
    const listA = await server.inject({ method: "GET", url: "/v1/erd/projects/project-a/conversations", headers: AUTH });
    expect(listA.statusCode).toBe(200);
    expect(listA.json().conversations).toHaveLength(2);
    expect(listA.json().conversations.every((c: { projectId: string }) => c.projectId === "project-a")).toBe(true);

    // Cross-project patch must fail with 404
    const crossPatch = await server.inject({
      method: "PATCH",
      url: `/v1/erd/projects/project-b/conversations/${convA1.id}`,
      headers: AUTH,
      payload: { title: "Hijacked" },
    });
    expect(crossPatch.statusCode).toBe(404);

    // Bulk sidebar listing returns all 3 across projects
    const bulk = await server.inject({ method: "GET", url: "/v1/erd/conversations", headers: AUTH });
    expect(bulk.statusCode).toBe(200);
    expect(bulk.json().conversations).toHaveLength(3);

    // Archive hides from default list
    const archived = await server.inject({
      method: "PATCH",
      url: `/v1/erd/projects/project-a/conversations/${convA2.id}`,
      headers: AUTH,
      payload: { isArchived: true },
    });
    expect(archived.statusCode).toBe(200);
    const listAfterArchive = await server.inject({
      method: "GET",
      url: "/v1/erd/projects/project-a/conversations",
      headers: AUTH,
    });
    expect(listAfterArchive.json().conversations).toHaveLength(1);

    // Deleting a session-bound conversation requires confirm=true
    const unconfirmed = await server.inject({
      method: "DELETE",
      url: `/v1/erd/projects/project-a/conversations/${convA1.id}`,
      headers: AUTH,
    });
    expect(unconfirmed.statusCode).toBe(400);
    expect(unconfirmed.json()).toMatchObject({ ok: false, error: { code: "confirmation_required" } });

    const confirmed = await server.inject({
      method: "DELETE",
      url: `/v1/erd/projects/project-a/conversations/${convA1.id}?confirm=true`,
      headers: AUTH,
    });
    expect(confirmed.statusCode).toBe(200);
    expect(confirmed.json().deletedId).toBe(convA1.id);
  });
});
