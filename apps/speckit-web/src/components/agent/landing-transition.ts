import { buildDetailHash, buildGroupHash, type AppRoute } from "../../routes";

export type StagedWorkspaceTarget = { kind: "project"; id: string } | { kind: "group"; id: string };

export type LandingSpinUpPhase =
  | "awaiting_workspace"
  | "workspace_staged"
  | "spinning_up"
  | "session_open";

export interface LandingTransitionCommit {
  target: StagedWorkspaceTarget;
  sessionId: string;
}

export function formatWorkspaceTargetKey(target: StagedWorkspaceTarget): string {
  return `${target.kind}:${target.id}`;
}

export function resolveLandingPhase(input: {
  isLandingMode: boolean;
  stagedWorkspace: StagedWorkspaceTarget | null;
  isSpinningUp: boolean;
}): LandingSpinUpPhase {
  if (!input.isLandingMode) return "session_open";
  if (input.isSpinningUp && input.stagedWorkspace) return "spinning_up";
  if (input.stagedWorkspace) return "workspace_staged";
  return "awaiting_workspace";
}

export function isStagedWorkspaceAvailable(
  target: StagedWorkspaceTarget | null,
  projects: readonly { id: string }[],
  groups: readonly { id: string }[],
): boolean {
  if (!target || !target.id) return false;
  if (target.kind === "group") {
    return groups.some((group) => group.id === target.id);
  }
  return projects.some((project) => project.id === target.id);
}

export function resolveLandingCommitHash(target: StagedWorkspaceTarget, sessionId: string): string {
  if (target.kind === "group") {
    return buildGroupHash(target.id, "agent", sessionId);
  }
  return buildDetailHash(target.id, "agent", sessionId);
}

export function resolveLandingDrawerStatusText(input: {
  phase: LandingSpinUpPhase;
  workspaceLabel: string | null;
  agentLabel: string;
}): string {
  if (input.phase === "spinning_up") {
    return `Starting ${input.agentLabel}…`;
  }
  if (input.phase === "workspace_staged" && input.workspaceLabel) {
    return `Ready to chat in ${input.workspaceLabel}`;
  }
  return "Choose a project to start chatting";
}

/**
 * Resolves the React mount key for the unified AgentChatPage slot so transitioning
 * from `#/` (`landing-<epoch>`) into a newly spun-up project or group session preserves
 * the exact same mounted component tree (zero transcript flash, smooth right-sidebar glide),
 * while direct sidebar or URL navigation between workspaces rotates keys cleanly.
 */
export function resolveAgentSurfaceKey(input: {
  isLandingRoute: boolean;
  activeTargetKey: string | null;
  landingEpoch: number;
  transitionedTargetKey: string | null;
}): string {
  if (input.isLandingRoute) {
    return `landing-${input.landingEpoch}`;
  }
  if (input.activeTargetKey && input.transitionedTargetKey === input.activeTargetKey) {
    return `landing-${input.landingEpoch}`;
  }
  return input.activeTargetKey ?? `landing-${input.landingEpoch}`;
}

export interface LandingRouteResetDecision {
  clearStaged: boolean;
  clearTransitionedKey: boolean;
  bumpLandingEpoch: boolean;
}

/**
 * Decides whether a route navigation should clear staged landing state, drop the
 * landing-transition mount lock, or bump the landing epoch (e.g., on returning to `#/`).
 */
export function shouldResetLandingOnRouteChange(input: {
  nextRoute: AppRoute;
  transitionedTargetKey: string | null;
}): LandingRouteResetDecision {
  const { nextRoute, transitionedTargetKey } = input;
  const isReturningToLanding =
    nextRoute.page === "detail" && nextRoute.projectId === null && nextRoute.section === "agent";
  if (isReturningToLanding) {
    return { clearStaged: true, clearTransitionedKey: true, bumpLandingEpoch: true };
  }
  const nextTargetKey =
    nextRoute.page === "group" && (nextRoute.section === "agent" || nextRoute.section === "members")
      ? `group:${nextRoute.groupId}`
      : nextRoute.page === "detail" && nextRoute.section === "agent" && nextRoute.projectId
        ? `project:${nextRoute.projectId}`
        : null;
  const preservesTransition = Boolean(nextTargetKey && transitionedTargetKey && nextTargetKey === transitionedTargetKey);
  return {
    clearStaged: true,
    clearTransitionedKey: !preservesTransition,
    bumpLandingEpoch: false,
  };
}
