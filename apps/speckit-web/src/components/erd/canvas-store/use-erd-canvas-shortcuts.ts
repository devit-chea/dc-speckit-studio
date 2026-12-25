import { useEffect } from "react";
import { isErdCanvasShortcutEventAllowed } from "../erd-canvas-state";
import { useErdCanvasStoreApi } from "./erd-canvas-provider";

/**
 * Centralized keyboard shortcut bridge for ERD canvas.
 * Reads live store state via `storeApi.getState()` so listeners attach once and
 * never re-bind on every state change.
 */
export function useErdCanvasShortcuts() {
  const storeApi = useErdCanvasStoreApi();

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const state = storeApi.getState();
      const { actions } = state;

      if (e.key === "Escape" && !e.defaultPrevented) {
        if (state.isDragging) {
          actions.cancelDrag();
        }
        if (state.isFullscreen) {
          e.preventDefault();
          actions.setFullscreen(false);
          return;
        }
        if (state.selectedEdgeId) {
          actions.selectEdge(null);
        }
        if (state.selectedNoteId) {
          actions.selectNote(null);
        }
        return;
      }

      if (!isErdCanvasShortcutEventAllowed(e)) return;

      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        actions.toggleFullscreen();
        return;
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
