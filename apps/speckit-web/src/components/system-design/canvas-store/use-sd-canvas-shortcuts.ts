import { useEffect } from "react";
import { isCanvasShortcutEventAllowed } from "../sd-canvas-state";
import { useSdCanvasStoreApi } from "./sd-canvas-provider";

/**
 * Centralized keyboard shortcut bridge for System Design canvas.
 * Reads live store state via `storeApi.getState()` so listeners attach once and
 * never re-bind on every state change.
 */
export function useSdCanvasShortcuts() {
  const storeApi = useSdCanvasStoreApi();

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const state = storeApi.getState();
      const { actions } = state;

      if (e.key === "Escape" && !e.defaultPrevented) {
        if (state.isDragging) {
          actions.cancelDrag();
        }
        if (state.presentedFlowId) {
          e.preventDefault();
          actions.exitScenarioPresentation();
          return;
        }
        if (state.isFullscreen) {
          e.preventDefault();
          actions.setFullscreen(false);
          return;
        }
        if (state.selectedEdgeId) {
          actions.selectEdge(null);
        }
        return;
      }

      if (!isCanvasShortcutEventAllowed(e)) return;

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        actions.toggleFullscreen();
        return;
      }

      // Scenario presentation shortcuts take priority while presenting a scenario
      if (state.presentedFlowId) {
        if (e.key === "ArrowRight") {
          e.preventDefault();
          actions.stepScenarioBeat(1);
          return;
        }
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          actions.stepScenarioBeat(-1);
          return;
        }
        if ((e.key === "r" || e.key === "R") && !e.repeat) {
          e.preventDefault();
          actions.restartScenario({ autoPlay: true });
          return;
        }
        if (e.code === "Space" && !e.repeat && state.renderer === "interactive") {
          e.preventDefault();
          actions.toggleScenarioPlayback();
          return;
        }
      }

      if (state.renderer === "interactive") {
        if (e.key === "h" || e.key === "H") {
          e.preventDefault();
          actions.setToolMode("pan");
          return;
        }
        if (e.key === "v" || e.key === "V") {
          e.preventDefault();
          actions.setToolMode("select");
          return;
        }
        if (e.code === "Space" && !e.repeat) {
          e.preventDefault();
          actions.setSpacePanning(true);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        storeApi.getState().actions.setSpacePanning(false);
      }
    };

    const handleBlur = () => {
      const { actions, isSpacePanning, isDragging } = storeApi.getState();
      if (isSpacePanning) actions.setSpacePanning(false);
      if (isDragging) actions.cancelDrag();
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [storeApi]);
}
