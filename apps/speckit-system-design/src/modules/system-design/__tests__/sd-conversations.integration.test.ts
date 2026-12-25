import { afterEach, describe, expect, it } from "vitest";
import { buildSystemDesignApp, type SystemDesignApp } from "../../../bootstrap.js";

const KEY = "sk_sd_test_conversations_key";
const AUTH = { authorization: `Bearer ${KEY}` };

describe("SdConversationsController & SdConversationService", () => {
  const apps: SystemDesignApp[] = [];

  afterEach(async () => {
    while (apps.length > 0) await apps.pop()!.close();
  });

  async function createProject(app: SystemDesignApp, name: string): Promise<string> {
    const fastify = app.getHttpAdapter().getInstance();
    const res = await fastify.inject({
      method: "POST",
      url: "/v1/system-design/projects",
      headers: AUTH,
      payload: { name },
    });
    expect(res.statusCode).toBe(201);
    return res.json().project.id as string;
  }

  it("should upsert idempotently when creating a conversation with an existing gatewaySessionId in the same project", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const projectId = await createProject(app, "Payments Architecture");

    const first = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
      payload: {
        title: "New Chat",
        defaultScope: "active_view",
        agentId: "claude-code",
        agentLabel: "Claude Code",
        gatewaySessionId: "gw_sess_dup_1",
      },
    });
    expect(first.statusCode).toBe(201);
    const firstConv = first.json().conversation;
    expect(firstConv.gatewaySessionId).toBe("gw_sess_dup_1");
    expect(firstConv.status).toBe("active");

    // Duplicate create for the same gatewaySessionId (e.g. concurrent onSessionSynced calls)
    const second = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
      payload: {
        title: "Design Payment Flow",
        defaultScope: "project_summary",
        agentId: "claude-code",
        agentLabel: "Claude Code",
        gatewaySessionId: "gw_sess_dup_1",
        harnessSessionId: "hr_sess_1",
      },
    });
    expect(second.statusCode).toBe(201);
    const secondConv = second.json().conversation;
    expect(secondConv.id).toBe(firstConv.id);
    expect(secondConv.title).toBe("Design Payment Flow");
    expect(secondConv.defaultScope).toBe("project_summary");
    expect(secondConv.harnessSessionId).toBe("hr_sess_1");

    // A stale duplicate with default title "New Chat" must not overwrite a real title
    const staleDup = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
      payload: {
        title: "New Chat",
        gatewaySessionId: "gw_sess_dup_1",
      },
    });
    expect(staleDup.statusCode).toBe(201);
    expect(staleDup.json().conversation.id).toBe(firstConv.id);
    expect(staleDup.json().conversation.title).toBe("Design Payment Flow");

    // Only one conversation row exists
    const list = await fastify.inject({
      method: "GET",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().conversations).toHaveLength(1);
  });

  it("should normalize blank gatewaySessionId values to null without hitting unique constraint errors", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const projectId = await createProject(app, "Blank Session Project");

    const first = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
      payload: { title: "Draft 1", gatewaySessionId: "   " },
    });
    expect(first.statusCode).toBe(201);
    expect(first.json().conversation.gatewaySessionId).toBeNull();
    expect(first.json().conversation.status).toBe("draft");

    const second = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectId}/conversations`,
      headers: AUTH,
      payload: { title: "Draft 2", gatewaySessionId: "" },
    });
    expect(second.statusCode).toBe(201);
    expect(second.json().conversation.gatewaySessionId).toBeNull();
    expect(second.json().conversation.id).not.toBe(first.json().conversation.id);
  });

  it("should return 409 conflict when binding a gatewaySessionId already owned by another project or conversation", async () => {
    const app = await buildSystemDesignApp({ stateDir: null, apiKey: KEY });
    apps.push(app);
    const fastify = app.getHttpAdapter().getInstance();
    const projectA = await createProject(app, "Project A");
    const projectB = await createProject(app, "Project B");

    const convA = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectA}/conversations`,
      headers: AUTH,
      payload: { title: "A Chat", gatewaySessionId: "gw_shared_1" },
    });
    expect(convA.statusCode).toBe(201);

    // Cross-project collision on create -> 409 instead of 500
    const crossCreate = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectB}/conversations`,
      headers: AUTH,
      payload: { title: "B Chat", gatewaySessionId: "gw_shared_1" },
    });
    expect(crossCreate.statusCode).toBe(409);
    expect(crossCreate.json().error.code).toBe("gateway_session_conflict");

    // Collision on PATCH -> 409 instead of 500
    const convA2 = await fastify.inject({
      method: "POST",
      url: `/v1/system-design/projects/${projectA}/conversations`,
      headers: AUTH,
      payload: { title: "A Draft" },
    });
    expect(convA2.statusCode).toBe(201);

    const conflictingPatch = await fastify.inject({
      method: "PATCH",
      url: `/v1/system-design/projects/${projectA}/conversations/${convA2.json().conversation.id}`,
      headers: AUTH,
      payload: { gatewaySessionId: "gw_shared_1" },
    });
    expect(conflictingPatch.statusCode).toBe(409);
    expect(conflictingPatch.json().error.code).toBe("gateway_session_conflict");
  });
});
