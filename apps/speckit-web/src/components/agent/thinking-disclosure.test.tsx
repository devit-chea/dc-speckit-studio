import fs from "node:fs";
import path from "node:path";
import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ThinkingDisclosure, thoughtPreview, type ThinkingDisclosureProps } from "./thinking-disclosure";

function renderThinking(props: ThinkingDisclosureProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ThinkingDisclosure {...props} />
    </Theme>,
  );
}

describe("thoughtPreview", () => {
  it("should extract a cleaned single-line preview from Markdown thinking text", () => {
    expect(thoughtPreview("\n## **Inspecting** `vision-capability.ts`\nMore details")).toBe(
      "Inspecting vision-capability.ts",
    );
  });

  it("should truncate very long previews with an ellipsis", () => {
    const long = "a".repeat(260);
    const preview = thoughtPreview(long);
    expect(preview).not.toBeNull();
    expect(preview!.length).toBeLessThanOrEqual(200);
    expect(preview!.endsWith("…")).toBe(true);
  });

  it("should return null for whitespace-only thinking", () => {
    expect(thoughtPreview("   \n\t  ")).toBeNull();
  });
});

describe("ThinkingDisclosure", () => {
  it("should render a collapsed Collapsible disclosure by default with a cleaned preview", () => {
    const html = renderThinking({
      id: "t1",
      text: "## Inspecting `formatDate.ts`\nDetailed reasoning body.",
      isLive: false,
      isTrailing: false,
    });

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Thinking — Inspecting formatDate.ts");
  });

  it("should show an active spinner and Thinking… label when actively streaming as the trailing segment", () => {
    const html = renderThinking({
      id: "t2",
      text: "Checking test suite",
      isLive: true,
      isTrailing: true,
    });

    expect(html).toContain('aria-label="Thinking"');
    expect(html).toContain("Thinking… — Checking test suite");
  });

  it("should render nothing inside Theme for whitespace-only text", () => {
    const html = renderThinking({
      id: "t3",
      text: "   \n  ",
      isLive: false,
      isTrailing: false,
    });
    expect(html).toMatch(/<div[^>]*data-astryx-theme="studio"><\/div>$/);
  });

  it("should apply curved vertical connector styling that reaches the last line of expanded ThinkingDisclosure content", () => {
    const html = renderThinking({
      id: "t4",
      text: "Reasoning details",
      isLive: false,
      isTrailing: false,
    });
    expect(html).toContain("sk-thinking-disclosure");

    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(
      /\.sk-thinking-disclosure \.astryx-collapsible-content > div::before\s*\{[^}]*height:\s*calc\(\s*100%\s*-\s*var\(--text-body-size/,
    );
  });

  it("should lazily omit Markdown body DOM while collapsed and mount it when opened", () => {
    const collapsed = renderThinking({
      id: "t5",
      text: "## Inspecting `perf.ts`\nUnique hidden reasoning paragraph.",
      isLive: false,
      isTrailing: false,
    });
    expect(collapsed).toContain('aria-expanded="false"');
    expect(collapsed).toContain("Thinking — Inspecting perf.ts");
    expect(collapsed).not.toContain("Unique hidden reasoning paragraph.");
    expect(collapsed).not.toContain('role="document"');

    const expanded = renderThinking({
      id: "t5",
      text: "## Inspecting `perf.ts`\nUnique hidden reasoning paragraph.",
      isLive: false,
      isTrailing: false,
      defaultIsOpen: true,
    });
    expect(expanded).toContain('aria-expanded="true"');
    expect(expanded).toContain("Unique hidden reasoning paragraph.");
    expect(expanded).toContain('role="document"');
  });
});
