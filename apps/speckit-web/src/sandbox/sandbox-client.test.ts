import { describe, expect, it, vi } from "vitest";
import { formatSandboxError, SandboxApiError, SandboxServiceClient } from "./sandbox-client";

function mockFetch(status: number, body: unknown): typeof fetch {
  return vi.fn(async () => {
    return new Response(body === undefined ? "" : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("SandboxServiceClient", () => {
  it("should send bearer authorization and parse sandbox list", async () => {
    const fetchSpy = mockFetch(200, { sandboxes: [{ name: "sb-1", status: "running", workspaces: [], mounts: [] }] });
    const client = new SandboxServiceClient("http://127.0.0.1:8767/", "secret-token", fetchSpy);

    const res = await client.listSandboxes();
    expect(res.sandboxes).toHaveLength(1);
    expect(res.sandboxes[0]?.name).toBe("sb-1");
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://127.0.0.1:8767/v1/sandbox/sandboxes",
      expect.objectContaining({
        method: "GET",
        headers: { Authorization: "Bearer secret-token" },
      }),
    );
  });

  it("should map structured API errors to SandboxApiError with hint formatting", async () => {
    const fetchSpy = mockFetch(409, {
      error: {
        code: "sandbox_not_signed_in",
        message: "Not signed in to Docker",
        details: { hint: "Run sbx login" },
      },
    });
    const client = new SandboxServiceClient("", "tok", fetchSpy);

    await expect(client.listSandboxes()).rejects.toBeInstanceOf(SandboxApiError);
    try {
      await client.listSandboxes();
    } catch (err) {
      expect(formatSandboxError(err)).toBe("Not signed in to Docker — Run sbx login (sandbox_not_signed_in, HTTP 409)");
    }
  });

  it("should encode query parameters for secrets and policy endpoints", async () => {
    const fetchSpy = mockFetch(200, { secrets: [] });
    const client = new SandboxServiceClient("", "tok", fetchSpy);

    await client.listSecrets({ sandbox: "sb-1", global: true });
    expect(fetchSpy).toHaveBeenCalledWith(
      "/v1/sandbox/secrets?sandbox=sb-1&global=1",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("should send JSON body for setting updates including null unset", async () => {
    const fetchSpy = mockFetch(200, { ok: true, key: "memory", unset: true });
    const client = new SandboxServiceClient("", "tok", fetchSpy);

    await client.updateSetting("memory", null);
    expect(fetchSpy).toHaveBeenCalledWith(
      "/v1/sandbox/settings/memory",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ value: null }),
      }),
    );
  });

  it("should invoke fetch without binding it to the client instance", async () => {
    let receiver: unknown = "unset";
    const browserLikeFetch = (async function (this: unknown) {
      receiver = this;
      if (this && this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
      }
      return new Response(JSON.stringify({ sandboxes: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const client = new SandboxServiceClient("", "tok", browserLikeFetch);
    const res = await client.listSandboxes();
    expect(res.sandboxes).toEqual([]);
    expect(receiver).not.toBe(client);
  });
});
