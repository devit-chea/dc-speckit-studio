import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildKokoroWorkerConfig,
  KokoroWorkerRuntime,
  resolveKokoroWorkerUrl,
  type SpeechWorkerFactory,
  type SpeechWorkerLike,
} from "../src/modules/speech/kokoro-worker.runtime.js";
import {
  configureKokoroEnvironment,
  REQUIRED_KOKORO_MODEL_FILES,
  SPEECH_DEFAULT_VOICE,
  SPEECH_SYNTHESIS_TIMEOUT_MS,
  SpeechRuntimeError,
  type KokoroSpeechRuntime,
} from "../src/modules/speech/speech.runtime.js";
import type { KokoroWorkerInit, KokoroWorkerRequest } from "../src/modules/speech/kokoro.worker.js";

class FakeWorker implements SpeechWorkerLike {
  private messageListeners: Array<(message: unknown) => void> = [];
  private errorListeners: Array<(error: Error) => void> = [];
  private exitListeners: Array<(code: number) => void> = [];
  posted: KokoroWorkerRequest[] = [];
  terminated = 0;

  on(event: "message" | "error" | "exit", listener: (value: never) => void): void {
    if (event === "message") this.messageListeners.push(listener as (message: unknown) => void);
    else if (event === "error") this.errorListeners.push(listener as (error: Error) => void);
    else this.exitListeners.push(listener as (code: number) => void);
  }

  postMessage(message: unknown): void {
    this.posted.push(message as KokoroWorkerRequest);
  }

  terminate(): number {
    this.terminated += 1;
    return 1;
  }

  emitMessage(message: unknown): void {
    for (const listener of this.messageListeners) listener(message);
  }

  emitError(error = new Error("worker crash")): void {
    for (const listener of this.errorListeners) listener(error);
  }

  emitExit(code: number): void {
    for (const listener of this.exitListeners) listener(code);
  }
}

function makeFactory() {
  const workers: FakeWorker[] = [];
  const inits: KokoroWorkerInit[] = [];
  const urls: URL[] = [];
  const factory: SpeechWorkerFactory = (url, init) => {
    const worker = new FakeWorker();
    workers.push(worker);
    inits.push(init);
    urls.push(url);
    return worker;
  };
  return { factory, workers, inits, urls };
}

let tmpDir: string | null = null;

function createModelDir(): string {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kokoro-model-"));
  for (const relative of REQUIRED_KOKORO_MODEL_FILES) {
    const full = path.join(tmpDir, relative);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, "test-model-bytes");
  }
  return tmpDir;
}

describe("KokoroWorkerRuntime", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
    tmpDir = null;
  });

  it("builds a local-only offline Transformers.js environment", () => {
    const envLike = { allowRemoteModels: true, allowLocalModels: false, useFSCache: true, localModelPath: "/wrong" };
    configureKokoroEnvironment(envLike, "/models/root");
    expect(envLike).toEqual({
      allowRemoteModels: false,
      allowLocalModels: true,
      useFSCache: false,
      localModelPath: "/models/root",
    });
  });

  it("probes required model files and reports missing files with guidance", async () => {
    const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), "kokoro-empty-"));
    try {
      const missingRuntime = new KokoroWorkerRuntime({ modelDir: emptyDir, workerFactory: makeFactory().factory });
      const missing = await missingRuntime.probe();
      expect(missing).toMatchObject({ available: false, reason: "speech_model_missing" });
      expect(missing.guidance).toContain(emptyDir);
      await missingRuntime.dispose();

      const modelDir = createModelDir();
      const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: makeFactory().factory });
      const probe = await runtime.probe();
      expect(probe).toMatchObject({ available: true, voice: SPEECH_DEFAULT_VOICE, sampleRate: 24000 });
      expect(runtime.workerConfig.localModelPath).toBe(path.dirname(modelDir));
      expect(runtime.workerConfig.modelId).toBe(path.basename(modelDir));
      await runtime.dispose();
    } finally {
      fs.rmSync(emptyDir, { recursive: true, force: true });
    }
  });

  it("resolves the worker URL for dev and built module extensions", () => {
    expect(resolveKokoroWorkerUrl("file:///app/src/modules/speech/kokoro-worker.runtime.ts").pathname).toBe(
      "/app/src/modules/speech/kokoro.worker.ts",
    );
    expect(resolveKokoroWorkerUrl("file:///app/dist/modules/speech/kokoro-worker.runtime.js").pathname).toBe(
      "/app/dist/modules/speech/kokoro.worker.js",
    );
  });

  it("isolates reply text in memory only, serializes jobs, and transfers PCM results", async () => {
    const modelDir = createModelDir();
    const { factory, workers, inits } = makeFactory();
    const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: factory });
    const first = runtime.synthesize({ text: "first secret sentence" });
    const second = runtime.synthesize({ text: "second sentence" });
    expect(workers).toHaveLength(1);
    expect(inits[0]).toEqual(buildKokoroWorkerConfig(modelDir));
    expect(inits[0]?.dtype).toBe("q8");
    expect(workers[0]?.posted).toHaveLength(1);
    expect(workers[0]?.posted[0]?.text).toBe("first secret sentence");

    const pcm = new Int16Array([1, -2, 3]);
    workers[0]?.emitMessage({ id: 1, type: "result", pcm: pcm.buffer, sampleRate: 24000, durationMs: 12 });
    await expect(first).resolves.toMatchObject({ sampleRate: 24000, durationMs: 12 });
    expect(workers[0]?.posted).toHaveLength(2);
    expect(workers[0]?.posted[1]?.text).toBe("second sentence");
    workers[0]?.emitMessage({ id: 2, type: "result", pcm: new Int16Array([4]).buffer, sampleRate: 24000, durationMs: 3 });
    await expect(second).resolves.toMatchObject({ durationMs: 3 });
    await runtime.dispose();
  });

  it("passes per-request voice and speed through to worker jobs", async () => {
    const modelDir = createModelDir();
    const { factory, workers } = makeFactory();
    const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: factory });
    const pending = runtime.synthesize({ text: "styled text", voice: "am_michael", speed: 1.2 });
    expect(workers[0]?.posted[0]).toMatchObject({
      type: "synthesize",
      text: "styled text",
      voice: "am_michael",
      speed: 1.2,
    });
    workers[0]?.emitMessage({ id: 1, type: "result", pcm: new ArrayBuffer(2), sampleRate: 24000, durationMs: 1 });
    await expect(pending).resolves.toMatchObject({ sampleRate: 24000 });
    await runtime.dispose();
  });

  it("rejects over the pending queue limit with speech_busy", async () => {
    const modelDir = createModelDir();
    const { factory, workers } = makeFactory();
    const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: factory, maxPendingJobs: 2 });
    const first = runtime.synthesize({ text: "one" });
    const second = runtime.synthesize({ text: "two" });
    const third = runtime.synthesize({ text: "three" });
    const fourth = runtime.synthesize({ text: "four" });
    await expect(fourth).rejects.toMatchObject({ code: "speech_busy" });
    expect(workers[0]?.posted).toHaveLength(1);
    workers[0]?.emitMessage({ id: 1, type: "result", pcm: new ArrayBuffer(2), sampleRate: 24000, durationMs: 1 });
    await first;
    expect(workers[0]?.posted).toHaveLength(2);
    const dispose = runtime.dispose();
    await expect(second).rejects.toMatchObject({ code: "speech_cancelled" });
    await expect(third).rejects.toMatchObject({ code: "speech_cancelled" });
    await dispose;
  });

  it("times out aborts and crashes, terminating and respawning the worker", async () => {
    vi.useFakeTimers();
    const modelDir = createModelDir();
    const { factory, workers } = makeFactory();
    const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: factory, synthesisTimeoutMs: SPEECH_SYNTHESIS_TIMEOUT_MS });

    const timedOut = runtime.synthesize({ text: "slow" });
    const timeoutAssertion = expect(timedOut).rejects.toMatchObject({ code: "speech_timeout" });
    await vi.advanceTimersByTimeAsync(SPEECH_SYNTHESIS_TIMEOUT_MS + 1);
    await timeoutAssertion;
    expect(workers[0]?.terminated).toBe(1);

    const controller = new AbortController();
    const aborted = runtime.synthesize({ text: "cancel me", signal: controller.signal });
    const abortAssertion = expect(aborted).rejects.toMatchObject({ code: "speech_cancelled" });
    expect(workers).toHaveLength(2);
    controller.abort();
    await abortAssertion;
    expect(workers[1]?.terminated).toBe(1);

    const crashed = runtime.synthesize({ text: "crash" });
    const crashAssertion = expect(crashed).rejects.toMatchObject({ code: "speech_failed" });
    expect(workers).toHaveLength(3);
    workers[2]?.emitError();
    await crashAssertion;

    const recovered = runtime.synthesize({ text: "recover" });
    expect(workers).toHaveLength(4);
    workers[3]?.emitMessage({ id: 4, type: "result", pcm: new ArrayBuffer(2), sampleRate: 24000, durationMs: 1 });
    await expect(recovered).resolves.toMatchObject({ durationMs: 1 });
    await runtime.dispose();
  });

  it("does not leak text or raw errors through runtime error messages", async () => {
    const modelDir = createModelDir();
    const { factory, workers } = makeFactory();
    const runtime = new KokoroWorkerRuntime({ modelDir, workerFactory: factory });
    const pending = runtime.synthesize({ text: "private reply text" });
    workers[0]?.emitMessage({ id: 1, type: "error", code: "speech_failed" });
    const error = (await pending.then(
      () => null,
      (err: unknown) => err,
    )) as SpeechRuntimeError;
    expect(error).toBeInstanceOf(SpeechRuntimeError);
    expect(String(error?.message)).not.toContain("private reply text");
    await runtime.dispose();
  });
});
