import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  loadAgentActivityPreviewMode,
  subscribeAgentActivityPreviewMode,
  type AgentActivityPreviewMode,
} from "../../api";

/** Subscribes to the user's persisted agent activity preview preference across surfaces and tabs. */
export function useAgentActivityPreviewMode(): AgentActivityPreviewMode {
  return useSyncExternalStore(
    subscribeAgentActivityPreviewMode,
    loadAgentActivityPreviewMode,
    loadAgentActivityPreviewMode,
  );
}

/** Resolves the target open state for an agent activity disclosure from the preference and live-turn flag. */
export function resolveActivityDisclosureOpen(
  mode: AgentActivityPreviewMode,
  isLive: boolean,
  explicitDefault?: boolean,
): boolean {
  if (explicitDefault !== undefined) return explicitDefault;
  if (mode === "expanded") return true;
  if (mode === "auto") return isLive;
  return false;
}

/**
 * Computes the next open state when the preview mode or live-turn status changes.
 * Returns `null` when the disclosure should keep its current (possibly user-toggled) state.
 */
export function reconcileActivityDisclosureOpen(params: {
  prevMode: AgentActivityPreviewMode;
  nextMode: AgentActivityPreviewMode;
  prevIsLive: boolean;
  nextIsLive: boolean;
  explicitDefault?: boolean;
}): boolean | null {
  if (params.explicitDefault !== undefined) return null;
  if (params.prevMode !== params.nextMode) {
    return resolveActivityDisclosureOpen(params.nextMode, params.nextIsLive);
  }
  if (params.nextMode === "auto" && params.prevIsLive !== params.nextIsLive) {
    return params.nextIsLive;
  }
  return null;
}

/**
 * Manages open/collapsed state for agent activity disclosures (`ActivityGroup`, `ToolCallGroup`,
 * `ThinkingDisclosure`) according to the user's preview mode preference:
 * - `"expanded"`: starts expanded and expands when switched to this mode.
 * - `"collapsed"`: starts collapsed and collapses when switched to this mode.
 * - `"auto"`: expands during a live turn (`isLive = true`) and collapses automatically when the
 *   turn finishes (`isLive` transitions `true -> false`), while respecting manual user toggles
 *   while a turn stays in the same live state.
 */
export function useActivityDisclosureState({
  isLive,
  previewMode,
  defaultIsOpen,
}: {
  isLive: boolean;
  previewMode?: AgentActivityPreviewMode;
  defaultIsOpen?: boolean;
}): [boolean, (next: boolean) => void] {
  const storedMode = useAgentActivityPreviewMode();
  const effectiveMode = previewMode ?? storedMode;
  const [isOpen, setIsOpen] = useState<boolean>(() =>
    resolveActivityDisclosureOpen(effectiveMode, isLive, defaultIsOpen),
  );
  const prevModeRef = useRef(effectiveMode);
  const prevIsLiveRef = useRef(isLive);

  useEffect(() => {
    const nextOpen = reconcileActivityDisclosureOpen({
      prevMode: prevModeRef.current,
      nextMode: effectiveMode,
      prevIsLive: prevIsLiveRef.current,
      nextIsLive: isLive,
      explicitDefault: defaultIsOpen,
    });
    prevModeRef.current = effectiveMode;
    prevIsLiveRef.current = isLive;

    if (nextOpen !== null) {
      setIsOpen(nextOpen);
    }
  }, [effectiveMode, isLive, defaultIsOpen]);

  return [isOpen, setIsOpen];
}
