import { clampDpr, type ViewportSize } from "./types.js";

export interface RenderSchedulerOptions {
  readonly canvas: HTMLCanvasElement;
  readonly container: HTMLElement;
  readonly hasActiveAnimation: () => boolean;
  readonly onResize: (viewport: ViewportSize) => void;
  readonly onDraw: (
    ctx: CanvasRenderingContext2D,
    viewport: ViewportSize,
    nowMs: number,
    prefersReducedMotion: boolean,
  ) => void;
}

/**
 * Demand-driven rAF scheduler & ResizeObserver DPR backing-store manager.
 * Strictly caps physical canvas backing store to `viewportCss × clampedDpr` (never scaled by zoom),
 * and idles at 0% CPU/GPU when no dirty repaint or active animation is pending.
 */
export class RenderScheduler {
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly hasActiveAnimation: () => boolean;
  private readonly onResize: (viewport: ViewportSize) => void;
  private readonly onDraw: RenderSchedulerOptions["onDraw"];

  private viewport: ViewportSize = { width: 0, height: 0, dpr: 1 };
  private rafId: number | null = null;
  private dirty = true;
  private destroyed = false;
  private prefersReducedMotion = false;
  private resizeObserver: ResizeObserver | null = null;
  private reducedMotionMql: MediaQueryList | null = null;
  private dprMql: MediaQueryList | null = null;

  constructor(options: RenderSchedulerOptions) {
    this.canvas = options.canvas;
    this.container = options.container;
    this.hasActiveAnimation = options.hasActiveAnimation;
    this.onResize = options.onResize;
    this.onDraw = options.onDraw;
    this.ctx = options.canvas.getContext("2d", { alpha: false });

    this.initMediaListeners();
    this.syncViewportSize();
    this.initResizeObserver();
    this.markDirty();
  }

  public getViewportSize(): ViewportSize {
    return this.viewport;
  }

  public getPrefersReducedMotion(): boolean {
    return this.prefersReducedMotion;
  }

  public markDirty(): void {
    if (this.destroyed) return;
    this.dirty = true;
    this.scheduleFrame();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.reducedMotionMql?.removeEventListener?.("change", this.handleReducedMotionChange);
    this.dprMql?.removeEventListener?.("change", this.handleDprChange);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  private initMediaListeners(): void {
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      this.reducedMotionMql = window.matchMedia("(prefers-reduced-motion: reduce)");
      this.prefersReducedMotion = this.reducedMotionMql.matches;
      this.reducedMotionMql.addEventListener?.("change", this.handleReducedMotionChange);
      this.watchDprMedia();
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
  }

  private watchDprMedia(): void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    this.dprMql?.removeEventListener?.("change", this.handleDprChange);
    const currentDpr = window.devicePixelRatio || 1;
    this.dprMql = window.matchMedia(`(resolution: ${currentDpr}dppx)`);
    this.dprMql.addEventListener?.("change", this.handleDprChange);
  }

  private handleReducedMotionChange = (event: MediaQueryListEvent): void => {
    this.prefersReducedMotion = event.matches;
    this.markDirty();
  };

  private handleDprChange = (): void => {
    this.watchDprMedia();
    this.syncViewportSize();
  };

  private handleVisibilityChange = (): void => {
    if (typeof document !== "undefined" && !document.hidden) {
      this.markDirty();
    }
  };

  private initResizeObserver(): void {
    if (typeof ResizeObserver === "undefined") return;
    this.resizeObserver = new ResizeObserver(() => {
      this.syncViewportSize();
    });
    this.resizeObserver.observe(this.container);
  }

  public syncViewportSize(): void {
    if (this.destroyed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(0, Math.round(rect.width));
    const height = Math.max(0, Math.round(rect.height));
    const dpr = clampDpr(typeof window !== "undefined" ? window.devicePixelRatio : 1);

    if (width === this.viewport.width && height === this.viewport.height && dpr === this.viewport.dpr) {
      return;
    }

    this.viewport = { width, height, dpr };
    const backingW = Math.max(1, Math.round(width * dpr));
    const backingH = Math.max(1, Math.round(height * dpr));
    if (this.canvas.width !== backingW) this.canvas.width = backingW;
    if (this.canvas.height !== backingH) this.canvas.height = backingH;

    this.onResize(this.viewport);
    this.markDirty();
  }

  private scheduleFrame(): void {
    if (this.destroyed || this.rafId !== null) return;
    if (typeof requestAnimationFrame === "undefined") return;
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (nowMs: number): void => {
    this.rafId = null;
    if (this.destroyed) return;
    if (typeof document !== "undefined" && document.hidden) return;

    const shouldAnimate = !this.prefersReducedMotion && this.hasActiveAnimation();
    if (!this.dirty && !shouldAnimate) return;

    this.dirty = false;
    if (this.ctx && this.viewport.width > 0 && this.viewport.height > 0) {
      this.onDraw(this.ctx, this.viewport, nowMs, this.prefersReducedMotion);
    }

    if (shouldAnimate && !this.destroyed) {
      this.scheduleFrame();
    }
  };
}
