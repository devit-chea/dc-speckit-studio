import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { SpecKitRestClient } from "@speckit-studio/client";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildApp, loadConfig, type App } from "speckit-rest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/server.js";

const TOKEN = "m".repeat(48);
const FAKE = path.resolve(import.meta.dirname, "..", "..", "speckit-rest", "test", "fixtures", "fake-specify.mjs");

let tmp: string;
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
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-mcp-")));
  const proj = path.join(tmp, "app");
  fs.mkdirSync(path.join(proj, ".specify", "memory"), { recursive: true });
  fs.mkdirSync(path.join(proj, "specs", "001-auth"), { recursive: true });
  fs.writeFileSync(path.join(proj, ".specify", "feature.json"), JSON.stringify({ feature_directory: "specs/001-auth" }));
  fs.writeFileSync(path.join(proj, ".specify", "memory", "constitution.md"), "# Original\n");
  fs.writeFileSync(path.join(proj, "specs", "001-auth", "spec.md"), "# Auth Spec\n");
  fs.writeFileSync(
    path.join(proj, "package.json"),
    JSON.stringify({ name: "app", scripts: { test: "node -e \"console.log('mcp-verify-ok')\"" } }),
  );

  fs.chmodSync(FAKE, 0o755);

  const config = loadConfig({}, { roots: [tmp], specifyBin: FAKE, port: 0 });
  restApp = await buildApp({ config, apiKeys: TOKEN, specifyVersion: "1.4.6" });
  await restApp.listen(0, "127.0.0.1");
  baseUrl = await restApp.getUrl();
});

afterAll(async () => {
  await restApp.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("speckit-mcp full read/write server", () => {
  it("exposes read+write tools by default and omits all write tools in readonly mode", async () => {
    const rw = await connectMcp({ readonly: false });
    const ro = await connectMcp({ readonly: true });
    try {
      const rwNames = (await rw.mcpClient.listTools()).tools.map((t) => t.name);
      const roNames = (await ro.mcpClient.listTools()).tools.map((t) => t.name);

      expect(rwNames).toContain("speckit_register_project");
      expect(rwNames).toContain("speckit_unregister_project");
      expect(rwNames).toContain("speckit_sdd_run");
      expect(rwNames).toContain("speckit_feature_file_write");
      expect(rwNames).toContain("speckit_verify_run");

      expect(roNames).toContain("speckit_sdd_status");
      expect(roNames).not.toContain("speckit_register_project");
      expect(roNames).not.toContain("speckit_unregister_project");
      expect(roNames).not.toContain("speckit_sdd_run");
      expect(roNames).not.toContain("speckit_feature_file_write");
      expect(roNames).not.toContain("speckit_verify_run");
    } finally {
      await rw.close();
      await ro.close();
    }
  });

  it("serves MCP resources for projects, status, constitution, and feature files", async () => {
    const { mcpClient, close } = await connectMcp();
    try {
      const projs = await mcpClient.readResource({ uri: "speckit://projects" });
      expect(JSON.parse((projs.contents[0] as { text: string }).text).projects[0].id).toBe("app");

      const status = await mcpClient.readResource({ uri: "speckit://projects/app/status" });
      expect(JSON.parse((status.contents[0] as { text: string }).text).activeFeature).toBe("001-auth");

      const cons = await mcpClient.readResource({ uri: "speckit://projects/app/constitution" });
      expect((cons.contents[0] as { text: string }).text).toContain("# Original");

      const spec = await mcpClient.readResource({ uri: "speckit://projects/app/features/001-auth/files/spec.md" });
      expect((spec.contents[0] as { text: string }).text).toContain("# Auth Spec");
    } finally {
      await close();
    }
  });

  it("performs end-to-end read & write SDD, session, bug, config, verify, and CLI operations", async () => {
    const { mcpClient, close } = await connectMcp();
    try {
      // Server info
      const info = parseToolJson(await mcpClient.callTool({ name: "speckit_server_info", arguments: {} }));
      expect(info.specifyVersion).toBe("1.4.6");

      // Write & read constitution + feature file
      await mcpClient.callTool({ name: "speckit_constitution_write", arguments: { projectId: "app", content: "# TDD Always\n" } });
      const c = parseToolJson(await mcpClient.callTool({ name: "speckit_constitution_read", arguments: { projectId: "app" } }));
      expect(c.content).toBe("# TDD Always\n");

      await mcpClient.callTool({
        name: "speckit_feature_file_write",
        arguments: { projectId: "app", feature: "001-auth", filePath: "plan.md", content: "# Plan\n" },
      });
      const plan = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_feature_file_read",
          arguments: { projectId: "app", feature: "001-auth", filePath: "plan.md" },
        }),
      );
      expect(plan.content).toBe("# Plan\n");

      // Dispatch SDD command & wait for job completion
      const run = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_sdd_run",
          arguments: { projectId: "app", command: "plan", args: "Use Fastify", feature: "001-auth", wait: true },
        }),
      );
      expect(run.status).toBe("succeeded");

      // Multi-turn session
      const s1 = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_session_create",
          arguments: { projectId: "app", command: "speckit.clarify", message: "Check auth", sync: true },
        }),
      );
      const sessionId = (s1.session as { id: string }).id;
      const s2 = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_session_reply",
          arguments: { projectId: "app", sessionId, message: "Use JWT", sync: true },
        }),
      );
      expect((s2.session as { turns: unknown[] }).turns).toHaveLength(4);

      // Bugs & Hooks
      await mcpClient.callTool({
        name: "speckit_bug_file_write",
        arguments: { projectId: "app", slug: "crash-1", filePath: "assessment.md", content: "# Crash\n" },
      });
      const bugs = parseToolJson(await mcpClient.callTool({ name: "speckit_bugs_list", arguments: { projectId: "app" } }));
      expect((bugs.bugs as { slug: string }[])[0]!.slug).toBe("crash-1");

      await mcpClient.callTool({ name: "speckit_hooks_write", arguments: { projectId: "app", content: "hooks: {}\n" } });
      const hooks = parseToolJson(await mcpClient.callTool({ name: "speckit_hooks_read", arguments: { projectId: "app" } }));
      expect(hooks.content).toBe("hooks: {}\n");

      // Verify runner
      const vRun = parseToolJson(
        await mcpClient.callTool({ name: "speckit_verify_run", arguments: { projectId: "app", target: "test", wait: true } }),
      );
      expect(vRun.status).toBe("succeeded");
      expect((vRun.result as { stdout: string }).stdout).toContain("mcp-verify-ok");

      // Generic CLI call
      const cliRes = parseToolJson(
        await mcpClient.callTool({ name: "speckit_cli_call", arguments: { method: "GET", path: "/v1/projects/app/extensions" } }),
      );
      expect(cliRes.ok).toBe(true);

      // Structured tool error on 404
      const missing = await mcpClient.callTool({
        name: "speckit_feature_file_read",
        arguments: { projectId: "app", feature: "001-auth", filePath: "nope.md" },
      });
      expect(missing.isError).toBe(true);
      expect(parseToolJson(missing).error).toMatchObject({ status: 404, code: "not_found" });
    } finally {
      await close();
    }
  });

  it("registers and unregisters projects by full path, strictly validating .specify at root", async () => {
    const extRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-mcp-ext-")));
    const invalidDir = path.join(extRoot, "no-specify");
    const validDir = path.join(extRoot, "valid-repo");
    fs.mkdirSync(path.join(invalidDir, "nested", ".specify"), { recursive: true });
    fs.mkdirSync(path.join(validDir, ".specify"), { recursive: true });

    const { mcpClient, close } = await connectMcp();
    try {
      const rejected = await mcpClient.callTool({
        name: "speckit_register_project",
        arguments: { path: invalidDir },
      });
      expect(rejected.isError).toBe(true);
      expect(parseToolJson(rejected).error).toMatchObject({ status: 422, code: "missing_specify_dir" });

      const registered = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_register_project",
          arguments: { path: validDir, id: "ext-mcp" },
        }),
      );
      expect(registered.created).toBe(true);
      expect(registered.project).toMatchObject({ id: "ext-mcp", path: validDir, source: "registered" });

      const removed = parseToolJson(
        await mcpClient.callTool({
          name: "speckit_unregister_project",
          arguments: { projectId: "ext-mcp" },
        }),
      );
      expect(removed.unregistered).toBe("ext-mcp");
      expect(fs.existsSync(path.join(validDir, ".specify"))).toBe(true);
    } finally {
      await close();
      fs.rmSync(extRoot, { recursive: true, force: true });
    }
  });
});
