import { afterEach, describe, expect, it, vi } from "vitest";
import { AcpGatewayClient } from "./gateway-client";

describe("AcpGatewayClient.listSessions", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("should build the right query string for live-only, includeHistory batch, and per-project requests", async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ sessions: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const client = new AcpGatewayClient("http://localhost:8788", "test-token");
    await client.listSessions();
    await client.listSessions(undefined, { includeHistory: true });
    await client.listSessions("erd:house-membership");

    expect(requestedUrls).toEqual([
      "http://localhost:8788/v1/acp/sessions",
      "http://localhost:8788/v1/acp/sessions?includeHistory=true",
      "http://localhost:8788/v1/acp/sessions?projectId=erd%3Ahouse-membership",
    ]);
  });

  it("should send optional intent in prompt payload and return accepted mode", async () => {
    const sentBodies: unknown[] = [];
    globalThis.fetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      sentBodies.push(init?.body ? JSON.parse(String(init.body)) : null);
      return new Response(JSON.stringify({ accepted: true, mode: "steer" }), {
        status: 202,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;

    const client = new AcpGatewayClient("http://localhost:8788", "test-token");
    const res = await client.prompt("sess-1", "Focus on tests", undefined, { autoTitle: true, intent: "steer" });
    expect(res).toEqual({ accepted: true, mode: "steer" });
    expect(sentBodies).toEqual([{ text: "Focus on tests", autoTitle: true, intent: "steer" }]);
  });

  it("should post to /v1/acp/agents/:agentId/upgrade when upgrading a registry harness", async () => {
    const calls: Array<{ url: string; method?: string; body: unknown }> = [];
    globalThis.fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(
        JSON.stringify({
          agent: {
            id: "codex-acp",
            label: "Codex ACP",
            description: "Codex",
            command: "/tmp/codex-acp",
            isAvailable: true,
            source: "registry",
            installedVersion: "0.5.0",
            latestVersion: "0.5.0",
            updateAvailable: false,
          },
          previousVersion: "0.4.2",
          currentVersion: "0.5.0",
          upgraded: true,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    }) as typeof fetch;

    const client = new AcpGatewayClient("http://localhost:8788", "test-token");
    const res = await client.upgradeRegistryAgent("codex-acp", { force: true });

    expect(res.upgraded).toBe(true);
    expect(res.previousVersion).toBe("0.4.2");
    expect(res.currentVersion).toBe("0.5.0");
    expect(calls).toEqual([
      {
        url: "http://localhost:8788/v1/acp/agents/codex-acp/upgrade",
        method: "POST",
        body: { force: true },
      },
    ]);
  });
});
