import { Hand, Maximize2, Minus, MousePointer2, Plus } from "lucide-react";
import { memo, type CSSProperties, type RefObject } from "react";
import { useSdCanvasActions, useSdCanvasStore } from "./canvas-store/sd-canvas-provider";

export interface SdCanvasControlsProps {
  onZoomIn?: () => void;
  onZoomOut?: () => void;
  onFitView?: () => void;
  /** Updated imperatively on camera changes to display live zoom % with 0 React re-renders. */
  zoomLabelRef?: RefObject<HTMLSpanElement | null>;
}

const BUTTON_BASE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 28,
  height: 28,
  padding: 0,
  border: "none",
  borderBottom: "1px solid var(--color-border)",
  background: "var(--color-background-card)",
  color: "var(--color-text-primary)",
  cursor: "pointer",
};

const ACTIVE_TOOL_STYLE: CSSProperties = {
  ...BUTTON_BASE,
  background: "var(--color-background-muted)",
  color: "var(--color-data-categorical-blue)",
};

/**
 * Memoized Astryx-styled Canvas 2D zoom/fit + Hand/Select tool controls (zero @xyflow/react).
 * Subscribes strictly to `toolMode` and `isSpacePanning` — 0 re-renders on hover, drag, or pan/zoom.
 */
export const SdCanvasControls = memo(function SdCanvasControls({
  onZoomIn,
  onZoomOut,
  onFitView,
  zoomLabelRef,
}: SdCanvasControlsProps) {
  const isPanTool = useSdCanvasStore((s) => s.isSpacePanning || s.toolMode === "pan");
  const actions = useSdCanvasActions();

  return (
    <div
      role="toolbar"
      aria-label="Diagram navigation controls"
      data-sd-canvas-controls="true"
      style={{
        position: "absolute",
        left: 16,
        bottom: 16,
        zIndex: 40,
        display: "flex",
        flexDirection: "column",
        borderRadius: "var(--radius-container)",
        border: "1px solid var(--color-border-emphasized)",
        background: "var(--color-background-card)",
        boxShadow: "var(--shadow-low)",
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        style={BUTTON_BASE}
        aria-label="Zoom in"
        title="Zoom in (+)"
        onClick={onZoomIn}
      >
        <Plus size={14} strokeWidth={2} />
      </button>
      <button
        type="button"
        style={BUTTON_BASE}
        aria-label="Zoom out"
        title="Zoom out (-)"
        onClick={onZoomOut}
      >
        <Minus size={14} strokeWidth={2} />
      </button>
      <button
        type="button"
        style={BUTTON_BASE}
        aria-label="Fit view"
        title="Fit view (0)"
        onClick={onFitView}
      >
        <Maximize2 size={13} strokeWidth={2} />
      </button>
      <span
        ref={zoomLabelRef}
        aria-label="Current zoom level"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          height: 22,
          fontSize: 10,
          fontWeight: 600,
          color: "var(--color-text-secondary)",
          borderBottom: "1px solid var(--color-border)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        90%
      </span>
      <button
        type="button"
        className={isPanTool ? "sk-sd-ctrl-tool sk-sd-ctrl-tool--active" : "sk-sd-ctrl-tool"}
        style={isPanTool ? ACTIVE_TOOL_STYLE : BUTTON_BASE}
        aria-label="Hand tool (H)"
        aria-pressed={isPanTool}
        title="Hand / Pan tool (H · or hold Space)"
        onClick={() => actions.setToolMode("pan")}
      >
        <Hand size={14} strokeWidth={2} />
      </button>
      <button
        type="button"
        className={!isPanTool ? "sk-sd-ctrl-tool sk-sd-ctrl-tool--active" : "sk-sd-ctrl-tool"}
        style={{ ...(!isPanTool ? ACTIVE_TOOL_STYLE : BUTTON_BASE), borderBottom: "none" }}
        aria-label="Selection tool (V)"
        aria-pressed={!isPanTool}
        title="Select & drag tool (V)"
        onClick={() => actions.setToolMode("select")}
      >
        <MousePointer2 size={14} strokeWidth={2} />
      </button>
    </div>
  );
});
