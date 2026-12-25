import { Button } from "@astryxdesign/core/Button";
import { Dialog } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { VStack } from "@astryxdesign/core/VStack";
import { Maximize, Maximize2, Minimize2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  computeCenteredTransform,
  computeFitTransform,
  formatZoomPercent,
  MAX_CANVAS_SCALE,
  MIN_CANVAS_SCALE,
  wheelScaleFactor,
  ZOOM_STEP_FACTOR,
  zoomAroundPoint,
  type CanvasSize,
  type CanvasTransform,
} from "../utils/mermaid-canvas-math";

const KEYBOARD_PAN_PX = 48;
const DOUBLE_CLICK_ZOOM_FACTOR = 1.4;
const DOUBLE_CLICK_RESET_THRESHOLD = 3;

interface MermaidCanvasDialogProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  svg: string;
}

function measureSvgNaturalSize(stageEl: HTMLElement): CanvasSize | null {
  const svgEl = stageEl.querySelector("svg");
  if (!svgEl) return null;

  const viewBox = svgEl.viewBox?.baseVal;
  if (viewBox && viewBox.width > 0 && viewBox.height > 0) {
    svgEl.style.width = `${viewBox.width}px`;
    svgEl.style.height = `${viewBox.height}px`;
    svgEl.style.maxWidth = "none";
    return { width: viewBox.width, height: viewBox.height };
  }

  const rect = svgEl.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return { width: rect.width, height: rect.height };
  }
  return null;
}

export function MermaidCanvasDialog({ isOpen, onOpenChange, svg }: MermaidCanvasDialogProps) {
  const viewportRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const contentSizeRef = useRef<CanvasSize | null>(null);
  const dragOriginRef = useRef<{ pointerId: number; startClientX: number; startClientY: number; startX: number; startY: number } | null>(
    null,
  );
  const hasUserInteractedRef = useRef(false);

  const [transform, setTransform] = useState<CanvasTransform>({ x: 0, y: 0, scale: 1 });
  const [isDragging, setIsDragging] = useState(false);
  /** Fill the page (the app viewport), not the browser's Fullscreen API. */
  const [isPageFilled, setIsPageFilled] = useState(false);

  const getViewportSize = useCallback((): CanvasSize | null => {
    const el = viewportRef.current;
    if (!el) return null;
    // Use clientWidth/clientHeight so Dialog's entrance scale animation never skews initial fit.
    const width = el.clientWidth;
    const height = el.clientHeight;
    return width > 0 && height > 0 ? { width, height } : null;
  }, []);

  const fitToViewport = useCallback(() => {
    const viewport = getViewportSize();
    const content = contentSizeRef.current;
    if (!viewport || !content) return;
    setTransform(computeFitTransform(viewport, content));
  }, [getViewportSize]);

  const resetToActualSize = useCallback(() => {
    const viewport = getViewportSize();
    const content = contentSizeRef.current;
    if (!viewport || !content) {
      setTransform({ x: 0, y: 0, scale: 1 });
      return;
    }
    hasUserInteractedRef.current = true;
    setTransform(computeCenteredTransform(viewport, content, 1));
  }, [getViewportSize]);

  const zoomAtViewportCenter = useCallback(
    (factor: number) => {
      const viewport = getViewportSize();
      const cx = viewport ? viewport.width / 2 : 0;
      const cy = viewport ? viewport.height / 2 : 0;
      hasUserInteractedRef.current = true;
      setTransform((prev) => zoomAroundPoint(prev, prev.scale * factor, cx, cy));
    },
    [getViewportSize],
  );

  // Measure the rendered SVG and fit it into the canvas when opened or when SVG updates.
  useLayoutEffect(() => {
    if (!isOpen) return;
    hasUserInteractedRef.current = false;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const measured = measureSvgNaturalSize(stageEl);
    contentSizeRef.current = measured;
    if (measured) {
      fitToViewport();
    }
  }, [isOpen, svg, fitToViewport]);

  // Refit automatically if the dialog viewport finishes laying out or resizes before user interaction.
  useEffect(() => {
    if (!isOpen) return;
    const viewportEl = viewportRef.current;
    if (!viewportEl || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (!hasUserInteractedRef.current && contentSizeRef.current) {
        fitToViewport();
      }
    });
    observer.observe(viewportEl);
    return () => observer.disconnect();
  }, [isOpen, fitToViewport]);

  // Attach non-passive wheel listener so scrolling zooms smoothly around the cursor instead of scrolling the page.
  useEffect(() => {
    if (!isOpen) return;
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewportEl.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const factor = wheelScaleFactor(event.deltaY, event.deltaMode, event.ctrlKey || event.metaKey);
      hasUserInteractedRef.current = true;
      setTransform((prev) => zoomAroundPoint(prev, prev.scale * factor, pointerX, pointerY));
    };

    viewportEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewportEl.removeEventListener("wheel", handleWheel);
  }, [isOpen]);

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    hasUserInteractedRef.current = true;
    dragOriginRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: transform.x,
      startY: transform.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    setTransform((prev) => ({ ...prev, x: drag.startX + dx, y: drag.startY + dy }));
  };

  const endDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragOriginRef.current = null;
    setIsDragging(false);
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLElement>) => {
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;
    if (transform.scale >= DOUBLE_CLICK_RESET_THRESHOLD) {
      hasUserInteractedRef.current = false;
      fitToViewport();
      return;
    }
    const rect = viewportEl.getBoundingClientRect();
    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;
    hasUserInteractedRef.current = true;
    setTransform((prev) => zoomAroundPoint(prev, prev.scale * DOUBLE_CLICK_ZOOM_FACTOR, pointerX, pointerY));
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      zoomAtViewportCenter(ZOOM_STEP_FACTOR);
    } else if (event.key === "-" || event.key === "_") {
      event.preventDefault();
      zoomAtViewportCenter(1 / ZOOM_STEP_FACTOR);
    } else if (event.key === "0") {
      event.preventDefault();
      hasUserInteractedRef.current = false;
      fitToViewport();
    } else if (event.key === "1") {
      event.preventDefault();
      resetToActualSize();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      hasUserInteractedRef.current = true;
      setTransform((prev) => ({ ...prev, x: prev.x + KEYBOARD_PAN_PX }));
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      hasUserInteractedRef.current = true;
      setTransform((prev) => ({ ...prev, x: prev.x - KEYBOARD_PAN_PX }));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      hasUserInteractedRef.current = true;
      setTransform((prev) => ({ ...prev, y: prev.y + KEYBOARD_PAN_PX }));
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      hasUserInteractedRef.current = true;
      setTransform((prev) => ({ ...prev, y: prev.y - KEYBOARD_PAN_PX }));
    }
  };

  const zoomLabel = formatZoomPercent(transform.scale);

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      aria-label="Mermaid diagram"
      variant={isPageFilled ? "fullscreen" : "standard"}
      width="92vw"
      maxHeight={isPageFilled ? "100dvh" : "90dvh"}
      padding={0}
      onKeyDown={handleKeyDown}
    >
      {/* No header: the canvas uses the whole dialog; controls float over its corners. */}
      <VStack className="sk-mermaid-frame">
        <section
          ref={viewportRef}
          className={isDragging ? "sk-mermaid-viewport sk-mermaid-viewport--dragging" : "sk-mermaid-viewport"}
          aria-label="Interactive Mermaid diagram canvas. Drag to pan, scroll to zoom."
          tabIndex={0}
          style={{ backgroundPosition: `${transform.x}px ${transform.y}px` }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={handleDoubleClick}
        >
          <figure
            ref={stageRef}
            className="sk-mermaid-stage"
            style={{
              transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        </section>

        <HStack className="sk-mermaid-float sk-mermaid-float--top-end">
          <IconButton
            label="Close diagram"
            tooltip="Close (Esc)"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="xsm" />}
            onClick={() => onOpenChange(false)}
          />
        </HStack>

        <HStack gap={1} align="center" className="sk-mermaid-float sk-mermaid-float--bottom-end" role="toolbar" aria-label="Diagram view">
          <IconButton
            label="Zoom out"
            tooltip="Zoom out (-)"
            size="sm"
            variant="ghost"
            isDisabled={transform.scale <= MIN_CANVAS_SCALE + 0.001}
            icon={<Icon icon={ZoomOut} size="xsm" />}
            onClick={() => zoomAtViewportCenter(1 / ZOOM_STEP_FACTOR)}
          />
          <Button
            variant="ghost"
            size="sm"
            label={`Zoom ${zoomLabel}, click to reset to 100%`}
            tooltip="Reset to 100% (1)"
            onClick={resetToActualSize}
          >
            {zoomLabel}
          </Button>
          <IconButton
            label="Zoom in"
            tooltip="Zoom in (+)"
            size="sm"
            variant="ghost"
            isDisabled={transform.scale >= MAX_CANVAS_SCALE - 0.001}
            icon={<Icon icon={ZoomIn} size="xsm" />}
            onClick={() => zoomAtViewportCenter(ZOOM_STEP_FACTOR)}
          />
          <IconButton
            label="Fit diagram to canvas"
            tooltip="Fit to view (0)"
            size="sm"
            variant="ghost"
            icon={<Icon icon={Maximize} size="xsm" />}
            onClick={() => {
              hasUserInteractedRef.current = false;
              fitToViewport();
            }}
          />
          <IconButton
            label={isPageFilled ? "Exit full page" : "Full page"}
            tooltip={isPageFilled ? "Exit full page" : "Full page"}
            size="sm"
            variant="ghost"
            icon={<Icon icon={isPageFilled ? Minimize2 : Maximize2} size="xsm" />}
            onClick={() => setIsPageFilled((value) => !value)}
          />
        </HStack>
      </VStack>
    </Dialog>
  );
}
