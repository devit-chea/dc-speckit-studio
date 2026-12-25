import { agent, methods, PROTOCOL_VERSION, type McpServer } from "@agentclientprotocol/sdk";
import { describe, expect, it, vi } from "vitest";
import type { AgentSpec } from "../agents.js";
import { loadConfig } from "../config.js";
import { RestProjectResolver } from "../projects.js";
import { openRegistryDatabase } from "../registry/database.js";
import { SessionRegistry } from "../registry/session-registry.js";
import type { AgentConnector } from "../session.js";
import { SessionManager } from "../sessions.js";

const FAKE_SPEC: AgentSpec = {
  id: "fake",
  label: "Fake Agent",
  description: "",
  command: "fake",
  args: [],
};

describe("ACP System Design Workspace Integration — T040", () => {
  it("should default systemDesignUrl to http://127.0.0.1:8769 and honor SPECKIT_SYSTEM_DESIGN_URL", () => {
    expect(loadConfig({}).systemDesignUrl).toBe("http://127.0.0.1:8769");
    expect(loadConfig({ SPECKIT_SYSTEM_DESIGN_URL: "http://127.0.0.1:9769///" }).systemDesignUrl).toBe(
      "http://127.0.0.1:9769",
    );
  });

  it("should resolve sysdesign:<id> workspaces from speckit-system-design /v1/system-design/projects", async () => {
    const requestedHeaders: Record<string, string | null> = {};
    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      const target = String(url);
      if (target.startsWith("http://127.0.0.1:8769/v1/system-design/projects")) {
        requestedHeaders.authorization = new Headers(init?.headers).get("authorization");
        return new Response(
          JSON.stringify({
            ok: true,
            projects: [
              {
                id: "payments-arch",
                name: "Payments Architecture",
                workspaceId: "sysdesign:payments-arch",
                workspacePath: "/tmp/sd-state/workspaces/payments-arch",
              },
              {
                id: "checkout-core",
                name: "Checkout Core",
                workspacePath: "/tmp/sd-state/workspaces/checkout-core",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          ok: true,
          projects: [{ id: "demo-app", path: "/tmp/demo-app" }],
          groups: [],
        }),
        { status: 200 },
      );
    });

    const resolver = new RestProjectResolver(
      "http://127.0.0.1:8765",
      mockFetch,
      "http://127.0.0.1:8768",
      "http://127.0.0.1:8769",
    );

    const explicit = await resolver.resolve("sd-token", "sysdesign:payments-arch");
    expect(explicit).toEqual({
      id: "sysdesign:payments-arch",
      path: "/tmp/sd-state/workspaces/payments-arch",
      kind: "system-design",
    });

    const fallbackId = await resolver.resolve("sd-token", "sysdesign:checkout-core");
    expect(fallbackId).toEqual({
      id: "sysdesign:checkout-core",
      path: "/tmp/sd-state/workspaces/checkout-core",
      kind: "system-design",
    });

    expect(requestedHeaders.authorization).toBe("Bearer sd-token");
  });

  it("should fall back non-fatally when speckit-system-design is offline or returns an HTTP error", async () => {
    const offlineFetch = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.startsWith("http://127.0.0.1:8769/v1/system-design/projects")) {
        throw new Error("ECONNREFUSED");
      }
      return new Response(
        JSON.stringify({
          ok: true,
          projects: [{ id: "regular-app", path: "/tmp/regular-app" }],
          groups: [],
        }),
        { status: 200 },
      );
    });

    const offlineResolver = new RestProjectResolver(
      "http://127.0.0.1:8765",
      offlineFetch,
      undefined,
      "http://127.0.0.1:8769",
    );
    const visibleOffline = await offlineResolver.listVisible("token-1");
    expect(visibleOffline).toEqual([{ id: "regular-app", path: "/tmp/regular-app" }]);

    const errorFetch = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.startsWith("http://127.0.0.1:8769/v1/system-design/projects")) {
        return new Response("service unavailable", { status: 503 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          projects: [{ id: "regular-app", path: "/tmp/regular-app" }],
          groups: [],
        }),
        { status: 200 },
      );
    });

    const errorResolver = new RestProjectResolver(
      "http://127.0.0.1:8765",
      errorFetch,
      undefined,
      "http://127.0.0.1:8769",
    );
    const visibleError = await errorResolver.listVisible("token-2");
    expect(visibleError).toEqual([{ id: "regular-app", path: "/tmp/regular-app" }]);
  });

  it("should pass SPECKIT_SYSTEM_DESIGN_URL in host and sandboxed MCP server environments", async () => {
    const capturedMcpServers: McpServer[][] = [];
    const connector: AgentConnector = () => ({
      kind: "in-process",
      agent: agent({ name: "sd-test-agent" })
        .onRequest(methods.agent.initialize, () => ({
          protocolVersion: PROTOCOL_VERSION,
          agentCapabilities: { loadSession: true },
          agentInfo: { name: "sd-test-agent", version: "1.0.0" },
        }))
        .onRequest(methods.agent.session.new, (ctx) => {
          capturedMcpServers.push(ctx.params.mcpServers ?? []);
          return { sessionId: "agent-sess-1" };
        }),
      dispose: () => {},
    });

    const config = loadConfig(
      {
        SPECKIT_REST_URL: "http://127.0.0.1:8765",
        SPECKIT_ERD_URL: "http://127.0.0.1:8768",
        SPECKIT_SYSTEM_DESIGN_URL: "http://127.0.0.1:9769",
      },
      {
        stateDir: null,
        mcpCliPath: "/fake/speckit-mcp/dist/cli.js",
      },
    );

    const db = openRegistryDatabase(null);
    const registry = new SessionRegistry(db.db);
    const sessions = new SessionManager(
      config,
      connector,
      registry,
      new Map([[FAKE_SPEC.id, FAKE_SPEC]]),
      () => {},
    );

    try {
      const run = await sessions.create({
        spec: FAKE_SPEC,
        projectId: "sysdesign:payments-arch",
        workspaceKind: "system-design",
        cwd: "/tmp/sd-state/workspaces/payments-arch",
        token: "caller-token-123",
        hasSpeckitTools: true,
      });

      expect(run.summary().workspaceKind).toBe("system-design");
      expect(capturedMcpServers).toHaveLength(1);
      const hostMcp = capturedMcpServers[0]?.[0];
      expect(hostMcp && "env" in hostMcp ? hostMcp.env : []).toContainEqual({
        name: "SPECKIT_SYSTEM_DESIGN_URL",
        value: "http://127.0.0.1:9769",
      });

      // Verify sandboxed MCP env rewrites loopback to host.docker.internal
      const sandboxServers = (
        sessions as unknown as { sandboxMcpServers(apiKey: string): McpServer[] }
      ).sandboxMcpServers("caller-token-123");
      const sandboxMcp = sandboxServers[0];
      expect(sandboxMcp && "env" in sandboxMcp ? sandboxMcp.env : []).toContainEqual({
        name: "SPECKIT_SYSTEM_DESIGN_URL",
        value: "http://host.docker.internal:9769",
      });
    } finally {
      sessions.closeAll();
      db.close();
    }
  });
});
