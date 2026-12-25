import { describe, expect, it, vi } from "vitest";
import { DictationController } from "./dictation-controller.js";
import { FakeDictationTransport, TEST_SESSION_ID } from "./__tests__/dictation-test-support.js";

function setup() {
  const transport = new FakeDictationTransport();
  const controller = new DictationController({ transport });
  const inserted: string[] = [];
  controller.registerComposer("composer-a", {
    contextKey: "project:session-1",
    canDictate: true,
    onInsertTranscript: (transcript) => {
      inserted.push(transcript);
      return true;
    },
  });
  return { transport, controller, inserted };
}

async function startRecording(transport: FakeDictationTransport, controller: DictationController, ownerId = "composer-a") {
  await controller.refreshCapabilities();
  await controller.start(ownerId);
  transport.emitRecording();
}

describe("DictationController shared app-wide store", () => {
  it("probes capabilities, transitions checking→idle/unavailable, and re-probes on demand", async () => {
    const { transport, controller } = setup();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "checking",
      capabilities: null,
      sessionId: null,
      ownerId: null,
      contextKey: null,
      startedAt: null,
      autoStopped: false,
      level: null,
      canDictate: true,
      notice: null,
    });
    await controller.refreshCapabilities();
    expect(controller.getSnapshot().phase).toBe("idle");
    expect(controller.getSnapshot().capabilities?.available).toBe(true);
    expect(transport.capabilitiesCalls).toBe(1);

    const inFlight = [controller.refreshCapabilities(), controller.refreshCapabilities()];
    await Promise.all(inFlight);
    expect(transport.capabilitiesCalls).toBe(2);

    transport.capabilities = {
      ok: true,
      available: false,
      reason: "hex_not_running",
      message: "Voice dictation needs the Hex desktop app running on this computer.",
      guidance: "Open Hex and keep it running, then check again.",
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    };
    await controller.refreshCapabilities();
    expect(controller.getSnapshot().phase).toBe("unavailable");
    expect(controller.getSnapshot().capabilities?.reason).toBe("hex_not_running");

    transport.capabilitiesError = new Error("network down");
    await controller.refreshCapabilities();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "unavailable",
      capabilities: { available: false, reason: "unavailable" },
    });

    const { controller: noTransport, transport: noTransportStub } = setup();
    void noTransportStub;
    const bare = new DictationController({ transport: null });
    expect(bare.getSnapshot().phase).toBe("unavailable");
    expect(bare.getSnapshot().capabilities?.available).toBe(false);
    expect(noTransport.getSnapshot().phase).toBe("checking");
  });

  it("records levels, stops to transcribing, and inserts a completed transcript exactly once at the current caret", async () => {
    const { transport, controller, inserted } = setup();
    const snapshots: number[] = [];
    controller.subscribe(() => snapshots.push(snapshots.length));
    await controller.refreshCapabilities();
    await controller.start("composer-a");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "starting",
      ownerId: "composer-a",
      contextKey: "project:session-1",
      sessionId: TEST_SESSION_ID,
      startedAt: null,
      level: null,
      notice: null,
    });
    expect(transport.startCalls).toBe(1);
    expect(transport.streamSessionId).toBe(TEST_SESSION_ID);

    transport.emitRecording(5000);
    expect(controller.getSnapshot()).toMatchObject({ phase: "recording", startedAt: 5000 });
    transport.emitLevel(-34.2, -8.1);
    expect(controller.getSnapshot().level).toEqual({ rmsDb: -34.2, peakDb: -8.1 });

    await controller.stop("composer-a");
    expect(transport.stopCalls).toBe(1);
    expect(controller.getSnapshot()).toMatchObject({ phase: "transcribing", autoStopped: false });
    transport.emitTranscribing(false);
    transport.emitResult("  Add a health check.  ", 1450, false);
    expect(inserted).toEqual(["  Add a health check.  "]);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "idle",
      sessionId: null,
      ownerId: null,
      contextKey: null,
      startedAt: null,
      autoStopped: false,
      level: null,
      notice: null,
    });

    // Duplicate/late terminal event is ignored.
    transport.emitResult("duplicate", 10, false);
    expect(inserted).toHaveLength(1);
    expect(snapshots.length).toBeGreaterThan(0);
  });

  it("handles empty/whitespace, auto-stop notices, oversized transcripts, and insert failures", async () => {
    const { transport, controller, inserted } = setup();
    await startRecording(transport, controller);
    // whitespace-only: no insert, neutral notice
    await controller.stop("composer-a");
    transport.emitResult("   \n ", 50, false);
    expect(inserted).toEqual([]);
    expect(controller.getSnapshot()).toMatchObject({
      phase: "idle",
      notice: { kind: "info", text: "No speech was recognized. Nothing was added to your draft." },
    });

    // autoStopped + empty
    await controller.start("composer-a");
    transport.emitRecording();
    await controller.stop("composer-a");
    transport.emitResult("", 50, true);
    expect(controller.getSnapshot().notice?.text).toBe(
      "Recording stopped at the 5-minute limit. No speech was recognized.",
    );

    // autoStopped + non-empty inserts and shows notice
    await controller.start("composer-a");
    transport.emitRecording();
    await controller.stop("composer-a");
    transport.emitResult("Final words", 60, true);
    expect(inserted).toEqual(["Final words"]);
    expect(controller.getSnapshot().notice?.text).toBe("Recording stopped at the 5-minute limit.");

    // oversized transcript rejected defensively without insert
    await controller.start("composer-a");
    transport.emitRecording();
    await controller.stop("composer-a");
    transport.emitResult("ok " + "x".repeat(256 * 1024), 60, false);
    expect(inserted).toEqual(["Final words"]);
    expect(controller.getSnapshot().notice).toMatchObject({
      kind: "error",
      text: "The dictation was too long to insert. Your draft was not changed.",
    });

    // insert callback failure surfaces alert and leaves draft unchanged
    controller.registerComposer("composer-fail", {
      contextKey: "ctx",
      canDictate: true,
      onInsertTranscript: () => false,
    });
    await controller.start("composer-fail");
    transport.emitRecording();
    await controller.stop("composer-fail");
    transport.emitResult("Not inserted", 60, false);
    expect(controller.getSnapshot().notice).toMatchObject({
      kind: "error",
      text: "Couldn't insert the dictation. Your draft was not changed.",
    });
  });

  it("blocks a second composer/app-wide session and handles busy/stop errors with guidance", async () => {
    const { transport, controller, inserted } = setup();
    controller.registerComposer("composer-b", {
      contextKey: "other",
      canDictate: true,
      onInsertTranscript: () => true,
    });
    await startRecording(transport, controller);
    await controller.start("composer-b");
    expect(transport.startCalls).toBe(1);
    controller.toggle("composer-b");
    expect(transport.startCalls).toBe(1);
    expect(controller.getSnapshot().ownerId).toBe("composer-a");

    await controller.stop("composer-a");
    transport.emitResult("a", 1, false);
    expect(inserted).toEqual(["a"]);

    transport.startError = { code: "dictation_busy", message: "server busy details" };
    await controller.start("composer-b");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      notice: {
        kind: "error",
        text: "Another dictation is already in progress.",
        canRetry: true,
      },
    });
    transport.startError = undefined;

    await startRecording(transport, controller, "composer-b");
    transport.stopError = Object.assign(new Error("stop failed"), { code: "dictation_failed" });
    await controller.stop("composer-b");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      notice: { kind: "error", text: "Voice dictation failed. Your draft was not changed." },
    });
    expect(transport.cancelCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("cancels owned active sessions on user cancel/context change/disable/unmount/submit/pagehide and ignores late results", async () => {
    const { transport, controller, inserted } = setup();
    await startRecording(transport, controller);
    await controller.cancel("composer-a");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "idle",
      sessionId: null,
      notice: null,
    });
    expect(transport.cancelCalls.at(-1)).toMatchObject({ sessionId: TEST_SESSION_ID });
    transport.emitResult("late", 1, false);
    expect(inserted).toEqual([]);

    // Context switch cancels silently
    await startRecording(transport, controller);
    controller.updateComposer("composer-a", { contextKey: "project:session-2" });
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", sessionId: null, notice: null });
    expect(transport.cancelCalls.length).toBe(2);
    transport.emitResult("late context", 1, false);
    expect(inserted).toEqual([]);

    // Disabled/read-only composer cancels
    await startRecording(transport, controller);
    controller.updateComposer("composer-a", { canDictate: false });
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", sessionId: null });
    expect(transport.cancelCalls.length).toBe(3);
    controller.updateComposer("composer-a", { canDictate: true });

    // Submit cancels silently before send
    await startRecording(transport, controller);
    controller.cancelForSubmit("composer-a");
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", sessionId: null, notice: null });
    expect(transport.cancelCalls.length).toBe(4);

    // Page hide cancels silently with keepalive
    await startRecording(transport, controller);
    controller.handlePageHide("composer-a");
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", sessionId: null, notice: null });
    expect(transport.cancelCalls.at(-1)).toMatchObject({
      sessionId: TEST_SESSION_ID,
      options: { keepalive: true },
    });
    transport.emitResult("late pagehide", 1, false);
    expect(inserted).toEqual([]);

    // Unmount cancels owned active session
    await startRecording(transport, controller);
    controller.unregisterComposer("composer-a");
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", sessionId: null });
    expect(transport.cancelCalls.length).toBeGreaterThanOrEqual(6);
  });

  it("toggles dictation from the keyboard shortcut only for an idle focused composer and stops active recordings globally", async () => {
    const { transport, controller, inserted } = setup();
    await controller.refreshCapabilities();
    expect(controller.toggleFromShortcut()).toBe(false);
    expect(transport.startCalls).toBe(0);
    expect(controller.getSnapshot().phase).toBe("idle");

    expect(controller.toggleFromShortcut("composer-a")).toBe(true);
    await Promise.resolve();
    expect(transport.startCalls).toBe(1);
    expect(controller.getSnapshot().phase).toBe("starting");
    transport.emitRecording();
    expect(controller.getSnapshot().phase).toBe("recording");

    // Even with focus elsewhere, the shortcut stops the active recording.
    expect(controller.toggleFromShortcut(undefined)).toBe(true);
    expect(transport.stopCalls).toBe(1);
    expect(controller.getSnapshot().phase).toBe("transcribing");
    // Pressing again while transcribing does not start/stop/cancel anything.
    expect(controller.toggleFromShortcut("composer-a")).toBe(false);
    expect(transport.startCalls).toBe(1);
    transport.emitResult("shortcut transcript", 10, false);
    expect(inserted).toEqual(["shortcut transcript"]);

    // Disabled composer cannot be started by shortcut.
    controller.updateComposer("composer-a", { canDictate: false });
    expect(controller.toggleFromShortcut("composer-a")).toBe(false);
    expect(transport.startCalls).toBe(1);
    controller.updateComposer("composer-a", { canDictate: true });

    // Focused second composer starts while no session is active; shortcut then stops it.
    controller.registerComposer("composer-b", {
      contextKey: "other",
      canDictate: true,
      onInsertTranscript: () => true,
    });
    expect(controller.toggleFromShortcut("composer-b")).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(transport.startCalls).toBe(2);
    transport.emitRecording();
    expect(controller.getSnapshot().phase).toBe("recording");
    expect(controller.toggleFromShortcut("composer-a")).toBe(true);
    await Promise.resolve();
    expect(transport.stopCalls).toBe(2);
    expect(controller.getSnapshot().phase).toBe("transcribing");
    await controller.cancel("composer-b", { silent: true });
  });

  it("handles unsupported/unavailable retry, dismiss, SSE errors, cancellation events, and stream failures", async () => {
    const { transport, controller } = setup();
    transport.capabilities = {
      ok: true,
      available: false,
      reason: "capture_unavailable",
      message: "Hex isn't ready to record audio.",
      guidance: "Open Hex, check its microphone access, then check again.",
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    };
    await controller.refreshCapabilities();
    await controller.start("composer-a");
    expect(transport.startCalls).toBe(0);
    expect(controller.getSnapshot().phase).toBe("unavailable");

    transport.capabilities = {
      ok: true,
      available: true,
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    };
    await controller.refreshCapabilities();
    expect(controller.getSnapshot().phase).toBe("idle");
    await controller.start("composer-a");
    expect(controller.getSnapshot().phase).toBe("starting");
    transport.emitRecording();
    transport.emitError("microphone_unavailable", "raw message", "guidance from server");
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      sessionId: null,
      notice: {
        kind: "error",
        text: "Hex can't access the microphone.",
        guidance: "Allow microphone access for Hex in your system privacy settings, then try again.",
      },
    });

    controller.dismissNotice();
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", notice: null });

    await controller.start("composer-a");
    transport.emitRecording();
    transport.emitCancelled();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "idle",
      notice: null,
    });

    await controller.start("composer-a");
    transport.emitRecording();
    transport.failStream(new Error("connection dropped"));
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.getSnapshot()).toMatchObject({
      phase: "error",
      notice: { kind: "error", text: "Studio couldn't reach its local dictation service." },
    });
    expect(vi.isMockFunction(controller.getSnapshot)).toBe(false);
  });
});
