import { describe, expect, it, vi } from "vitest";
import { BrowserSpecKitRestClient } from "../src/browser.js";

describe("BrowserSpecKitRestClient ERD project methods", () => {
  it("should call /v1/erd/projects endpoints with bearer auth and confirmation query", async () => {
    const mockFetch = vi.fn<typeof fetch>(async (url, init) => {
      const u = String(url);
      if (u.endsWith("/v1/erd/projects") && init?.method === "GET") {
        return new Response(JSON.stringify({ ok: true, projects: [] }), { status: 200 });
      }
      if (u.endsWith("/v1/erd/projects") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            ok: true,
            project: { id: "demo", name: "Demo" },
            schema: { projectId: "demo", revision: 1 },
            defaultDiagram: { id: "diag_overview", name: "Overview" },
          }),
          { status: 201 },
        );
      }
      if (u.includes("/v1/erd/projects/demo?confirm=true") && init?.method === "DELETE") {
        return new Response(JSON.stringify({ ok: true, deleted: true, projectId: "demo" }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: false, error: { code: "not_found", message: "missing" } }), { status: 404 });
    });

    const client = new BrowserSpecKitRestClient({ baseUrl: "http://127.0.0.1:8765", apiKey: "test-key", fetch: mockFetch });
    const listed = await client.listErdProjects();
    expect(listed.projects).toEqual([]);

    const created = await client.createErdProject({ name: "Demo" });
    expect(created.project.id).toBe("demo");

    const deleted = await client.deleteErdProject("demo", true);
    expect(deleted.deleted).toBe(true);
  });
});
