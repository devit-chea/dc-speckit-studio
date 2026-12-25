import { Theme } from "@astryxdesign/core/theme";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { HarnessAvatar, HarnessLogo, resolveHarnessBrand } from "./harness-logo";

function renderInTheme(node: ReactNode): string {
  return renderToStaticMarkup(<Theme theme={themes[defaultThemeSlug]}>{node}</Theme>);
}

describe("resolveHarnessBrand", () => {
  it("should map Claude Code IDs, kits, commands, and labels to claude", () => {
    expect(resolveHarnessBrand("claude")).toBe("claude");
    expect(resolveHarnessBrand("claude-code")).toBe("claude");
    expect(resolveHarnessBrand("claude-agent-acp")).toBe("claude");
    expect(resolveHarnessBrand("Claude Code")).toBe("claude");
    expect(resolveHarnessBrand("sbx/claude-code:latest")).toBe("claude");
  });

  it("should map Google Antigravity IDs, kits, and labels to agy", () => {
    expect(resolveHarnessBrand("agy")).toBe("agy");
    expect(resolveHarnessBrand("antigravity")).toBe("agy");
    expect(resolveHarnessBrand("Google Antigravity")).toBe("agy");
    expect(resolveHarnessBrand("sbx/antigravity:latest")).toBe("agy");
  });

  it("should map opencode IDs, kits, and labels to opencode", () => {
    expect(resolveHarnessBrand("opencode")).toBe("opencode");
    expect(resolveHarnessBrand("OpenCode")).toBe("opencode");
    expect(resolveHarnessBrand("open-code")).toBe("opencode");
    expect(resolveHarnessBrand("sbx/opencode:latest")).toBe("opencode");
  });

  it("should return null for empty or unknown harness identifiers", () => {
    expect(resolveHarnessBrand(null)).toBeNull();
    expect(resolveHarnessBrand(undefined)).toBeNull();
    expect(resolveHarnessBrand("")).toBeNull();
    expect(resolveHarnessBrand("fake")).toBeNull();
    expect(resolveHarnessBrand("custom-agent")).toBeNull();
  });
});

describe("HarnessLogo & HarnessAvatar", () => {
  it("should render the real official SVG marks for claude-code, agy, and opencode", () => {
    const claudeHtml = renderInTheme(<HarnessLogo harness="claude-code" />);
    expect(claudeHtml).toContain('data-harness-logo="claude"');
    expect(claudeHtml).toContain("#D97757");

    const agyHtml = renderInTheme(<HarnessLogo harness="agy" />);
    expect(agyHtml).toContain('data-harness-logo="agy"');
    expect(agyHtml).toContain("#3186FF");
    expect(agyHtml).toContain("#FC413D");
    expect(agyHtml).toContain("#00B95C");

    const opencodeHtml = renderInTheme(<HarnessLogo harness="opencode" />);
    expect(opencodeHtml).toContain('data-harness-logo="opencode"');
    expect(opencodeHtml).toContain("M12 4H4V16H12V4ZM16 20H0V0H16V20Z");
  });

  it("should generate unique SVG mask and filter IDs when rendering multiple Antigravity logos", () => {
    const html = renderInTheme(
      <>
        <HarnessLogo harness="agy" />
        <HarnessLogo harness="antigravity" />
      </>,
    );
    const maskIds = [...html.matchAll(/<mask[^>]+id="([^"]+)"/g)].map((m) => m[1]);
    expect(maskIds).toHaveLength(2);
    expect(new Set(maskIds).size).toBe(2);
  });

  it("should fall back to Bot icon for unknown harnesses and expose aria-label only when standalone", () => {
    const fallbackHtml = renderInTheme(<HarnessLogo harness="custom-bot" />);
    expect(fallbackHtml).not.toContain("data-harness-logo=");
    expect(fallbackHtml).toContain('aria-hidden="true"');

    const labeledHtml = renderInTheme(<HarnessLogo harness="claude" label="Claude Code" />);
    expect(labeledHtml).toContain('role="img"');
    expect(labeledHtml).toContain('aria-label="Claude Code"');
  });

  it("should render a circular logo avatar for known harnesses and Astryx Avatar initials for unknown ones", () => {
    const knownHtml = renderInTheme(<HarnessAvatar harness="opencode" label="opencode" />);
    expect(knownHtml).toContain("sk-harness-avatar");
    expect(knownHtml).toContain('data-harness-logo="opencode"');

    const fallbackHtml = renderInTheme(<HarnessAvatar harness="custom" label="Custom Agent" />);
    expect(fallbackHtml).not.toContain("sk-harness-avatar");
    expect(fallbackHtml).toContain("CA");
  });

  it("should render an HTTPS registry icon for unknown brands and fall back to Bot for non-HTTPS URLs", () => {
    const imgHtml = renderInTheme(<HarnessLogo harness="goose" iconUrl="https://cdn.example.com/goose.svg" size="md" />);
    expect(imgHtml).toContain("<img");
    expect(imgHtml).toContain('src="https://cdn.example.com/goose.svg"');
    expect(imgHtml).toContain('width="20"');
    expect(imgHtml).toContain('height="20"');

    const unsafeHtml = renderInTheme(<HarnessLogo harness="goose" iconUrl="http://insecure.example.com/icon.png" />);
    expect(unsafeHtml).not.toContain("<img");
    expect(unsafeHtml).toContain("<svg");
  });
});
