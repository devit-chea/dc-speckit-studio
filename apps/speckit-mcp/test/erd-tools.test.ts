import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ErdClient, SpecKitRestClient } from "@speckit-studio/client";
import { buildErdApp, type ErdApp } from "speckit-erd";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";

const TOKEN = "e".repeat(48);

let erdApp: ErdApp;
let erdBaseUrl: string;

async function connectMcp(opts: { readonly?: boolean } = {}) {
  // Intentionally point restClient at an unreachable URL so this test proves erd_* tools use erdClient directly!
  const restClient = new SpecKitRestClient({ baseUrl: "http://127.0.0.1:1", apiKey: TOKEN });
  const erdClient = new ErdClient({ baseUrl: erdBaseUrl, apiKey: TOKEN });
  const mcpServer = createMcpServer({ client: restClient, erdClient, readonly: opts.readonly });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcpClient = new Client({ name: "test-host", version: "1.0.0" });
  await Promise.all([mcpServer.connect(serverTransport), mcpClient.connect(clientTransport)]);
  return {
    mcpClient,
    close: async () => {
      await mcpClient.close();
      await mcpServer.close();
    },
  };
}

function parseToolJson(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as { type: string; text: string }[];
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

describe("ERD MCP Tools backed by apps/speckit-erd — US4", () => {
  beforeAll(async () => {
    erdApp = await buildErdApp({ stateDir: null, apiKey: TOKEN, port: 0 });
    await erdApp.listen(0, "127.0.0.1");
    erdBaseUrl = await erdApp.getUrl();
  });

  afterAll(async () => {
    await erdApp?.close();
  });

  it("should route all erd_* tools to apps/speckit-erd and link staged proposals to conversationId without mutating schema", async () => {
    const erdClient = new ErdClient({ baseUrl: erdBaseUrl, apiKey: TOKEN });
    const created = await erdClient.createErdProject({ name: "MCP Retail" });
    const pid = created.project.id;
    const conv = await erdClient.createErdConversation(pid, {
      title: "Invoices design",
      gatewaySessionId: "gw_mcp_1",
      harnessSessionId: "oc_mcp_1",
      agentId: "opencode",
      agentLabel: "OpenCode",
    });

    await erdClient.applyErdSchemaBatch(pid, {
      expectedRevision: 1,
      operations: [
        {
          op: "create_table",
          id: "tbl_users",
          name: "users",
          columns: [{ id: "col_u_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false }],
        },
      ],
    });

    const { mcpClient, close } = await connectMcp();
    try {
      const summary = parseToolJson(await mcpClient.callTool({ name: "erd_get_summary", arguments: { projectId: pid } }));
      expect((summary.project as { id: string }).id).toBe(pid);

      const search = parseToolJson(
        await mcpClient.callTool({ name: "erd_search_schema", arguments: { projectId: pid, query: "users" } }),
      );
      expect((search.hits as unknown[]).length).toBeGreaterThan(0);

      const hood = parseToolJson(
        await mcpClient.callTool({
          name: "erd_get_table_neighborhood",
          arguments: { projectId: pid, tableIdOrName: "users", hops: 1 },
        }),
      );
      expect((hood.neighborhood as { table: { name: string } }).table.name).toBe("users");

      const diags = parseToolJson(
        await mcpClient.callTool({ name: "erd_list_diagnostics", arguments: { projectId: pid } }),
      );
      expect(diags.summary).toBeDefined();

      const staged = parseToolJson(
        await mcpClient.callTool({
          name: "erd_propose_changes",
          arguments: {
            projectId: pid,
            title: "Add invoices",
            rationale: "Links invoices to users",
            conversationId: conv.conversation.id,
            sessionId: "gw_mcp_1",
            operations: [
              {
                op: "create_table",
                id: "tbl_invoices",
                name: "invoices",
                columns: [{ id: "col_i_id", name: "id", dataType: "uuid", isPrimaryKey: true, isNullable: false }],
              },
            ],
          },
        }),
      );
      const proposal = staged.proposal as { status: string; conversationId: string };
      expect(proposal.status).toBe("pending");
      expect(proposal.conversationId).toBe(conv.conversation.id);

      // Canonical schema MUST still have only 1 table (human-gated!)
      const check = await erdClient.getErdSchema(pid);
      expect(check.schema.tables).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it("should omit erd_propose_changes when speckit-mcp runs in readonly mode", async () => {
    const { mcpClient, close } = await connectMcp({ readonly: true });
    try {
      const tools = await mcpClient.listTools();
      const names = tools.tools.map((t) => t.name);
      expect(names).toContain("erd_get_summary");
      expect(names).not.toContain("erd_propose_changes");
    } finally {
      await close();
    }
  });
});
