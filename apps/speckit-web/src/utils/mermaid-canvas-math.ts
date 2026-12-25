export interface CanvasTransform {
  x: number;
  y: number;
  scale: number;
}

export interface CanvasSize {
  width: number;
  height: number;
}

export const MIN_CANVAS_SCALE = 0.15;
export const MAX_CANVAS_SCALE = 8;
export const FIT_PADDING_PX = 32;
export const FIT_MAX_INITIAL_SCALE = 1.5;
export const ZOOM_STEP_FACTOR = 1.25;

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(MAX_CANVAS_SCALE, Math.max(MIN_CANVAS_SCALE, scale));
}

/**
 * Zooms to `targetScale` while keeping the content point under `(anchorX, anchorY)`
 * stationary in viewport coordinates.
 */
export function zoomAroundPoint(
  current: CanvasTransform,
  targetScale: number,
  anchorX: number,
  anchorY: number,
): CanvasTransform {
  const nextScale = clampScale(targetScale);
  const ratio = nextScale / current.scale;
  return {
    scale: nextScale,
    x: anchorX - (anchorX - current.x) * ratio,
    y: anchorY - (anchorY - current.y) * ratio,
  };
}

/**
 * Computes a centered transform that fits `content` inside `viewport` with margin,
 * capped so small diagrams don't scale up excessively on first open.
 */
export function computeFitTransform(
  viewport: CanvasSize,
  content: CanvasSize,
  options?: { padding?: number; maxScale?: number },
): CanvasTransform {
  if (viewport.width <= 0 || viewport.height <= 0 || content.width <= 0 || content.height <= 0) {
    return { x: 0, y: 0, scale: 1 };
  }
  const padding = options?.padding ?? FIT_PADDING_PX;
  const maxScale = options?.maxScale ?? FIT_MAX_INITIAL_SCALE;
  const availableWidth = Math.max(1, viewport.width - padding * 2);
  const availableHeight = Math.max(1, viewport.height - padding * 2);
  const rawScale = Math.min(availableWidth / content.width, availableHeight / content.height, maxScale);
  const scale = clampScale(rawScale);
  return {
    scale,
    x: (viewport.width - content.width * scale) / 2,
    y: (viewport.height - content.height * scale) / 2,
  };
}

/** Centers `content` inside `viewport` at an exact scale (e.g. 100%). */
export function computeCenteredTransform(
  viewport: CanvasSize,
  content: CanvasSize,
  scale = 1,
): CanvasTransform {
  const clamped = clampScale(scale);
  return {
    scale: clamped,
    x: (viewport.width - content.width * clamped) / 2,
    y: (viewport.height - content.height * clamped) / 2,
  };
}

/** Normalizes wheel deltas across trackpad pixels, line-mode mice, and pinch gestures. */
export function wheelScaleFactor(deltaY: number, deltaMode: number, isPinch: boolean): number {
  const pixelDelta = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  const clampedDelta = Math.max(-140, Math.min(140, pixelDelta));
  const sensitivity = isPinch ? 0.008 : 0.0022;
  return Math.exp(-clampedDelta * sensitivity);
}

export function formatZoomPercent(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}
