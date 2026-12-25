import type {
  Point2D,
  Rect,
  StructuralRenderIcon,
  VectorIconDefinition,
  VectorIconNode,
  VectorIconSource,
} from "./types.js";

export interface CachedEdgePaths {
  readonly mainPath: Path2D | null;
  readonly bridgesPath: Path2D | null;
}

const edgePathCache = new Map<string, CachedEdgePaths>();
const MAX_EDGE_PATH_CACHE = 2000;

export function getCachedEdgePaths(pathStr: string, bridgesPathStr?: string): CachedEdgePaths {
  const key = bridgesPathStr ? `${pathStr}\0${bridgesPathStr}` : pathStr;
  const cached = edgePathCache.get(key);
  if (cached) return cached;

  let mainPath: Path2D | null = null;
  let bridgesPath: Path2D | null = null;
  if (typeof Path2D !== "undefined") {
    try {
      mainPath = new Path2D(pathStr);
      if (bridgesPathStr) {
        bridgesPath = new Path2D(bridgesPathStr);
      }
    } catch {
      mainPath = null;
      bridgesPath = null;
    }
  }

  const entry: CachedEdgePaths = { mainPath, bridgesPath };
  if (edgePathCache.size >= MAX_EDGE_PATH_CACHE) {
    edgePathCache.clear();
  }
  edgePathCache.set(key, entry);
  return entry;
}

export function tracePolylineFallback(ctx: CanvasRenderingContext2D, points: readonly Point2D[]): void {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]!.x, points[0]!.y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i]!.x, points[i]!.y);
  }
}

export function strokeEdgePath(
  ctx: CanvasRenderingContext2D,
  pathStr: string,
  points: readonly Point2D[],
  bridgesPathStr?: string,
  onlyBridges = false,
): void {
  const cached = getCachedEdgePaths(pathStr, bridgesPathStr);
  const targetPath = onlyBridges ? cached.bridgesPath : cached.mainPath;
  if (targetPath) {
    ctx.stroke(targetPath);
    return;
  }
  if (!onlyBridges) {
    tracePolylineFallback(ctx, points);
    ctx.stroke();
  }
}

export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function traceTopRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Draws a crisp viewport-culled dot grid in world coordinates without giant SVG patterns.
 */
export function drawDotGrid(
  ctx: CanvasRenderingContext2D,
  visibleWorld: Rect,
  gridSize: number,
  zoom: number,
  dotColor: string,
): void {
  const step = zoom < 0.35 ? gridSize * 4 : zoom < 0.65 ? gridSize * 2 : gridSize;
  const startX = Math.floor(visibleWorld.x / step) * step;
  const endX = visibleWorld.x + visibleWorld.width;
  const startY = Math.floor(visibleWorld.y / step) * step;
  const endY = visibleWorld.y + visibleWorld.height;

  // Guard against ultra-zoomed-out pathological dot counts
  const cols = Math.ceil((endX - startX) / step);
  const rows = Math.ceil((endY - startY) / step);
  if (cols * rows > 12_000) return;

  const dotSize = Math.max(1 / Math.max(zoom, 0.25), 1.15);
  const half = dotSize / 2;
  ctx.fillStyle = dotColor;
  for (let x = startX; x <= endX; x += step) {
    for (let y = startY; y <= endY; y += step) {
      ctx.fillRect(x - half, y - half, dotSize, dotSize);
    }
  }
}

/**
 * Draws a razor-sharp arrowhead aligned to the final segment tangent of `points`.
 */
export function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  points: readonly Point2D[],
  color: string,
  size = 9.5,
  alpha = 1,
): void {
  if (points.length < 2) return;
  const tip = points[points.length - 1]!;
  let prev = points[points.length - 2]!;
  for (let i = points.length - 2; i >= 0; i--) {
    const candidate = points[i]!;
    if (Math.hypot(tip.x - candidate.x, tip.y - candidate.y) > 0.5) {
      prev = candidate;
      break;
    }
  }
  const angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
  ctx.save();
  ctx.translate(tip.x, tip.y);
  ctx.rotate(angle);
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.44);
  ctx.lineTo(-size * 0.78, 0);
  ctx.lineTo(-size, size * 0.44);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

// --- Text measurement & ellipsis/clamp caches ---

const truncatedTextCache = new Map<string, string>();
const wrappedLinesCache = new Map<string, readonly string[]>();
const MAX_TEXT_CACHE = 4000;

export function truncateTextToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontKey: string,
): string {
  if (!text || maxWidth <= 0) return "";
  const roundedW = Math.floor(maxWidth);
  const cacheKey = `${fontKey}\0${roundedW}\0${text}`;
  const cached = truncatedTextCache.get(cacheKey);
  if (cached !== undefined) return cached;

  if (ctx.measureText(text).width <= roundedW) {
    if (truncatedTextCache.size >= MAX_TEXT_CACHE) truncatedTextCache.clear();
    truncatedTextCache.set(cacheKey, text);
    return text;
  }

  const ellipsis = "…";
  const ellipsisW = ctx.measureText(ellipsis).width;
  if (ellipsisW >= roundedW) return "";

  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ctx.measureText(text.slice(0, mid)).width + ellipsisW <= roundedW) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  const result = text.slice(0, lo).trimEnd() + ellipsis;
  if (truncatedTextCache.size >= MAX_TEXT_CACHE) truncatedTextCache.clear();
  truncatedTextCache.set(cacheKey, result);
  return result;
}

export function wrapTextClamped(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
  fontKey: string,
): readonly string[] {
  if (!text || maxWidth <= 0 || maxLines <= 0) return [];
  const roundedW = Math.floor(maxWidth);
  const cacheKey = `${fontKey}\0${roundedW}\0${maxLines}\0${text}`;
  const cached = wrappedLinesCache.get(cacheKey);
  if (cached) return cached;

  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= roundedW) {
      current = candidate;
      continue;
    }
    if (lines.length === maxLines - 1) {
      const rest = [current, ...words.slice(i)].filter(Boolean).join(" ");
      lines.push(truncateTextToWidth(ctx, rest, roundedW, fontKey));
      current = "";
      break;
    }
    if (current) {
      lines.push(current);
      current = word;
    } else {
      lines.push(truncateTextToWidth(ctx, word, roundedW, fontKey));
      current = "";
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(truncateTextToWidth(ctx, current, roundedW, fontKey));
  }

  if (wrappedLinesCache.size >= MAX_TEXT_CACHE) wrappedLinesCache.clear();
  wrappedLinesCache.set(cacheKey, lines);
  return lines;
}

export function drawPillBadge(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    label: string;
    bg: string;
    border?: string;
    color: string;
    font: string;
    paddingX?: number;
    height?: number;
    maxWidth?: number;
  },
): number {
  const paddingX = opts.paddingX ?? 6;
  const height = opts.height ?? 18;
  ctx.font = opts.font;
  const maxTextW = opts.maxWidth ? Math.max(12, opts.maxWidth - paddingX * 2) : Number.POSITIVE_INFINITY;
  const displayLabel = Number.isFinite(maxTextW)
    ? truncateTextToWidth(ctx, opts.label, maxTextW, opts.font)
    : opts.label;
  const textW = ctx.measureText(displayLabel).width;
  const width = Math.ceil(textW + paddingX * 2);

  traceRoundedRect(ctx, opts.x, opts.y, width, height, height / 2);
  ctx.fillStyle = opts.bg;
  ctx.fill();
  if (opts.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = opts.color;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(displayLabel, opts.x + paddingX, opts.y + height / 2 + 0.5);
  return width;
}

// --- Decoupled vector icon extraction & Path2D cache ---

export interface CachedVectorIcon {
  readonly path: Path2D | null;
  readonly nodes: readonly VectorIconNode[];
  readonly viewBoxSize: number;
}

const DEFAULT_ICON_VIEWBOX_SIZE = 24;
const vectorIconObjectCache = new WeakMap<object, CachedVectorIcon>();

function isVectorIconDefinition(icon: VectorIconSource): icon is VectorIconDefinition {
  return typeof icon === "object" && icon !== null && !Array.isArray(icon) && "nodes" in icon && Array.isArray(icon.nodes);
}

function extractVectorIconData(icon: VectorIconSource): { nodes: readonly VectorIconNode[]; viewBoxSize: number } {
  if (Array.isArray(icon)) {
    return { nodes: icon as readonly VectorIconNode[], viewBoxSize: DEFAULT_ICON_VIEWBOX_SIZE };
  }
  if (isVectorIconDefinition(icon)) {
    const vb = typeof icon.viewBoxSize === "number" && Number.isFinite(icon.viewBoxSize) && icon.viewBoxSize > 0
      ? icon.viewBoxSize
      : DEFAULT_ICON_VIEWBOX_SIZE;
    return { nodes: icon.nodes, viewBoxSize: vb };
  }
  try {
    const renderFn = (icon as StructuralRenderIcon).render;
    if (typeof renderFn === "function") {
      const el = renderFn({}, null);
      if (Array.isArray(el?.props?.iconNode)) {
        return { nodes: el.props.iconNode, viewBoxSize: DEFAULT_ICON_VIEWBOX_SIZE };
      }
    }
  } catch {
    // Fallback to empty icon geometry in unsupported environments
  }
  return { nodes: [], viewBoxSize: DEFAULT_ICON_VIEWBOX_SIZE };
}

function appendVectorNodeToPath(
  target: Path2D,
  tag: string,
  attrs: Record<string, string | number | undefined>,
): void {
  const num = (k: string, fallback = 0) => {
    const v = Number(attrs[k]);
    return Number.isFinite(v) ? v : fallback;
  };
  switch (tag) {
    case "path":
      if (typeof attrs.d === "string") {
        target.addPath(new Path2D(attrs.d));
      }
      break;
    case "rect": {
      const x = num("x");
      const y = num("y");
      const w = num("width");
      const h = num("height");
      const rx = num("rx", num("ry", 0));
      if (typeof target.roundRect === "function") {
        target.roundRect(x, y, w, h, rx);
      } else {
        target.rect(x, y, w, h);
      }
      break;
    }
    case "circle": {
      const cx = num("cx");
      const cy = num("cy");
      const r = num("r");
      target.moveTo(cx + r, cy);
      target.arc(cx, cy, r, 0, Math.PI * 2);
      break;
    }
    case "ellipse": {
      const cx = num("cx");
      const cy = num("cy");
      const rx = num("rx");
      const ry = num("ry");
      target.moveTo(cx + rx, cy);
      target.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      break;
    }
    case "line":
      target.moveTo(num("x1"), num("y1"));
      target.lineTo(num("x2"), num("y2"));
      break;
    case "polyline":
    case "polygon": {
      const pts = String(attrs.points ?? "")
        .trim()
        .split(/[\s,]+/)
        .map(Number)
        .filter(Number.isFinite);
      if (pts.length >= 4) {
        target.moveTo(pts[0]!, pts[1]!);
        for (let i = 2; i < pts.length; i += 2) {
          target.lineTo(pts[i]!, pts[i + 1]!);
        }
        if (tag === "polygon") target.closePath();
      }
      break;
    }
    default:
      break;
  }
}

export function getCachedVectorIcon(icon: VectorIconSource): CachedVectorIcon {
  const cached = vectorIconObjectCache.get(icon as object);
  if (cached) return cached;

  const { nodes, viewBoxSize } = extractVectorIconData(icon);
  let path: Path2D | null = null;
  if (typeof Path2D !== "undefined" && nodes.length > 0) {
    try {
      const compiled = new Path2D();
      for (const [tag, attrs] of nodes) {
        appendVectorNodeToPath(compiled, tag, attrs);
      }
      path = compiled;
    } catch {
      path = null;
    }
  }
  const entry: CachedVectorIcon = { path, nodes, viewBoxSize };
  vectorIconObjectCache.set(icon as object, entry);
  return entry;
}

export function drawVectorIcon(
  ctx: CanvasRenderingContext2D,
  icon: VectorIconSource | null | undefined,
  x: number,
  y: number,
  size: number,
  color: string,
  strokeWidth = 2,
): void {
  if (!icon || size <= 0) return;
  const entry = getCachedVectorIcon(icon);
  if (!entry.path) return;
  const scale = size / entry.viewBoxSize;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(entry.path);
  ctx.restore();
}
