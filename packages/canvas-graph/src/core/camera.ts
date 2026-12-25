import type { CameraTransform, Point2D, Rect, ViewportSize } from "./types.js";

export const DEFAULT_MIN_ZOOM = 0.1;
export const DEFAULT_MAX_ZOOM = 4.0;

export function clampZoom(zoom: number, minZoom = DEFAULT_MIN_ZOOM, maxZoom = DEFAULT_MAX_ZOOM): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(maxZoom, Math.max(minZoom, zoom));
}

export function screenToWorld(screenPt: Point2D, camera: CameraTransform): Point2D {
  const safeZoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  return {
    x: (screenPt.x - camera.x) / safeZoom,
    y: (screenPt.y - camera.y) / safeZoom,
  };
}

export function worldToScreen(worldPt: Point2D, camera: CameraTransform): Point2D {
  return {
    x: worldPt.x * camera.zoom + camera.x,
    y: worldPt.y * camera.zoom + camera.y,
  };
}

export function worldRectToScreenRect(rect: Rect, camera: CameraTransform): Rect {
  return {
    x: rect.x * camera.zoom + camera.x,
    y: rect.y * camera.zoom + camera.y,
    width: rect.width * camera.zoom,
    height: rect.height * camera.zoom,
  };
}

export function getVisibleWorldBounds(
  camera: CameraTransform,
  viewport: Pick<ViewportSize, "width" | "height">,
  worldPadding = 0,
): Rect {
  const safeZoom = Number.isFinite(camera.zoom) && camera.zoom > 0 ? camera.zoom : 1;
  const x = -camera.x / safeZoom - worldPadding;
  const y = -camera.y / safeZoom - worldPadding;
  const width = viewport.width / safeZoom + worldPadding * 2;
  const height = viewport.height / safeZoom + worldPadding * 2;
  return { x, y, width, height };
}

/**
 * Zooms smoothly around `screenAnchor` so the world point under the cursor stays pinned.
 */
export function zoomAtPoint(
  camera: CameraTransform,
  screenAnchor: Point2D,
  nextZoomRaw: number,
  minZoom = DEFAULT_MIN_ZOOM,
  maxZoom = DEFAULT_MAX_ZOOM,
): CameraTransform {
  const nextZoom = clampZoom(nextZoomRaw, minZoom, maxZoom);
  if (Math.abs(nextZoom - camera.zoom) < 1e-6) {
    return camera;
  }
  const worldAnchor = screenToWorld(screenAnchor, camera);
  return {
    x: screenAnchor.x - worldAnchor.x * nextZoom,
    y: screenAnchor.y - worldAnchor.y * nextZoom,
    zoom: nextZoom,
  };
}

export function computeFitBoundsCamera(
  bounds: Rect | null,
  viewport: Pick<ViewportSize, "width" | "height">,
  opts: { padding?: number; minZoom?: number; maxZoom?: number } = {},
): CameraTransform {
  const { padding = 0.14, minZoom = DEFAULT_MIN_ZOOM, maxZoom = 1 } = opts;
  if (
    !bounds ||
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height)
  ) {
    return { x: 0, y: 0, zoom: clampZoom(1, minZoom, maxZoom) };
  }
  const vw = Math.max(1, Number.isFinite(viewport.width) ? viewport.width : 1);
  const vh = Math.max(1, Number.isFinite(viewport.height) ? viewport.height : 1);
  const bw = Math.max(1, bounds.width);
  const bh = Math.max(1, bounds.height);

  const usableW = vw * Math.max(0.1, 1 - padding * 2);
  const usableH = vh * Math.max(0.1, 1 - padding * 2);
  const zoom = clampZoom(Math.min(usableW / bw, usableH / bh), minZoom, maxZoom);

  const centerX = bounds.x + bw / 2;
  const centerY = bounds.y + bh / 2;
  return {
    x: vw / 2 - centerX * zoom,
    y: vh / 2 - centerY * zoom,
    zoom,
  };
}

/**
 * Frames `bounds` inside the visible safe area (accounting for bottom HUD overlays).
 * Returns null if `bounds` already fits inside the safe area or is invalid.
 */
export function computeFocusBoundsCamera(
  bounds: Rect | null,
  viewport: Pick<ViewportSize, "width" | "height">,
  currentCamera: CameraTransform,
  opts: {
    sidePadPx?: number;
    topPadPx?: number;
    bottomReservePx?: number;
    minZoom?: number;
    maxZoom?: number;
  } = {},
): CameraTransform | null {
  if (
    !bounds ||
    !Number.isFinite(bounds.x) ||
    !Number.isFinite(bounds.y) ||
    !Number.isFinite(bounds.width) ||
    !Number.isFinite(bounds.height)
  ) {
    return null;
  }
  const cw = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1200;
  const ch = Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 720;
  const sidePad = opts.sidePadPx ?? 56;
  const topPad = opts.topPadPx ?? 48;
  const bottomReserve = Math.min(opts.bottomReservePx ?? 188, Math.max(120, ch * 0.38));

  const screenMinX = bounds.x * currentCamera.zoom + currentCamera.x;
  const screenMaxX = (bounds.x + bounds.width) * currentCamera.zoom + currentCamera.x;
  const screenMinY = bounds.y * currentCamera.zoom + currentCamera.y;
  const screenMaxY = (bounds.y + bounds.height) * currentCamera.zoom + currentCamera.y;

  const fitsInSafeArea =
    screenMinX >= sidePad &&
    screenMaxX <= cw - sidePad &&
    screenMinY >= topPad &&
    screenMaxY <= ch - bottomReserve;
  if (fitsInSafeArea) {
    return null;
  }

  const availW = Math.max(240, cw - sidePad * 2);
  const availH = Math.max(160, ch - topPad - bottomReserve);
  const boxW = Math.max(1, bounds.width);
  const boxH = Math.max(1, bounds.height);
  const fitZoom = Math.min(availW / boxW, availH / boxH);
  const targetZoom = clampZoom(
    Math.min(currentCamera.zoom, fitZoom, opts.maxZoom ?? 1.15),
    opts.minZoom ?? 0.25,
    opts.maxZoom ?? DEFAULT_MAX_ZOOM,
  );

  const targetCenterX = bounds.x + boxW / 2;
  const verticalShiftWorld = (bottomReserve - topPad) / (2 * targetZoom);
  const targetCenterY = bounds.y + boxH / 2 + verticalShiftWorld;

  return {
    x: cw / 2 - targetCenterX * targetZoom,
    y: ch / 2 - targetCenterY * targetZoom,
    zoom: targetZoom,
  };
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

export interface CameraTweenState {
  from: CameraTransform;
  to: CameraTransform;
  startTimeMs: number;
  durationMs: number;
  onComplete?: () => void;
}

/**
 * Pure frame-stepped camera easing helper. Respects `prefersReducedMotion` by snapping instantly.
 */
export class CameraAnimator {
  private activeTween: CameraTweenState | null = null;

  public start(
    from: CameraTransform,
    to: CameraTransform,
    opts: { durationMs: number; nowMs: number; prefersReducedMotion?: boolean; onComplete?: () => void },
  ): CameraTransform | null {
    const duration = opts.prefersReducedMotion ? 0 : Math.max(0, opts.durationMs);
    if (duration <= 0) {
      this.activeTween = null;
      opts.onComplete?.();
      return to;
    }
    this.activeTween = {
      from,
      to,
      startTimeMs: opts.nowMs,
      durationMs: duration,
      onComplete: opts.onComplete,
    };
    return null;
  }

  public isActive(): boolean {
    return this.activeTween !== null;
  }

  public cancel(): void {
    this.activeTween = null;
  }

  public step(nowMs: number): { camera: CameraTransform; done: boolean } | null {
    const tween = this.activeTween;
    if (!tween) return null;
    const rawT = (nowMs - tween.startTimeMs) / tween.durationMs;
    if (rawT >= 1) {
      const target = tween.to;
      const doneCb = tween.onComplete;
      this.activeTween = null;
      doneCb?.();
      return { camera: target, done: true };
    }
    const t = easeOutCubic(Math.max(0, rawT));
    return {
      camera: {
        x: tween.from.x + (tween.to.x - tween.from.x) * t,
        y: tween.from.y + (tween.to.y - tween.from.y) * t,
        zoom: tween.from.zoom + (tween.to.zoom - tween.from.zoom) * t,
      },
      done: false,
    };
  }
}
