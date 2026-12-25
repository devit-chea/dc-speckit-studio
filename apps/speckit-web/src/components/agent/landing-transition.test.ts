import { describe, expect, it } from "vitest";
import {
  formatWorkspaceTargetKey,
  isStagedWorkspaceAvailable,
  resolveAgentSurfaceKey,
  resolveLandingCommitHash,
  resolveLandingDrawerStatusText,
  resolveLandingPhase,
  shouldResetLandingOnRouteChange,
  type StagedWorkspaceTarget,
} from "./landing-transition";

describe("landing-transition", () => {
  it("should format project and group workspace target keys", () => {
    expect(formatWorkspaceTargetKey({ kind: "project", id: "speckit-studio" })).toBe("project:speckit-studio");
    expect(formatWorkspaceTargetKey({ kind: "group", id: "platform" })).toBe("group:platform");
  });

  it("should resolve landing spin-up phases accurately", () => {
    expect(
      resolveLandingPhase({ isLandingMode: false, stagedWorkspace: null, isSpinningUp: false }),
    ).toBe("session_open");

    expect(
      resolveLandingPhase({ isLandingMode: true, stagedWorkspace: null, isSpinningUp: false }),
    ).toBe("awaiting_workspace");

    expect(
      resolveLandingPhase({
        isLandingMode: true,
        stagedWorkspace: { kind: "project", id: "alpha" },
        isSpinningUp: false,
      }),
    ).toBe("workspace_staged");

    expect(
      resolveLandingPhase({
        isLandingMode: true,
        stagedWorkspace: { kind: "project", id: "alpha" },
        isSpinningUp: true,
      }),
    ).toBe("spinning_up");
  });

  it("should validate staged workspace availability against registered projects and groups", () => {
    const projects = [{ id: "alpha" }, { id: "beta" }];
    const groups = [{ id: "platform" }];

    expect(isStagedWorkspaceAvailable(null, projects, groups)).toBe(false);
    expect(isStagedWorkspaceAvailable({ kind: "project", id: "" }, projects, groups)).toBe(false);
    expect(isStagedWorkspaceAvailable({ kind: "project", id: "alpha" }, projects, groups)).toBe(true);
    expect(isStagedWorkspaceAvailable({ kind: "project", id: "deleted" }, projects, groups)).toBe(false);
    expect(isStagedWorkspaceAvailable({ kind: "group", id: "platform" }, projects, groups)).toBe(true);
    expect(isStagedWorkspaceAvailable({ kind: "group", id: "removed-group" }, projects, groups)).toBe(false);
  });

  it("should build canonical session commit hashes for both projects and groups", () => {
    const projectTarget: StagedWorkspaceTarget = { kind: "project", id: "my project" };
    const groupTarget: StagedWorkspaceTarget = { kind: "group", id: "platform" };

    expect(resolveLandingCommitHash(projectTarget, "sess-123")).toBe("#/projects/my%20project/sessions/sess-123");
    expect(resolveLandingCommitHash(groupTarget, "sess-456")).toBe("#/groups/platform/sessions/sess-456");
  });

  it("should return clear accessible status text for each landing phase", () => {
    expect(
      resolveLandingDrawerStatusText({
        phase: "awaiting_workspace",
        workspaceLabel: null,
        agentLabel: "Google Antigravity",
      }),
    ).toBe("Choose a project to start chatting");

    expect(
      resolveLandingDrawerStatusText({
        phase: "workspace_staged",
        workspaceLabel: "speckit-studio",
        agentLabel: "Google Antigravity",
      }),
    ).toBe("Ready to chat in speckit-studio");

    expect(
      resolveLandingDrawerStatusText({
        phase: "spinning_up",
        workspaceLabel: "speckit-studio",
        agentLabel: "Google Antigravity",
      }),
    ).toBe("Starting Google Antigravity…");
  });

  it("should preserve the landing mount key across a landing-to-session transition and rotate on direct switches", () => {
    // On #/ landing route
    expect(
      resolveAgentSurfaceKey({
        isLandingRoute: true,
        activeTargetKey: null,
        landingEpoch: 1,
        transitionedTargetKey: null,
      }),
    ).toBe("landing-1");

    // Immediately after committing transition to project:beta — preserves landing-1 key (zero remount!)
    expect(
      resolveAgentSurfaceKey({
        isLandingRoute: false,
        activeTargetKey: "project:beta",
        landingEpoch: 1,
        transitionedTargetKey: "project:beta",
      }),
    ).toBe("landing-1");

    // Same for a Project Group transition — preserves landing-1 key (zero remount!)
    expect(
      resolveAgentSurfaceKey({
        isLandingRoute: false,
        activeTargetKey: "group:platform",
        landingEpoch: 2,
        transitionedTargetKey: "group:platform",
      }),
    ).toBe("landing-2");

    // Direct sidebar navigation to a different project rotates to that workspace's key
    expect(
      resolveAgentSurfaceKey({
        isLandingRoute: false,
        activeTargetKey: "project:alpha",
        landingEpoch: 1,
        transitionedTargetKey: "project:beta",
      }),
    ).toBe("project:alpha");

    // Direct load of a project/group URL without prior landing transition uses its workspace key
    expect(
      resolveAgentSurfaceKey({
        isLandingRoute: false,
        activeTargetKey: "group:platform",
        landingEpoch: 0,
        transitionedTargetKey: null,
      }),
    ).toBe("group:platform");
  });

  it("should determine when a route change resets staged landing state and rotates landing epoch", () => {
    // Returning to `#/` via Back button or home link resets staged workspace & rotates epoch
    expect(
      shouldResetLandingOnRouteChange({
        nextRoute: { page: "detail", projectId: null, section: "agent" },
        transitionedTargetKey: "project:beta",
      }),
    ).toEqual({ clearStaged: true, clearTransitionedKey: true, bumpLandingEpoch: true });

    // Committing a landing transition to the matching project preserves transitionedTargetKey (no remount)
    expect(
      shouldResetLandingOnRouteChange({
        nextRoute: { page: "detail", projectId: "beta", section: "agent", sessionId: "s-1" },
        transitionedTargetKey: "project:beta",
      }),
    ).toEqual({ clearStaged: true, clearTransitionedKey: false, bumpLandingEpoch: false });

    // Direct navigation to another project or group clears both staged and transitioned keys
    expect(
      shouldResetLandingOnRouteChange({
        nextRoute: { page: "detail", projectId: "alpha", section: "agent" },
        transitionedTargetKey: "project:beta",
      }),
    ).toEqual({ clearStaged: true, clearTransitionedKey: true, bumpLandingEpoch: false });

    expect(
      shouldResetLandingOnRouteChange({
        nextRoute: { page: "group", groupId: "platform", section: "agent", sessionId: "s-9" },
        transitionedTargetKey: "project:beta",
      }),
    ).toEqual({ clearStaged: true, clearTransitionedKey: true, bumpLandingEpoch: false });
  });
});
