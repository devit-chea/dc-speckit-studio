import { Theme } from "@astryxdesign/core/theme";
import type { SharedFeatureContext } from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { shouldBypassWorkspaceAuth } from "../../../app";
import { resolveInitialSharedFile, SharedFeatureSpacesPage } from "../shared-feature-spaces-page";

const sampleContext: SharedFeatureContext = {
  projectName: "demo-project",
  feature: "018-focus-feature-share",
  label: "External review",
  expiresAt: null,
  files: ["contracts/rest-api.md", "plan.md", "spec.md", "tasks.md"],
  defaultFile: "spec.md",
  tasks: {
    total: 2,
    completed: 1,
    remaining: 1,
    items: [
      { line: 1, id: "T001", done: true, text: "Setup share module" },
      { line: 2, id: "T002", done: false, text: "Build shared view" },
    ],
  },
};

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

describe("SharedFeatureSpacesPage & app.tsx unauthenticated bypass — US2", () => {
  it("should bypass workspace auth, Settings auto-open, and workspace fetches on share routes", () => {
    expect(shouldBypassWorkspaceAuth({ page: "share", token: "fs_abc" })).toBe(true);
    expect(shouldBypassWorkspaceAuth({ page: "share", token: "" })).toBe(true);
    expect(shouldBypassWorkspaceAuth({ page: "spaces", projectId: "demo" })).toBe(false);
    expect(shouldBypassWorkspaceAuth({ page: "group-spaces", groupId: "g1" })).toBe(false);
    expect(shouldBypassWorkspaceAuth({ page: "login" })).toBe(false);
    expect(shouldBypassWorkspaceAuth({ page: "detail", projectId: "demo", section: "agent" })).toBe(false);
  });

  it("should render read-only Shared Spaces with Spec/Plan/Tasks tabs, feature-only navigator, Outline/Tasks sidebar, Shared spaces accessible labels, and zero editing/agent/constitution controls", () => {
    const html = renderWithTheme(
      <SharedFeatureSpacesPage
        shareToken="fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        baseUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialContext={sampleContext}
        initialDocument={{ path: "spec.md", content: "# Feature Spec\n\n## Overview\nRead-only spec content." }}
      />,
    );

    expect(html).toContain("demo-project");
    expect(html).toContain("018-focus-feature-share");
    expect(html).toContain("Read-only shared view");
    expect(html).toContain("Shared spaces toolbar");
    expect(html).toContain("Shared spaces workspace");
    expect(html).not.toContain("Shared focus toolbar");
    expect(html).not.toContain("Shared focus workspace");
    expect(html).toContain("Spec");
    expect(html).toContain("Plan");
    expect(html).toContain("Tasks");
    expect(html).toContain("Outline");
    expect(html).toContain("contracts/rest-api.md");
    expect(html).toContain("Read-only spec content.");

    // Strictly excluded controls & sections
    expect(html).not.toContain("Constitution");
    expect(html).not.toContain("extensions.yml");
    expect(html).not.toContain("Write");
    expect(html).not.toContain("Save");
    expect(html).not.toContain("Agent");
    expect(html).not.toContain("New feature");
  });

  it("should render empty feature state when shared feature has no documents", () => {
    const html = renderWithTheme(
      <SharedFeatureSpacesPage
        shareToken="fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        baseUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialContext={{ ...sampleContext, files: [], defaultFile: null, tasks: null }}
      />,
    );
    expect(html).toContain("This feature has no documents yet");
  });

  it("should render uniform unavailable screen when share is unavailable or token is empty", () => {
    const unavailableHtml = renderWithTheme(
      <SharedFeatureSpacesPage
        shareToken="fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        baseUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialUnavailable
      />,
    );
    expect(unavailableHtml).toContain("This shared view is unavailable or has expired");

    const emptyTokenHtml = renderWithTheme(
      <SharedFeatureSpacesPage shareToken="" baseUrl="" colorMode="light" onToggleColorMode={() => {}} />,
    );
    expect(emptyTokenHtml).toContain("This shared view is unavailable or has expired");
  });
});

describe("SharedFeatureSpacesPage deep-linking & safe fallback — US4", () => {
  it("should resolve valid deep-linked files and safely reject missing or traversal paths with fallback notice", () => {
    expect(resolveInitialSharedFile(sampleContext, "contracts/rest-api.md")).toEqual({
      targetFile: "contracts/rest-api.md",
      missingNotice: null,
    });
    expect(resolveInitialSharedFile(sampleContext, undefined)).toEqual({
      targetFile: "spec.md",
      missingNotice: null,
    });
    expect(resolveInitialSharedFile(sampleContext, "../002-beta/spec.md")).toEqual({
      targetFile: "spec.md",
      missingNotice: "The requested document could not be found in this shared feature.",
    });
    expect(resolveInitialSharedFile(sampleContext, "missing.md")).toEqual({
      targetFile: "spec.md",
      missingNotice: "The requested document could not be found in this shared feature.",
    });
  });

  it("should render a warning banner with fallback button to defaultFile when a deep-linked file is unavailable", () => {
    const html = renderWithTheme(
      <SharedFeatureSpacesPage
        shareToken="fs_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        initialFile="missing.md"
        baseUrl=""
        colorMode="light"
        onToggleColorMode={() => {}}
        initialContext={sampleContext}
        initialDocument={{ path: "spec.md", content: "# Spec" }}
        initialMissingNotice="The requested document could not be found in this shared feature."
      />,
    );
    expect(html).toContain("Document unavailable");
    expect(html).toContain("The requested document could not be found in this shared feature.");
    expect(html).toContain("Open spec.md");
  });
});
