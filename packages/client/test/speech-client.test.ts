import { describe, expect, it, vi } from "vitest";
import { BrowserSpecKitRestClient, SpecKitRestError } from "../src/browser.js";
import { SPEECH_MAX_AUDIO_BYTES } from "../src/speech.js";

const PLAYBACK_ID = "0123456789abcdef0123456789abcdef";

function makeClient(fetchImpl: typeof fetch) {
  return new BrowserSpecKitRestClient({
    baseUrl: "http://127.0.0.1:8765",
    apiKey: "speech-test-key",
    fetch: fetchImpl,
  });
}

describe("speech typed client", () => {
  it("calls capabilities, playback lease, renew/release, and binary synthesis with auth and no token in URLs", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/v1/speech/capabilities")) {
        return new Response(
          JSON.stringify({
            ok: true,
            available: true,
            engine: "kokoro",
            model: "Kokoro-82M-v1.0-ONNX",
            voice: "af_heart",
            speed: 1,
            sampleRate: 24000,
            dtype: "q8",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/v1/speech/playback")) {
        return new Response(
          JSON.stringify({ ok: true, playback: { id: PLAYBACK_ID, expiresAt: 1000, expiresAtIso: "2026-12-18T00:00:00.000Z" } }),
          { status: 201, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith(`/v1/speech/playback/${PLAYBACK_ID}/renew`)) {
        return new Response(JSON.stringify({ ok: true, playback: { id: PLAYBACK_ID, expiresAt: 2000 } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.endsWith(`/v1/speech/playback/${PLAYBACK_ID}/release`)) {
        return new Response(JSON.stringify({ ok: true, released: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(new Uint8Array([1, 0, 2, 0]), {
        status: 200,
        headers: { "content-type": "audio/L16; rate=24000; channels=1", "content-length": "4" },
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const caps = await client.getSpeechCapabilities();
    expect(caps).toMatchObject({ available: true, engine: "kokoro", voice: "af_heart", sampleRate: 24000 });
    const lease = await client.acquireSpeechPlayback();
    expect(lease.playback).toMatchObject({ id: PLAYBACK_ID, expiresAt: 1000 });
    const renewed = await client.renewSpeechPlayback(PLAYBACK_ID);
    expect(renewed.playback.expiresAt).toBe(2000);
    const audio = await client.synthesizeSpeechSegment(PLAYBACK_ID, "Hello from Kokoro.", {
      voice: "am_michael",
      speed: 1.2,
    });
    expect(new Uint8Array(audio)).toEqual(new Uint8Array([1, 0, 2, 0]));
    const released = await client.releaseSpeechPlayback(PLAYBACK_ID, { keepalive: true });
    expect(released).toEqual({ ok: true, released: true });

    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer speech-test-key");
      expect(call.url).not.toContain("speech-test-key");
      expect(call.url).not.toContain("?");
    }
    const synthCall = calls.find((call) => call.url.endsWith("/v1/speech/synthesize"));
    const synthHeaders = synthCall?.init?.headers as Record<string, string>;
    expect(synthHeaders["x-speech-playback-id"]).toBe(PLAYBACK_ID);
    expect(synthHeaders["Content-Type"]).toBe("application/json");
    expect(synthCall?.init?.body).toBe(
      JSON.stringify({ text: "Hello from Kokoro.", voice: "am_michael", speed: 1.2 }),
    );
    const releaseCall = calls.find((call) => call.url.endsWith("/release"));
    expect(releaseCall?.init?.keepalive).toBe(true);
    expect(releaseCall?.init?.method).toBe("POST");
  });

  it("surfaces structured error envelopes including busy details and maps network failures", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.endsWith("/v1/speech/playback")) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: { code: "speech_busy", message: "Another Studio window is currently reading aloud.", details: { retryAfterMs: 5000 } },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/v1/speech/synthesize")) {
        return new Response(
          JSON.stringify({ ok: false, error: { code: "speech_timeout", message: "Reading this response timed out." } }),
          { status: 504, headers: { "content-type": "application/json" } },
        );
      }
      throw new TypeError("fetch failed");
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(client.acquireSpeechPlayback()).rejects.toMatchObject({
      name: "SpecKitRestError",
      status: 409,
      code: "speech_busy",
      message: "Another Studio window is currently reading aloud.",
    });
    await expect(client.synthesizeSpeechSegment(PLAYBACK_ID, "Hello.")).rejects.toMatchObject({
      status: 504,
      code: "speech_timeout",
    });
    await expect(client.getSpeechCapabilities()).rejects.toMatchObject({
      status: 0,
      code: "speech_unreachable",
    });
    await expect(client.synthesizeSpeechSegment("bad-id", "Hello.")).rejects.toMatchObject({
      code: "speech_protocol_error",
    });
    expect(() => client.renewSpeechPlayback("bad-id")).toThrowError(
      expect.objectContaining({ code: "speech_protocol_error" }),
    );
  });

  it("validates binary content type, size, request bounds, and abort behavior", async () => {
    let response: Response = new Response("not audio", { status: 200, headers: { "content-type": "text/plain" } });
    let fetchMock = vi.fn(async () => response);
    let client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(client.synthesizeSpeechSegment(PLAYBACK_ID, "Hello.")).rejects.toMatchObject({
      code: "speech_protocol_error",
    });

    response = new Response(new Uint8Array([1, 0]), {
      status: 200,
      headers: { "content-type": "audio/L16", "content-length": String(SPEECH_MAX_AUDIO_BYTES + 1) },
    });
    fetchMock = vi.fn(async () => response);
    client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(client.synthesizeSpeechSegment(PLAYBACK_ID, "Hello.")).rejects.toMatchObject({
      code: "speech_protocol_error",
    });

    await expect(client.synthesizeSpeechSegment(PLAYBACK_ID, "   ")).rejects.toMatchObject({
      code: "speech_protocol_error",
    });
    await expect(client.synthesizeSpeechSegment(PLAYBACK_ID, "a".repeat(2001))).rejects.toMatchObject({
      code: "speech_protocol_error",
    });

    const abortController = new AbortController();
    fetchMock = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
      abortController.abort();
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(
      client.synthesizeSpeechSegment(PLAYBACK_ID, "Hello.", { signal: abortController.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("throws SpecKitRestError on malformed release id before fetch", () => {
    const fetchMock = vi.fn();
    const client = makeClient(fetchMock as unknown as typeof fetch);
    expect(() => client.releaseSpeechPlayback("bad-id")).toThrowError(SpecKitRestError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
