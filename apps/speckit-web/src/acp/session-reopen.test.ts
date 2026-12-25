import { describe, expect, it } from "vitest";
import { hasHistoryToLoad, sessionOpenAction } from "./session-reopen";

describe("sessionOpenAction", () => {
  it("should stream a session that is running", () => {
    expect(sessionOpenAction({ isLive: true, reopen: "replay" }, true)).toBe("stream");
    expect(sessionOpenAction({ isLive: true, reopen: "none" }, false)).toBe("stream");
  });

  it("should reopen a stopped session when its agent can and the user can write", () => {
    expect(sessionOpenAction({ isLive: false, reopen: "replay" }, true)).toBe("reopen");
    expect(sessionOpenAction({ isLive: false, reopen: "resume" }, true)).toBe("reopen");
  });

  it("should say reopening needs write access for read-only users", () => {
    expect(sessionOpenAction({ isLive: false, reopen: "replay" }, false)).toBe("needs-write");
  });

  it("should not try to reopen when the agent can't reopen conversations or its sandbox was removed", () => {
    expect(sessionOpenAction({ isLive: false, reopen: "none" }, true)).toBe("cannot-reopen");
    expect(sessionOpenAction({ isLive: false, reopen: "none" }, false)).toBe("cannot-reopen");
    expect(
      sessionOpenAction(
        {
          isLive: false,
          reopen: "replay",
          sandbox: { mode: "shared", status: "removed", policy: { globalPreset: "allow-all", denyNetwork: [] } },
        },
        true,
      ),
    ).toBe("cannot-reopen");
    expect(
      sessionOpenAction(
        {
          isLive: false,
          reopen: "replay",
          sandbox: { mode: "shared", status: "stopped", policy: { globalPreset: "allow-all", denyNetwork: [] } },
        },
        true,
      ),
    ).toBe("reopen");
  });

  it("should try to reopen when the session's details haven't loaded yet", () => {
    expect(sessionOpenAction(null, true)).toBe("reopen");
    expect(sessionOpenAction(null, false)).toBe("needs-write");
  });
});

describe("hasHistoryToLoad", () => {
  it("should not show a loading state for a session with no turns yet", () => {
    expect(hasHistoryToLoad({ turnCount: 0 })).toBe(false);
  });

  it("should load history for a session that has turns", () => {
    expect(hasHistoryToLoad({ turnCount: 3 })).toBe(true);
  });

  it("should load history when the session's details haven't loaded yet", () => {
    expect(hasHistoryToLoad(null)).toBe(true);
  });
});
