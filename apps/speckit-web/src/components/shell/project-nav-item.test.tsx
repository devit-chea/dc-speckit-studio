import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AppShell } from "@astryxdesign/core/AppShell";
import { SideNav } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import type { ProjectInfo } from "@speckit-studio/client/browser";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { isProjectRowSelected, ProjectNavItem } from "./project-nav-item";

function makeProject(id: string): ProjectInfo {
  return {
    id,
    path: `/tmp/${id}`,
    root: "/tmp",
    initialized: true,
    source: "registered",
  };
}

function makeSession(id: string, projectId: string): SessionSummary {
  return {
    id,
    agentId: "claude",
    agentLabel: "Claude",
    projectId,
    cwd: `/tmp/${projectId}`,
    title: `Chat ${id}`,
    status: "ready",
    endReason: null,
    isLive: true,
    isBusy: false,
    pendingPermissions: 0,
    hasSpeckitTools: true,
    turnCount: 1,
    createdAt: "2026-12-01T10:00:00.000Z",
    lastActivityAt: "2026-12-01T10:00:00.000Z",
    agentInfo: null,
    runId: "run-1",
    reopen: "replay",
  };
}

const noopMenu = {
  isReadonly: false,
  actions: {
    onEnd: vi.fn(),
    onRename: vi.fn(),
    onSetArchived: vi.fn(),
    onDelete: vi.fn(),
  },
  onRenameStart: vi.fn(),
  onDeleteStart: vi.fn(),
};

function renderSideNav(item: ReactElement): string {
  return renderToStaticMarkup(
    createElement(Theme, { theme: themes[defaultThemeSlug], children: createElement(SideNav, null, item) }),
  );
}

describe("ProjectNavItem", () => {
  it("should render an independent disclosure toggle for an unselected project with sessions", () => {
    const html = renderSideNav(
      createElement(ProjectNavItem, {
        project: makeProject("beta"),
        sessions: [makeSession("s-1", "beta")],
        isSelected: false,
        isShowingAgent: false,
        activeSessionId: null,
        isBusy: false,
        isReadonly: false,
        canRemove: false,
        onSelect: vi.fn(),
        onNewChat: vi.fn(),
        onOpenSession: vi.fn(),
        sessionMenu: noopMenu,
        onOpenSpaces: vi.fn(),
        onRemoveStart: vi.fn(),
      }),
    );

    // Separate disclosure button allows expanding/collapsing without selecting the project.
    expect(html).toContain('aria-label="Expand beta"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("Chat s-1");
  });

  it("should highlight the project row when active on the Agent landing page (no session open)", () => {
    const html = renderSideNav(
      createElement(ProjectNavItem, {
        project: makeProject("alpha"),
        sessions: [makeSession("s-1", "alpha")],
        isSelected: true,
        isShowingAgent: true,
        activeSessionId: null,
        isBusy: false,
        isReadonly: false,
        canRemove: false,
        onSelect: vi.fn(),
        onNewChat: vi.fn(),
        onOpenSession: vi.fn(),
        sessionMenu: noopMenu,
        onOpenSpaces: vi.fn(),
        onRemoveStart: vi.fn(),
      }),
    );

    expect(html).toContain('aria-label="Collapse alpha"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toMatch(/astryx-side-nav-item[^>]*data-size="md"[^>]*data-selected="selected"/);
    expect(html).not.toMatch(/astryx-side-nav-item[^>]*data-size="sm"[^>]*data-selected="selected"/);
  });

  it("should highlight the active session row instead of the parent project row when expanded", () => {
    const html = renderSideNav(
      createElement(ProjectNavItem, {
        project: makeProject("alpha"),
        sessions: [makeSession("s-1", "alpha")],
        isSelected: true,
        isShowingAgent: true,
        activeSessionId: "s-1",
        isBusy: false,
        isReadonly: false,
        canRemove: false,
        onSelect: vi.fn(),
        onNewChat: vi.fn(),
        onOpenSession: vi.fn(),
        sessionMenu: noopMenu,
        onOpenSpaces: vi.fn(),
        onRemoveStart: vi.fn(),
      }),
    );

    expect(html).not.toMatch(/astryx-side-nav-item[^>]*data-size="md"[^>]*data-selected="selected"/);
    expect(html).toMatch(/astryx-side-nav-item[^>]*data-size="sm"[^>]*data-selected="selected"/);
  });

  it("should omit the disclosure button when the project has no sessions", () => {
    const html = renderSideNav(
      createElement(ProjectNavItem, {
        project: makeProject("empty"),
        sessions: [],
        isSelected: false,
        isShowingAgent: false,
        activeSessionId: null,
        isBusy: false,
        isReadonly: false,
        canRemove: false,
        onSelect: vi.fn(),
        onNewChat: vi.fn(),
        onOpenSession: vi.fn(),
        sessionMenu: noopMenu,
        onOpenSpaces: vi.fn(),
        onRemoveStart: vi.fn(),
      }),
    );

    expect(html).not.toContain('aria-label="Expand empty"');
    expect(html).not.toContain('aria-label="Collapse empty"');
  });
});

describe("isProjectRowSelected", () => {
  it("should highlight the project row when collapsed even if a session inside it is open", () => {
    expect(isProjectRowSelected({ isSelected: true, isExpanded: false, selectedSessionId: "s-1" })).toBe(true);
    expect(isProjectRowSelected({ isSelected: true, isExpanded: true, selectedSessionId: "s-1" })).toBe(false);
    expect(isProjectRowSelected({ isSelected: true, isExpanded: true, selectedSessionId: null })).toBe(true);
    expect(isProjectRowSelected({ isSelected: false, isExpanded: false, selectedSessionId: null })).toBe(false);
  });
});

describe("sidebar item hover-only action controls", () => {
  it("should hide and disable pointer events on SideNavItem trailing action controls until hovered, keyboard-focused, or menu-expanded", () => {
    const stylesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../styles.css");
    const css = readFileSync(stylesPath, "utf8");

    expect(css).toMatch(/@media\s*\(\s*hover:\s*hover\s*\)/);
    expect(css).toContain(".astryx-side-nav div.astryx-side-nav-item > :not(:first-child):not([popover])");
    expect(css).toContain("pointer-events: none;");
    expect(css).toContain(":hover");
    expect(css).toContain(":has(:focus-visible)");
    expect(css).toContain(':has([aria-haspopup][aria-expanded="true"])');
  });

  it("should draw a vertical tree guide line alongside expanded project sessions with top spacing below the parent row", () => {
    const stylesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../styles.css");
    const css = readFileSync(stylesPath, "utf8");

    expect(css).toContain('.astryx-side-nav [role="group"][id$="-children"][aria-hidden="false"]');
    expect(css).toContain("margin-block-start: var(--spacing-1);");
    expect(css).toContain('.astryx-side-nav [role="group"][id$="-children"] > div::before');
    expect(css).toContain("var(--border-width)");
    expect(css).toContain("var(--color-border");
  });

  it("should exclude AppShell's sidenav panel from scrollbar-gutter: stable so the sidebar resize handle stays flush", () => {
    const stylesPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../styles.css");
    const css = readFileSync(stylesPath, "utf8");

    expect(css).toContain(".astryx-layout-panel:not(.astryx-app-shell-sidenav)");
    expect(css).not.toMatch(/\.astryx-layout-panel\s*,/);

    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        children: createElement(AppShell, {
          sideNav: createElement(SideNav, null),
          children: "Main",
        }),
      }),
    );
    expect(html).toMatch(/class="[^"]*\bastryx-layout-panel\b[^"]*\bastryx-app-shell-sidenav\b[^"]*"/);
  });
});
