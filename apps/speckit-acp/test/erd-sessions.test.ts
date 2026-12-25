import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { RestProjectResolver } from "../src/projects.js";

describe("ACP ERD service resolution & harness session ID support — US2", () => {
  it("should default erdUrl to http://127.0.0.1:8768 and honor SPECKIT_ERD_URL", () => {
    expect(loadConfig({}).erdUrl).toBe("http://127.0.0.1:8768");
    expect(loadConfig({ SPECKIT_ERD_URL: "http://127.0.0.1:9999/" }).erdUrl).toBe("http://127.0.0.1:9999");
  });

  it("should resolve erd:<projectId> workspaces directly from speckit-erd /v1/erd/projects", async () => {
    const mockFetch = vi.fn<typeof fetch>(async (url) => {
      const target = String(url);
      if (target.startsWith("http://127.0.0.1:8768/v1/erd/projects")) {
        return new Response(
          JSON.stringify({
            ok: true,
            projects: [
              {
                id: "billing-core",
                name: "Billing Core",
                workspaceId: "erd:billing-core",
                workspacePath: "/tmp/erd-state/workspaces/billing-core",
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, projects: [], groups: [] }), { status: 200 });
    });

    const resolver = new RestProjectResolver("http://127.0.0.1:8765", mockFetch, "http://127.0.0.1:8768");
    const resolved = await resolver.resolve("test-token", "erd:billing-core");
    expect(resolved).toEqual({
      id: "erd:billing-core",
      path: "/tmp/erd-state/workspaces/billing-core",
      kind: "erd",
    });
  });
});
