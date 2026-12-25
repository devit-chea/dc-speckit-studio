import { useEffect, type RefObject } from "react";
import { useSdCanvasStore } from "./canvas-store/sd-canvas-provider";
import type { SdCanvasViewportHandle } from "./sd-canvas-viewport";
import { SD_PLAYBACK_SPEED_MS } from "./sd-scenario-presentation";

/**
 * Drives deterministic per-beat scenario playback timers and Auto-Follow Camera framing.
 * Mounted once inside `<SdCanvas>`; cleans up all timers automatically on pause, exit,
 * renderer switch, project switch, or unmount.
 */
export function useSdScenarioPlayer(viewportHandleRef: RefObject<SdCanvasViewportHandle | null>) {
  const presentedFlowId = useSdCanvasStore((s) => s.presentedFlowId);
  const activeBeatIndex = useSdCanvasStore((s) => s.activeBeatIndex);
  const isScenarioPlaying = useSdCanvasStore((s) => s.isScenarioPlaying);
  const playbackSpeed = useSdCanvasStore((s) => s.playbackSpeed);
  const renderer = useSdCanvasStore((s) => s.renderer);
  const isAutoFollowCamera = useSdCanvasStore((s) => s.isAutoFollowCamera);
  const isCameraFollowYielded = useSdCanvasStore((s) => s.isCameraFollowYielded);
  const cameraRecenterVersion = useSdCanvasStore((s) => s.cameraRecenterVersion);
  const activeBeatVisibleIds = useSdCanvasStore((s) => s.scenarioHighlight.activeBeat?.visibleElementIds ?? null);
  const participatingIds = useSdCanvasStore((s) => s.scenarioHighlight.participatingElementIds);
  const actions = useSdCanvasStore((s) => s.actions);

  // 1. Per-beat auto-advance timeout (never drifts; instantly reflects speed changes)
  useEffect(() => {
    if (!isScenarioPlaying || !presentedFlowId || renderer !== "interactive") return;
    const delayMs = SD_PLAYBACK_SPEED_MS[playbackSpeed];
    const timer = window.setTimeout(() => {
      actions.advanceScenarioTick();
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isScenarioPlaying, presentedFlowId, activeBeatIndex, playbackSpeed, renderer, actions]);

  // 2. Auto-Follow Camera: smoothly frames the active beat above the bottom explainer
  useEffect(() => {
    if (!presentedFlowId || renderer !== "interactive") return;
    if (!isAutoFollowCamera || isCameraFollowYielded) return;

    const targetIds =
      activeBeatVisibleIds && activeBeatVisibleIds.length > 0
        ? activeBeatVisibleIds
        : activeBeatIndex === null && participatingIds.size > 0
          ? [...participatingIds]
          : [];
    if (targetIds.length === 0) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    viewportHandleRef.current?.focusElements(targetIds, {
      instant: prefersReducedMotion,
      bottomReservePx: 188,
    });
  }, [
    presentedFlowId,
    activeBeatIndex,
    activeBeatVisibleIds,
    participatingIds,
    renderer,
    isAutoFollowCamera,
    isCameraFollowYielded,
    cameraRecenterVersion,
    viewportHandleRef,
  ]);
}
