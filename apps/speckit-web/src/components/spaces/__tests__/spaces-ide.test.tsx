import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { DocumentCanvas } from "../document-canvas";
import { DocumentNavigator } from "../document-navigator";
import { SpacesAssistant } from "../spaces-assistant";
import {
  computeDocumentStats,
  docBreadcrumbSegments,
  docLeafFilename,
  findDocumentMatchingLines,
  inferDocLanguage,
  type OpenDocument,
} from "../spaces-docs";

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      {node}
    </Theme>,
  );
}

describe("Spaces IDE explorer, Markdown viewer & document helpers", () => {
  it("should infer code languages, breadcrumbs, leaf filenames, stats, and matching lines", () => {
    const yamlDoc = { kind: "feature" as const, feature: "001-demo", file: "contracts/openapi.yaml" };
    const mdDoc = { kind: "feature" as const, feature: "001-demo", file: "plan.md" };

    expect(inferDocLanguage(yamlDoc)).toEqual({ codeLanguage: "yaml", label: "YAML" });
    expect(inferDocLanguage(mdDoc)).toEqual({ codeLanguage: "markdown", label: "Markdown" });
    expect(docBreadcrumbSegments(yamlDoc)).toEqual(["001-demo", "contracts", "openapi.yaml"]);
    expect(docLeafFilename(yamlDoc)).toBe("openapi.yaml");

    const stats = computeDocumentStats("# Title\n\nHello world from Spec Kit.");
    expect(stats.lines).toBe(3);
    expect(stats.words).toBe(7);
    expect(stats.readingMinutes).toBe(1);

    expect(findDocumentMatchingLines("alpha\nBeta test\ngamma\nBETA two", "beta")).toEqual([2, 4]);
  });

  it("should render hierarchical TreeList folders in DocumentNavigator", () => {
    const html = renderWithTheme(
      <DocumentNavigator
        activeKey="feature:001-demo:plan.md"
        dirtyKeys={new Set(["feature:001-demo:plan.md"])}
        feature={{
          id: "001-demo",
          directory: "specs/001-demo",
          active: true,
          files: ["checklists/requirements.md", "contracts/openapi.yaml", "plan.md", "spec.md"],
          tasks: null,
        }}
        bugs={[]}
        ideas={[]}
        isReadonly={false}
        onOpen={vi.fn()}
        onCreateFeature={vi.fn()}
        onCreateFile={vi.fn()}
        onRefresh={vi.fn()}
      />,
    );

    expect(html).toContain("Explorer");
    expect(html).toContain("Filter documents");
    // Search input stays collapsed until the search icon button is toggled
    expect(html).not.toContain('type="search"');
    expect(html).toContain("checklists");
    expect(html).toContain("requirements.md");
    expect(html).toContain("contracts");
    expect(html).toContain("openapi.yaml");
    expect(html).toContain("constitution.md");
    expect(html).toContain("extensions.yml");
    expect(html).toContain("Unsaved changes");
  });

  it("should render IDE open tabs, Markdown/Code viewer toggle, breadcrumbs, YAML highlighting, and status bar in DocumentCanvas", () => {
    const mdDoc: OpenDocument = {
      key: "feature:001-demo:plan.md",
      doc: { kind: "feature", feature: "001-demo", file: "plan.md" },
      content: "# Plan\n\n## Summary\nBuild REST API.",
      savedContent: "# Plan\n\n## Summary\nBuild REST API.",
      isLoading: false,
      isMissing: false,
    };
    const yamlDoc: OpenDocument = {
      key: "feature:001-demo:contracts/openapi.yaml",
      doc: { kind: "feature", feature: "001-demo", file: "contracts/openapi.yaml" },
      content: "openapi: 3.1.0\ninfo:\n  title: Demo\n",
      savedContent: "openapi: 3.1.0\ninfo:\n  title: Demo\n",
      isLoading: false,
      isMissing: false,
    };

    const mdHtml = renderWithTheme(
      <DocumentCanvas
        document={mdDoc}
        projectName="todo-task-api"
        openDocuments={[mdDoc, yamlDoc]}
        onSelectDocument={vi.fn()}
        onCloseDocument={vi.fn()}
        viewMode="render"
        onViewModeChange={vi.fn()}
        isReadonly={false}
        isSaving={false}
        error={null}
        onDismissError={vi.fn()}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onOpenPalette={vi.fn()}
        tasksSummary={{ done: 30, total: 30 }}
        onOpenTasksTab={vi.fn()}
      />,
    );

    expect(mdHtml).toContain("Open documents");
    expect(mdHtml).toContain("plan.md");
    expect(mdHtml).toContain("openapi.yaml");
    expect(mdHtml).toContain("Markdown viewer format");
    expect(mdHtml).toContain("Markdown Viewer");
    expect(mdHtml).toContain("30/30 tasks");
    expect(mdHtml).not.toContain("Find in file…");
    expect(mdHtml).toContain("UTF-8 · LF · Spaces: 2");

    const yamlHtml = renderWithTheme(
      <DocumentCanvas
        document={yamlDoc}
        projectName="todo-task-api"
        openDocuments={[mdDoc, yamlDoc]}
        onSelectDocument={vi.fn()}
        onCloseDocument={vi.fn()}
        viewMode="render"
        onViewModeChange={vi.fn()}
        isReadonly={false}
        isSaving={false}
        error={null}
        onDismissError={vi.fn()}
        onChange={vi.fn()}
        onSave={vi.fn()}
        onOpenPalette={vi.fn()}
      />,
    );

    expect(yamlHtml).toContain('data-language="yaml"');
    expect(yamlHtml).toContain("Code Viewer");
    expect(yamlHtml).not.toContain("Markdown viewer format");
  });

  it("should render Document Properties collapsed by default inside SpacesAssistant Outline", () => {
    const mdDoc: OpenDocument = {
      key: "feature:001-demo:requirements.md",
      doc: { kind: "feature", feature: "001-demo", file: "requirements.md" },
      content: "# Requirements\n\n## Goals\nFast and reliable.",
      savedContent: "# Requirements\n\n## Goals\nFast and reliable.",
      isLoading: false,
      isMissing: false,
    };

    const html = renderWithTheme(
      <SpacesAssistant
        view="outline"
        onViewChange={vi.fn()}
        activeDocument={mdDoc}
        outlineItems={[
          { id: "requirements", label: "Requirements", level: 1 },
          { id: "goals", label: "Goals", level: 2 },
        ]}
        isMarkdown
        featureId="001-demo"
        sddStatus={null}
        tasks={[]}
        onOpenTasks={vi.fn()}
        hasGateway={false}
        agentChat={{ live: { transcript: { isBusy: false } } } as never}
        fileMentions={[]}
        isReadonly={false}
      />,
    );

    expect(html).toContain("Document Properties");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Headings");
  });
});
