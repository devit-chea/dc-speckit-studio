import { describe, expect, it, vi } from "vitest";
import { BrowserSystemDesignClient, SpecKitSystemDesignClient } from "../src/index.js";

describe("System Design Client SDK", () => {
  it("should default Node client to http://127.0.0.1:8769 and send Bearer Authorization header", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          service: "speckit-system-design",
          version: "0.1.0",
          readonly: false,
          projectCount: 0,
          conversationCount: 0,
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      ),
    );

    const client = new SpecKitSystemDesignClient({ apiKey: "test-key", fetch: fetchMock });
    expect(client.baseUrl).toBe("http://127.0.0.1:8769");
    const info = await client.systemDesignInfo();
    expect(info.service).toBe("speckit-system-design");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8769/v1/system-design/info",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer test-key" }),
      }),
    );
  });

  it("should support same-origin proxy baseUrl in BrowserSystemDesignClient", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, projects: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const browser = new BrowserSystemDesignClient({ baseUrl: "", apiKey: "browser-key", fetch: fetchMock });
    const res = await browser.listSystemDesignProjects();
    expect(res.projects).toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith("/v1/system-design/projects", expect.anything());
  });

  it("should route archive export, preview, standalone import, and in-place import endpoints", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.endsWith("/archive")) {
        return new Response(JSON.stringify({ ok: true, filename: "demo.sdproj.json", archive: { archiveVersion: 1 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/projects/import/preview")) {
        return new Response(JSON.stringify({ ok: true, preview: { valid: true } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith("/projects/import")) {
        return new Response(JSON.stringify({ ok: true, project: { id: "demo-imported" }, model: {}, views: [], preview: {}, importedCounts: {} }), {
          status: 201,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, revision: 2, model: {}, preview: {}, checkpointSnapshot: null, importedCounts: {} }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const client = new BrowserSystemDesignClient({ baseUrl: "http://127.0.0.1:8769", apiKey: "k", fetch: fetchMock });

    const exp = await client.exportSystemDesignArchive("demo");
    expect(exp.filename).toBe("demo.sdproj.json");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8769/v1/system-design/projects/demo/archive", expect.objectContaining({ method: "GET" }));

    const prev = await client.previewSystemDesignProjectImport({ content: "{}" });
    expect(prev.preview.valid).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8769/v1/system-design/projects/import/preview", expect.objectContaining({ method: "POST" }));

    const imp = await client.importSystemDesignProject({ content: "{}", name: "Demo Copy" });
    expect(imp.project.id).toBe("demo-imported");
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8769/v1/system-design/projects/import", expect.objectContaining({ method: "POST" }));

    const inPlace = await client.importSystemDesignArchiveIntoProject("demo", {
      content: "{}",
      mode: "replace",
      expectedRevision: 1,
      confirmDestructive: true,
    });
    expect(inPlace.revision).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith("http://127.0.0.1:8769/v1/system-design/projects/demo/archive/import", expect.objectContaining({ method: "POST" }));
  });
});
