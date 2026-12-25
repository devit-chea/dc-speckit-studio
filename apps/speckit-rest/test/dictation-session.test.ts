import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeHexDictationRecording } from "./fake-hex-dictation.js";
import { DictationSession } from "../src/modules/dictation/dictation-session.js";
import type { DictationServerEvent } from "../src/modules/dictation/hex-dictation.runtime.js";

function makeSession(overrides: Partial<ConstructorParameters<typeof DictationSession>[0]> = {}) {
  const handle = new FakeHexDictationRecording();
  const cleanupAbort = new AbortController();
  const events: Array<{ event: DictationServerEvent; terminal: boolean }> = [];
  const session = new DictationSession({
    id: "0123456789abcdef0123456789abcdef",
    startedAt: Date.now(),
    runtimeHandle: handle,
    cleanupAbort,
    onAutoStop: vi.fn((s: DictationSession) => {
      s.requestStop(true);
    }),
    onFinishTimeout: vi.fn(),
    onDisconnectGrace: vi.fn(),
    ...overrides,
  });
  const unsubscribe = session.subscribe((event, terminal) => events.push({ event, terminal }));
  return { session, handle, cleanupAbort, events, unsubscribe };
}

describe("DictationSession pure state machine", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("tracks startedAt/autoStopAt/id/state/autoStopped/stop fields/generation and ignores non-finite levels", () => {
    vi.useFakeTimers();
    const now = new Date("2026-12-18T00:00:00Z").getTime();
    vi.setSystemTime(now);
    const { session, cleanupAbort, handle } = makeSession({ id: "a".repeat(32) });
    expect(session.id).toBe("a".repeat(32));
    expect(session.state).toBe("recording");
    expect(session.startedAt).toBe(now);
    expect(session.autoStopAt).toBe(now + 300_000);
    expect(session.autoStopped).toBe(false);
    expect(session.stopRequestedAt).toBeNull();
    expect(session.finishDeadlineAt).toBeNull();
    expect(session.runtimeHandle).toBe(handle);
    expect(session.cleanupAbort).toBe(cleanupAbort);
    expect(session.generation).toBe(0);

    expect(session.recordLevel({ rmsDb: -30, peakDb: -10 })).toBe(true);
    expect(session.lastLevel).toEqual({ rmsDb: -30, peakDb: -10 });
    expect(session.recordLevel({ rmsDb: Number.NaN, peakDb: -10 })).toBe(false);
    expect(session.lastLevel).toEqual({ rmsDb: -30, peakDb: -10 });
  });

  it("emits current state, transitions to transcribing once with deadline, and is idempotent", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const { session, events } = makeSession();
    expect(session.currentStateEvent()).toMatchObject({
      type: "state",
      state: "recording",
      startedAt: 1000,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    });
    expect(session.requestStop(false)).toBe("started");
    expect(session.state).toBe("transcribing");
    expect(session.stopRequestedAt).toBe(1000);
    expect(session.finishDeadlineAt).toBe(56_000);
    expect(events.filter((e) => e.event.type === "state").at(-1)?.event).toMatchObject({
      type: "state",
      state: "transcribing",
      autoStopped: false,
    });
    expect(session.requestStop(true)).toBe("already-transcribing");
    expect(events.filter((e) => e.event.type === "state" && e.event.state === "transcribing")).toHaveLength(1);
    expect(session.currentStateEvent()).toMatchObject({ type: "state", state: "transcribing", autoStopped: false });
  });

  it("fires auto-stop callback after 300000 ms and finish deadline callback after 55000 ms", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const onAutoStop = vi.fn((s: DictationSession) => {
      s.requestStop(true);
    });
    const onFinishTimeout = vi.fn();
    const { session, events } = makeSession({ onAutoStop, onFinishTimeout });
    vi.advanceTimersByTime(299_999);
    expect(onAutoStop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onAutoStop).toHaveBeenCalledTimes(1);
    expect(session.autoStopped).toBe(true);
    expect(session.state).toBe("transcribing");
    expect(events.at(-1)?.event).toMatchObject({ type: "state", state: "transcribing", autoStopped: true });
    vi.advanceTimersByTime(54_999);
    expect(onFinishTimeout).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onFinishTimeout).toHaveBeenCalledWith(session);
  });

  it("marks terminal once, increments generation, clears timers/levels/subscribers, and ignores duplicates", () => {
    vi.useFakeTimers();
    const { session, events } = makeSession();
    session.recordLevel({ rmsDb: -20, peakDb: -5 });
    const first = session.markTerminal("completed", {
      type: "result",
      transcript: "hello",
      durationMs: 12,
      autoStopped: false,
    });
    expect(first).toBe(true);
    expect(session.state).toBe("completed");
    expect(session.generation).toBe(1);
    expect(session.lastLevel).toBeNull();
    expect(session.subscribers.size).toBe(0);
    expect(events.at(-1)).toEqual({
      terminal: true,
      event: { type: "result", transcript: "hello", durationMs: 12, autoStopped: false },
    });
    expect(
      session.markTerminal("failed", { type: "error", code: "dictation_failed", message: "oops" }),
    ).toBe(false);
    expect(session.generation).toBe(1);
    expect(session.requestStop(false)).toBe("terminal");
  });

  it("arms disconnect grace after last subscriber leaves and clears it on resubscribe", () => {
    vi.useFakeTimers();
    const onDisconnectGrace = vi.fn();
    const handle = new FakeHexDictationRecording();
    const session = new DictationSession({
      id: "b".repeat(32),
      startedAt: Date.now(),
      runtimeHandle: handle,
      cleanupAbort: new AbortController(),
      onDisconnectGrace,
    });
    const subscribe = (listener: (event: DictationServerEvent, terminal: boolean) => void) => session.subscribe(listener);
    const unsub1 = subscribe(() => {});
    expect(session.subscribers.size).toBe(1);
    unsub1();
    expect(session.subscribers.size).toBe(0);
    expect(session.disconnectTimer).not.toBeNull();
    const unsub2 = subscribe(() => {});
    expect(session.disconnectTimer).toBeNull();
    vi.advanceTimersByTime(1_999);
    expect(onDisconnectGrace).not.toHaveBeenCalled();
    unsub2();
    vi.advanceTimersByTime(2_000);
    expect(onDisconnectGrace).toHaveBeenCalledWith(session);
    expect(session.disconnectTimer).toBeNull();
  });

  it("does not arm disconnect grace after terminal state", () => {
    vi.useFakeTimers();
    const onDisconnectGrace = vi.fn();
    const { session, unsubscribe } = makeSession({ onDisconnectGrace });
    session.markTerminal("cancelled", { type: "state", state: "cancelled" });
    unsubscribe();
    vi.advanceTimersByTime(5_000);
    expect(onDisconnectGrace).not.toHaveBeenCalled();
    expect(session.disconnectTimer).toBeNull();
  });
});
