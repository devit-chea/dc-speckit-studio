import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp, type App } from "../src/bootstrap.js";
import { loadConfig, type Config } from "../src/common/config.js";
import { SpeechService } from "../src/modules/speech/speech.service.js";
import {
  SpeechRuntimeError,
  type KokoroSpeechAudio,
  type KokoroSpeechProbe,
  type KokoroSpeechRuntime,
} from "../src/modules/speech/speech.runtime.js";

const ADMIN = "s".repeat(48);
const AUTH = { authorization: `Bearer ${ADMIN}`, host: "localhost" };
const apps: App[] = [];
let tmp: string;

beforeAll(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skr-speech-")));
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  while (apps.length) await apps.pop()!.close();
});

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

class FakeSpeechRuntime implements KokoroSpeechRuntime {
  readonly modelDir = path.join(tmp, "kokoro-model");
  probeResult: KokoroSpeechProbe = { available: true, voice: "af_heart", speed: 1, sampleRate: 24000 };
  probeError: Error | null = null;
  synthResult: KokoroSpeechAudio = { pcm: Int16Array.from([1, -2, 300]), sampleRate: 24000, durationMs: 5 };
  synthError: Error | null = null;
  probeCalls = 0;
  synthTexts: string[] = [];
  synthVoices: Array<string | undefined> = [];
  synthSpeeds: Array<number | undefined> = [];
  signals: Array<AbortSignal | undefined> = [];
  disposed = false;

  async probe(): Promise<KokoroSpeechProbe> {
    this.probeCalls += 1;
    if (this.probeError) throw this.probeError;
    return this.probeResult;
  }

  async synthesize(options: { text: string; signal?: AbortSignal; voice?: string; speed?: number }): Promise<KokoroSpeechAudio> {
    this.synthTexts.push(options.text);
    this.synthVoices.push(options.voice);
    this.synthSpeeds.push(options.speed);
    this.signals.push(options.signal);
    if (this.synthError) throw this.synthError;
    return this.synthResult;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
  }
}

async function makeApp(runtime = new FakeSpeechRuntime(), overrides: Partial<Config> = {}) {
  const config = loadConfig({}, { port: 0, specifyBin: "specify", ...overrides });
  const app = await buildApp({ config, apiKeys: ADMIN, kokoroSpeechRuntime: runtime });
  apps.push(app);
  return { app, runtime };
}

describe("speech REST API contract", () => {
  it("exposes capabilities, availability reasons, auth/origin guards, and read-only-safe access", async () => {
    const runtime = new FakeSpeechRuntime();
    const { app } = await makeApp(runtime);

    const available = await app.inject({ method: "GET", url: "/v1/speech/capabilities", headers: AUTH });
    expect(available.statusCode).toBe(200);
    expect(available.json()).toMatchObject({
      ok: true,
      available: true,
      engine: "kokoro",
      model: "Kokoro-82M-v1.0-ONNX",
      voice: "af_heart",
      speed: 1,
      sampleRate: 24000,
      dtype: "q8",
    });

    runtime.probeResult = {
      available: false,
      reason: "speech_model_missing",
      guidance: "Download the model into /tmp/kokoro",
    };
    const unavailable = await app.inject({ method: "GET", url: "/v1/speech/capabilities", headers: AUTH });
    expect(unavailable.statusCode).toBe(200);
    expect(unavailable.json()).toMatchObject({
      ok: true,
      available: false,
      reason: "speech_model_missing",
      guidance: "Download the model into /tmp/kokoro",
    });

    runtime.probeError = new Error("secret probe details");
    const errored = await app.inject({ method: "GET", url: "/v1/speech/capabilities", headers: AUTH });
    expect(errored.statusCode).toBe(200);
    expect(errored.json()).toMatchObject({ ok: true, available: false, reason: "speech_unavailable" });
    expect(JSON.stringify(errored.json())).not.toContain("secret probe details");

    const unauth = await app.inject({ method: "GET", url: "/v1/speech/capabilities", headers: { host: "localhost" } });
    expect(unauth.statusCode).toBe(401);
    const badOrigin = await app.inject({
      method: "GET",
      url: "/v1/speech/capabilities",
      headers: { ...AUTH, origin: "https://evil.example" },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json().error.code).toBe("bad_origin");

    runtime.probeError = null;
    runtime.probeResult = { available: true, voice: "af_heart", speed: 1, sampleRate: 24000 };
    const { app: readonlyApp } = await makeApp(new FakeSpeechRuntime(), { readonly: true });
    const lease = await readonlyApp.inject({ method: "POST", url: "/v1/speech/playback", headers: AUTH });
    expect(lease.statusCode).toBe(201);
    const capabilities = await readonlyApp.inject({ method: "GET", url: "/v1/speech/capabilities", headers: AUTH });
    expect(capabilities.statusCode).toBe(200);
  });

  it("manages a single playback lease with busy, renew, and idempotent release semantics", async () => {
    const { app } = await makeApp();
    const acquire = await app.inject({ method: "POST", url: "/v1/speech/playback", headers: AUTH });
    expect(acquire.statusCode).toBe(201);
    const body = acquire.json();
    expect(body.ok).toBe(true);
    expect(body.playback.id).toMatch(/^[0-9a-f]{32}$/);
    expect(typeof body.playback.expiresAt).toBe("number");
    expect(typeof body.playback.expiresAtIso).toBe("string");
    const id = body.playback.id as string;

    const busy = await app.inject({ method: "POST", url: "/v1/speech/playback", headers: AUTH });
    expect(busy.statusCode).toBe(409);
    expect(busy.json().error).toMatchObject({ code: "speech_busy" });
    expect(busy.json().error.details.retryAfterMs).toBeGreaterThan(0);

    const renew = await app.inject({ method: "POST", url: `/v1/speech/playback/${id}/renew`, headers: AUTH });
    expect(renew.statusCode).toBe(200);
    expect(renew.json().playback.id).toBe(id);
    const badRenew = await app.inject({ method: "POST", url: "/v1/speech/playback/not-a-lease/renew", headers: AUTH });
    expect(badRenew.statusCode).toBe(400);
    const unknownRenew = await app.inject({ method: "POST", url: `/v1/speech/playback/${"f".repeat(32)}/renew`, headers: AUTH });
    expect(unknownRenew.statusCode).toBe(404);
    expect(unknownRenew.json().error.code).toBe("speech_session_not_found");

    const release = await app.inject({ method: "POST", url: `/v1/speech/playback/${id}/release`, headers: AUTH });
    expect(release.statusCode).toBe(200);
    expect(release.json()).toEqual({ ok: true, released: true });
    const releaseAgain = await app.inject({ method: "POST", url: `/v1/speech/playback/${id}/release`, headers: AUTH });
    expect(releaseAgain.json()).toEqual({ ok: true, released: false });
    const malformedRelease = await app.inject({ method: "POST", url: "/v1/speech/playback/bad/release", headers: AUTH });
    expect(malformedRelease.statusCode).toBe(200);
    expect(malformedRelease.json()).toEqual({ ok: true, released: false });
  });

  it("synthesizes binary PCM with validation, lease checks, error mapping, and no text/PCM telemetry leakage", async () => {
    const runtime = new FakeSpeechRuntime();
    const telemetryLog = path.join(tmp, "speech-telemetry.jsonl");
    const { app } = await makeApp(runtime, { telemetryLog });
    const id = (await app.inject({ method: "POST", url: "/v1/speech/playback", headers: AUTH })).json().playback.id as string;
    const synth = (text: unknown, headers: Record<string, string> = {}, extra: Record<string, unknown> = {}) =>
      app.inject({
        method: "POST",
        url: "/v1/speech/synthesize",
        headers: { ...AUTH, "content-type": "application/json", "x-speech-playback-id": id, ...headers },
        payload: JSON.stringify({ text, ...extra }),
      });

    const ok = await synth("Private response text for speech.");
    expect(ok.statusCode).toBe(200);
    expect(ok.headers["content-type"]).toBe("audio/L16; rate=24000; channels=1");
    expect(ok.headers["cache-control"]).toBe("no-store");
    expect(ok.headers["content-length"]).toBe(String(runtime.synthResult.pcm.byteLength));
    const expected = Buffer.from(runtime.synthResult.pcm.buffer, runtime.synthResult.pcm.byteOffset, runtime.synthResult.pcm.byteLength);
    expect(ok.rawPayload.equals(expected)).toBe(true);
    expect(runtime.synthTexts).toEqual(["Private response text for speech."]);
    expect(runtime.synthVoices).toEqual([undefined]);
    expect(runtime.synthSpeeds).toEqual([undefined]);

    const styled = await synth("Styled voice.", {}, { voice: "am_michael", speed: 1.2 });
    expect(styled.statusCode).toBe(200);
    expect(runtime.synthVoices.at(-1)).toBe("am_michael");
    expect(runtime.synthSpeeds.at(-1)).toBe(1.2);
    const badVoice = await synth("Bad voice.", {}, { voice: "not_a_kokoro_voice" });
    expect(badVoice.statusCode).toBe(400);
    expect(badVoice.json().error.code).toBe("invalid_request");
    const slowSpeed = await synth("Bad speed.", {}, { speed: 0.1 });
    expect(slowSpeed.statusCode).toBe(400);
    expect(slowSpeed.json().error.code).toBe("invalid_request");
    const fastSpeed = await synth("Bad speed.", {}, { speed: 2.1 });
    expect(fastSpeed.statusCode).toBe(400);
    expect(fastSpeed.json().error.code).toBe("invalid_request");
    const badSpeedType = await synth("Bad speed.", {}, { speed: "fast" });
    expect(badSpeedType.statusCode).toBe(400);

    const missingHeader = await app.inject({
      method: "POST",
      url: "/v1/speech/synthesize",
      headers: { ...AUTH, "content-type": "application/json" },
      payload: JSON.stringify({ text: "hello" }),
    });
    expect(missingHeader.statusCode).toBe(400);
    expect(missingHeader.json().error.code).toBe("invalid_request");

    const wrongLease = await synth("hello", { "x-speech-playback-id": "f".repeat(32) });
    expect(wrongLease.statusCode).toBe(409);
    expect(wrongLease.json().error.code).toBe("speech_session_not_found");

    const empty = await synth("");
    expect(empty.statusCode).toBe(400);
    expect(empty.json().error.code).toBe("invalid_request");
    const nonString = await synth(42);
    expect(nonString.statusCode).toBe(400);
    const unknownField = await app.inject({
      method: "POST",
      url: "/v1/speech/synthesize",
      headers: { ...AUTH, "content-type": "application/json", "x-speech-playback-id": id },
      payload: JSON.stringify({ text: "hello", extra: true }),
    });
    expect(unknownField.statusCode).toBe(400);
    const tooLong = await synth("a".repeat(2001));
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().error.code).toBe("speech_text_too_long");

    runtime.synthError = new SpeechRuntimeError("speech_timeout");
    const timeout = await synth("timeout text");
    expect(timeout.statusCode).toBe(504);
    expect(timeout.json().error.code).toBe("speech_timeout");
    runtime.synthError = new SpeechRuntimeError("speech_failed");
    const failed = await synth("failed text");
    expect(failed.statusCode).toBe(500);
    expect(failed.json().error.code).toBe("speech_failed");
    runtime.synthError = null;

    runtime.probeResult = { available: false, reason: "speech_model_missing", guidance: "Download into /tmp/kokoro" };
    const missingModel = await synth("model missing text");
    expect(missingModel.statusCode).toBe(503);
    expect(missingModel.json().error.code).toBe("speech_model_missing");
    expect(missingModel.json().error.details.guidance).toContain("/tmp/kokoro");
    runtime.probeResult = { available: true, voice: "af_heart", speed: 1, sampleRate: 24000 };

    const telemetry = fs.existsSync(telemetryLog) ? fs.readFileSync(telemetryLog, "utf8") : "";
    expect(telemetry).toContain("/v1/speech/synthesize");
    expect(telemetry).not.toContain("Private response text for speech.");
    expect(telemetry).not.toContain("timeout text");
    expect(telemetry).not.toContain("failed text");
    expect(telemetry).not.toContain(expected.toString("base64"));
  });

  it("cleans up leases, runtime, and shutdown state", async () => {
    const runtime = new FakeSpeechRuntime();
    const { app } = await makeApp(runtime);
    const service = app.get(SpeechService);
    const id = service.acquirePlayback().playback.id;
    expect(service.releasePlayback(id).released).toBe(true);
    await app.close();
    apps.pop();
    expect(runtime.disposed).toBe(true);
  });
});
