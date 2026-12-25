import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Logger } from "@nestjs/common";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig, type Config } from "../src/common/config.js";
import { buildApp, type App } from "../src/bootstrap.js";
import { DictationService } from "../src/modules/dictation/dictation.service.js";
import {
  capabilityAvailable,
  capabilityUnavailable,
} from "../src/modules/dictation/dictation-errors.js";
import type { DictationServerEvent } from "../src/modules/dictation/hex-dictation.runtime.js";
import { FakeHexDictationRuntime, waitFor } from "./fake-hex-dictation.js";

const ADMIN = "d".repeat(48);
const AUTH = { authorization: `Bearer ${ADMIN}`, host: "localhost" };
const configBase = (overrides: Partial<Config> = {}): Config =>
  loadConfig({}, { port: 0, specifyBin: "specify", ...overrides });

const apps: App[] = [];
let tmp: string;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-dictation-")));
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (apps.length) await apps.pop()!.close();
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function makeApp(runtime = new FakeHexDictationRuntime(), overrides: Partial<Config> = {}) {
  const config = configBase(overrides);
  const app = await buildApp({ config, apiKeys: ADMIN, hexDictationRuntime: runtime });
  apps.push(app);
  return { app, runtime };
}

function subscription(app: App, id: string) {
  const service = app.get(DictationService);
  const events: Array<{ event: DictationServerEvent; terminal: boolean }> = [];
  const sub = service.openEvents(id).subscribe({
    next: (message) => {
      const data = message.data as DictationServerEvent | undefined;
      if (data) events.push({ event: data, terminal: data.type === "result" || data.type === "error" || (data.type === "state" && data.state === "cancelled") });
    },
  });
  return { events, sub };
}

describe("dictation REST/SSE contract and lifecycle", () => {
  it("exposes capabilities and enforces auth/Origin/read-only guards", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);

    runtime.probeResult = capabilityAvailable();
    const ok = await app.inject({ method: "GET", url: "/v1/dictation/capabilities", headers: AUTH });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true, available: true, maxDurationMs: 300_000, stopTimeoutMs: 55_000 });

    runtime.probeResult = capabilityUnavailable("hex_not_running");
    const unavail = await app.inject({ method: "GET", url: "/v1/dictation/capabilities", headers: AUTH });
    expect(unavail.statusCode).toBe(200);
    expect(unavail.json()).toMatchObject({
      ok: true,
      available: false,
      reason: "hex_not_running",
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });
    expect(unavail.json().message).toBeTruthy();
    expect(unavail.json().guidance).toBeTruthy();

    runtime.probeError = { name: "HexError", code: "incompatible-api" };
    const incompatible = await app.inject({ method: "GET", url: "/v1/dictation/capabilities", headers: AUTH });
    expect(incompatible.json()).toMatchObject({ available: false, reason: "hex_incompatible" });

    const unauth = await app.inject({
      method: "GET",
      url: "/v1/dictation/capabilities",
      headers: { host: "localhost" },
    });
    expect(unauth.statusCode).toBe(401);
    const badOrigin = await app.inject({
      method: "GET",
      url: "/v1/dictation/capabilities",
      headers: { ...AUTH, origin: "https://evil.example" },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json().error.code).toBe("bad_origin");

    const readonlyRuntime = new FakeHexDictationRuntime();
    const { app: readonlyApp } = await makeApp(readonlyRuntime, { readonly: true });
    const blocked = await readonlyApp.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe("read_only_mode");
    const allowedRead = await readonlyApp.inject({ method: "GET", url: "/v1/dictation/capabilities", headers: AUTH });
    expect(allowedRead.statusCode).toBe(200);
  });

  it("starts one active session, throttles/emits events, finishes once, and keeps terminal tombstones idempotent", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);

    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    expect(start.statusCode).toBe(201);
    const session = start.json().session;
    expect(session).toMatchObject({ state: "recording", maxDurationMs: 300_000, stopTimeoutMs: 55_000 });
    expect(session.id).toMatch(/^[0-9a-f]{32}$/);
    expect(typeof session.startedAt).toBe("number");
    expect(runtime.startCalls).toBe(1);
    expect(runtime.lastSource).toBe("speckit-studio");

    const duplicate = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().error.code).toBe("dictation_busy");

    const { events, sub } = subscription(app, session.id);
    expect(events[0]?.event).toMatchObject({ type: "state", state: "recording", startedAt: session.startedAt });
    runtime.current!.pushLevel({ rmsDb: -30, peakDb: -10 });
    runtime.current!.pushLevel({ rmsDb: Number.NaN, peakDb: -10 });
    await waitFor(() => events.some((e) => e.event.type === "level"));
    const levels = events.filter((e) => e.event.type === "level").map((e) => e.event);
    expect(levels).toEqual([{ type: "level", rmsDb: -30, peakDb: -10 }]);

    const stop = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${session.id}/stop`, headers: AUTH });
    expect(stop.statusCode).toBe(202);
    expect(stop.json()).toEqual({ ok: true, sessionId: session.id, state: "transcribing", autoStopped: false });
    expect(runtime.current!.finishCalls).toBe(1);
    const stopAgain = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${session.id}/stop`, headers: AUTH });
    expect(stopAgain.statusCode).toBe(202);
    expect(runtime.current!.finishCalls).toBe(1);
    expect(events.some((e) => e.event.type === "state" && e.event.state === "transcribing")).toBe(true);

    runtime.current!.resolveFinish({ transcript: "Add a health check.", durationMs: 1450 });
    await waitFor(() => events.some((e) => e.terminal));
    const result = events.find((e) => e.event.type === "result")?.event;
    expect(result).toEqual({
      type: "result",
      transcript: "Add a health check.",
      durationMs: 1450,
      autoStopped: false,
    });
    expect(events.filter((e) => e.terminal)).toHaveLength(1);
    sub.unsubscribe();

    const stopDone = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${session.id}/stop`, headers: AUTH });
    expect(stopDone.statusCode).toBe(200);
    expect(stopDone.json()).toMatchObject({ ok: true, state: "completed", cancelled: false });
    const cancelDone = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${session.id}/cancel`, headers: AUTH });
    expect(cancelDone.statusCode).toBe(200);
    expect(cancelDone.json()).toMatchObject({ ok: true, cancelled: false, state: "completed" });
    const eventsAfter = await app.inject({ method: "GET", url: `/v1/dictation/sessions/${session.id}/events`, headers: AUTH });
    expect(eventsAfter.statusCode).toBe(404);
    expect(eventsAfter.json().error.code).toBe("dictation_session_not_found");
  });

  it("cancels active recording/transcribing, discards late finish results, and validates session ids", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);
    const token = async () =>
      (await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH })).json().session.id as string;

    const id1 = await token();
    const cancel1 = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id1}/cancel`, headers: AUTH });
    expect(cancel1.statusCode).toBe(200);
    expect(cancel1.json()).toEqual({ ok: true, sessionId: id1, cancelled: true, state: "cancelled" });
    expect(runtime.current!.cancelCalls).toBeGreaterThanOrEqual(1);
    const cancelAgain = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id1}/cancel`, headers: AUTH });
    expect(cancelAgain.statusCode).toBe(200);
    expect(cancelAgain.json()).toMatchObject({ ok: true, cancelled: false, state: "cancelled" });

    const id2 = await token();
    const { events, sub } = subscription(app, id2);
    const stop = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id2}/stop`, headers: AUTH });
    expect(stop.statusCode).toBe(202);
    const recording = runtime.current!;
    const cancelDuringTranscribing = await app.inject({
      method: "POST",
      url: `/v1/dictation/sessions/${id2}/cancel`,
      headers: AUTH,
    });
    expect(cancelDuringTranscribing.statusCode).toBe(200);
    expect(cancelDuringTranscribing.json().cancelled).toBe(true);
    recording.resolveFinish({ transcript: "late transcript", durationMs: 100 });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events.some((e) => e.event.type === "result")).toBe(false);
    expect(events.at(-1)?.event).toEqual({ type: "state", state: "cancelled" });
    expect(JSON.stringify(cancelDuringTranscribing.json())).not.toContain("late transcript");
    sub.unsubscribe();

    const unknownFormat = await app.inject({ method: "GET", url: "/v1/dictation/sessions/not-a-session/events", headers: AUTH });
    expect(unknownFormat.statusCode).toBe(404);
    const unknown = await app.inject({ method: "POST", url: `/v1/dictation/sessions/${"0".repeat(32)}/stop`, headers: AUTH });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json().error.code).toBe("dictation_session_not_found");
  });

  it("maps start/finish failures to safe error codes without raw Hex details", async () => {
    const cases: Array<{ error: unknown; status: number; code: string }> = [
      {
        error: { name: "HexError", code: "request-failed", remoteCode: "dictation-busy", message: "secret path" },
        status: 409,
        code: "dictation_busy",
      },
      {
        error: { name: "HexError", code: "request-failed", remoteCode: "microphone-lost", message: "secret path" },
        status: 503,
        code: "microphone_unavailable",
      },
      {
        error: { name: "HexError", code: "startup-failed", message: "secret path" },
        status: 503,
        code: "dictation_unavailable",
      },
      { error: new Error("secret path"), status: 502, code: "dictation_failed" },
    ];
    for (const item of cases) {
      const runtime = new FakeHexDictationRuntime();
      runtime.startError = item.error;
      const { app } = await makeApp(runtime);
      const res = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
      expect(res.statusCode).toBe(item.status);
      expect(res.json().error.code).toBe(item.code);
      expect(res.json().error.message).not.toContain("secret path");
      expect(JSON.stringify(res.json())).not.toContain("secret path");
    }

    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);
    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    const id = start.json().session.id;
    const { events, sub } = subscription(app, id);
    await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id}/stop`, headers: AUTH });
    runtime.current!.rejectFinish({ name: "HexError", code: "request-failed", remoteCode: "microphone-lost", message: "raw" });
    await waitFor(() => events.some((e) => e.terminal));
    const error = events.at(-1)?.event;
    expect(error).toMatchObject({ type: "error", code: "microphone_unavailable" });
    expect((error as { message: string }).message).not.toContain("raw");
    expect((error as { guidance?: string }).guidance).toBeTruthy();
    sub.unsubscribe();
  });

  it("enforces transcript size bound and drops late/duplicate results", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);
    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    const id = start.json().session.id;
    const { events, sub } = subscription(app, id);
    await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id}/stop`, headers: AUTH });
    runtime.current!.resolveFinish({ transcript: "x".repeat(256 * 1024 + 1), durationMs: 10 });
    await waitFor(() => events.some((e) => e.terminal));
    const terminal = events.at(-1)?.event;
    expect(terminal).toMatchObject({ type: "error", code: "transcript_too_large" });
    expect(JSON.stringify(terminal)).not.toContain("xxxxxxxxxx");
    sub.unsubscribe();
  });

  it("never writes transcript or levels to telemetry/application logs", async () => {
    const telemetryLog = path.join(tmp, "telemetry.jsonl");
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime, { telemetryLog });
    const logs: unknown[][] = [];
    for (const method of ["log", "debug", "warn", "error", "verbose"] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation((...args: unknown[]) => {
        logs.push(args);
      });
    }
    const sentinel = "UNIQUE_TRANSCRIPT_SENTINEL_928374";
    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    const id = start.json().session.id;
    const { events } = subscription(app, id);
    runtime.current!.pushLevel({ rmsDb: -27.3, peakDb: -9.1 });
    await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id}/stop`, headers: AUTH });
    runtime.current!.resolveFinish({ transcript: sentinel, durationMs: 321 });
    await waitFor(() => events.some((e) => e.terminal));
    const file = fs.existsSync(telemetryLog) ? fs.readFileSync(telemetryLog, "utf8") : "";
    expect(file).not.toContain(sentinel);
    expect(file.toLowerCase()).not.toContain("transcript");
    expect(JSON.stringify(logs)).not.toContain(sentinel);
    expect(JSON.stringify(logs)).not.toContain("-27.3");
    expect(events.some((e) => e.event.type === "result" && e.event.transcript === sentinel)).toBe(true);
  });

  it("auto-stops at 5 minutes with autoStopped, times out at 55 seconds, cancels on disconnect grace, and cleans up on shutdown", async () => {
    vi.useFakeTimers();
    const runtime = new FakeHexDictationRuntime();
    const config = configBase();
    const app = await buildApp({ config, apiKeys: ADMIN, hexDictationRuntime: runtime });
    apps.push(app);
    // Exercise the Nest-injected singleton service directly with fake timers.
    const injected = app.get(DictationService);

    const started = await injected.startSession();
    const id = started.body.session.id;
    const events: Array<{ event: DictationServerEvent; terminal: boolean }> = [];
    const sub = injected.openEvents(id).subscribe((message) => {
      const data = message.data as DictationServerEvent | undefined;
      if (data) events.push({ event: data, terminal: data.type === "result" || data.type === "error" || (data.type === "state" && data.state === "cancelled") });
    });
    await vi.advanceTimersByTimeAsync(300_000);
    expect(runtime.current!.finishCalls).toBe(1);
    expect(events.some((e) => e.event.type === "state" && e.event.state === "transcribing" && e.event.autoStopped === true)).toBe(true);
    expect(runtime.current!.cancelCalls).toBe(0);
    runtime.current!.resolveFinish({ transcript: "", durationMs: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(events.at(-1)?.event).toEqual({ type: "result", transcript: "", durationMs: 1, autoStopped: true });
    sub.unsubscribe();

    const started2 = await injected.startSession();
    const id2 = started2.body.session.id;
    const events2: DictationServerEvent[] = [];
    const sub2 = injected.openEvents(id2).subscribe((message) => {
      if (message.data) events2.push(message.data as DictationServerEvent);
    });
    injected.stopSession(id2);
    await vi.advanceTimersByTimeAsync(55_000);
    const timeout = events2.find((e) => e.type === "error");
    expect(timeout).toMatchObject({ type: "error", code: "transcription_timeout" });
    expect(runtime.current!.cancelCalls).toBeGreaterThanOrEqual(1);
    runtime.current!.resolveFinish({ transcript: "late", durationMs: 2 });
    await vi.advanceTimersByTimeAsync(0);
    expect(events2.some((e) => e.type === "result")).toBe(false);
    sub2.unsubscribe();

    const started3 = await injected.startSession();
    const id3 = started3.body.session.id;
    const events3: DictationServerEvent[] = [];
    const sub3 = injected.openEvents(id3).subscribe((message) => {
      if (message.data) events3.push(message.data as DictationServerEvent);
    });
    sub3.unsubscribe();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(runtime.current!.cancelCalls).toBeGreaterThanOrEqual(1);
    const tomb = injected.stopSession(id3);
    expect(tomb.status).toBe(200);
    expect(tomb.body).toMatchObject({ ok: true, state: "cancelled", cancelled: false });

    const started4 = await injected.startSession();
    expect(started4.status).toBe(201);
    injected.onModuleDestroy();
    expect(runtime.current!.cancelCalls).toBeGreaterThanOrEqual(1);
  });

  it("serves SSE events through the HTTP route with auth and closes after the terminal result", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);
    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    const id = start.json().session.id;
    const ssePromise = app.inject({
      method: "GET",
      url: `/v1/dictation/sessions/${id}/events`,
      headers: { ...AUTH, accept: "text/event-stream" },
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    runtime.current!.pushLevel({ rmsDb: -24, peakDb: -6 });
    await app.inject({ method: "POST", url: `/v1/dictation/sessions/${id}/stop`, headers: AUTH });
    runtime.current!.resolveFinish({ transcript: "SSE route result", durationMs: 5 });
    const sse = await ssePromise;
    expect(sse.statusCode).toBe(200);
    expect(String(sse.headers["content-type"])).toContain("text/event-stream");
    expect(sse.body).toContain('"type":"state"');
    expect(sse.body).toContain('"type":"level"');
    expect(sse.body).toContain('"state":"transcribing"');
    expect(sse.body).toContain('"transcript":"SSE route result"');
    const unauth = await app.inject({
      method: "GET",
      url: `/v1/dictation/sessions/${id}/events`,
      headers: { host: "localhost" },
    });
    expect(unauth.statusCode).toBe(401);
  });

  it("exposes the Hex model catalog and switches installed models through the control bridge", async () => {
    const runtime = new FakeHexDictationRuntime();
    const { app } = await makeApp(runtime);

    const list = await app.inject({ method: "GET", url: "/v1/dictation/models", headers: AUTH });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({
      ok: true,
      available: true,
      selected: { model: "parakeet_unified_en", name: "Parakeet Unified English", language: "en" },
      canSelect: true,
      busy: false,
      preparing: false,
    });
    expect(list.json().models).toHaveLength(3);
    expect(list.json().models[2]).toMatchObject({ id: "parakeet_v3", installed: false });

    const switched = await app.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "cohere_transcribe" },
    });
    expect(switched.statusCode).toBe(200);
    expect(runtime.selectModelCalls).toEqual([{ model: "cohere_transcribe" }]);
    expect(switched.json()).toMatchObject({
      ok: true,
      available: true,
      selected: { model: "cohere_transcribe", name: "Cohere Transcribe", language: "en" },
    });

    const invalidBody = await app.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "" },
    });
    expect(invalidBody.statusCode).toBe(400);

    const invalidChars = await app.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "bad model!" },
    });
    expect(invalidChars.statusCode).toBe(400);

    runtime.modelsError = { name: "HexError", code: "startup-failed" };
    const unavailable = await app.inject({ method: "GET", url: "/v1/dictation/models", headers: AUTH });
    expect(unavailable.statusCode).toBe(200);
    expect(unavailable.json()).toMatchObject({
      ok: true,
      available: false,
      reason: "hex_not_running",
      models: [],
      selected: null,
      canSelect: false,
    });
    runtime.modelsError = undefined;

    const { DictationRuntimeError } = await import("../src/modules/dictation/dictation-errors.js");
    const { createFailure } = await import("../src/modules/dictation/dictation-errors.js");
    runtime.selectModelError = new DictationRuntimeError(createFailure("model_not_installed", 409));
    const notInstalled = await app.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "parakeet_v3" },
    });
    expect(notInstalled.statusCode).toBe(409);
    expect(notInstalled.json().error.code).toBe("model_not_installed");
    runtime.selectModelError = undefined;

    runtime.catalog = { ...runtime.catalog, busy: true };
    const busyCatalog = await app.inject({ method: "GET", url: "/v1/dictation/models", headers: AUTH });
    expect(busyCatalog.json()).toMatchObject({ busy: true, canSelect: false });
    runtime.catalog = { ...runtime.catalog, busy: false };

    const start = await app.inject({ method: "POST", url: "/v1/dictation/sessions", headers: AUTH });
    expect(start.statusCode).toBe(201);
    const duringDictation = await app.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "cohere_transcribe" },
    });
    expect(duringDictation.statusCode).toBe(409);
    expect(duringDictation.json().error.code).toBe("dictation_busy");
    const listDuring = await app.inject({ method: "GET", url: "/v1/dictation/models", headers: AUTH });
    expect(listDuring.json()).toMatchObject({ busy: true, canSelect: false });
    await app.inject({ method: "POST", url: `/v1/dictation/sessions/${start.json().session.id}/cancel`, headers: AUTH });

    const readonlyRuntime = new FakeHexDictationRuntime();
    const { app: readonlyApp } = await makeApp(readonlyRuntime, { readonly: true });
    const readonlyList = await readonlyApp.inject({ method: "GET", url: "/v1/dictation/models", headers: AUTH });
    expect(readonlyList.statusCode).toBe(200);
    const readonlySwitch = await readonlyApp.inject({
      method: "POST",
      url: "/v1/dictation/model",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: { model: "cohere_transcribe" },
    });
    expect(readonlySwitch.statusCode).toBe(403);
    expect(readonlySwitch.json().error.code).toBe("read_only_mode");
  });

  it("publishes dictation paths and schemas in the OpenAPI document", async () => {
    const { app } = await makeApp();
    const res = await app.inject({ method: "GET", url: "/v1/openapi.json", headers: AUTH });
    expect(res.statusCode).toBe(200);
    const doc = res.json();
    expect(doc.paths["/v1/dictation/capabilities"]).toBeDefined();
    expect(doc.paths["/v1/dictation/sessions"]).toBeDefined();
    expect(doc.paths["/v1/dictation/sessions/{id}/events"]).toBeDefined();
    expect(doc.paths["/v1/dictation/sessions/{id}/stop"]).toBeDefined();
    expect(doc.paths["/v1/dictation/sessions/{id}/cancel"]).toBeDefined();
    expect(doc.paths["/v1/dictation/models"]).toBeDefined();
    expect(doc.paths["/v1/dictation/model"]).toBeDefined();
    expect(doc.components.schemas.DictationCapability).toBeDefined();
    expect(doc.components.schemas.DictationSessionResponse).toBeDefined();
  });
});
