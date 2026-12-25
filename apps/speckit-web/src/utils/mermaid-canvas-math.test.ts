import { describe, expect, it } from "vitest";
import {
  clampScale,
  computeCenteredTransform,
  computeFitTransform,
  formatZoomPercent,
  MAX_CANVAS_SCALE,
  MIN_CANVAS_SCALE,
  wheelScaleFactor,
  zoomAroundPoint,
} from "./mermaid-canvas-math";

describe("mermaidCanvasMath", () => {
  it("should clamp scale to supported min and max bounds", () => {
    expect(clampScale(0.01)).toBe(MIN_CANVAS_SCALE);
    expect(clampScale(20)).toBe(MAX_CANVAS_SCALE);
    expect(clampScale(Number.NaN)).toBe(1);
    expect(clampScale(1.5)).toBe(1.5);
  });

  it("should keep the anchor point fixed when zooming around a cursor position", () => {
    const start = { x: 100, y: 50, scale: 1 };
    const anchorX = 300;
    const anchorY = 200;
    // Content point under cursor before zoom: (200, 150)
    const next = zoomAroundPoint(start, 2, anchorX, anchorY);
    expect(next.scale).toBe(2);
    // Content point (200, 150) at scale 2 + translation must still land at (300, 200)
    expect(200 * next.scale + next.x).toBeCloseTo(anchorX);
    expect(150 * next.scale + next.y).toBeCloseTo(anchorY);
  });

  it("should scale down and center a diagram wider than the viewport", () => {
    const fit = computeFitTransform({ width: 1000, height: 600 }, { width: 1872, height: 400 }, { padding: 32 });
    // Available width = 936 -> 936 / 1872 = 0.5
    expect(fit.scale).toBeCloseTo(0.5);
    expect(fit.x).toBeCloseTo(32);
    expect(fit.y).toBeCloseTo((600 - 400 * 0.5) / 2);
  });

  it("should cap initial fit scale for tiny diagrams", () => {
    const fit = computeFitTransform({ width: 1000, height: 700 }, { width: 200, height: 100 });
    expect(fit.scale).toBe(1.5);
    expect(fit.x).toBeCloseTo((1000 - 300) / 2);
    expect(fit.y).toBeCloseTo((700 - 150) / 2);
  });

  it("should center content at 100% scale", () => {
    const centered = computeCenteredTransform({ width: 800, height: 600 }, { width: 400, height: 200 }, 1);
    expect(centered).toEqual({ scale: 1, x: 200, y: 200 });
  });

  it("should zoom in for negative wheel delta and out for positive wheel delta", () => {
    expect(wheelScaleFactor(-100, 0, false)).toBeGreaterThan(1);
    expect(wheelScaleFactor(100, 0, false)).toBeLessThan(1);
    expect(wheelScaleFactor(-20, 0, true)).toBeGreaterThan(wheelScaleFactor(-20, 0, false));
  });

  it("should format zoom percentage cleanly", () => {
    expect(formatZoomPercent(1)).toBe("100%");
    expect(formatZoomPercent(0.646)).toBe("65%");
  });
});
