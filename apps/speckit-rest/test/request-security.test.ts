import { HttpException } from "@nestjs/common";
import { AuthenticationError, AuthenticationRegistry } from "@nestjs/authentication";
import type { HttpAdapterHost } from "@nestjs/core";
import type { ThrottlerStorage } from "@nestjs/throttler";
import { describe, expect, it, vi } from "vitest";
import { loadConfig } from "../src/common/config.js";
import { BEARER_CHALLENGE, deriveApiKeyId, generateApiKey } from "../src/modules/auth/auth.helpers.js";
import { ApiKeyAuthProvider } from "../src/modules/auth/providers/api-key.provider.js";
import { RequestSecurityService } from "../src/modules/auth/request-security.service.js";
import { TelemetryContext } from "../src/modules/telemetry/telemetry-context.service.js";

const PRIMARY_KEY = generateApiKey();
const PRIMARY_ID = deriveApiKeyId(PRIMARY_KEY);

function createFixture(rateLimit = 0) {
  const config = loadConfig({}, { port: 0, rateLimit });
  const registry = new AuthenticationRegistry();
  const telemetry = new TelemetryContext();
  new ApiKeyAuthProvider({ keys: [{ name: "default", key: PRIMARY_KEY }] }, telemetry, registry);

  let hits = 0;
  const incrementMock = vi.fn(async (_key: string, _ttl: number, limit: number) => {
    hits += 1;
    const isBlocked = hits > limit;
    return {
      totalHits: hits,
      timeToExpire: 42,
      isBlocked,
      timeToBlockExpire: isBlocked ? 42 : 0,
    };
  });
  const throttlerStorage = { increment: incrementMock } as unknown as ThrottlerStorage;

  const setHeader = vi.fn();
  const adapterHost = { httpAdapter: { setHeader } } as unknown as HttpAdapterHost;

  const service = new RequestSecurityService(registry, throttlerStorage, adapterHost, config);
  return { service, incrementMock, setHeader };
}

describe("RequestSecurityService.enforce", () => {
  it("should authenticate a valid API key and attach ApiKeyIdentity to request.user", async () => {
    const { service } = createFixture(0);
    const req: Record<string, unknown> = {
      method: "GET",
      url: "/v1/check",
      headers: { authorization: `Bearer ${PRIMARY_KEY}` },
    };
    const res = {};

    const actor = await service.enforce(req, res);
    expect(actor).toEqual({ keyId: PRIMARY_ID, name: "default" });
    expect(req["user"]).toEqual({ keyId: PRIMARY_ID, name: "default" });
  });

  it("should reject missing or invalid credentials with AuthenticationError and set WWW-Authenticate", async () => {
    const { service, setHeader } = createFixture(0);
    const res = {};

    for (const headers of [{}, { authorization: "Bearer wrong-key-value-123456" }]) {
      setHeader.mockClear();
      await expect(service.enforce({ method: "GET", url: "/v1/check", headers }, res)).rejects.toBeInstanceOf(
        AuthenticationError,
      );
      expect(setHeader).toHaveBeenCalledWith(res, "WWW-Authenticate", BEARER_CHALLENGE);
    }
  });

  it("should enforce per-key rate limit keyed on key:<keyId> with 429 and Retry-After, and skip when rateLimit <= 0", async () => {
    const { service, incrementMock, setHeader } = createFixture(2);
    const req = () => ({
      method: "GET",
      url: "/v1/check",
      headers: { authorization: `Bearer ${PRIMARY_KEY}` },
    });
    const res = {};

    await expect(service.enforce(req(), res)).resolves.toEqual({ keyId: PRIMARY_ID, name: "default" });
    await expect(service.enforce(req(), res)).resolves.toEqual({ keyId: PRIMARY_ID, name: "default" });
    expect(incrementMock).toHaveBeenCalledWith(`key:${PRIMARY_ID}`, 60_000, 2, 0, "default");

    let caught: unknown;
    try {
      await service.enforce(req(), res);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(429);
    expect(setHeader).toHaveBeenCalledWith(res, "Retry-After", "42");

    const disabled = createFixture(0);
    await expect(disabled.service.enforce(req(), {})).resolves.toEqual({ keyId: PRIMARY_ID, name: "default" });
    expect(disabled.incrementMock).not.toHaveBeenCalled();
  });
});
