import { describe, expect, it, vi } from "vitest";
import { BrowserErdClient, SpecKitRestError } from "../src/browser.js";

describe("BrowserErdClient — conversation & custom baseUrl contract", () => {
  it("should target configured baseUrl with Bearer auth and call ERD conversation endpoints", async () => {
    const calls: Array<{ url: string; method: string; auth: string | null; body?: string }> = [];
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("authorization"),
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (url.endsWith("/v1/erd/conversations")) {
        return new Response(JSON.stringify({ ok: true, conversations: [] }), { status: 200 });
      }
      if (url.endsWith("/v1/erd/projects/demo/conversations") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            ok: true,
            conversation: {
              id: "conv_1",
              projectId: "demo",
              gatewaySessionId: "gw_1",
              harnessSessionId: "oc_1",
              agentId: "opencode",
              agentLabel: "OpenCode",
              title: "Auth",
              defaultScope: "active_diagram",
              status: "ready",
              isArchived: false,
              lastActivityAt: "2026-12-06T00:00:00.000Z",
              createdAt: "2026-12-06T00:00:00.000Z",
              updatedAt: "2026-12-06T00:00:00.000Z",
            },
          }),
          { status: 201 },
        );
      }
      return new Response(
        JSON.stringify({ ok: false, error: { code: "conversation_not_found", message: "Not found" } }),
        { status: 404 },
      );
    });

    const client = new BrowserErdClient({
      baseUrl: "http://127.0.0.1:8768/",
      apiKey: "secret-key",
      fetch: mockFetch,
    });

    const all = await client.listAllErdConversations();
    expect(all.conversations).toEqual([]);

    const created = await client.createErdConversation("demo", {
      title: "Auth",
      gatewaySessionId: "gw_1",
      harnessSessionId: "oc_1",
    });
    expect(created.conversation.harnessSessionId).toBe("oc_1");

    await expect(client.deleteErdConversation("demo", "missing", true)).rejects.toMatchObject({
      name: SpecKitRestError.name,
      status: 404,
      code: "conversation_not_found",
    });

    expect(calls[0]).toMatchObject({
      url: "http://127.0.0.1:8768/v1/erd/conversations",
      method: "GET",
      auth: "Bearer secret-key",
    });
    expect(calls[1]).toMatchObject({
      url: "http://127.0.0.1:8768/v1/erd/projects/demo/conversations",
      method: "POST",
      auth: "Bearer secret-key",
    });
  });

  it("should call whole-project archive export, preview, standalone import, and in-place archive import endpoints", async () => {
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];
    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      calls.push({ url, method: init?.method ?? "GET", body });

      if (url.endsWith("/v1/erd/projects/demo/archive") && (init?.method ?? "GET") === "GET") {
        return new Response(
          JSON.stringify({
            ok: true,
            filename: "demo-20261214.erdproj.json",
            mimeType: "application/json",
            archive: { format: "speckit-erd-project-archive", archiveVersion: 1, schemaVersion: 1 },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/erd/projects/import/preview") && init?.method === "POST") {
        return new Response(JSON.stringify({ ok: true, preview: { valid: true } }), { status: 200 });
      }
      if (url.endsWith("/v1/erd/projects/import") && init?.method === "POST") {
        return new Response(JSON.stringify({ ok: true, project: { id: "demo-2" }, diagrams: [], warnings: [] }), {
          status: 201,
        });
      }
      if (url.endsWith("/v1/erd/projects/demo/archive/import") && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            ok: true,
            project: { id: "demo" },
            revision: 3,
            diagrams: [],
            checkpointSnapshotId: "snap_1",
            warnings: [],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: false, error: { code: "not_found", message: "Unexpected" } }), {
        status: 404,
      });
    });

    const client = new BrowserErdClient({
      baseUrl: "http://127.0.0.1:8768",
      apiKey: "secret-key",
      fetch: mockFetch,
    });

    const exported = await client.exportErdProjectArchive("demo");
    expect(exported.filename).toBe("demo-20261214.erdproj.json");

    const preview = await client.previewErdProjectImport({ content: "{}", name: "Imported" });
    expect(preview.preview.valid).toBe(true);

    const created = await client.importErdProject({ content: "{}", name: "Imported" });
    expect(created.project.id).toBe("demo-2");

    const replaced = await client.importErdArchiveIntoProject("demo", {
      content: "{}",
      mode: "replace",
      expectedRevision: 2,
      confirmDestructive: true,
    });
    expect(replaced.checkpointSnapshotId).toBe("snap_1");

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      "GET http://127.0.0.1:8768/v1/erd/projects/demo/archive",
      "POST http://127.0.0.1:8768/v1/erd/projects/import/preview",
      "POST http://127.0.0.1:8768/v1/erd/projects/import",
      "POST http://127.0.0.1:8768/v1/erd/projects/demo/archive/import",
    ]);
  });
});
