import { afterEach, describe, expect, it, vi } from "vitest";
import { SpeechController } from "./speech-controller.js";
import { buildSpeechPlan } from "./speech-text.js";
import { readPersistedSpeechSession, type SpeechSessionStorage } from "./speech-session-persistence.js";
import { FakeSpeechSink, FakeSpeechTransport, TEST_LEASE_ID } from "./__tests__/speech-test-support.js";

function makeController(options: { transport?: FakeSpeechTransport; sink?: FakeSpeechSink; isAudioSupported?: () => boolean; fetchTimeoutMs?: number; heartbeatMs?: number; storage?: SpeechSessionStorage | null } = {}) {
  const transport = options.transport ?? new FakeSpeechTransport();
  const sink = options.sink ?? new FakeSpeechSink();
  const controller = new SpeechController({
    transport,
    sink,
    isAudioSupported: options.isAudioSupported ?? (() => true),
    ...(options.fetchTimeoutMs ? { fetchTimeoutMs: options.fetchTimeoutMs } : {}),
    ...(options.heartbeatMs ? { heartbeatMs: options.heartbeatMs } : {}),
    storage: options.storage ?? null,
  });
  return { controller, transport, sink };
}

function memoryStorage(): SpeechSessionStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

async function availableSetup(options: Parameters<typeof makeController>[0] = {}) {
  const setup = makeController(options);
  await setup.controller.refreshAvailability();
  return setup;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function threeSegmentReply(): string {
  const sentence = (word: string) => `${`${word} `.repeat(48)}end.`;
  return `${sentence("Alpha")} ${sentence("Beta")} ${sentence("Gamma")}`;
}

async function flushMicrotasks(times = 12): Promise<void> {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

describe("SpeechController", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("should unlock synchronously, acquire a lease, synthesize, play, and release on completion", async () => {
    const { controller, transport, sink } = await availableSetup();
    const playPromise = controller.play("session:block", "Hello from Kokoro.");
    expect(sink.unlockCalls).toBe(1);
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(transport.acquireCalls).toBe(1);
    expect(transport.synthCalls).toHaveLength(1);
    expect(transport.synthCalls[0]?.text).toBe("Hello from Kokoro.");
    expect(transport.synthCalls[0]?.id).toBe(TEST_LEASE_ID);
    expect(controller.getSnapshot().active).toMatchObject({
      replyKey: "session:block",
      phase: "playing",
      segmentIndex: 0,
      segmentCount: 1,
      pausedAt: null,
    });
    expect(sink.played[0]?.sampleRate).toBe(24000);
    expect(sink.completeNext("ended")).toBe(true);
    await playPromise;
    await flushMicrotasks();
    const snapshot = controller.getSnapshot();
    expect(snapshot.active).toBeNull();
    expect(snapshot.notice).toMatchObject({ kind: "info", code: "speech_completed", replyKey: "session:block" });
    expect(transport.releaseCalls).toEqual([{ id: TEST_LEASE_ID }]);
  });

  it("should pass the selected voice and speed on every synthesis request in the playback session", async () => {
    const { controller, transport, sink } = await availableSetup();
    const playPromise = controller.play("r", "Hello from Kokoro.", { voice: "am_michael", speed: 1.2 });
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(transport.synthCalls[0]).toMatchObject({ voice: "am_michael", speed: 1.2 });
    expect(transport.synthOptions[0]).toEqual({ voice: "am_michael", speed: 1.2 });
    sink.completeNext("ended");
    await playPromise;
  });

  it("should track segment duration and pause-adjusted start time for synchronized highlights", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const { controller, transport, sink } = await availableSetup();
    transport.synthHandler = async () => new ArrayBuffer(4_800); // 2,400 samples at 24 kHz = 100 ms
    const playPromise = controller.play("document:spec", "Hello world.");
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(sink.pending.length).toBe(1);
    let active = controller.getSnapshot().active;
    expect(active?.segmentDurationMs).toBeCloseTo(100, 3);
    expect(active?.segmentStartedAt).toBe(1_000);
    await vi.advanceTimersByTimeAsync(40);
    await controller.pause();
    expect(controller.getSnapshot().active?.pausedAt).toBe(1_040);
    await vi.advanceTimersByTimeAsync(60);
    await controller.resume();
    active = controller.getSnapshot().active;
    expect(active?.segmentStartedAt).toBe(1_060);
    expect(active?.phase).toBe("playing");
    sink.completeNext("ended");
    await playPromise;
  });

  it("should pause and resume from the same position, and replay from the beginning after completion", async () => {
    const { controller, transport, sink } = await availableSetup();
    const playPromise = controller.play("r", "Hello from Kokoro.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    await controller.pause();
    expect(sink.pauseCalls).toBe(1);
    expect(controller.getSnapshot().active).toMatchObject({ phase: "paused", pausedAt: expect.any(Number) });
    await controller.resume();
    expect(sink.resumeCalls).toBe(1);
    expect(controller.getSnapshot().active).toMatchObject({ phase: "playing", pausedAt: null });
    sink.completeNext("ended");
    await playPromise;
    await flushMicrotasks();
    const replay = controller.play("r", "Hello from Kokoro.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(transport.synthCalls).toHaveLength(2);
    expect(transport.synthCalls[1]?.text).toBe("Hello from Kokoro.");
    sink.completeNext("ended");
    await replay;
  });

  it("should stop from preparing, playing, and paused idempotently", async () => {
    const { controller, transport, sink } = await availableSetup();
    const gate = deferred<ArrayBuffer>();
    transport.synthHandler = () => gate.promise;
    const firstPlay = controller.play("r", "Preparing reply.");
    await vi.waitFor(() => expect(transport.synthCalls).toHaveLength(1));
    expect(controller.getSnapshot().active?.phase).toBe("preparing");
    controller.stop();
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().notice?.code).toBe("speech_stopped");
    const releaseCount = transport.releaseCalls.length;
    controller.stop();
    controller.stop();
    await flushMicrotasks();
    expect(transport.releaseCalls.length).toBe(releaseCount);
    expect(controller.getSnapshot().notice?.code).toBe("speech_stopped");
    gate.reject(Object.assign(new Error("aborted"), { code: "aborted" }));
    await firstPlay;

    transport.synthHandler = async () => new ArrayBuffer(4);
    const secondPlay = controller.play("r", "Playing reply.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.stop();
    expect(sink.stopCalls).toBeGreaterThanOrEqual(1);
    expect(controller.getSnapshot().active).toBeNull();
    await secondPlay;

    const thirdPlay = controller.play("r", "Paused reply.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    await controller.pause();
    expect(controller.getSnapshot().active?.phase).toBe("paused");
    controller.stop();
    expect(controller.getSnapshot().active).toBeNull();
    await thirdPlay;
  });

  it("should prefetch at most one next segment and advance progressively", async () => {
    const { controller, transport, sink } = await availableSetup();
    const markdown = threeSegmentReply();
    const second = deferred<ArrayBuffer>();
    transport.synthHandler = async (_id, _text, index) => {
      if (index === 1) return second.promise;
      return new ArrayBuffer(4);
    };
    const playPromise = controller.play("r", markdown);
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(transport.synthCalls).toHaveLength(2);
    expect(controller.getSnapshot().active).toMatchObject({ phase: "playing", segmentIndex: 0, segmentCount: 3 });
    expect(sink.completeNext("ended")).toBe(true);
    await flushMicrotasks();
    expect(sink.pending).toHaveLength(0);
    expect(transport.synthCalls).toHaveLength(2);
    second.resolve(new ArrayBuffer(4));
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(controller.getSnapshot().active).toMatchObject({ segmentIndex: 1, segmentCount: 3 });
    await vi.waitFor(() => expect(transport.synthCalls).toHaveLength(3));
    expect(sink.completeNext("ended")).toBe(true);
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(controller.getSnapshot().active?.segmentIndex).toBe(2);
    expect(sink.completeNext("ended")).toBe(true);
    await playPromise;
    expect(transport.synthCalls).toHaveLength(3);
  });

  it("should enforce one active reply at a time across reply controls", async () => {
    const { controller, transport, sink } = await availableSetup();
    const first = controller.play("first", "First reply.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    const second = controller.play("second", "Second reply.");
    await vi.waitFor(() => expect(controller.getSnapshot().active?.replyKey).toBe("second"));
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(sink.stopCalls).toBeGreaterThanOrEqual(1);
    expect(transport.acquireCalls).toBe(2);
    expect(transport.releaseCalls[0]?.id).toBe(TEST_LEASE_ID);
    expect(sink.pending).toHaveLength(1);
    sink.completeNext("ended");
    await Promise.all([first, second]);
    expect(controller.getSnapshot().active).toBeNull();
  });

  it("should stop silently when reply content changes or reply unmounts, and never resume stale audio", async () => {
    const { controller, sink, transport } = await availableSetup();
    const playPromise = controller.play("r", "Original reply.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.releaseReply("r", "changed:123");
    expect(controller.getSnapshot().active).toBeNull();
    expect(sink.stopCalls).toBeGreaterThanOrEqual(1);
    expect(controller.getSnapshot().notice).toBeNull();
    await playPromise;
    expect(transport.releaseCalls.length).toBeGreaterThanOrEqual(1);

    const second = controller.play("r2", "Second reply.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.releaseReply("r2");
    expect(controller.getSnapshot().active).toBeNull();
    await second;
  });

  it("should stop on pagehide and visibility hidden with keepalive lease release and no auto-resume", async () => {
    const { controller, transport, sink } = await availableSetup();
    const first = controller.play("r", "Hello from Kokoro.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.handlePageHide();
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().notice).toBeNull();
    await flushMicrotasks();
    expect(transport.releaseCalls.at(-1)).toEqual({ id: TEST_LEASE_ID, keepalive: true });
    await first;

    const second = controller.play("r", "Hello from Kokoro.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.handleVisibilityHidden();
    expect(controller.getSnapshot().active).toBeNull();
    await second;
    expect(transport.releaseCalls.at(-1)).toMatchObject({ keepalive: true });
  });

  it("should show retryable notice on busy, unavailable, no-prose, and too-long attempts with safe copy", async () => {
    const busy = await availableSetup();
    busy.transport.acquireError = Object.assign(new Error("raw busy details"), { code: "speech_busy" });
    await busy.controller.play("r", "Hello.");
    expect(busy.controller.getSnapshot().active).toBeNull();
    expect(busy.controller.getSnapshot().notice).toMatchObject({
      kind: "error",
      code: "speech_busy",
      message: "Another Studio window is currently reading aloud.",
      guidance: "Try again when it finishes.",
      canRetry: true,
      replyKey: "r",
    });

    const unavailable = makeController();
    unavailable.transport.capabilities = {
      ok: true,
      available: false,
      reason: "speech_model_missing",
      guidance: "Run hf download ...",
    };
    await unavailable.controller.refreshAvailability();
    expect(unavailable.controller.getSnapshot().availability).toMatchObject({
      status: "unavailable",
      reason: "speech_model_missing",
      guidance: "Run hf download ...",
    });
    await unavailable.controller.play("r", "Hello.");
    expect(unavailable.controller.getSnapshot().notice).toMatchObject({
      code: "speech_model_missing",
      guidance: "Run hf download ...",
      canRetry: true,
      replyKey: "r",
    });
    expect(unavailable.transport.acquireCalls).toBe(0);
    unavailable.controller.showAvailabilityNotice("r");
    expect(unavailable.controller.getSnapshot().notice?.canRetry).toBe(true);

    const kinds = await availableSetup();
    await kinds.controller.play("r", "```ts\nconst x = 1;\n```");
    expect(kinds.controller.getSnapshot().notice).toMatchObject({
      kind: "info",
      code: "speech_no_prose",
      canRetry: false,
      replyKey: "r",
    });
    await kinds.controller.play("r", "a".repeat(20_001));
    expect(kinds.controller.getSnapshot().notice).toMatchObject({
      kind: "info",
      code: "speech_too_long",
      canRetry: false,
      replyKey: "r",
    });
    expect(kinds.transport.acquireCalls).toBe(0);
    kinds.controller.dismissNotice();
    expect(kinds.controller.getSnapshot().notice).toBeNull();
  });

  it("should map probe failures, audio support, and missing transports to unavailable states", async () => {
    const failed = makeController();
    failed.transport.capabilitiesError = Object.assign(new Error("offline"), { code: "speech_unreachable" });
    await failed.controller.refreshAvailability();
    expect(failed.controller.getSnapshot().availability).toMatchObject({
      status: "error",
      reason: "speech_unreachable",
    });
    expect(failed.controller.getSnapshot().availability.guidance).toContain("speckit-rest");

    const audioUnsupported = makeController({ isAudioSupported: () => false });
    await audioUnsupported.controller.refreshAvailability();
    expect(audioUnsupported.controller.getSnapshot().availability).toMatchObject({
      status: "unavailable",
      reason: "audio_output_unavailable",
    });
    await audioUnsupported.controller.play("r", "Hello.");
    expect(audioUnsupported.controller.getSnapshot().notice?.code).toBe("audio_output_unavailable");

    const noTransportController = new SpeechController({
      transport: null,
      sink: new FakeSpeechSink(),
      isAudioSupported: () => true,
    });
    await noTransportController.refreshAvailability();
    expect(noTransportController.getSnapshot().availability).toMatchObject({
      status: "unavailable",
      reason: "speech_unavailable",
    });
    await noTransportController.play("r", "Hello.");
    expect(noTransportController.getSnapshot().notice?.code).toBe("speech_unavailable");

    const recovered = makeController();
    recovered.transport.capabilities.available = false;
    recovered.transport.capabilities.reason = "speech_model_missing";
    await recovered.controller.refreshAvailability();
    recovered.transport.capabilities = { ok: true, available: true, sampleRate: 24000 };
    await recovered.controller.refreshAvailability();
    expect(recovered.controller.getSnapshot().availability.status).toBe("available");
  });

  it("should renew the lease on heartbeat and fail cleanly when the session expires", async () => {
    vi.useFakeTimers();
    const { controller, transport, sink } = await availableSetup({ heartbeatMs: 1_000 });
    const playPromise = controller.play("r", "Hello from Kokoro.");
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(sink.pending.length).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await flushMicrotasks();
    expect(transport.renewCalls).toBe(1);
    transport.renewError = Object.assign(new Error("expired"), { code: "speech_session_not_found" });
    await vi.advanceTimersByTimeAsync(1_000);
    await flushMicrotasks();
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().notice).toMatchObject({
      code: "speech_session_not_found",
      guidance: "Try again.",
      canRetry: true,
    });
    await playPromise;
  });

  it("should time out a stalled synthesis, stop audio, release the lease, and allow retry", async () => {
    vi.useFakeTimers();
    const { controller, transport, sink } = await availableSetup({ fetchTimeoutMs: 5_000 });
    transport.synthHandler = () => new Promise<ArrayBuffer>(() => {});
    const playPromise = controller.play("r", "Hello from Kokoro.");
    await flushMicrotasks();
    expect(controller.getSnapshot().active?.phase).toBe("preparing");
    await vi.advanceTimersByTimeAsync(5_000);
    await flushMicrotasks();
    expect(controller.getSnapshot().active).toBeNull();
    expect(controller.getSnapshot().notice).toMatchObject({
      code: "speech_timeout",
      message: "Reading this response timed out.",
      canRetry: true,
      replyKey: "r",
    });
    expect(sink.stopCalls).toBeGreaterThanOrEqual(1);
    expect(transport.releaseCalls.length).toBeGreaterThanOrEqual(1);
    await playPromise;

    transport.synthHandler = async () => new ArrayBuffer(4);
    const retry = controller.play("r", "Hello from Kokoro.");
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(sink.pending.length).toBe(1);
    sink.completeNext("ended");
    await retry;
  });

  it("should surface audio sink failures and unlock failures safely", async () => {
    const failed = await availableSetup();
    failed.sink.playError = Object.assign(new Error("device gone"), { code: "audio_output_unavailable" });
    await failed.controller.play("r", "Hello from Kokoro.");
    await flushMicrotasks();
    expect(failed.controller.getSnapshot().active).toBeNull();
    expect(failed.controller.getSnapshot().notice).toMatchObject({
      code: "audio_output_unavailable",
      guidance: "Use a browser that supports Web Audio playback.",
    });

    const unlockFailed = await availableSetup();
    unlockFailed.sink.unlockError = Object.assign(new Error("blocked"), { code: "audio_output_unavailable" });
    await unlockFailed.controller.play("r", "Hello from Kokoro.");
    expect(unlockFailed.controller.getSnapshot().notice?.code).toBe("audio_output_unavailable");
    expect(unlockFailed.transport.acquireCalls).toBe(0);
  });

  it("should dispose active playback with keepalive release and sink cleanup", async () => {
    const { controller, transport, sink } = await availableSetup();
    const playPromise = controller.play("r", "Hello from Kokoro.");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    await controller.dispose();
    expect(controller.getSnapshot().active).toBeNull();
    expect(sink.disposeCalls).toBe(1);
    expect(transport.releaseCalls.at(-1)).toEqual({ id: TEST_LEASE_ID, keepalive: true });
    await playPromise;
    await controller.dispose();
    expect(sink.disposeCalls).toBe(1);
  });

  it("should persist a document session on pagehide and restore paused at the saved position after reload", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const storage = memoryStorage();
    const markdown = "First sentence is here. Second sentence follows.";
    const plan = buildSpeechPlan(markdown, { maxChars: 100_000 });
    const first = await availableSetup({ storage });
    // 48,000 bytes = 24,000 Int16 samples at 24 kHz = 1,000 ms.
    first.transport.synthHandler = async () => new ArrayBuffer(48_000);
    const playPromise = first.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      voice: "am_michael",
      speed: 1.2,
      persist: true,
    });
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(first.sink.pending).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(250);
    first.controller.handlePageHide();
    expect(first.controller.getSnapshot().active).toBeNull();
    await playPromise;
    const saved = readPersistedSpeechSession(storage);
    expect(saved).toMatchObject({
      replyKey: "document:spec",
      contentFingerprint: plan.fingerprint,
      segmentIndex: 0,
      phase: "playing",
      voice: "am_michael",
      speed: 1.2,
    });
    expect(saved?.positionMs).toBeGreaterThanOrEqual(240);
    expect(saved?.positionMs).toBeLessThanOrEqual(260);

    // Reload: a new controller reads the persisted session and stages it paused.
    const reloaded = await availableSetup({ storage });
    reloaded.transport.synthHandler = async () => new ArrayBuffer(48_000);
    expect(
      reloaded.controller.maybeRestorePersistedSession({
        replyKey: "document:spec",
        plan,
        voice: "af_heart",
        speed: 1,
      }),
    ).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    const restoredActive = reloaded.controller.getSnapshot().active;
    expect(restoredActive).toMatchObject({
      replyKey: "document:spec",
      phase: "paused",
      segmentIndex: 0,
    });
    expect(restoredActive?.segmentDurationMs).toBeLessThan(1_000);
    expect(restoredActive?.segmentDurationMs).toBeGreaterThan(500);
    expect(reloaded.transport.synthCalls[0]).toMatchObject({ voice: "am_michael", speed: 1.2 });
    expect(reloaded.sink.pending).toHaveLength(0);

    // Resuming after reload plays only the remaining audio from the saved offset.
    await reloaded.controller.resume();
    await flushMicrotasks();
    expect(reloaded.sink.pending).toHaveLength(1);
    expect(reloaded.controller.getSnapshot().active?.phase).toBe("playing");
    expect(reloaded.sink.played[0]?.pcm.length).toBeLessThan(24_000);
    reloaded.sink.completeNext("ended");
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    await vi.waitFor(() => expect(reloaded.controller.getSnapshot().active).toBeNull());
    expect(readPersistedSpeechSession(storage)).toBeNull();
  });

  it("should auto-resume a restored playing session when the audio sink permits it", async () => {
    const storage = memoryStorage();
    const markdown = "Resume after reload.";
    const plan = buildSpeechPlan(markdown, { maxChars: 100_000 });
    const first = await availableSetup({ storage });
    const playPromise = first.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      persist: true,
    });
    await vi.waitFor(() => expect(first.sink.pending.length).toBe(1));
    first.controller.handlePageHide();
    await playPromise;

    const reloaded = await availableSetup({ storage });
    reloaded.transport.synthHandler = async () => new ArrayBuffer(48_000);
    reloaded.sink.tryAutoResumeResult = true;
    reloaded.controller.maybeRestorePersistedSession({ replyKey: "document:spec", plan });
    await vi.waitFor(() => expect(reloaded.sink.pending.length).toBe(1));
    expect(reloaded.sink.tryAutoResumeCalls).toBe(1);
    expect(reloaded.controller.getSnapshot().active?.phase).toBe("playing");
    reloaded.sink.completeNext("ended");
    await vi.waitFor(() => expect(reloaded.controller.getSnapshot().active).toBeNull());
  });

  it("should keep persistence across hidden+pagehide reload but clear it when returning to the same tab", async () => {
    const storage = memoryStorage();
    const markdown = "Reload ordering check.";
    const first = await availableSetup({ storage });
    const firstPlay = first.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      persist: true,
    });
    await vi.waitFor(() => expect(first.sink.pending.length).toBe(1));
    first.controller.handleVisibilityHidden();
    first.controller.handlePageHide();
    expect(readPersistedSpeechSession(storage)).toMatchObject({ replyKey: "document:spec" });
    await firstPlay;

    const second = await availableSetup({ storage });
    const secondPlay = second.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      persist: true,
    });
    await vi.waitFor(() => expect(second.sink.pending.length).toBe(1));
    second.controller.handleVisibilityHidden();
    expect(readPersistedSpeechSession(storage)).not.toBeNull();
    second.controller.handleVisibilityVisible();
    expect(readPersistedSpeechSession(storage)).toBeNull();
    await secondPlay;
  });

  it("should clear persisted playback on explicit stop and not restore mismatched content", async () => {
    const storage = memoryStorage();
    const markdown = "Stop should clear persistence.";
    const first = await availableSetup({ storage });
    const playPromise = first.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      persist: true,
    });
    await vi.waitFor(() => expect(first.sink.pending.length).toBe(1));
    expect(readPersistedSpeechSession(storage)).not.toBeNull();
    first.controller.stop();
    expect(readPersistedSpeechSession(storage)).toBeNull();
    await playPromise;

    const second = await availableSetup({ storage });
    const secondPlay = second.controller.play("document:spec", markdown, {
      maxChars: 100_000,
      persist: true,
    });
    await vi.waitFor(() => expect(second.sink.pending.length).toBe(1));
    second.controller.handlePageHide();
    await secondPlay;

    const third = await availableSetup({ storage });
    const changedPlan = buildSpeechPlan("Changed document.", { maxChars: 100_000 });
    expect(
      third.controller.maybeRestorePersistedSession({ replyKey: "document:spec", plan: changedPlan }),
    ).toBe(false);
    expect(readPersistedSpeechSession(storage)).toBeNull();
  });
});
