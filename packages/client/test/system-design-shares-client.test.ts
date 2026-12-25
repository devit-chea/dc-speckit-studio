import { describe, expect, it, vi } from "vitest";
import {
  BrowserSystemDesignClient,
  SpecKitRestError,
  fetchSharedSystemDesignCanvas,
  unlockSharedSystemDesignCanvas,
} from "../src/browser.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("System Design Canvas Share Client SDK (US1, US2, US3, US4)", () => {
  it("lists, creates, and revokes project canvas shares with Bearer auth", async () => {
    const calls: Array<{ url: string; method: string; headers: Headers; body: string | null }> = [];
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : null;
      calls.push({ url, method: init?.method ?? "GET", headers, body });

      if (url.endsWith("/shares") && init?.method === "POST") {
        return jsonResponse({ ok: true, share: { id: "sdsh_0123456789abcdef", status: "active" } }, 201);
      }
      if (url.endsWith("/shares") && init?.method === "GET") {
        return jsonResponse({ ok: true, projectId: "sdp_1", shares: [{ id: "sdsh_0123456789abcdef" }] });
      }
      if (url.includes("/shares/sdsh_0123456789abcdef?confirm=true") && init?.method === "DELETE") {
        return jsonResponse({ ok: true, share: { id: "sdsh_0123456789abcdef", status: "revoked", token: null } });
      }
      return jsonResponse({ ok: false, error: { code: "not_found", message: "Unexpected" } }, 404);
    });

    const client = new BrowserSystemDesignClient({
      baseUrl: "http://127.0.0.1:8769",
      apiKey: "test-api-key",
      fetch: fakeFetch as unknown as typeof fetch,
    });

    const created = await client.createSystemDesignShare("sdp_1", {
      label: "Client Review",
      expiresInHours: 168,
      password: "secret-password",
    });
    expect(created.share.id).toBe("sdsh_0123456789abcdef");

    const listed = await client.listSystemDesignShares("sdp_1");
    expect(listed.shares).toHaveLength(1);

    const revoked = await client.revokeSystemDesignShare("sdp_1", "sdsh_0123456789abcdef", { confirm: true });
    expect(revoked.share.status).toBe("revoked");

    expect(calls[0]!.headers.get("authorization")).toBe("Bearer test-api-key");
    expect(JSON.parse(calls[0]!.body!)).toEqual({
      label: "Client Review",
      expiresInHours: 168,
      password: "secret-password",
    });
    expect(calls[2]!.url).toContain("confirm=true");
  });

  it("fetches and unlocks shared canvases without Authorization header and forwards X-SD-Share-Session", async () => {
    const calls: Array<{ url: string; method: string; headers: Headers; body: string | null }> = [];
    const fakeFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? init.body : null;
      calls.push({ url, method: init?.method ?? "GET", headers, body });

      if (url.endsWith("/unlock")) {
        return jsonResponse({ ok: true, sessionToken: "session_tok_123", expiresAt: "2026-12-15T00:00:00.000Z" });
      }
      if (headers.get("x-sd-share-session") === "session_tok_123") {
        return jsonResponse({
          ok: true,
          access: "granted",
          share: { id: "sdsh_1", label: null, defaultViewId: null, expiresAt: null, isPasswordProtected: true },
          model: { projectId: "sdp_1", name: "Payments" },
          diagnostics: [],
        });
      }
      return jsonResponse({
        ok: true,
        access: "password_required",
        share: { isPasswordProtected: true },
      });
    });

    const locked = await fetchSharedSystemDesignCanvas("http://127.0.0.1:8769/", "tok_abc", {
      fetch: fakeFetch as unknown as typeof fetch,
    });
    expect(locked.access).toBe("password_required");
    expect(calls[0]!.headers.get("authorization")).toBeNull();
    expect(calls[0]!.headers.get("x-sd-share-session")).toBeNull();

    const unlocked = await unlockSharedSystemDesignCanvas("http://127.0.0.1:8769", "tok_abc", "my-secret", {
      fetch: fakeFetch as unknown as typeof fetch,
    });
    expect(unlocked.sessionToken).toBe("session_tok_123");
    expect(calls[1]!.headers.get("authorization")).toBeNull();
    expect(JSON.parse(calls[1]!.body!)).toEqual({ password: "my-secret" });

    const granted = await fetchSharedSystemDesignCanvas("http://127.0.0.1:8769", "tok_abc", {
      sessionToken: unlocked.sessionToken,
      fetch: fakeFetch as unknown as typeof fetch,
    });
    expect(granted.access).toBe("granted");
    expect(calls[2]!.headers.get("authorization")).toBeNull();
    expect(calls[2]!.headers.get("x-sd-share-session")).toBe("session_tok_123");
  });

  it("throws SpecKitRestError with status and code on unavailable or throttled share responses", async () => {
    const fakeFetch = vi.fn(async () =>
      jsonResponse(
        {
          ok: false,
          error: {
            code: "rate_limit_exceeded",
            message: "Too many failed attempts",
            details: { retryAfterSeconds: 120 },
          },
        },
        429,
      ),
    );

    await expect(
      unlockSharedSystemDesignCanvas("", "tok_abc", "wrong", {
        fetch: fakeFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      name: "SpecKitRestError",
      status: 429,
      code: "rate_limit_exceeded",
    } satisfies Partial<SpecKitRestError>);
  });
});
