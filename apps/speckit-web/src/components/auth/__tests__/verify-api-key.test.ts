import { SpecKitRestError, type ServerInfo } from "@speckit-studio/client/browser";
import { describe, expect, it, vi } from "vitest";
import { isUnauthorizedError, verifyApiKeyConnection } from "../verify-api-key";

const sampleServerInfo: ServerInfo = {
  ok: true,
  version: "0.2.0",
  specifyVersion: "1.4.4",
  readonly: false,
  allowTrust: false,
  roots: [],
  persistentState: true,
  telemetryLog: false,
  rateLimitPerMin: 120,
  auth: { keyId: "k1", name: "default" },
};

describe("isUnauthorizedError", () => {
  it("should detect HTTP 401 and unauthorized SpecKitRestError instances", () => {
    expect(isUnauthorizedError(new SpecKitRestError(401, "unauthorized", "Invalid API key"))).toBe(true);
    expect(isUnauthorizedError(new SpecKitRestError(403, "unauthorized", "Denied"))).toBe(true);
    expect(isUnauthorizedError(new SpecKitRestError(500, "internal", "Server error"))).toBe(false);
    expect(isUnauthorizedError(new TypeError("Failed to fetch"))).toBe(false);
    expect(isUnauthorizedError("unauthorized")).toBe(false);
  });
});

describe("verifyApiKeyConnection", () => {
  it("should reject empty or whitespace-only API keys without making a network request", async () => {
    const factory = vi.fn();
    const res = await verifyApiKeyConnection({ baseUrl: "", apiKey: "   \n\t ", createClientFn: factory });
    expect(res).toEqual({
      ok: false,
      kind: "empty",
      message: "Enter an API key to sign in.",
    });
    expect(factory).not.toHaveBeenCalled();
  });

  it("should trim key and URL and return serverInfo when verification succeeds", async () => {
    const serverInfo = vi.fn().mockResolvedValue(sampleServerInfo);
    const factory = vi.fn().mockReturnValue({ serverInfo });

    const res = await verifyApiKeyConnection({
      baseUrl: "  https://studio.example.com  ",
      apiKey: "  sk_live_secret_12345  ",
      createClientFn: factory,
    });

    expect(factory).toHaveBeenCalledWith("https://studio.example.com", "sk_live_secret_12345");
    expect(serverInfo).toHaveBeenCalledTimes(1);
    expect(res).toEqual({
      ok: true,
      apiKey: "sk_live_secret_12345",
      serverInfo: sampleServerInfo,
    });
  });

  it("should return unauthorized error without echoing the raw API key on 401", async () => {
    const rawSecret = "sk_super_secret_should_never_leak";
    const factory = vi.fn().mockReturnValue({
      serverInfo: vi.fn().mockRejectedValue(new SpecKitRestError(401, "unauthorized", "Missing or invalid API key")),
    });

    const res = await verifyApiKeyConnection({ baseUrl: "", apiKey: rawSecret, createClientFn: factory });

    expect(res).toEqual({
      ok: false,
      kind: "unauthorized",
      message: "Invalid API key. Check the key and try again.",
    });
    if (!res.ok) {
      expect(res.message).not.toContain(rawSecret);
    }
  });

  it("should return unreachable error on network failures or 5xx responses without echoing the raw API key", async () => {
    const rawSecret = "sk_another_secret_value";
    const netFactory = vi.fn().mockReturnValue({
      serverInfo: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")),
    });
    const netRes = await verifyApiKeyConnection({ baseUrl: "http://127.0.0.1:1", apiKey: rawSecret, createClientFn: netFactory });
    expect(netRes).toEqual({
      ok: false,
      kind: "unreachable",
      message: "Cannot reach speckit-rest. Confirm the server is running and check Server endpoints.",
    });
    if (!netRes.ok) {
      expect(netRes.message).not.toContain(rawSecret);
    }

    const serverErrFactory = vi.fn().mockReturnValue({
      serverInfo: vi.fn().mockRejectedValue(new SpecKitRestError(503, "unavailable", "Service unavailable")),
    });
    const serverRes = await verifyApiKeyConnection({ baseUrl: "", apiKey: rawSecret, createClientFn: serverErrFactory });
    expect(serverRes.ok).toBe(false);
    if (!serverRes.ok) {
      expect(serverRes.kind).toBe("unreachable");
    }
  });
});
