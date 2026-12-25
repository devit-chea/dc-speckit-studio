import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { AcpDelegationClient, SpecKitRestClient } from "@speckit-studio/client";
import { describe, expect, it, vi } from "vitest";
import { createMcpServer } from "../server.js";

const TOKEN = "e".repeat(48);
const PARENT_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const TASK_ID = "33333333-3333-4333-8333-333333333333";

describe("speckit-mcp cross-harness delegation tools", () => {
  function createMockAcpClient() {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url: target, body });

      if (method === "GET" && target.includes("/v1/acp/agents")) {
        return new Response(
          JSON.stringify({
            agents: [
              {
                id: "codex",
                label: "Codex",
                description: "OpenAI Codex",
                command: "codex-acp",
                isAvailable: true,
                canSandbox: true,
                supportsSteering: true,
                launchOptions: [],
              },
            ],
            hasSpeckitTools: true,
          }),
          { status: 200 },
        );
      }

      if (method === "POST" && target.endsWith("/v1/acp/delegations")) {
        return new Response(
          JSON.stringify({
            task: {
              taskId: TASK_ID,
              parentSessionId: PARENT_SESSION_ID,
              childSessionId: "22222222-2222-4222-8222-222222222222",
              projectId: "demo-proj",
              agentId: "codex",
              agentLabel: "Codex",
              title: "Review PR",
              role: "review",
              status: "running",
              workState: "working",
              summary: null,
              error: null,
              createdAt: "2026-12-19T07:00:00.000Z",
              completedAt: null,
            },
          }),
          { status: 201 },
        );
      }

      if (method === "GET" && target.endsWith(`/v1/acp/delegations/${TASK_ID}`)) {
        return new Response(
          JSON.stringify({
            task: {
              taskId: TASK_ID,
              parentSessionId: PARENT_SESSION_ID,
              childSessionId: "22222222-2222-4222-8222-222222222222",
              projectId: "demo-proj",
              agentId: "codex",
              agentLabel: "Codex",
              title: "Review PR",
              role: "review",
              status: "completed",
              workState: "result_available",
              summary: "All checks look good.",
              error: null,
              createdAt: "2026-12-19T07:00:00.000Z",
              completedAt: "2026-12-19T07:00:05.000Z",
            },
          }),
          { status: 200 },
        );
      }

      if (method === "POST" && target.endsWith(`/v1/acp/delegations/${TASK_ID}/cancel`)) {
        return new Response(
          JSON.stringify({
            result: {
              taskId: TASK_ID,
              childSessionId: "22222222-2222-4222-8222-222222222222",
              status: "cancelled",
              cancelled: true,
            },
          }),
          { status: 200 },
        );
      }

      return new Response(JSON.stringify({ error: { code: "not_found", message: "Not found" } }), { status: 404 });
    });

    return {
      calls,
      acpClient: new AcpDelegationClient({
        baseUrl: "http://127.0.0.1:8766",
        apiKey: TOKEN,
        fetchImpl: mockFetch,
      }),
    };
  }

  async function connectServer(readonly = false) {
    const { acpClient, calls } = createMockAcpClient();
    const restClient = new SpecKitRestClient({ baseUrl: "http://127.0.0.1:8765", apiKey: TOKEN });
    const server = createMcpServer({
      client: restClient,
      acpClient,
      parentSessionId: PARENT_SESSION_ID,
      readonly,
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const mcpClient = new Client({ name: "delegation-test", version: "1.0.0" });
    await Promise.all([server.connect(serverTransport), mcpClient.connect(clientTransport)]);
    return { mcpClient, calls };
  }

  it("exposes orchestrator_capabilities, delegate_task, task_status, and task_cancel in read-write mode", async () => {
    const { mcpClient, calls } = await connectServer(false);
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("orchestrator_capabilities");
    expect(names).toContain("delegate_task");
    expect(names).toContain("task_status");
    expect(names).toContain("task_cancel");

    const capsRes = await mcpClient.callTool({ name: "orchestrator_capabilities", arguments: {} });
    const caps = JSON.parse((capsRes.content as Array<{ text: string }>)[0]!.text);
    expect(caps.harnesses[0].agentId).toBe("codex");

    const delRes = await mcpClient.callTool({
      name: "delegate_task",
      arguments: {
        task: "Review PR",
        target: { agentId: "codex" },
        role: "review",
        mode: "async",
      },
    });
    const delegated = JSON.parse((delRes.content as Array<{ text: string }>)[0]!.text);
    expect(delegated.taskId).toBe(TASK_ID);
    expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/v1/acp/delegations"))?.body).toMatchObject({
      parentSessionId: PARENT_SESSION_ID,
      target: { agentId: "codex" },
    });

    const statusRes = await mcpClient.callTool({ name: "task_status", arguments: { taskId: TASK_ID } });
    const status = JSON.parse((statusRes.content as Array<{ text: string }>)[0]!.text);
    expect(status.summary).toBe("All checks look good.");

    const cancelRes = await mcpClient.callTool({ name: "task_cancel", arguments: { taskId: TASK_ID } });
    const cancelled = JSON.parse((cancelRes.content as Array<{ text: string }>)[0]!.text);
    expect(cancelled.cancelled).toBe(true);
  });

  it("omits delegate_task and task_cancel in readonly mode while keeping read-only tools", async () => {
    const { mcpClient } = await connectServer(true);
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name);
    expect(names).toContain("orchestrator_capabilities");
    expect(names).toContain("task_status");
    expect(names).not.toContain("delegate_task");
    expect(names).not.toContain("task_cancel");
  });

  it("decodes JSON-stringified target, nested options, and bare agentId shorthand while advertising an object schema", async () => {
    const { mcpClient, calls } = await connectServer(false);
    const { tools } = await mcpClient.listTools();
    const delegateTool = tools.find((t) => t.name === "delegate_task");
    const targetSchema = (delegateTool?.inputSchema?.properties as Record<string, { type?: string }> | undefined)?.target;
    expect(targetSchema?.type).toBe("object");

    const stringifiedRes = await mcpClient.callTool({
      name: "delegate_task",
      arguments: {
        task: "Inspect lint rules",
        target: JSON.stringify({
          agentId: "Codex",
          configOptions: JSON.stringify({ model: "gpt-5" }),
          launchOptions: JSON.stringify({ skipPermissions: true }),
        }),
        timeoutMs: "15000",
        mode: "async",
      },
    });
    expect(stringifiedRes.isError).not.toBe(true);
    const firstDelegateCall = calls.find((c) => c.method === "POST" && c.url.endsWith("/v1/acp/delegations"));
    expect(firstDelegateCall?.body).toMatchObject({
      task: "Inspect lint rules",
      timeoutMs: 15000,
      target: {
        agentId: "codex",
        configOptions: { model: "gpt-5" },
        launchOptions: { skipPermissions: true },
      },
    });

    const bareRes = await mcpClient.callTool({
      name: "delegate_task",
      arguments: {
        task: "Quick check",
        target: "codex",
      },
    });
    expect(bareRes.isError).not.toBe(true);
    const postCalls = calls.filter((c) => c.method === "POST" && c.url.endsWith("/v1/acp/delegations"));
    expect(postCalls[1]?.body).toMatchObject({
      task: "Quick check",
      target: { agentId: "codex" },
    });
  });
});
