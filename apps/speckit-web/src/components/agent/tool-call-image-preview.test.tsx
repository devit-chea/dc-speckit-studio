import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ToolCallImagePreview, type ToolCallImagePreviewProps } from "./tool-call-image-preview";

const TINY_PNG_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+8jQAAAAASUVORK5CYII=";

function renderPreview(props: ToolCallImagePreviewProps): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ToolCallImagePreview {...props} />
    </Theme>,
  );
}

describe("ToolCallImagePreview", () => {
  it("should render a clickable single image preview card with metadata and zoom affordance", () => {
    const html = renderPreview({
      images: [
        {
          id: "img-1",
          name: "preview4.png",
          mimeType: "image/png",
          dataUrl: TINY_PNG_URL,
          byteSize: 2048,
        },
      ],
    });

    expect(html).toContain("sk-tool-call-image-card");
    expect(html).toContain(TINY_PNG_URL);
    expect(html).toContain("preview4.png");
    expect(html).toContain("PNG");
    expect(html).toContain("2.0 KB");
    expect(html).toContain("Click to zoom");
  });

  it("should render a Thumbnail gallery when a tool returns multiple inline images", () => {
    const html = renderPreview({
      images: [
        { id: "img-1", name: "before.png", mimeType: "image/png", dataUrl: TINY_PNG_URL },
        { id: "img-2", name: "after.png", mimeType: "image/png", dataUrl: TINY_PNG_URL },
      ],
    });

    expect(html).toContain("before.png");
    expect(html).toContain("after.png");
    expect(html.match(/<img /g)).toHaveLength(2);
  });

  it("should show a loading indicator for workspace-backed images without inline bytes", () => {
    const html = renderPreview({
      projectId: "demo-project",
      images: [
        {
          id: "img-1",
          name: "diagram.png",
          mimeType: "image/png",
          workspacePath: "docs/diagram.png",
        },
      ],
    });

    expect(html).toContain("Loading preview for diagram.png");
  });

  it("should render a clean unavailable card when an image has no inline bytes and is outside the workspace", () => {
    const html = renderPreview({
      projectId: "demo-project",
      images: [
        {
          id: "img-1",
          name: "preview4.png",
          mimeType: "image/png",
        },
      ],
    });

    expect(html).toContain("preview4.png");
    expect(html).toContain("PNG");
    expect(html).toContain("Preview unavailable (outside workspace)");
  });
});
