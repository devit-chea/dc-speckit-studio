import { describe, expect, it } from "vitest";
import { hasUnseenActivity, sessionActivity } from "./session-activity";
import type { SessionSummary } from "./types";

function summary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    id: "s-1",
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
    lastActivityAt: "2026-11-28T10:05:00.000Z",
    agentInfo: null,
    runId: null,
    reopen: "replay",
    ...overrides,
  };
}

describe("sessionActivity", () => {
  it("should say the session needs you while an agent question waits", () => {
    expect(sessionActivity(summary({ isBusy: true, pendingQuestions: 1 }))).toBe("needs-you");
  });

  it("should report failed before anything else", () => {
    expect(sessionActivity(summary({ status: "failed", isBusy: true, pendingPermissions: 2 }))).toBe("failed");
  });

  it("should report ended for closed sessions", () => {
    expect(sessionActivity(summary({ status: "closed", isLive: false, isBusy: true }))).toBe("ended");
  });

  it("should report needs-you when a permission request is open, even mid-turn", () => {
    expect(sessionActivity(summary({ pendingPermissions: 1, isBusy: true }))).toBe("needs-you");
  });

  it("should report working during a turn", () => {
    expect(sessionActivity(summary({ isBusy: true }))).toBe("working");
  });

  it("should report idle when ready with nothing running", () => {
    expect(sessionActivity(summary())).toBe("idle");
    expect(sessionActivity(summary({ status: "starting" }))).toBe("idle");
  });
});

describe("hasUnseenActivity", () => {
  it("should flag activity after the last time the user viewed the session", () => {
    expect(hasUnseenActivity(summary(), "2026-11-28T10:01:00.000Z")).toBe(true);
  });

  it("should not flag activity the user has already seen", () => {
    expect(hasUnseenActivity(summary(), "2026-11-28T10:05:00.000Z")).toBe(false);
  });

  it("should not flag sessions the user has never opened in this browser", () => {
    expect(hasUnseenActivity(summary(), null)).toBe(false);
  });
});
