import type {
  CssVarCandidate,
  DiagramAccentKey,
  DiagramThemeTokens,
  ThemeCssVarMap,
  ThemeResolverOptions,
} from "./types.js";

interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

export const DEFAULT_THEME_SCOPE_SELECTOR = "[data-astryx-theme], [data-theme], [data-color-scheme]";

export const DEFAULT_THEME_VAR_MAP: ThemeCssVarMap = {
  backgroundBody: "--color-background-body",
  backgroundSurface: "--color-background-surface",
  backgroundCard: "--color-background-card",
  backgroundMuted: "--color-background-muted",
  border: "--color-border",
  borderEmphasized: "--color-border-emphasized",
  textPrimary: "--color-text-primary",
  textSecondary: "--color-text-secondary",
  textGray: "--color-text-gray",
  danger: ["--color-error", "--color-danger"],
  warning: "--color-warning",
  info: "--color-info",
  onDanger: "--color-on-error",
  onWarning: "--color-on-warning",
  onInfo: "--color-on-info",
  fontSans: ["--font-family-body", "--font-sans"],
  radiusContainer: "--radius-container",
  accents: {
    blue: "--color-data-categorical-blue",
    teal: "--color-data-categorical-teal",
    green: "--color-data-categorical-green",
    purple: "--color-data-categorical-purple",
    orange: "--color-data-categorical-orange",
    cyan: "--color-data-categorical-cyan",
    pink: "--color-data-categorical-pink",
    slate: "--color-text-secondary",
  },
};

export const FALLBACK_LIGHT_THEME: DiagramThemeTokens = {
  colorScheme: "light",
  backgroundBody: "rgb(245, 245, 247)",
  backgroundSurface: "rgb(255, 255, 255)",
  backgroundCard: "rgb(255, 255, 255)",
  backgroundMuted: "rgb(240, 242, 245)",
  border: "rgb(226, 232, 240)",
  borderEmphasized: "rgb(203, 213, 225)",
  textPrimary: "rgb(15, 23, 42)",
  textSecondary: "rgb(71, 85, 105)",
  textGray: "rgb(100, 116, 139)",
  danger: "rgb(201, 48, 58)",
  warning: "rgb(255, 206, 47)",
  info: "rgb(0, 116, 226)",
  onDanger: "rgb(255, 255, 255)",
  onWarning: "rgb(17, 17, 17)",
  onInfo: "rgb(255, 255, 255)",
  accents: {
    blue: "rgb(1, 113, 227)",
    teal: "rgb(8, 163, 163)",
    green: "rgb(11, 153, 31)",
    purple: "rgb(107, 30, 253)",
    orange: "rgb(235, 110, 0)",
    cyan: "rgb(1, 113, 164)",
    pink: "rgb(243, 81, 192)",
    slate: "rgb(71, 71, 71)",
  },
  fontSans: 'Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  radiusContainer: 12,
};

export const FALLBACK_DARK_THEME: DiagramThemeTokens = {
  colorScheme: "dark",
  backgroundBody: "rgb(20, 22, 26)",
  backgroundSurface: "rgb(30, 33, 40)",
  backgroundCard: "rgb(36, 40, 48)",
  backgroundMuted: "rgb(44, 49, 58)",
  border: "rgb(56, 62, 74)",
  borderEmphasized: "rgb(76, 84, 98)",
  textPrimary: "rgb(241, 245, 249)",
  textSecondary: "rgb(186, 196, 210)",
  textGray: "rgb(148, 163, 184)",
  danger: "rgb(255, 112, 93)",
  warning: "rgb(255, 206, 47)",
  info: "rgb(109, 156, 254)",
  onDanger: "rgb(17, 17, 17)",
  onWarning: "rgb(17, 17, 17)",
  onInfo: "rgb(17, 17, 17)",
  accents: {
    blue: "rgb(1, 113, 227)",
    teal: "rgb(8, 163, 163)",
    green: "rgb(11, 153, 31)",
    purple: "rgb(107, 30, 253)",
    orange: "rgb(235, 110, 0)",
    cyan: "rgb(1, 113, 164)",
    pink: "rgb(243, 81, 192)",
    slate: "rgb(158, 158, 158)",
  },
  fontSans: 'Figtree, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  radiusContainer: 12,
};

let probeCtx: CanvasRenderingContext2D | null = null;

function getColorProbeCtx(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") return null;
  if (probeCtx) return probeCtx;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    probeCtx = canvas.getContext("2d", { willReadFrequently: true });
    return probeCtx;
  } catch {
    return null;
  }
}

function parseRgbaString(color: string): Rgba | null {
  const trimmed = color.trim();
  const rgbMatch = trimmed.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (rgbMatch) {
    const aRaw = rgbMatch[4];
    let a = 1;
    if (aRaw !== undefined) {
      a = aRaw.endsWith("%") ? parseFloat(aRaw) / 100 : parseFloat(aRaw);
    }
    return {
      r: Math.round(parseFloat(rgbMatch[1]!)),
      g: Math.round(parseFloat(rgbMatch[2]!)),
      b: Math.round(parseFloat(rgbMatch[3]!)),
      a: Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1,
    };
  }
  const hexMatch = trimmed.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hexMatch) {
    const h = hexMatch[1]!;
    if (h.length === 3) {
      return {
        r: parseInt(h[0]! + h[0]!, 16),
        g: parseInt(h[1]! + h[1]!, 16),
        b: parseInt(h[2]! + h[2]!, 16),
        a: 1,
      };
    }
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }
  return null;
}

function toRgba(color: string): Rgba | null {
  const direct = parseRgbaString(color);
  if (direct) return direct;
  const ctx = getColorProbeCtx();
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = "rgba(0, 0, 0, 0)";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  try {
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return { r: d[0]!, g: d[1]!, b: d[2]!, a: d[3]! / 255 };
  } catch {
    return null;
  }
}

/**
 * Pure sRGB blend equivalent to CSS `color-mix(in srgb, colorA (weightA*100)%, colorB)`.
 */
export function mixColors(colorA: string, colorB: string, weightA: number): string {
  const a = toRgba(colorA);
  const b = toRgba(colorB);
  if (!a) return colorB;
  if (!b) return colorA;
  const w = Math.min(1, Math.max(0, weightA));
  const inv = 1 - w;
  const r = Math.round(a.r * w + b.r * inv);
  const g = Math.round(a.g * w + b.g * inv);
  const bl = Math.round(a.b * w + b.b * inv);
  const al = Math.round((a.a * w + b.a * inv) * 1000) / 1000;
  return al >= 0.999 ? `rgb(${r}, ${g}, ${bl})` : `rgba(${r}, ${g}, ${bl}, ${al})`;
}

export function withAlpha(color: string, alpha: number): string {
  const parsed = toRgba(color);
  const safeA = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
  if (!parsed) return color;
  return `rgba(${parsed.r}, ${parsed.g}, ${parsed.b}, ${safeA})`;
}

function readElementScheme(el: Element | null | undefined): "light" | "dark" | null {
  if (!el || typeof el.getAttribute !== "function") return null;
  const attr = (
    el.getAttribute("data-theme") ??
    el.getAttribute("data-color-scheme") ??
    el.getAttribute("data-astryx-scheme") ??
    ""
  ).toLowerCase();
  if (attr.includes("dark")) return "dark";
  if (attr.includes("light")) return "light";
  if (el.classList?.contains?.("dark")) return "dark";
  if (el.classList?.contains?.("light")) return "light";
  return null;
}

function detectColorScheme(hostEl?: Element | null): "light" | "dark" {
  // Check host element and its ancestors first so embedded dark/light scopes isolate cleanly
  if (hostEl) {
    const direct = readElementScheme(hostEl);
    if (direct) return direct;
    const ancestor = hostEl.closest?.("[data-theme], [data-color-scheme], [data-astryx-scheme], .dark, .light");
    const ancestorScheme = readElementScheme(ancestor);
    if (ancestorScheme) return ancestorScheme;
  }

  if (typeof document !== "undefined") {
    const rootScheme = readElementScheme(document.documentElement);
    if (rootScheme) return rootScheme;
  }

  if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
    if (window.matchMedia("(prefers-color-scheme: dark)").matches) return "dark";
  }
  return "light";
}

function toVarList(candidate: CssVarCandidate): readonly string[] {
  return typeof candidate === "string" ? [candidate] : candidate;
}

function readCssColor(
  computed: CSSStyleDeclaration,
  probeEl: HTMLElement | null,
  candidate: CssVarCandidate,
  fallback: string,
): string {
  for (const varName of toVarList(candidate)) {
    const raw = computed.getPropertyValue(varName).trim();
    if (!raw) continue;
    if (parseRgbaString(raw)) return raw;
    if (probeEl) {
      probeEl.style.color = "";
      probeEl.style.color = `var(${varName})`;
      const resolved = window.getComputedStyle(probeEl).color;
      if (resolved && resolved !== "rgba(0, 0, 0, 0)") return resolved;
    }
    return raw;
  }
  return fallback;
}

function readCssFont(computed: CSSStyleDeclaration, candidate: CssVarCandidate, fallback: string): string {
  for (const varName of toVarList(candidate)) {
    const raw = computed.getPropertyValue(varName).trim();
    if (raw) return raw;
  }
  return computed.fontFamily || fallback;
}

function readCssLengthPx(probeEl: HTMLElement | null, candidate: CssVarCandidate, fallback: number): number {
  if (!probeEl) return fallback;
  for (const varName of toVarList(candidate)) {
    probeEl.style.borderTopLeftRadius = "";
    probeEl.style.borderTopLeftRadius = `var(${varName})`;
    const resolved = parseFloat(window.getComputedStyle(probeEl).borderTopLeftRadius);
    if (Number.isFinite(resolved) && resolved > 0) return resolved;
  }
  return fallback;
}

function mergeThemeTokens(
  base: DiagramThemeTokens,
  patch?: ThemeResolverOptions["defaults"],
): DiagramThemeTokens {
  if (!patch) return base;
  return {
    ...base,
    ...patch,
    accents: {
      ...base.accents,
      ...(patch.accents ?? {}),
    },
  };
}

function mergeVarMap(patch?: ThemeResolverOptions["cssVarMap"]): ThemeCssVarMap {
  if (!patch) return DEFAULT_THEME_VAR_MAP;
  return {
    ...DEFAULT_THEME_VAR_MAP,
    ...patch,
    accents: {
      ...DEFAULT_THEME_VAR_MAP.accents,
      ...(patch.accents ?? {}),
    },
  };
}

/**
 * Resolves live host CSS custom properties once into a Canvas-ready token snapshot.
 * Never call inside `requestAnimationFrame`; call on mount and theme-observer invalidation.
 */
export function resolveThemeTokens(hostEl?: Element | null, options?: ThemeResolverOptions): DiagramThemeTokens {
  const scheme = options?.colorScheme ?? detectColorScheme(hostEl);
  const baseDefaults = scheme === "dark" ? FALLBACK_DARK_THEME : FALLBACK_LIGHT_THEME;
  const defaults = mergeThemeTokens(baseDefaults, options?.defaults);
  const varMap = mergeVarMap(options?.cssVarMap);

  if (typeof window === "undefined" || typeof document === "undefined") {
    return mergeThemeTokens(defaults, options?.overrides);
  }

  const target = hostEl ?? document.documentElement;
  const computed = window.getComputedStyle(target);
  const probeEl = document.createElement("span");
  probeEl.style.position = "absolute";
  probeEl.style.visibility = "hidden";
  probeEl.style.pointerEvents = "none";
  const parent = target instanceof HTMLElement ? target : document.body;
  parent?.appendChild(probeEl);

  try {
    const read = (candidate: CssVarCandidate, fb: string) => readCssColor(computed, probeEl, candidate, fb);
    const radiusContainer = readCssLengthPx(probeEl, varMap.radiusContainer, defaults.radiusContainer);
    const fontBody = readCssFont(computed, varMap.fontSans, defaults.fontSans);
    const accents: Record<DiagramAccentKey, string> = {
      blue: read(varMap.accents.blue, defaults.accents.blue),
      teal: read(varMap.accents.teal, defaults.accents.teal),
      green: read(varMap.accents.green, defaults.accents.green),
      purple: read(varMap.accents.purple, defaults.accents.purple),
      orange: read(varMap.accents.orange, defaults.accents.orange),
      cyan: read(varMap.accents.cyan, defaults.accents.cyan),
      pink: read(varMap.accents.pink, defaults.accents.pink),
      slate: read(varMap.accents.slate, defaults.accents.slate),
    };

    const resolved: DiagramThemeTokens = {
      colorScheme: scheme,
      backgroundBody: read(varMap.backgroundBody, defaults.backgroundBody),
      backgroundSurface: read(varMap.backgroundSurface, defaults.backgroundSurface),
      backgroundCard: read(varMap.backgroundCard, defaults.backgroundCard),
      backgroundMuted: read(varMap.backgroundMuted, defaults.backgroundMuted),
      border: read(varMap.border, defaults.border),
      borderEmphasized: read(varMap.borderEmphasized, defaults.borderEmphasized),
      textPrimary: read(varMap.textPrimary, defaults.textPrimary),
      textSecondary: read(varMap.textSecondary, defaults.textSecondary),
      textGray: read(varMap.textGray, defaults.textGray),
      danger: read(varMap.danger, defaults.danger),
      warning: read(varMap.warning, defaults.warning),
      info: read(varMap.info, defaults.info),
      onDanger: read(varMap.onDanger, defaults.onDanger),
      onWarning: read(varMap.onWarning, defaults.onWarning),
      onInfo: read(varMap.onInfo, defaults.onInfo),
      accents,
      fontSans: fontBody,
      radiusContainer,
    };

    return mergeThemeTokens(resolved, options?.overrides);
  } finally {
    probeEl.remove();
  }
}

export function observeThemeChanges(
  onThemeChanged: () => void,
  hostEl?: Element | null,
  options?: Pick<ThemeResolverOptions, "themeScopeSelector">,
): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  const observer = new MutationObserver(() => {
    onThemeChanged();
  });
  const attrs = ["class", "data-theme", "data-color-scheme", "data-astryx-theme", "data-astryx-scheme", "style"];
  const observed = new Set<Element>();
  const addTarget = (el: Element | null | undefined) => {
    if (!el || observed.has(el)) return;
    observed.add(el);
    observer.observe(el, { attributes: true, attributeFilter: attrs });
  };

  addTarget(document.documentElement);
  addTarget(document.body);
  addTarget(hostEl);

  const selector = options?.themeScopeSelector ?? DEFAULT_THEME_SCOPE_SELECTOR;
  const scopedAncestor = hostEl?.closest?.(selector) ?? null;
  if (scopedAncestor) {
    addTarget(scopedAncestor);
  } else if (!hostEl) {
    addTarget(document.querySelector(selector));
  }

  const mql = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const onMedia = () => onThemeChanged();
  mql?.addEventListener?.("change", onMedia);

  return () => {
    observer.disconnect();
    mql?.removeEventListener?.("change", onMedia);
  };
}
