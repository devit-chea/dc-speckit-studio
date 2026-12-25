import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_VAR_MAP,
  FALLBACK_DARK_THEME,
  FALLBACK_LIGHT_THEME,
  mixColors,
  resolveThemeTokens,
  withAlpha,
} from "../src/index.js";

describe("@speckit-studio/canvas-graph theme resolver", () => {
  it("should resolve accessible light and dark fallback themes when DOM is absent", () => {
    const light = resolveThemeTokens();
    expect(light).toEqual(FALLBACK_LIGHT_THEME);
    expect(light.colorScheme).toBe("light");
    expect(light.radiusContainer).toBe(12);

    const dark = resolveThemeTokens(null, { colorScheme: "dark" });
    expect(dark).toEqual(FALLBACK_DARK_THEME);
    expect(dark.colorScheme).toBe("dark");
  });

  it("should detect host-scoped color scheme from host element attributes and ancestors independently", () => {
    const darkHost = {
      getAttribute: (name: string) => (name === "data-theme" ? "dark" : null),
      classList: { contains: () => false },
      closest: () => null,
    } as unknown as Element;

    const lightHostWithDarkAncestor = {
      getAttribute: () => null,
      classList: { contains: () => false },
      closest: () => ({
        getAttribute: (name: string) => (name === "data-color-scheme" ? "dark" : null),
        classList: { contains: () => false },
      }),
    } as unknown as Element;

    const lightHost = {
      getAttribute: (name: string) => (name === "data-theme" ? "light" : null),
      classList: { contains: () => false },
      closest: () => null,
    } as unknown as Element;

    expect(resolveThemeTokens(darkHost).colorScheme).toBe("dark");
    expect(resolveThemeTokens(lightHostWithDarkAncestor).colorScheme).toBe("dark");
    expect(resolveThemeTokens(lightHost).colorScheme).toBe("light");
  });

  it("should support custom defaults, overrides, and custom CSS var map options", () => {
    const custom = resolveThemeTokens(null, {
      colorScheme: "light",
      cssVarMap: {
        ...DEFAULT_THEME_VAR_MAP,
        backgroundBody: "--my-app-bg",
      },
      defaults: {
        radiusContainer: 8,
        accents: { blue: "rgb(10, 20, 30)" },
      },
      overrides: {
        backgroundCard: "rgb(250, 250, 252)",
        accents: { purple: "rgb(120, 40, 200)" },
      },
    });

    expect(custom.radiusContainer).toBe(8);
    expect(custom.backgroundCard).toBe("rgb(250, 250, 252)");
    expect(custom.accents.blue).toBe("rgb(10, 20, 30)");
    expect(custom.accents.purple).toBe("rgb(120, 40, 200)");
    // Unspecified accents still retain accessible defaults
    expect(custom.accents.green).toBe(FALLBACK_LIGHT_THEME.accents.green);
  });

  it("should blend sRGB colors and apply alpha accurately via mixColors and withAlpha", () => {
    expect(mixColors("rgb(0, 0, 0)", "rgb(255, 255, 255)", 0.5)).toBe("rgb(128, 128, 128)");
    expect(mixColors("#ff0000", "#0000ff", 0.5)).toBe("rgb(128, 0, 128)");
    expect(withAlpha("rgb(1, 113, 227)", 0.25)).toBe("rgba(1, 113, 227, 0.25)");
    expect(withAlpha("#00ff00", 1.5)).toBe("rgba(0, 255, 0, 1)");
  });
});
