import { describe, expect, it } from "vitest";
import { parseHashRoute } from "../../routes";
import { resolveAnnouncedSessionHash, resolveRouteSessionTarget } from "./use-session-url-sync";

describe("resolveRouteSessionTarget", () => {
  it("should clear the active session to null on a plain project Agent URL", () => {
    expect(resolveRouteSessionTarget(parseHashRoute("#/projects/alpha"), "alpha")).toEqual({
      projectId: "alpha",
      sessionId: null,
    });
  });

  it("should clear the active session to null on the root URL for the default selected project", () => {
    expect(resolveRouteSessionTarget(parseHashRoute("#/"), "alpha")).toEqual({
      projectId: "alpha",
      sessionId: null,
    });
  });

  it("should target the explicit session id when a session URL is loaded", () => {
    expect(resolveRouteSessionTarget(parseHashRoute("#/projects/alpha/sessions/s-1"), "alpha")).toEqual({
      projectId: "alpha",
      sessionId: "s-1",
    });
  });

  it("should return null on non-agent pages so switching views preserves the open session pointer", () => {
    expect(resolveRouteSessionTarget(parseHashRoute("#/projects/alpha/spaces"), "alpha")).toBeNull();
    expect(resolveRouteSessionTarget(parseHashRoute("#/projects/alpha/focus"), "alpha")).toBeNull();
    expect(resolveRouteSessionTarget(parseHashRoute("#/sandbox"), "alpha")).toBeNull();
  });
});

describe("resolveAnnouncedSessionHash", () => {
  it("should update the hash when a new session starts from a plain project URL", () => {
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/projects/alpha"), "alpha", {
        projectId: "alpha",
        sessionId: "s-new",
      }),
    ).toBe("#/projects/alpha/sessions/s-new");
  });

  it("should update the hash when a new session starts from the root URL for the selected project", () => {
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/"), "alpha", {
        projectId: "alpha",
        sessionId: "s-new",
      }),
    ).toBe("#/projects/alpha/sessions/s-new");
  });

  it("should leave the root URL unchanged when clearing to null on mount", () => {
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/"), "alpha", {
        projectId: "alpha",
        sessionId: null,
      }),
    ).toBeNull();
  });

  it("should rewrite back to the plain project URL when closing or deleting the open session", () => {
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/projects/alpha/sessions/s-1"), "alpha", {
        projectId: "alpha",
        sessionId: null,
      }),
    ).toBe("#/projects/alpha");
  });

  it("should ignore announcements for other projects or non-agent pages", () => {
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/projects/alpha"), "alpha", {
        projectId: "beta",
        sessionId: "s-2",
      }),
    ).toBeNull();
    expect(
      resolveAnnouncedSessionHash(parseHashRoute("#/projects/alpha/spaces"), "alpha", {
        projectId: "alpha",
        sessionId: "s-2",
      }),
    ).toBeNull();
  });
});
