import { describe, expect, it, vi } from "vitest";
import { BrowserIdeClient } from "../src/ide-client.js";
import { SpecKitRestError } from "../src/browser.js";

describe("BrowserIdeClient", () => {
  it("should serialize query parameters and send Bearer authorization headers", async () => {
    const mockFetch = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/healthz")) {
        return new Response(
          JSON.stringify({ ok: true, service: "speckit-ide", version: "0.1.0", readonly: true, capabilities: { git: true, rg: false } }),
          { status: 200 },
        );
      }
      if (url.includes("/tree")) {
        expect(init?.headers).toMatchObject({ authorization: "Bearer test-token" });
        expect(url).toContain("mode=changes");
        expect(url).toContain("scope=branch");
        expect(url).toContain("baseRef=main");
        return new Response(
          JSON.stringify({
            ok: true,
            tree: {
              projectId: "demo",
              mode: "changes",
              includeIgnored: false,
              paths: ["src/a.ts"],
              totalFileCount: 1,
              isTruncated: false,
              changes: [],
              secretPaths: [],
              summary: { changedFileCount: 1, additions: 3, deletions: 1 },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/search")) {
        expect(url).toContain("q=hello");
        expect(url).toContain("isRegex=true");
        expect(url).toContain("maxMatches=50");
        return new Response(
          JSON.stringify({
            ok: true,
            search: {
              query: "hello",
              isRegex: true,
              isCaseSensitive: false,
              isWholeWord: false,
              includeGlob: null,
              excludeGlob: null,
              engine: "git-grep",
              totalMatches: 0,
              totalFiles: 0,
              isTruncated: false,
              durationMs: 5,
              files: [],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ ok: false, error: { code: "path_outside_project", message: "Forbidden path" } }),
        { status: 403 },
      );
    });

    const client = new BrowserIdeClient({
      baseUrl: "http://127.0.0.1:8770/",
      apiKey: "test-token",
      fetch: mockFetch as unknown as typeof fetch,
    });

    const health = await client.health();
    expect(health.readonly).toBe(true);

    const tree = await client.getTree("demo", { mode: "changes", scope: "branch", baseRef: "main" });
    expect(tree.paths).toEqual(["src/a.ts"]);

    const search = await client.search("demo", { q: "hello", isRegex: true, maxMatches: 50 });
    expect(search.engine).toBe("git-grep");

    expect(client.buildRawImageUrl("demo", { path: "img/logo.png", ref: "HEAD" })).toBe(
      "http://127.0.0.1:8770/v1/ide/projects/demo/raw?path=img%2Flogo.png&ref=HEAD",
    );

    await expect(client.getFile("demo", { path: "../../etc/passwd" })).rejects.toThrow(SpecKitRestError);
  });
});
