import { describe, expect, it, vi } from "vitest";
import { BrowserShareClient, BrowserSpecKitRestClient } from "../src/browser.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Feature Shares client SDK — US1", () => {
  it("should call POST and GET feature share endpoints with Bearer auth", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          {
            ok: true,
            share: {
              id: "shr_0123456789abcdef",
              projectId: "demo",
              feature: "018-focus-feature-share",
              label: "PM review",
              status: "active",
              token: "fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              createdBy: { keyId: "k1", name: "default" },
              createdAt: "2026-12-07T00:00:00.000Z",
              updatedAt: "2026-12-07T00:00:00.000Z",
              expiresAt: null,
              revokedAt: null,
            },
          },
          201,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          project: "demo",
          feature: "018-focus-feature-share",
          shares: [],
        }),
      );

    const client = new BrowserSpecKitRestClient({
      baseUrl: "http://127.0.0.1:8765",
      apiKey: "test-api-key",
      fetch: fetchMock,
    });

    const created = await client.createFeatureShare("demo", "018-focus-feature-share", {
      label: "PM review",
      expiresInHours: null,
    });
    expect(created.share.id).toBe("shr_0123456789abcdef");

    const listed = await client.listFeatureShares("demo", "018-focus-feature-share");
    expect(listed.shares).toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [createUrl, createInit] = fetchMock.mock.calls[0]!;
    expect(createUrl).toBe("http://127.0.0.1:8765/v1/projects/demo/sdd/features/018-focus-feature-share/shares");
    expect(createInit?.method).toBe("POST");
    expect((createInit?.headers as Record<string, string>).Authorization).toBe("Bearer test-api-key");

    const [listUrl, listInit] = fetchMock.mock.calls[1]!;
    expect(listUrl).toBe("http://127.0.0.1:8765/v1/projects/demo/sdd/features/018-focus-feature-share/shares");
    expect(listInit?.method).toBe("GET");
  });
});

describe("BrowserShareClient — US2", () => {
  it("should send X-Share-Token without Authorization header for shared feature context and files", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          shared: {
            projectName: "demo",
            feature: "018-focus-feature-share",
            label: "External",
            expiresAt: null,
            files: ["contracts/api.md", "spec.md"],
            defaultFile: "spec.md",
            tasks: null,
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          ok: true,
          feature: "018-focus-feature-share",
          path: "contracts/api.md",
          content: "# Contract\n",
        }),
      );

    const shareClient = new BrowserShareClient({
      baseUrl: "http://127.0.0.1:8765",
      shareToken: "fs_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      fetch: fetchMock,
    });

    const ctx = await shareClient.getSharedFeature();
    expect(ctx.shared.defaultFile).toBe("spec.md");

    const doc = await shareClient.readSharedFeatureFile("contracts/api.md");
    expect(doc.content).toBe("# Contract\n");

    const [ctxUrl, ctxInit] = fetchMock.mock.calls[0]!;
    expect(ctxUrl).toBe("http://127.0.0.1:8765/v1/shared/feature");
    const ctxHeaders = ctxInit?.headers as Record<string, string>;
    expect(ctxHeaders["X-Share-Token"]).toBe("fs_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
    expect(ctxHeaders.Authorization).toBeUndefined();

    const [fileUrl] = fetchMock.mock.calls[1]!;
    expect(fileUrl).toBe("http://127.0.0.1:8765/v1/shared/feature/files/contracts/api.md");
  });
});

describe("Feature Shares client SDK — US3 (Revoke)", () => {
  it("should send DELETE with confirm=true to revoke a feature share link", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        ok: true,
        share: {
          id: "shr_0123456789abcdef",
          projectId: "demo",
          feature: "018-focus-feature-share",
          label: "PM review",
          status: "revoked",
          token: null,
          createdBy: { keyId: "k1", name: "default" },
          createdAt: "2026-12-07T00:00:00.000Z",
          updatedAt: "2026-12-07T01:00:00.000Z",
          expiresAt: null,
          revokedAt: "2026-12-07T01:00:00.000Z",
        },
      }),
    );

    const client = new BrowserSpecKitRestClient({
      baseUrl: "http://127.0.0.1:8765",
      apiKey: "test-api-key",
      fetch: fetchMock,
    });

    const res = await client.revokeFeatureShare("demo", "018-focus-feature-share", "shr_0123456789abcdef", {
      confirm: true,
    });
    expect(res.share.status).toBe("revoked");
    expect(res.share.token).toBeNull();

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "http://127.0.0.1:8765/v1/projects/demo/sdd/features/018-focus-feature-share/shares/shr_0123456789abcdef?confirm=true",
    );
    expect(init?.method).toBe("DELETE");
  });
});
