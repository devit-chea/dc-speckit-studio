import { describe, expect, it, vi } from "vitest";
import { BrowserSpecKitRestClient, SpecKitRestError } from "../src/browser.js";
import { decodeDictationEvent, isDictationSessionId } from "../src/dictation.js";

const SESSION_ID = "0123456789abcdef0123456789abcdef";

function streamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}

function makeClient(fetchImpl: typeof fetch) {
  return new BrowserSpecKitRestClient({
    baseUrl: "http://127.0.0.1:8765",
    apiKey: "test-api-key",
    fetch: fetchImpl,
  });
}

describe("dictation typed client", () => {
  it("calls capabilities/start/stop/cancel with auth and session id only in URL path", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/v1/dictation/capabilities")) {
        return new Response(
          JSON.stringify({ ok: true, available: true, maxDurationMs: 300000, stopTimeoutMs: 55000 }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/dictation/models")) {
        return new Response(
          JSON.stringify({
            ok: true,
            available: true,
            models: [
              { id: "parakeet_unified_en", name: "Parakeet Unified English", installed: true, selected: false, languages: ["en"] },
              { id: "cohere_transcribe", name: "Cohere Transcribe", installed: true, selected: true, languages: ["en", "es"] },
            ],
            selected: { model: "cohere_transcribe", name: "Cohere Transcribe", language: "en" },
            canSelect: true,
            busy: false,
            preparing: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/dictation/model")) {
        return new Response(
          JSON.stringify({
            ok: true,
            available: true,
            models: [],
            selected: { model: "cohere_transcribe", name: "Cohere Transcribe", language: "en" },
            canSelect: true,
            busy: false,
            preparing: false,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith("/v1/dictation/sessions")) {
        return new Response(
          JSON.stringify({
            ok: true,
            session: {
              id: SESSION_ID,
              state: "recording",
              startedAt: 123,
              maxDurationMs: 300000,
              stopTimeoutMs: 55000,
            },
          }),
          { status: 201 },
        );
      }
      if (url.endsWith(`/sessions/${SESSION_ID}/stop`)) {
        return new Response(
          JSON.stringify({ ok: true, sessionId: SESSION_ID, state: "transcribing", autoStopped: false }),
          { status: 202 },
        );
      }
      return new Response(JSON.stringify({ ok: true, sessionId: SESSION_ID, cancelled: true, state: "cancelled" }), {
        status: 200,
      });
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);

    const caps = await client.getDictationCapabilities();
    expect(caps).toMatchObject({ ok: true, available: true, maxDurationMs: 300000, stopTimeoutMs: 55000 });
    const models = await client.getDictationModels();
    expect(models).toMatchObject({ ok: true, available: true, selected: { model: "cohere_transcribe", language: "en" } });
    const switched = await client.setDictationModel("cohere_transcribe");
    expect(switched.ok).toBe(true);
    expect(calls.at(-1)?.init?.body).toBe(JSON.stringify({ model: "cohere_transcribe" }));
    const started = await client.startDictation();
    expect(started.session.id).toBe(SESSION_ID);
    const stop = await client.stopDictation(SESSION_ID);
    expect(stop).toMatchObject({ ok: true, state: "transcribing", autoStopped: false });
    const cancelled = await client.cancelDictation(SESSION_ID, { keepalive: true });
    expect(cancelled).toMatchObject({ ok: true, cancelled: true, state: "cancelled" });

    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe("Bearer test-api-key");
      expect(call.url).not.toContain("test-api-key");
      expect(call.url).not.toContain("?");
    }
    const cancelCall = calls.find((c) => c.url.endsWith("/cancel"));
    expect(cancelCall?.init?.keepalive).toBe(true);
    expect(cancelCall?.init?.method).toBe("POST");
  });

  it("validates session ids and surfaces structured SpecKitRestError envelopes", async () => {
    const fetchMock = vi.fn(async (input: string | URL) => {
      expect(String(input)).toContain(`/v1/dictation/sessions/${SESSION_ID}/cancel`);
      return new Response(
        JSON.stringify({
          ok: false,
          error: { code: "dictation_session_not_found", message: "That dictation session is no longer available." },
        }),
        { status: 404 },
      );
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    await expect(client.cancelDictation(SESSION_ID)).rejects.toMatchObject({
      status: 404,
      code: "dictation_session_not_found",
      message: "That dictation session is no longer available.",
    });
    await expect(client.cancelDictation("bad-id")).rejects.toMatchObject({
      name: "SpecKitRestError",
      code: "dictation_protocol_error",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(isDictationSessionId(SESSION_ID)).toBe(true);
    expect(isDictationSessionId("../etc")).toBe(false);
  });

  it("parses named-event SSE frames across chunks and stops after the terminal result", async () => {
    const frames = [
      'data: {"type":"state","state":"recording","startedAt":10,"maxDurationMs":300000,"stopTimeoutMs":55000}\r\n\r\n',
      ': keep-alive\n\n',
      'data: {"type":"level","rmsDb":-31.2,"peakDb":-8.4}\n\n',
      'data: not-json\n\n',
      'data: {"type":"unknown"}\n\n',
      'data: {"type":"level","rmsDb":"bad","peakDb":0}\n\n',
      'data: {"type":"state","state":"transcribing","startedAt":10,"maxDurationMs":300000,"stopTimeoutMs":55000,"autoStopped":true}\n\ndata: {"type":"result","transcript":"Hello","durationMs":420,"autoStopped":true}\n\n',
      'data: {"type":"result","transcript":"Duplicate","durationMs":1,"autoStopped":false}\n\n',
    ];
    // Split at awkward boundaries to exercise chunk buffering.
    const chunks = [frames[0]!.slice(0, 17), frames[0]!.slice(17), frames[1]!, frames[2]!.slice(0, 9), frames[2]!.slice(9), ...frames.slice(3)];
    const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      expect(String(input)).toBe(`http://127.0.0.1:8765/v1/dictation/sessions/${SESSION_ID}/events`);
      expect(headers.Authorization).toBe("Bearer test-api-key");
      expect(headers.Accept).toBe("text/event-stream");
      return streamResponse(chunks);
    });
    const client = makeClient(fetchMock as unknown as typeof fetch);
    const received: unknown[] = [];
    await client.streamDictationEvents(SESSION_ID, {
      onState: (event) => received.push(event),
      onLevel: (event) => received.push(event),
      onResult: (event) => received.push(event),
      onError: (event) => received.push(event),
      onCancelled: () => received.push({ cancelled: true }),
    });
    expect(received).toEqual([
      { type: "state", state: "recording", startedAt: 10, maxDurationMs: 300000, stopTimeoutMs: 55000 },
      { type: "level", rmsDb: -31.2, peakDb: -8.4 },
      { type: "state", state: "transcribing", startedAt: 10, maxDurationMs: 300000, stopTimeoutMs: 55000, autoStopped: true },
      { type: "result", transcript: "Hello", durationMs: 420, autoStopped: true },
    ]);
  });

  it("maps stream HTTP errors, truncated streams, cancellation events, and abort signals", async () => {
    const client = makeClient(
      vi.fn(async () =>
        new Response(JSON.stringify({ ok: false, error: { code: "dictation_session_not_found", message: "gone" } }), {
          status: 404,
        }),
      ) as unknown as typeof fetch,
    );
    await expect(client.streamDictationEvents(SESSION_ID, {})).rejects.toMatchObject({
      status: 404,
      code: "dictation_session_not_found",
      message: "gone",
    });

    const truncated = makeClient(vi.fn(async () => streamResponse(['data: {"type":"level","rmsDb":-1,"peakDb":-1}\n\n'])) as unknown as typeof fetch);
    await expect(truncated.streamDictationEvents(SESSION_ID, {})).rejects.toMatchObject({
      code: "dictation_protocol_error",
    });

    const cancelled = makeClient(
      vi.fn(async () => streamResponse(['data: {"type":"state","state":"cancelled"}\n\n'])) as unknown as typeof fetch,
    );
    let cancelledCalled = 0;
    await cancelled.streamDictationEvents(SESSION_ID, { onCancelled: () => (cancelledCalled += 1) });
    expect(cancelledCalled).toBe(1);

    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    const abortedFetch = vi.fn(async (_input: string | URL, init?: RequestInit) => {
      expect(init?.signal).toBe(controller.signal);
      throw new Error("stopped");
    });
    const aborted = makeClient(abortedFetch as unknown as typeof fetch);
    await expect(aborted.streamDictationEvents(SESSION_ID, {}, controller.signal)).rejects.toThrow("stopped");
  });

  it("decodes only valid events and rejects oversized transcripts", () => {
    expect(decodeDictationEvent({ type: "state", state: "cancelled" })).toEqual({
      type: "state",
      state: "cancelled",
    });
    expect(decodeDictationEvent({ type: "level", rmsDb: 1, peakDb: Number.POSITIVE_INFINITY })).toBeNull();
    expect(decodeDictationEvent({ type: "error", code: "unknown-code", message: "x" })).toBeNull();
    expect(decodeDictationEvent({ type: "result", transcript: "x".repeat(256 * 1024 + 1), durationMs: 1, autoStopped: false })).toBeNull();
  });
});
