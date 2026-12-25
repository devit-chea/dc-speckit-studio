import type {
  DiagramRendererDelegate,
  DiagramScene,
  DiagramThemeTokens,
  DrawFrameContext,
  Point2D,
} from "@speckit-studio/canvas-graph";
import { readDocumentColorScheme } from "../../utils/mermaid-render";
import type { ErdSceneEdgeData, ErdSceneNodeData } from "./erd-canvas-scene";

export interface ErdExportBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ErdExportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface ErdExportNodeBoundsInput {
  id?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  type?: string;
  position?: { x: number; y: number };
  measured?: { width?: number; height?: number };
  data?: unknown;
}

export interface ExportErdScenePngOptions {
  scene: DiagramScene<ErdSceneNodeData, ErdSceneEdgeData>;
  delegate: DiagramRendererDelegate<ErdSceneNodeData, ErdSceneEdgeData>;
  theme: DiagramThemeTokens;
  filename: string;
  preferredScale?: number;
  padding?: number;
}

const DEFAULT_PADDING_PX = 64;
const MIN_EXPORT_WIDTH_PX = 320;
const MIN_EXPORT_HEIGHT_PX = 240;
const MAX_CANVAS_SIDE_PX = 12_000;
const MAX_CANVAS_PIXELS = 64_000_000;
const DEFAULT_PREFERRED_SCALE = 3;

function resolveErdNodeExportBox(node: ErdExportNodeBoundsInput): { x: number; y: number; width: number; height: number } {
  const x = typeof node.x === "number" ? node.x : (node.position?.x ?? 0);
  const y = typeof node.y === "number" ? node.y : (node.position?.y ?? 0);
  if (typeof node.width === "number" && node.width > 0 && typeof node.height === "number" && node.height > 0) {
    return { x, y, width: node.width, height: node.height };
  }
  const measuredW = node.measured?.width;
  const measuredH = node.measured?.height;
  if (measuredW && measuredW > 0 && measuredH && measuredH > 0) {
    return { x, y, width: measuredW, height: measuredH };
  }

  const data = (node.data && typeof node.data === "object" ? node.data : undefined) as Record<string, unknown> | undefined;
  if (node.type === "erdDomain") {
    const width = typeof data?.width === "number" && data.width > 0 ? data.width : 360;
    const collapsed = Boolean(data?.collapsed);
    const height = collapsed
      ? 42
      : typeof data?.height === "number" && data.height > 0
        ? data.height
        : 240;
    return { x, y, width, height };
  }
  if (node.type === "erdNote") {
    const width = typeof data?.width === "number" && data.width > 0 ? data.width : 220;
    const height = typeof data?.height === "number" && data.height > 0 ? data.height : 100;
    return { x, y, width, height };
  }
  return { x, y, width: 272, height: 140 };
}

/**
 * Computes the tight logical bounding box enclosing all ERD scene nodes
 * (tables, domain containers, sticky notes) and any extra edge/badge boxes so
 * outer connectors, Crow's Foot markers, and stacked labels are never clipped.
 */
export function computeErdCanvasExportBounds(
  nodes: readonly ErdExportNodeBoundsInput[],
  extraBoxes: readonly ErdExportBox[] = [],
  padding = DEFAULT_PADDING_PX,
): ErdExportBounds | null {
  if (nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    const box = resolveErdNodeExportBox(node);
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }

  for (const box of extraBoxes) {
    if (
      !Number.isFinite(box.minX) ||
      !Number.isFinite(box.minY) ||
      !Number.isFinite(box.maxX) ||
      !Number.isFinite(box.maxY)
    ) {
      continue;
    }
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  const width = Math.max(MIN_EXPORT_WIDTH_PX, Math.ceil(maxX - minX + padding * 2));
  const height = Math.max(MIN_EXPORT_HEIGHT_PX, Math.ceil(maxY - minY + padding * 2));

  return {
    minX,
    minY,
    maxX,
    maxY,
    width,
    height,
    offsetX: Math.round(-minX + padding),
    offsetY: Math.round(-minY + padding),
  };
}

/**
 * Picks a high-DPI rasterization scale (default 3x = 288 DPI) while clamping
 * safely below browser `<canvas>` dimension and pixel-area ceilings so large
 * enterprise ERD schemas never export blank or truncated PNGs.
 */
export function computeErdAdaptiveExportScale(
  width: number,
  height: number,
  preferredScale = DEFAULT_PREFERRED_SCALE,
): number {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const byWidth = MAX_CANVAS_SIDE_PX / safeW;
  const byHeight = MAX_CANVAS_SIDE_PX / safeH;
  const byArea = Math.sqrt(MAX_CANVAS_PIXELS / (safeW * safeH));
  const clamped = Math.min(preferredScale, byWidth, byHeight, byArea);
  if (clamped <= 1) return Math.max(0.5, Math.floor(clamped * 20) / 20);
  return Math.max(1, Math.floor(clamped * 4) / 4);
}

export function resolveErdCanvasBackgroundColor(containerEl: HTMLElement): string {
  const candidates: Array<Element | null> = [
    containerEl,
    document.body,
    document.documentElement,
  ];
  for (const el of candidates) {
    if (!el) continue;
    const bg = window.getComputedStyle(el).backgroundColor;
    if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
      return bg;
    }
  }
  return readDocumentColorScheme() === "dark" ? "rgb(27, 27, 27)" : "rgb(241, 241, 241)";
}

export function triggerErdBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Native offscreen high-DPI Canvas 2D exporter for the ERD workspace.
 * Draws the entire unculled `DiagramScene` (domain frames, tables, notes,
 * Crow's Foot markers, and crossing bridges) directly onto an offscreen canvas
 * at 3× adaptive scale (288 DPI) without DOM/SVG screenshot cloning.
 */
export async function exportErdSceneToPng(options: ExportErdScenePngOptions): Promise<Blob | null> {
  const {
    scene,
    delegate,
    theme,
    filename,
    preferredScale = DEFAULT_PREFERRED_SCALE,
    padding = DEFAULT_PADDING_PX,
  } = options;

  if (scene.nodes.length === 0) return null;

  const extraBoxes: ErdExportBox[] = [];
  for (const edge of scene.edges) {
    extraBoxes.push({
      minX: edge.bbox.x,
      minY: edge.bbox.y,
      maxX: edge.bbox.x + edge.bbox.width,
      maxY: edge.bbox.y + edge.bbox.height,
    });
    if (edge.labelRect) {
      extraBoxes.push({
        minX: edge.labelRect.x,
        minY: edge.labelRect.y,
        maxX: edge.labelRect.x + edge.labelRect.width,
        maxY: edge.labelRect.y + edge.labelRect.height,
      });
    }
  }

  const bounds = computeErdCanvasExportBounds(scene.nodes, extraBoxes, padding);
  if (!bounds) return null;

  const scale = computeErdAdaptiveExportScale(bounds.width, bounds.height, preferredScale);

  if (typeof document !== "undefined" && "fonts" in document) {
    await document.fonts.ready;
  }

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.backgroundBody;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.setTransform(scale, 0, 0, scale, bounds.offsetX * scale, bounds.offsetY * scale);

  const frame: DrawFrameContext = {
    ctx,
    camera: { x: bounds.offsetX, y: bounds.offsetY, zoom: 1 },
    viewport: { width: bounds.width, height: bounds.height, dpr: scale },
    theme,
    animationClockMs: 0,
    prefersReducedMotion: true,
    isExport: true,
    isViewportMoving: false,
    dragOffsets: new Map<string, Point2D>(),
    hoveredHandle: null,
    connectionPreview: null,
  };

  const containers = scene.nodes.filter((n) => n.isContainer).sort((a, b) => a.zIndex - b.zIndex);
  const regularNodes = scene.nodes.filter((n) => !n.isContainer).sort((a, b) => a.zIndex - b.zIndex);

  for (const container of containers) {
    delegate.drawContainer(frame, container);
  }
  for (const node of regularNodes) {
    delegate.drawNode(frame, node);
  }
  for (const edge of scene.edges) {
    delegate.drawEdge(frame, edge);
  }
  for (const edge of scene.edges) {
    if (delegate.isEdgeLabelVisible(edge)) {
      delegate.drawEdgeLabel(frame, edge);
    }
  }

  const pngBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png", 1),
  );
  if (!pngBlob) return null;
  triggerErdBlobDownload(pngBlob, filename);
  return pngBlob;
}

/**
 * Rasterizes a rendered ERD Mermaid SVG string at high DPI (3x, adaptive) with
 * the active light/dark canvas background and downloads it as a PNG.
 */
export async function exportErdMermaidSvgToPng(
  svgMarkup: string,
  containerEl: HTMLElement | null,
  filename: string,
  preferredScale = DEFAULT_PREFERRED_SCALE,
): Promise<boolean> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(svgMarkup, "image/svg+xml");
  const svgEl = doc.querySelector("svg");
  if (!svgEl) return false;

  const viewBox = svgEl.getAttribute("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const rawWidth =
    (viewBox && viewBox.length === 4 && Number.isFinite(viewBox[2]) && viewBox[2]! > 0
      ? viewBox[2]!
      : parseFloat(svgEl.getAttribute("width") ?? "")) || 1200;
  const rawHeight =
    (viewBox && viewBox.length === 4 && Number.isFinite(viewBox[3]) && viewBox[3]! > 0
      ? viewBox[3]!
      : parseFloat(svgEl.getAttribute("height") ?? "")) || 800;

  const pad = 32;
  const logicalW = Math.ceil(rawWidth + pad * 2);
  const logicalH = Math.ceil(rawHeight + pad * 2);
  const scale = computeErdAdaptiveExportScale(logicalW, logicalH, preferredScale);
  const bgColor = containerEl
    ? resolveErdCanvasBackgroundColor(containerEl)
    : readDocumentColorScheme() === "dark"
      ? "rgb(27, 27, 27)"
      : "rgb(255, 255, 255)";

  svgEl.setAttribute("width", String(Math.ceil(rawWidth)));
  svgEl.setAttribute("height", String(Math.ceil(rawHeight)));
  const serialized = new XMLSerializer().serializeToString(svgEl);
  const svgBlob = new Blob([serialized], { type: "image/svg+xml;charset=utf-8" });
  const svgUrl = URL.createObjectURL(svgBlob);

  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Unable to rasterize Mermaid SVG"));
      img.src = svgUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(logicalW * scale));
    canvas.height = Math.max(1, Math.round(logicalH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;

    ctx.scale(scale, scale);
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, logicalW, logicalH);
    ctx.drawImage(img, pad, pad, rawWidth, rawHeight);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png", 1),
    );
    if (!pngBlob) return false;
    triggerErdBlobDownload(pngBlob, filename);
    return true;
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
}
