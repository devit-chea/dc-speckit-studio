import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionSummary } from "../../acp/types";
import {
  announceSessionsSnapshot,
  announceSessionTitle,
  isWorkspaceSessionPollerActive,
  onSessionsSnapshotAnnounced,
  onSessionTitleAnnounced,
  readActiveSessionId,
  registerWorkspaceSessionPoller,
  resolveActiveSessionId,
  writeActiveSessionId,
  type PointerStorage,
  type SessionsSnapshot,
  type SessionTitleUpdate,
} from "./active-session-pointer";

function memoryStorage(): PointerStorage & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function summary(id: string, overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id,
    agentId: "fake",
    agentLabel: "Fake",
    projectId: "demo",
    cwd: "/tmp/demo",
    title: null,
    status: "ready",
    endReason: null,
    isLive: true,
    isBusy: false,
    pendingPermissions: 0,
    hasSpeckitTools: false,
    turnCount: 1,
    createdAt: "2026-11-28T10:00:00.000Z",
    lastActivityAt: "2026-11-28T10:00:00.000Z",
    agentInfo: null,
    runId: null,
    reopen: "replay",
    ...overrides,
  };
}

describe("active session pointer", () => {
  it("should remember the open chat per project under the documented key", () => {
    const storage = memoryStorage();
    writeActiveSessionId(storage, "demo", "s-1");
    writeActiveSessionId(storage, "other", "s-2");

    expect(storage.items.get("speckit_studio_agent_session:demo")).toBe("s-1");
    expect(readActiveSessionId(storage, "demo")).toBe("s-1");
    expect(readActiveSessionId(storage, "other")).toBe("s-2");
  });

  it("should forget the pointer when it is cleared", () => {
    const storage = memoryStorage();
    writeActiveSessionId(storage, "demo", "s-1");
    writeActiveSessionId(storage, "demo", null);
    expect(readActiveSessionId(storage, "demo")).toBeNull();
  });
});

describe("resolveActiveSessionId", () => {
  const ended = summary("ended", { isLive: false, status: "closed" });
  const newestLive = summary("live-new");
  const olderLive = summary("live-old");

  it("should keep the remembered session when it still exists, even if it has ended", () => {
    expect(resolveActiveSessionId("ended", [newestLive, ended])).toBe("ended");
  });

  it("should stay on the landing page when no session was requested, even when live sessions exist", () => {
    expect(resolveActiveSessionId(null, [newestLive, olderLive, ended])).toBeNull();
    expect(resolveActiveSessionId(null, [])).toBeNull();
  });

  it("should return to the landing page when the requested session no longer exists", () => {
    expect(resolveActiveSessionId("deleted", [ended, newestLive, olderLive])).toBeNull();
    expect(resolveActiveSessionId("deleted", [ended])).toBeNull();
  });
});

describe("session title broadcast (US1)", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    (globalThis as { window?: EventTarget }).window = new EventTarget();
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it("should deliver live title updates to listeners and stop after unsubscribe", () => {
    const received: SessionTitleUpdate[] = [];
    const unsubscribe = onSessionTitleAnnounced((update) => received.push(update));

    announceSessionTitle({
      projectId: "demo",
      sessionId: "s-1",
      title: "Fix mobile login timeout",
      titleSource: "generated",
    });
    expect(received).toEqual([
      {
        projectId: "demo",
        sessionId: "s-1",
        title: "Fix mobile login timeout",
        titleSource: "generated",
      },
    ]);

    unsubscribe();
    announceSessionTitle({
      projectId: "demo",
      sessionId: "s-1",
      title: "Ignored after unsubscribe",
      titleSource: "custom",
    });
    expect(received).toHaveLength(1);
  });

  it("should track workspace session poller registration and deliver session snapshots to subscribers", () => {
    expect(isWorkspaceSessionPollerActive()).toBe(false);
    const unregisterFirst = registerWorkspaceSessionPoller();
    const unregisterSecond = registerWorkspaceSessionPoller();
    expect(isWorkspaceSessionPollerActive()).toBe(true);

    const received: SessionsSnapshot[] = [];
    const unsubscribe = onSessionsSnapshotAnnounced((snapshot) => received.push(snapshot));

    const s1 = summary("s-1", { projectId: "alpha" });
    announceSessionsSnapshot({ sessions: [s1], startedAt: 1234 });
    expect(received).toEqual([{ sessions: [s1], startedAt: 1234 }]);

    unsubscribe();
    announceSessionsSnapshot({ sessions: [], startedAt: 5678 });
    expect(received).toHaveLength(1);

    unregisterFirst();
    expect(isWorkspaceSessionPollerActive()).toBe(true);
    unregisterSecond();
    expect(isWorkspaceSessionPollerActive()).toBe(false);
  });
});
