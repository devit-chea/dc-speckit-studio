import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { VStack } from "@astryxdesign/core/VStack";
import { Database, Maximize, Plus, ZoomIn, ZoomOut } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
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
} from "../../utils/mermaid-canvas-math";
import {
  renderMermaidSvg,
  useDocumentColorScheme,
} from "../../utils/mermaid-render";
import { resolveTableIdFromMermaidTarget } from "./erd-mermaid";

const KEYBOARD_PAN_PX = 48;
const DOUBLE_CLICK_ZOOM_FACTOR = 1.4;
const DOUBLE_CLICK_RESET_THRESHOLD = 3;
const DRAG_CLICK_THRESHOLD_PX = 5;

export interface ErdMermaidCanvasProps {
  code: string;
  /** Changes when the diagram structure changes (diagram switch, density, direction, revision) so viewport refits. */
  structureKey: string;
  entityIdToTableId: Readonly<Record<string, string>>;
  tableCount: number;
  isSourceVisible: boolean;
  isReadonly: boolean;
  colorMode?: "light" | "dark";
  fitRequestVersion: number;
  onSelectTable: (tableId: string | null) => void;
  onAddTable?: () => void;
  onSvgRendered?: (svg: string | null) => void;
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

export function ErdMermaidCanvas(props: ErdMermaidCanvasProps) {
  const documentScheme = useDocumentColorScheme();
  const effectiveScheme = props.colorMode ?? documentScheme;

  const viewportRef = useRef<HTMLElement | null>(null);
  const stageRef = useRef<HTMLElement | null>(null);
  const contentSizeRef = useRef<CanvasSize | null>(null);
  const dragOriginRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    didDrag: boolean;
  } | null>(null);
  const hasUserInteractedRef = useRef(false);
  const lastStructureKeyRef = useRef<string | null>(null);
  const onSvgRenderedRef = useRef(props.onSvgRendered);
  onSvgRenderedRef.current = props.onSvgRendered;

  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [transform, setTransform] = useState<CanvasTransform>({
    x: 0,
    y: 0,
    scale: 1,
  });
  const [isDragging, setIsDragging] = useState(false);

  const trimmed = props.code.trim();

  // Render Mermaid SVG whenever generated code or color scheme changes
  useEffect(() => {
    if (!trimmed) {
      setSvg(null);
      setError(null);
      setIsRendering(false);
      onSvgRenderedRef.current?.(null);
      return;
    }

    let isCancelled = false;
    setIsRendering(true);
    renderMermaidSvg(trimmed, effectiveScheme)
      .then((rendered) => {
        if (isCancelled) return;
        setSvg(rendered);
        setError(null);
        setIsRendering(false);
        onSvgRenderedRef.current?.(rendered);
      })
      .catch((err) => {
        if (isCancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setIsRendering(false);
        onSvgRenderedRef.current?.(null);
      });

    return () => {
      isCancelled = true;
    };
  }, [trimmed, effectiveScheme]);

  const getViewportSize = useCallback((): CanvasSize | null => {
    const el = viewportRef.current;
    if (!el) return null;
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
      setTransform((prev) =>
        zoomAroundPoint(prev, prev.scale * factor, cx, cy),
      );
    },
    [getViewportSize],
  );

  // Measure SVG natural size after render; auto-fit only on first render or structural diagram changes
  useLayoutEffect(() => {
    if (props.isSourceVisible || !svg) return;
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const measured = measureSvgNaturalSize(stageEl);
    contentSizeRef.current = measured;
    const isStructuralChange =
      lastStructureKeyRef.current !== props.structureKey;
    if (isStructuralChange) {
      lastStructureKeyRef.current = props.structureKey;
      hasUserInteractedRef.current = false;
    }
    if (measured && (!hasUserInteractedRef.current || isStructuralChange)) {
      fitToViewport();
    }
  }, [svg, props.isSourceVisible, props.structureKey, fitToViewport]);

  // Respond to explicit "Fit view" requests from the canvas toolbar
  useEffect(() => {
    if (props.fitRequestVersion === 0) return;
    hasUserInteractedRef.current = false;
    fitToViewport();
  }, [props.fitRequestVersion, fitToViewport]);

  // Refit automatically when viewport resizes before user has manually panned/zoomed
  useEffect(() => {
    if (props.isSourceVisible) return;
    const viewportEl = viewportRef.current;
    if (!viewportEl || typeof ResizeObserver === "undefined") return;

    const observer = new ResizeObserver(() => {
      if (!hasUserInteractedRef.current && contentSizeRef.current) {
        fitToViewport();
      }
    });
    observer.observe(viewportEl);
    return () => observer.disconnect();
  }, [props.isSourceVisible, fitToViewport]);

  // Non-passive wheel listener for cursor-anchored zoom
  useEffect(() => {
    if (props.isSourceVisible) return;
    const viewportEl = viewportRef.current;
    if (!viewportEl) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = viewportEl.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const factor = wheelScaleFactor(
        event.deltaY,
        event.deltaMode,
        event.ctrlKey || event.metaKey,
      );
      hasUserInteractedRef.current = true;
      setTransform((prev) =>
        zoomAroundPoint(prev, prev.scale * factor, pointerX, pointerY),
      );
    };

    viewportEl.addEventListener("wheel", handleWheel, { passive: false });
    return () => viewportEl.removeEventListener("wheel", handleWheel);
  }, [props.isSourceVisible, svg]);

  const handlePointerDown = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOriginRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: transform.x,
      startY: transform.y,
      didDrag: false,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startClientX;
    const dy = event.clientY - drag.startClientY;
    if (!drag.didDrag && Math.hypot(dx, dy) > DRAG_CLICK_THRESHOLD_PX) {
      drag.didDrag = true;
      hasUserInteractedRef.current = true;
    }
    if (drag.didDrag) {
      setTransform((prev) => ({
        ...prev,
        x: drag.startX + dx,
        y: drag.startY + dy,
      }));
    }
  };

  const endDrag = (
    event: React.PointerEvent<HTMLElement>,
    allowSelect: boolean,
  ) => {
    const drag = dragOriginRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const wasClick = !drag.didDrag;
    dragOriginRef.current = null;
    setIsDragging(false);

    if (allowSelect && wasClick) {
      const hitEl =
        typeof document !== "undefined"
          ? document.elementFromPoint(event.clientX, event.clientY)
          : (event.target as Element | null);
      const tableId = resolveTableIdFromMermaidTarget(
        hitEl,
        props.entityIdToTableId,
      );
      props.onSelectTable(tableId);
    }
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
    setTransform((prev) =>
      zoomAroundPoint(
        prev,
        prev.scale * DOUBLE_CLICK_ZOOM_FACTOR,
        pointerX,
        pointerY,
      ),
    );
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

  if (props.tableCount === 0 || !trimmed) {
    return (
      <Center height="100%" padding={6}>
        <EmptyState
          title="No tables to render in Mermaid view"
          description="Add a table to this diagram or adjust Focus Mode to view the Mermaid erDiagram."
          icon={<Icon icon={Database} size="lg" color="secondary" />}
          actions={
            !props.isReadonly && props.onAddTable ? (
              <Button
                label="Add Table"
                variant="primary"
                icon={<Icon icon={Plus} size="sm" />}
                onClick={props.onAddTable}
              />
            ) : undefined
          }
        />
      </Center>
    );
  }

  if (props.isSourceVisible) {
    return (
      <Section
        variant="transparent"
        padding={3}
        style={{ height: "100%", overflow: "auto" }}
      >
        <CodeBlock
          code={trimmed}
          language="plaintext"
          size="sm"
          width="100%"
        />
      </Section>
    );
  }

  if (error) {
    return (
      <Section
        variant="transparent"
        padding={4}
        style={{ height: "100%", overflow: "auto" }}
      >
        <VStack gap={3}>
          <Banner
            status="warning"
            title="Could not render Mermaid ERD"
            description={error}
          />
          <CodeBlock
            code={trimmed}
            language="plaintext"
            size="sm"
            width="100%"
          />
        </VStack>
      </Section>
    );
  }

  if (!svg && isRendering) {
    return (
      <Center height="100%" padding={6}>
        <Spinner size="md" label="Rendering Mermaid ERD…" />
      </Center>
    );
  }

  const zoomLabel = formatZoomPercent(transform.scale);

  return (
    <VStack className="sk-mermaid-frame sk-mermaid-frame--fill" gap={0}>
      <section
        ref={viewportRef}
        className={
          isDragging
            ? "sk-mermaid-viewport sk-mermaid-viewport--fill sk-mermaid-viewport--dragging"
            : "sk-mermaid-viewport sk-mermaid-viewport--fill"
        }
        aria-label="Interactive Mermaid ERD canvas. Drag to pan, scroll to zoom, click a table to inspect."
        tabIndex={0}
        style={{ backgroundPosition: `${transform.x}px ${transform.y}px` }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => endDrag(e, true)}
        onPointerCancel={(e) => endDrag(e, false)}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
      >
        {svg && (
          <figure
            ref={stageRef}
            className="sk-mermaid-stage"
            style={{
              transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        )}
      </section>

      <HStack
        gap={1}
        align="center"
        className="sk-mermaid-float sk-mermaid-float--bottom-end"
        role="toolbar"
        aria-label="Mermaid diagram zoom controls"
      >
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
      </HStack>
    </VStack>
  );
}
