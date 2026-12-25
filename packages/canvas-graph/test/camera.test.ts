import { describe, expect, it, vi } from "vitest";
import {
  CameraAnimator,
  clampDpr,
  clampZoom,
  computeFitBoundsCamera,
  computeFocusBoundsCamera,
  getVisibleWorldBounds,
  screenToWorld,
  worldToScreen,
  zoomAtPoint,
} from "../src/index.js";

describe("@speckit-studio/canvas-graph camera math", () => {
  it("should invert screenToWorld and worldToScreen accurately", () => {
    const cam = { x: 140, y: -85, zoom: 2.5 };
    const world = { x: 312, y: 198 };
    const screen = worldToScreen(world, cam);
    const back = screenToWorld(screen, cam);
    expect(back.x).toBeCloseTo(world.x, 6);
    expect(back.y).toBeCloseTo(world.y, 6);
  });

  it("should clamp zoom strictly within [minZoom, maxZoom]", () => {
    expect(clampZoom(0.01, 0.1, 4)).toBe(0.1);
    expect(clampZoom(12, 0.1, 4)).toBe(4);
    expect(clampZoom(Number.NaN, 0.1, 4)).toBe(1);
  });

  it("should keep the cursor world point pinned during zoomAtPoint", () => {
    const cam = { x: 50, y: 30, zoom: 1 };
    const cursor = { x: 420, y: 260 };
    const beforeWorld = screenToWorld(cursor, cam);
    const zoomed = zoomAtPoint(cam, cursor, 3.2, 0.1, 4);
    const afterWorld = screenToWorld(cursor, zoomed);
    expect(zoomed.zoom).toBe(3.2);
    expect(afterWorld.x).toBeCloseTo(beforeWorld.x, 5);
    expect(afterWorld.y).toBeCloseTo(beforeWorld.y, 5);
  });

  it("should compute visible world bounds with world padding", () => {
    const bounds = getVisibleWorldBounds({ x: -200, y: -100, zoom: 2 }, { width: 800, height: 600 }, 50);
    expect(bounds).toEqual({ x: 50, y: 0, width: 500, height: 400 });
  });

  it("should center and fit content bounds inside viewport with padding", () => {
    const cam = computeFitBoundsCamera(
      { x: 100, y: 100, width: 1000, height: 500 },
      { width: 1000, height: 600 },
      { padding: 0.1, maxZoom: 1 },
    );
    expect(cam.zoom).toBeCloseTo(0.8, 3);
    const centerScreen = worldToScreen({ x: 600, y: 350 }, cam);
    expect(centerScreen.x).toBeCloseTo(500, 3);
    expect(centerScreen.y).toBeCloseTo(300, 3);
  });

  it("should handle empty scenes (null bounds) and non-finite bounds safely without NaN", () => {
    const emptyCam = computeFitBoundsCamera(null, { width: 1200, height: 720 });
    expect(emptyCam).toEqual({ x: 0, y: 0, zoom: 1 });

    const invalidCam = computeFitBoundsCamera(
      { x: Number.NaN, y: 0, width: 100, height: 100 },
      { width: 1200, height: 720 },
    );
    expect(invalidCam).toEqual({ x: 0, y: 0, zoom: 1 });

    const focusEmpty = computeFocusBoundsCamera(null, { width: 1200, height: 720 }, { x: 0, y: 0, zoom: 1 });
    expect(focusEmpty).toBeNull();
  });

  it("should return null from computeFocusBoundsCamera when target already fits safe area", () => {
    const res = computeFocusBoundsCamera(
      { x: 200, y: 120, width: 200, height: 100 },
      { width: 1200, height: 720 },
      { x: 0, y: 0, zoom: 1 },
      { bottomReservePx: 188 },
    );
    expect(res).toBeNull();
  });

  it("should frame off-screen target above bottomReservePx in computeFocusBoundsCamera", () => {
    const res = computeFocusBoundsCamera(
      { x: 2000, y: 1500, width: 268, height: 120 },
      { width: 1200, height: 720 },
      { x: 0, y: 0, zoom: 1 },
      { bottomReservePx: 188 },
    );
    expect(res).not.toBeNull();
    const screenBottom = (1500 + 120) * res!.zoom + res!.y;
    expect(screenBottom).toBeLessThanOrEqual(720 - 188 + 1);
  });

  it("should snap immediately when prefersReducedMotion is true and ease smoothly otherwise", () => {
    const animator = new CameraAnimator();
    const done = vi.fn();
    const instant = animator.start(
      { x: 0, y: 0, zoom: 1 },
      { x: 200, y: 100, zoom: 2 },
      { durationMs: 400, nowMs: 0, prefersReducedMotion: true, onComplete: done },
    );
    expect(instant).toEqual({ x: 200, y: 100, zoom: 2 });
    expect(animator.isActive()).toBe(false);
    expect(done).toHaveBeenCalledTimes(1);

    const done2 = vi.fn();
    const started = animator.start(
      { x: 0, y: 0, zoom: 1 },
      { x: 200, y: 100, zoom: 2 },
      { durationMs: 400, nowMs: 100, prefersReducedMotion: false, onComplete: done2 },
    );
    expect(started).toBeNull();
    expect(animator.isActive()).toBe(true);
    const mid = animator.step(300);
    expect(mid?.done).toBe(false);
    expect(mid!.camera.zoom).toBeGreaterThan(1.5);
    const end = animator.step(500);
    expect(end?.done).toBe(true);
    expect(end?.camera).toEqual({ x: 200, y: 100, zoom: 2 });
    expect(done2).toHaveBeenCalledTimes(1);
  });

  it("should clamp devicePixelRatio safely between 1 and 3 independent of zoom scale", () => {
    expect(clampDpr(0.5)).toBe(1);
    expect(clampDpr(2)).toBe(2);
    expect(clampDpr(5)).toBe(3);
    expect(clampDpr(undefined)).toBe(1);
  });
});
