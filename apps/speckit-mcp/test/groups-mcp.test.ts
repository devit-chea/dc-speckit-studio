import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SpecKitRestClient } from "@speckit-studio/client";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp, loadConfig, type App } from "speckit-rest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";

const TOKEN = "g".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "..", "..", "speckit-rest", "test", "fixtures", "fake-specify.mjs");

let tmp: string;
let repoDir: string;
let restApp: App;
let baseUrl: string;

async function connectMcp(opts: { readonly?: boolean } = {}) {
  const restClient = new SpecKitRestClient({ baseUrl, apiKey: TOKEN });
  const mcpServer = createMcpServer({ client: restClient, readonly: opts.readonly });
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

beforeAll(async () => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-mcp-groups-")));
  repoDir = path.join(tmp, "plain-repo");
  fs.mkdirSync(repoDir, { recursive: true });
  fs.writeFileSync(path.join(repoDir, "README.md"), "# Plain\n");
  fs.chmodSync(FAKE, 0o755);

  const config = loadConfig({}, { roots: [], stateDir: path.join(tmp, "state"), specifyBin: FAKE, port: 0 });
  restApp = await buildApp({ config, apiKeys: TOKEN, specifyVersion: "1.4.6" });
  await restApp.listen(0, "127.0.0.1");
  baseUrl = await restApp.getUrl();
});

afterAll(async () => {
  await restApp.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("speckit-mcp Project Groups tools (US3)", () => {
  it("exposes group read/write tools by default and omits write tools in readonly mode", async () => {
    const rw = await connectMcp({ readonly: false });
    const ro = await connectMcp({ readonly: true });
    try {
      const rwNames = (await rw.mcpClient.listTools()).tools.map((t) => t.name);
      const roNames = (await ro.mcpClient.listTools()).tools.map((t) => t.name);

      for (const name of [
        "speckit_list_groups",
        "speckit_get_group",
        "speckit_create_group",
        "speckit_delete_group",
        "speckit_link_group_member",
        "speckit_unlink_group_member",
        "speckit_init_group_specify",
        "speckit_sync_group_skill",
      ]) {
        expect(rwNames).toContain(name);
      }

      expect(roNames).toContain("speckit_list_groups");
      expect(roNames).toContain("speckit_get_group");
      for (const writeName of [
        "speckit_create_group",
        "speckit_delete_group",
        "speckit_link_group_member",
        "speckit_unlink_group_member",
        "speckit_init_group_specify",
        "speckit_sync_group_skill",
      ]) {
        expect(roNames).not.toContain(writeName);
      }
    } finally {
      await rw.close();
      await ro.close();
    }
  });

  it("creates, links, initializes .specify, unlinks, and deletes a group via MCP tools", async () => {
    const rw = await connectMcp({ readonly: false });
    try {
      const created = parseToolJson(
        await rw.mcpClient.callTool({ name: "speckit_create_group", arguments: { name: "MCP Stack", id: "mcp-stack" } }),
      );
      expect((created.group as { id: string }).id).toBe("mcp-stack");

      const linked = parseToolJson(
        await rw.mcpClient.callTool({
          name: "speckit_link_group_member",
          arguments: { groupId: "mcp-stack", path: repoDir, alias: "lib" },
        }),
      );
      expect((linked.member as { alias: string }).alias).toBe("lib");

      const inited = parseToolJson(
        await rw.mcpClient.callTool({ name: "speckit_init_group_specify", arguments: { groupId: "mcp-stack" } }),
      );
      expect((inited.group as { initialized: boolean }).initialized).toBe(true);

      const synced = parseToolJson(
        await rw.mcpClient.callTool({ name: "speckit_sync_group_skill", arguments: { groupId: "mcp-stack" } }),
      );
      expect(synced.ok).toBe(true);
      expect((synced.group as { skill?: { status: string } }).skill?.status).toBe("synced");

      const listed = parseToolJson(await rw.mcpClient.callTool({ name: "speckit_list_groups", arguments: {} }));
      expect((listed.groups as Array<{ id: string }>).map((g) => g.id)).toContain("mcp-stack");

      const unlinked = parseToolJson(
        await rw.mcpClient.callTool({
          name: "speckit_unlink_group_member",
          arguments: { groupId: "mcp-stack", alias: "lib" },
        }),
      );
      expect(unlinked.unlinked).toBe(true);

      const deleted = parseToolJson(
        await rw.mcpClient.callTool({ name: "speckit_delete_group", arguments: { groupId: "mcp-stack" } }),
      );
      expect(deleted.deleted).toBe(true);
      expect(fs.existsSync(path.join(repoDir, "README.md"))).toBe(true);
    } finally {
      await rw.close();
    }
  });
});
