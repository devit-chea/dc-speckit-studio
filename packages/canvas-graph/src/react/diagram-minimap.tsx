import { useEffect, useImperativeHandle, useRef, type MutableRefObject } from "react";
import { getVisibleWorldBounds } from "../core/camera.js";
import { traceRoundedRect } from "../core/canvas-primitives.js";
import { withAlpha } from "../core/theme-resolver.js";
import {
  clampDpr,
  type CameraTransform,
  type DiagramRendererDelegate,
  type DiagramScene,
  type DiagramThemeTokens,
  type ViewportSize,
} from "../core/types.js";

const MINIMAP_WIDTH = 188;
const MINIMAP_HEIGHT = 124;
const MINIMAP_PAD = 10;

export interface DiagramMinimapHandle {
  syncCamera(camera: CameraTransform, viewport: ViewportSize, theme: DiagramThemeTokens): void;
}

export interface DiagramMinimapProps<TNodeData = unknown, TEdgeData = unknown> {
  scene: DiagramScene<TNodeData, TEdgeData>;
  delegate: DiagramRendererDelegate<TNodeData, TEdgeData>;
  minimapRef: MutableRefObject<DiagramMinimapHandle | null>;
  initialCamera: CameraTransform;
  initialViewport: ViewportSize;
  initialTheme: DiagramThemeTokens;
  onNavigateCamera: (camera: CameraTransform) => void;
}

/**
 * Lightweight Canvas 2D interactive minimap.
 * Syncs live camera updates imperatively via `minimapRef.current.syncCamera(...)` (0 React re-renders).
 */
export function DiagramMinimap<TNodeData = unknown, TEdgeData = unknown>({
  scene,
  delegate,
  minimapRef,
  initialCamera,
  initialViewport,
  initialTheme,
  onNavigateCamera,
}: DiagramMinimapProps<TNodeData, TEdgeData>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<CameraTransform>(initialCamera);
  const viewportRef = useRef<ViewportSize>(initialViewport);
  const themeRef = useRef<DiagramThemeTokens>(initialTheme);
  const isDraggingRef = useRef(false);

  const computeMapping = () => {
    const bounds = scene.contentBounds ?? { x: 0, y: 0, width: 1000, height: 600 };
    const visWorld = getVisibleWorldBounds(cameraRef.current, viewportRef.current, 0);
    const minX = Math.min(bounds.x, visWorld.x);
    const minY = Math.min(bounds.y, visWorld.y);
    const maxX = Math.max(bounds.x + bounds.width, visWorld.x + visWorld.width);
    const maxY = Math.max(bounds.y + bounds.height, visWorld.y + visWorld.height);
    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);
    const usableW = MINIMAP_WIDTH - MINIMAP_PAD * 2;
    const usableH = MINIMAP_HEIGHT - MINIMAP_PAD * 2;
    const scale = Math.min(usableW / worldW, usableH / worldH);
    const offsetX = MINIMAP_PAD + (usableW - worldW * scale) / 2 - minX * scale;
    const offsetY = MINIMAP_PAD + (usableH - worldH * scale) / 2 - minY * scale;
    return { scale, offsetX, offsetY, visWorld };
  };

  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = clampDpr(typeof window !== "undefined" ? window.devicePixelRatio : 1);
    const bw = Math.round(MINIMAP_WIDTH * dpr);
    const bh = Math.round(MINIMAP_HEIGHT * dpr);
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;

    const theme = themeRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, MINIMAP_WIDTH, MINIMAP_HEIGHT);
    ctx.fillStyle = theme.backgroundCard;
    ctx.fillRect(0, 0, MINIMAP_WIDTH, MINIMAP_HEIGHT);

    const { scale, offsetX, offsetY, visWorld } = computeMapping();

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    for (const node of scene.nodes) {
      delegate.drawMinimapNode(ctx, node, theme);
    }
    ctx.restore();

    // Draw live viewport indicator rectangle
    const rx = visWorld.x * scale + offsetX;
    const ry = visWorld.y * scale + offsetY;
    const rw = Math.max(8, visWorld.width * scale);
    const rh = Math.max(6, visWorld.height * scale);
    traceRoundedRect(ctx, rx, ry, rw, rh, 2);
    ctx.fillStyle = withAlpha(theme.accents.blue, 0.14);
    ctx.fill();
    ctx.strokeStyle = theme.accents.blue;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  };

  useImperativeHandle(
    minimapRef,
    () => ({
      syncCamera(camera, viewport, theme) {
        cameraRef.current = camera;
        viewportRef.current = viewport;
        themeRef.current = theme;
        if (containerRef.current) {
          containerRef.current.style.borderRadius = `${theme.radiusContainer}px`;
          containerRef.current.style.borderColor = theme.borderEmphasized;
          containerRef.current.style.background = theme.backgroundCard;
        }
        draw();
      },
    }),
    [scene, delegate],
  );

  useEffect(() => {
    draw();
  }, [scene, delegate]);

  const jumpToClientPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const { scale, offsetX, offsetY } = computeMapping();
    const worldX = (mx - offsetX) / scale;
    const worldY = (my - offsetY) / scale;
    const cur = cameraRef.current;
    const vp = viewportRef.current;
    onNavigateCamera({
      x: vp.width / 2 - worldX * cur.zoom,
      y: vp.height / 2 - worldY * cur.zoom,
      zoom: cur.zoom,
    });
  };

  return (
    <div
      ref={containerRef}
      data-diagram-minimap="true"
      aria-label="Diagram minimap"
      style={{
        position: "absolute",
        right: 16,
        bottom: 16,
        zIndex: 40,
        width: MINIMAP_WIDTH,
        height: MINIMAP_HEIGHT,
        borderRadius: initialTheme.radiusContainer,
        border: `1px solid ${initialTheme.borderEmphasized}`,
        background: initialTheme.backgroundCard,
        boxShadow: "var(--shadow-low, 0 2px 8px rgba(0, 0, 0, 0.12))",
        overflow: "hidden",
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ display: "block", width: MINIMAP_WIDTH, height: MINIMAP_HEIGHT, cursor: "pointer" }}
        onPointerDown={(e) => {
          e.stopPropagation();
          isDraggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          jumpToClientPoint(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (!isDraggingRef.current) return;
          e.stopPropagation();
          jumpToClientPoint(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          isDraggingRef.current = false;
          if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        }}
        onPointerCancel={() => {
          isDraggingRef.current = false;
        }}
      />
    </div>
  );
}
