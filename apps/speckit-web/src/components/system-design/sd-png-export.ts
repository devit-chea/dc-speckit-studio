import type {
  DiagramRendererDelegate,
  DiagramScene,
  DiagramThemeTokens,
  DrawFrameContext,
  Point2D,
} from "@speckit-studio/canvas-graph";
import { readDocumentColorScheme } from "../../utils/mermaid-render";
import type { SdSceneEdgeData, SdSceneNodeData } from "./sd-canvas-scene";
import type { RoutedEdgePath } from "./sd-edge-routing";
import { SD_CARD_HEIGHT, SD_CARD_WIDTH } from "./sd-layout";

export interface SdExportBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export interface SdExportNodeBoundsInput {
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

export interface SdExportEdgeBoundsInput {
  routed?: RoutedEdgePath;
  labelWidth?: number;
  labelHeight?: number;
}

const DEFAULT_PADDING_PX = 64;
const MAX_CANVAS_SIDE_PX = 12_000;
const MAX_CANVAS_PIXELS = 64_000_000;
const DEFAULT_PREFERRED_SCALE = 3;

function resolveNodeExportBox(node: SdExportNodeBoundsInput): { x: number; y: number; width: number; height: number } {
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
  if (node.type === "sdBoundary") {
    const frame = data?.frame as { width?: number; height?: number } | undefined;
    return { x, y, width: frame?.width ?? 360, height: frame?.height ?? 240 };
  }
  if (node.type === "sdNote") {
    const note = data?.note as { width?: number; height?: number } | undefined;
    return { x, y, width: note?.width ?? 220, height: note?.height ?? 100 };
  }
  if (node.type === "sdDeployment") {
    return { x, y, width: 260, height: 180 };
  }
  return { x, y, width: SD_CARD_WIDTH, height: SD_CARD_HEIGHT };
}

/**
 * Computes the tight logical bounding box enclosing all diagram nodes,
 * routed connector waypoints, and edge label pills so outer detour corridors
 * and edge pills are never clipped during PNG export.
 */
export function computeSdCanvasExportBounds(
  nodes: readonly SdExportNodeBoundsInput[],
  edges: readonly SdExportEdgeBoundsInput[],
  padding = DEFAULT_PADDING_PX,
): SdExportBounds | null {
  if (nodes.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const node of nodes) {
    const box = resolveNodeExportBox(node);
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }

  for (const edge of edges) {
    const routed = edge.routed;
    if (!routed) continue;
    for (const pt of routed.points) {
      minX = Math.min(minX, pt.x - 10);
      minY = Math.min(minY, pt.y - 10);
      maxX = Math.max(maxX, pt.x + 10);
      maxY = Math.max(maxY, pt.y + 10);
    }
    const halfLabelW = (edge.labelWidth ?? 168) / 2;
    const halfLabelH = (edge.labelHeight ?? 28) / 2;
    minX = Math.min(minX, routed.labelX - halfLabelW);
    minY = Math.min(minY, routed.labelY - halfLabelH);
    maxX = Math.max(maxX, routed.labelX + halfLabelW);
    maxY = Math.max(maxY, routed.labelY + halfLabelH);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  const width = Math.max(320, Math.ceil(maxX - minX + padding * 2));
  const height = Math.max(240, Math.ceil(maxY - minY + padding * 2));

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
 * enterprise architectures never export blank or truncated PNGs.
 */
export function computeAdaptiveExportScale(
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

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface ExportSdScenePngOptions {
  readonly scene: DiagramScene<SdSceneNodeData, SdSceneEdgeData>;
  readonly delegate: DiagramRendererDelegate<SdSceneNodeData, SdSceneEdgeData>;
  readonly theme: DiagramThemeTokens;
  readonly filename: string;
  readonly preferredScale?: number;
  readonly padding?: number;
}

/**
 * Renders the full System Design Canvas 2D scene directly onto an offscreen high-DPI `<canvas>`
 * and downloads a crisp PNG without DOM cloning or `<foreignObject>` quirks.
 */
export async function exportSdSceneToPng(options: ExportSdScenePngOptions): Promise<Blob | null> {
  const { scene, delegate, theme, filename, preferredScale = DEFAULT_PREFERRED_SCALE, padding = DEFAULT_PADDING_PX } =
    options;
  if (scene.nodes.length === 0 || typeof document === "undefined") return null;

  const edgeBounds: SdExportEdgeBoundsInput[] = scene.edges.map((e) => ({
    routed: e.data.routedPath,
    labelWidth: e.labelRect?.width,
    labelHeight: e.labelRect?.height,
  }));
  const bounds = computeSdCanvasExportBounds(scene.nodes, edgeBounds, padding);
  if (!bounds) return null;

  if ("fonts" in document) {
    await document.fonts.ready;
  }

  const scale = computeAdaptiveExportScale(bounds.width, bounds.height, preferredScale);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bounds.width * scale));
  canvas.height = Math.max(1, Math.round(bounds.height * scale));
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = theme.backgroundBody;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.setTransform(scale, 0, 0, scale, bounds.offsetX * scale, bounds.offsetY * scale);

  const emptyOffsets = new Map<string, Point2D>();
  const frame: DrawFrameContext = {
    ctx,
    camera: { x: bounds.offsetX, y: bounds.offsetY, zoom: 1 },
    viewport: { width: bounds.width, height: bounds.height, dpr: scale },
    theme,
    animationClockMs: 0,
    prefersReducedMotion: true,
    isExport: true,
    isViewportMoving: false,
    dragOffsets: emptyOffsets,
    hoveredHandle: null,
    connectionPreview: null,
  };

  const containers = scene.nodes.filter((n) => n.isContainer).sort((a, b) => a.zIndex - b.zIndex);
  const regularNodes = scene.nodes.filter((n) => !n.isContainer).sort((a, b) => a.zIndex - b.zIndex);
  const edges = [...scene.edges].sort((a, b) => {
    const aDim = delegate.isEdgeDimmed(a) ? 0 : delegate.isEdgeFocused(a) ? 2 : 1;
    const bDim = delegate.isEdgeDimmed(b) ? 0 : delegate.isEdgeFocused(b) ? 2 : 1;
    return aDim - bDim || a.zIndex - b.zIndex;
  });

  for (const c of containers) delegate.drawContainer(frame, c);
  for (const n of regularNodes) delegate.drawNode(frame, n);
  for (const e of edges) delegate.drawEdge(frame, e);
  for (const e of edges) {
    if (delegate.isEdgeLabelVisible(e)) delegate.drawEdgeLabel(frame, e);
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), "image/png", 1);
  });
  if (!blob) return null;
  triggerBlobDownload(blob, filename);
  return blob;
}

function resolveCanvasBackgroundColor(containerEl: HTMLElement | null): string {
  const candidates: Array<Element | null> = [
    containerEl,
    typeof document !== "undefined" ? document.body : null,
    typeof document !== "undefined" ? document.documentElement : null,
  ];
  for (const el of candidates) {
    if (!el || typeof window === "undefined") continue;
    const bg = window.getComputedStyle(el).backgroundColor;
    if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
      return bg;
    }
  }
  return readDocumentColorScheme() === "dark" ? "rgb(27, 27, 27)" : "rgb(241, 241, 241)";
}

/**
 * Exports a rendered Mermaid SVG string to a high-DPI PNG and downloads it.
 */
export async function exportMermaidSvgToPng(
  svgMarkup: string,
  containerEl: HTMLElement | null,
  filename: string,
  preferredScale = DEFAULT_PREFERRED_SCALE,
): Promise<boolean> {
  const trimmed = svgMarkup.trim();
  if (!trimmed) return false;

  const parser = new DOMParser();
  const doc = parser.parseFromString(trimmed, "image/svg+xml");
  const svgEl = doc.documentElement;
  if (!svgEl || svgEl.tagName.toLowerCase() !== "svg") return false;

  let width = 1200;
  let height = 800;
  const viewBox = svgEl.getAttribute("viewBox");
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2]! > 0 && parts[3]! > 0) {
      width = Math.ceil(parts[2]!);
      height = Math.ceil(parts[3]!);
    }
  } else {
    const wAttr = parseFloat(svgEl.getAttribute("width") ?? "");
    const hAttr = parseFloat(svgEl.getAttribute("height") ?? "");
    if (Number.isFinite(wAttr) && wAttr > 0) width = Math.ceil(wAttr);
    if (Number.isFinite(hAttr) && hAttr > 0) height = Math.ceil(hAttr);
  }

  svgEl.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));
  const serialized = new XMLSerializer().serializeToString(svgEl);

  const padding = 32;
  const logicalW = width + padding * 2;
  const logicalH = height + padding * 2;
  const scale = computeAdaptiveExportScale(logicalW, logicalH, preferredScale);
  const bg = resolveCanvasBackgroundColor(containerEl);

  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(serialized)}`;

  const blob = await new Promise<Blob | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(logicalW * scale);
      canvas.height = Math.round(logicalH * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.scale(scale, scale);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, logicalW, logicalH);
      ctx.drawImage(img, padding, padding, width, height);
      canvas.toBlob((pngBlob) => resolve(pngBlob), "image/png", 1);
    };
    img.onerror = () => resolve(null);
    img.src = svgUrl;
  });

  if (!blob) return false;
  triggerBlobDownload(blob, filename);
  return true;
}
