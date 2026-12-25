import { describe, expect, it } from "vitest";
import type { SessionSummary } from "../../acp/types";
import { SIDEBAR_SESSION_LIMIT, sessionsForProject, visibleSidebarSessions } from "./project-sessions";

function session(overrides: Partial<SessionSummary>): SessionSummary {
  return {
    id: "s",
    agentId: "claude",
    agentLabel: "Claude",
    projectId: "alpha",
    cwd: "/tmp/alpha",
    title: null,
    status: "ready",
    endReason: null,
    isLive: true,
    isBusy: false,
    pendingPermissions: 0,
    hasSpeckitTools: false,
    turnCount: 0,
    createdAt: "2026-11-28T09:00:00.000Z",
    lastActivityAt: "2026-11-28T09:00:00.000Z",
    agentInfo: null,
    ...overrides,
  } as SessionSummary;
}

describe("sessionsForProject", () => {
  it("should only include sessions from the given project", () => {
    const sessions = [session({ id: "a1" }), session({ id: "b1", projectId: "beta" })];
    expect(sessionsForProject(sessions, "alpha").map((s) => s.id)).toEqual(["a1"]);
  });

  it("should leave archived sessions out of the sidebar", () => {
    const sessions = [session({ id: "kept", isLive: false }), session({ id: "archived", isLive: false, isArchived: true })];
    expect(sessionsForProject(sessions, "alpha").map((s) => s.id)).toEqual(["kept"]);
  });

  it("should list running sessions before ended ones, newest activity first", () => {
    const sessions = [
      session({ id: "ended-new", isLive: false, lastActivityAt: "2026-11-28T12:00:00.000Z" }),
      session({ id: "live-old", lastActivityAt: "2026-11-28T08:00:00.000Z" }),
      session({ id: "live-new", lastActivityAt: "2026-11-28T10:00:00.000Z" }),
      session({ id: "ended-old", isLive: false, lastActivityAt: "2026-11-28T07:00:00.000Z" }),
    ];
    expect(sessionsForProject(sessions, "alpha").map((s) => s.id)).toEqual(["live-new", "live-old", "ended-new", "ended-old"]);
  });

  it("should not throw when an older gateway omits lastActivityAt", () => {
    const legacy = (id: string, createdAt: string) =>
      session({ id, createdAt, lastActivityAt: undefined as unknown as string });
    const sessions = [legacy("old", "2026-11-28T08:00:00.000Z"), legacy("new", "2026-11-28T10:00:00.000Z")];
    expect(sessionsForProject(sessions, "alpha").map((s) => s.id)).toEqual(["new", "old"]);
  });

  it("should not reorder the caller's array", () => {
    const sessions = [session({ id: "x", isLive: false }), session({ id: "y" })];
    sessionsForProject(sessions, "alpha");
    expect(sessions.map((s) => s.id)).toEqual(["x", "y"]);
  });
});

describe("visibleSidebarSessions", () => {
  const many = Array.from({ length: SIDEBAR_SESSION_LIMIT + 2 }, (_, i) => session({ id: `s${i}` }));

  it("should cap the rows at the sidebar limit", () => {
    expect(visibleSidebarSessions(many, null, false)).toHaveLength(SIDEBAR_SESSION_LIMIT);
  });

  it("should show every row when the user asked for all", () => {
    expect(visibleSidebarSessions(many, null, true)).toHaveLength(many.length);
  });

  it("should show every row when the selected session would be hidden past the limit", () => {
    const hiddenId = `s${SIDEBAR_SESSION_LIMIT + 1}`;
    expect(visibleSidebarSessions(many, hiddenId, false).map((s) => s.id)).toContain(hiddenId);
  });

  it("should keep the cap when the selected session is already within it", () => {
    expect(visibleSidebarSessions(many, "s0", false)).toHaveLength(SIDEBAR_SESSION_LIMIT);
  });
});
