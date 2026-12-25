import { afterEach, describe, expect, it } from "vitest";
import type { AcpGatewayClient } from "./gateway-client";
import { EMPTY_TRANSCRIPT, type Transcript } from "./transcript";
import { transcriptCache } from "./transcript-cache";
import type { SessionSummary } from "./types";
import { adjustPendingControl, isAwaitingInitialHistory, resolveInitialSessionView } from "./use-agent-session";

const FAKE_GATEWAY = {} as AcpGatewayClient;

function makeSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "s-1",
    agentId: "agy",
    agentLabel: "Antigravity",
    projectId: "alpha",
    cwd: "/tmp/alpha",
    createdAt: "2026-12-01T00:00:00.000Z",
    lastActivityAt: "2026-12-01T00:05:00.000Z",
    status: "ready",
    isBusy: false,
    isLive: true,
    runId: "run-1",
    turnCount: 2,
    title: "Refactor auth",
    titleSource: "generated",
    isArchived: false,
    reopen: "replay",
    endReason: null,
    pendingPermissions: 0,
    pendingQuestions: 0,
    hasSpeckitTools: true,
    agentInfo: null,
    ...overrides,
  };
}

function makeLoadedTranscript(): Transcript {
  return {
    ...EMPTY_TRANSCRIPT,
    status: "ready",
    lastSeq: 2,
    items: [{ kind: "user", id: "e1", text: "Hello", at: "2026-12-01T00:00:00.000Z" }],
  };
}

describe("resolveInitialSessionView", () => {
  afterEach(() => {
    transcriptCache.delete("s-1");
    transcriptCache.delete("s-2");
  });

  it("should start in loading state on refresh when sessionId is present and summary has not arrived yet", () => {
    const view = resolveInitialSessionView(FAKE_GATEWAY, "s-1", null);

    expect(view.isLoadingHistory).toBe(true);
    expect(view.transcript).toBe(EMPTY_TRANSCRIPT);
    expect(view.sessionId).toBe("s-1");
  });

  it("should start in loading state when opening an uncached session with turns", () => {
    const view = resolveInitialSessionView(FAKE_GATEWAY, "s-1", makeSummary({ turnCount: 3 }));

    expect(view.isLoadingHistory).toBe(true);
    expect(view.transcript).toBe(EMPTY_TRANSCRIPT);
  });

  it("should render cached transcript immediately without a loading spinner when the live run is cached", () => {
    const cachedTranscript = makeLoadedTranscript();
    transcriptCache.set("s-1", { transcript: cachedTranscript, isEnded: false, runId: "run-1" });

    const view = resolveInitialSessionView(FAKE_GATEWAY, "s-1", makeSummary({ id: "s-1", isLive: true, runId: "run-1" }));

    expect(view.isLoadingHistory).toBe(false);
    expect(view.transcript).toBe(cachedTranscript);
  });

  it("should skip loading state when switching to a brand-new 0-turn session", () => {
    const view = resolveInitialSessionView(FAKE_GATEWAY, "s-1", makeSummary({ turnCount: 0 }));

    expect(view.isLoadingHistory).toBe(false);
  });

  it("should ignore a mismatched summary from a previously open session", () => {
    const view = resolveInitialSessionView(FAKE_GATEWAY, "s-2", makeSummary({ id: "s-1", turnCount: 0 }));

    expect(view.isLoadingHistory).toBe(true);
  });

  it("should not load history when sessionId is null or gateway is unavailable", () => {
    expect(resolveInitialSessionView(FAKE_GATEWAY, null, null).isLoadingHistory).toBe(false);
    expect(resolveInitialSessionView(null, "s-1", null).isLoadingHistory).toBe(false);
  });
});

describe("isAwaitingInitialHistory", () => {
  it("should keep loading active while a session with expected history is still starting with no items", () => {
    expect(isAwaitingInitialHistory(true, { status: "starting", items: [] })).toBe(true);
  });

  it("should stop loading as soon as any transcript item arrives", () => {
    expect(isAwaitingInitialHistory(true, { status: "starting", items: makeLoadedTranscript().items })).toBe(false);
  });

  it("should stop loading once status leaves starting even if the session has no items", () => {
    expect(isAwaitingInitialHistory(true, { status: "ready", items: [] })).toBe(false);
    expect(isAwaitingInitialHistory(true, { status: "closed", items: [] })).toBe(false);
    expect(isAwaitingInitialHistory(true, { status: "failed", items: [] })).toBe(false);
  });

  it("should never wait for history when the session is not expected to have history", () => {
    expect(isAwaitingInitialHistory(false, { status: "starting", items: [] })).toBe(false);
  });
});

describe("adjustPendingControl", () => {
  it("should ref-count overlapping control updates and remove the key only when the last settles", () => {
    const initial = resolveInitialSessionView(FAKE_GATEWAY, "s-1", null).pendingControlCounts;
    expect(initial).toEqual({});

    const first = adjustPendingControl(initial, "model", 1);
    expect(first).toEqual({ model: 1 });

    const overlapping = adjustPendingControl(first, "model", 1);
    expect(overlapping).toEqual({ model: 2 });

    const withMode = adjustPendingControl(overlapping, "mode", 1);
    expect(withMode).toEqual({ model: 2, mode: 1 });

    const afterFirstModel = adjustPendingControl(withMode, "model", -1);
    expect(afterFirstModel).toEqual({ model: 1, mode: 1 });

    const afterSecondModel = adjustPendingControl(afterFirstModel, "model", -1);
    expect(afterSecondModel).toEqual({ mode: 1 });

    const settled = adjustPendingControl(afterSecondModel, "mode", -1);
    expect(settled).toEqual({});
    expect(adjustPendingControl(settled, "missing", -1)).toBe(settled);
  });
});
