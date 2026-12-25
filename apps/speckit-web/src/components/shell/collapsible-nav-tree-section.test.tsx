import { SideNav } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import { Box, Lock, Shield, SlidersHorizontal } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { resolveActiveSidebarProjectId } from "../../app";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import type { SandboxSection } from "../../routes";
import { AppSideNav, navigateToBaseUrlAndRefresh, resolveAppBaseHref } from "./app-side-nav";
import {
  buildNavTreeItems,
  CollapsibleNavTreeSection,
  type CollapsibleNavTreeSectionProps,
  type NavTreeEntry,
} from "./collapsible-nav-tree-section";

const SANDBOX_ENTRIES: readonly NavTreeEntry<SandboxSection>[] = [
  { id: "sandboxes", label: "Sandboxes", icon: Box },
  { id: "policy", label: "Network Policy", icon: Shield },
  { id: "secrets", label: "Secrets", icon: Lock },
  { id: "settings", label: "Sandbox Settings", icon: SlidersHorizontal },
];

function renderInSideNav<T extends string>(
  props: CollapsibleNavTreeSectionProps<T>,
  options?: { isRail?: boolean },
): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <SideNav collapsible={options?.isRail ? { isCollapsed: true } : false}>
        <CollapsibleNavTreeSection {...props} />
      </SideNav>
    </Theme>,
  );
}

describe("CollapsibleNavTreeSection", () => {
  it("should render a collapsed-by-default TreeList wrapping the entire section", () => {
    const html = renderInSideNav({
      id: "sandbox",
      title: "Sandbox",
      railIcon: Box,
      entries: SANDBOX_ENTRIES,
      activeId: null,
      isDisabled: false,
      onSelect: vi.fn(),
    });

    expect(html).toContain("astryx-tree-list");
    expect(html).toContain('role="tree"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Sandbox");
    expect(html).not.toContain("Network Policy");
    expect(html).not.toContain("Sandbox Settings");
  });

  it("should build tree items with collapsed root, selection state, disabled state, and click handlers", () => {
    const onSelect = vi.fn();
    const items = buildNavTreeItems({
      id: "sandbox",
      title: "Sandbox",
      entries: SANDBOX_ENTRIES,
      activeId: "policy",
      isDisabled: true,
      onSelect,
    });

    expect(items).toHaveLength(1);
    const root = items[0]!;
    expect(root.id).toBe("sandbox");
    expect(root.isExpanded).toBe(false);
    expect(root.children?.map((child) => child.label)).toEqual(SANDBOX_ENTRIES.map((entry) => entry.label));
    expect(root.children?.map((child) => child.isSelected)).toEqual([false, true, false, false]);
    expect(root.children?.every((child) => child.isDisabled)).toBe(true);

    root.children?.[2]?.onClick?.({} as never);
    expect(onSelect).toHaveBeenCalledWith("secrets");
  });

  it("should fall back to a collapsible SideNavItem in icon-rail mode and only mark selected when an entry matches", () => {
    const selectedHtml = renderInSideNav(
      {
        id: "sandbox",
        title: "Sandbox",
        railIcon: Box,
        entries: SANDBOX_ENTRIES,
        activeId: "policy",
        isDisabled: false,
        onSelect: vi.fn(),
      },
      { isRail: true },
    );

    expect(selectedHtml).not.toContain("astryx-tree-list");
    expect(selectedHtml).toContain("astryx-side-nav-item");
    expect(selectedHtml).toContain('data-selected="selected"');
    expect(selectedHtml).toContain("Sandbox");

    const unselectedHtml = renderInSideNav(
      {
        id: "sandbox",
        title: "Sandbox",
        railIcon: Box,
        entries: SANDBOX_ENTRIES,
        activeId: null,
        isDisabled: false,
        onSelect: vi.fn(),
      },
      { isRail: true },
    );

    expect(unselectedHtml).not.toContain('data-selected="selected"');
  });
});

describe("AppSideNav collapsible TreeList sections", () => {
  it("should render the Sandbox section as a collapsed-by-default TreeList without Repository while keeping Workflow items visible", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AppSideNav
          client={null}
          serverInfo={null}
          baseUrl="http://127.0.0.1:8765"
          projects={[]}
          selectedProjectId={null}
          activeSessionId={null}
          section="agent"
          sandboxSection={null}
          isReadonly={false}
          busyProjectIds={new Set()}
          sessions={[]}
          sessionActions={{
            onEnd: vi.fn(),
            onRename: vi.fn(),
            onSetArchived: vi.fn(),
            onDelete: vi.fn(),
          }}
          colorMode="light"
          onSelectProject={vi.fn()}
          onSelectSection={vi.fn()}
          onSelectSandboxSection={vi.fn()}
          onOpenSpaces={vi.fn()}
          onOpenSession={vi.fn()}
          onNewChat={vi.fn()}
          onProjectsChanged={vi.fn()}
          onOpenPalette={vi.fn()}
          onRefresh={vi.fn()}
          onToggleColorMode={vi.fn()}
          onOpenSettings={vi.fn()}
        />
      </Theme>,
    );

    expect(html).not.toContain('aria-label="Sign out"');

    expect(html).toContain("Workflow");
    expect(html).toContain("Agent");
    expect(html).not.toContain("Specs &amp; Scripts");
    expect(html).not.toContain("Bugs &amp; Assessments");

    // Only Sandbox renders as a collapsed TreeList root; Repository has been removed.
    const collapsedTreeMatches = html.match(/role="tree"/g) ?? [];
    expect(collapsedTreeMatches).toHaveLength(1);
    expect(html).not.toContain("Repository");
    expect(html).not.toContain("Config &amp; Hooks");
    expect(html).not.toContain("CLI Explorer");
    expect(html).toContain("Sandbox");
    expect(html.indexOf("Projects")).toBeGreaterThan(-1);
    expect(html.indexOf("Sandbox")).toBeGreaterThan(html.indexOf("Projects"));
    expect(html).not.toContain("Network Policy");
    expect(html).not.toContain("Sandbox Settings");
    expect(html).not.toContain("Server connection");
    expect(html).not.toContain("Connect server");
  });

  it("should replace the header server status dot with a sidebar collapse toggle and link the Spec Kit Studio logo to the base URL", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AppSideNav
          client={null}
          serverInfo={{
            ok: true,
            service: "speckit-rest",
            version: "0.2.0",
            specifyVersion: "1.4.8.dev0",
            readonly: false,
            roots: ["/workspace"],
            auth: { name: "default" },
          } as never}
          baseUrl="http://127.0.0.1:8765"
          projects={[]}
          selectedProjectId={null}
          activeSessionId={null}
          section="agent"
          sandboxSection={null}
          isReadonly={false}
          busyProjectIds={new Set()}
          sessions={[]}
          sessionActions={{
            onEnd: vi.fn(),
            onRename: vi.fn(),
            onSetArchived: vi.fn(),
            onDelete: vi.fn(),
          }}
          colorMode="light"
          onSelectProject={vi.fn()}
          onSelectSection={vi.fn()}
          onSelectSandboxSection={vi.fn()}
          onOpenSpaces={vi.fn()}
          onOpenSession={vi.fn()}
          onNewChat={vi.fn()}
          onProjectsChanged={vi.fn()}
          onOpenPalette={vi.fn()}
          onRefresh={vi.fn()}
          onToggleColorMode={vi.fn()}
          onOpenSettings={vi.fn()}
        />
      </Theme>,
    );

    // Server status dot removed from header
    expect(html).not.toContain("Connected to speckit-rest");
    expect(html).not.toContain("astryx-status-dot");

    // Logo / heading is a link pointing to the app base URL
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>[\s\S]*Spec Kit Studio[\s\S]*<\/a>/);

    // Exactly one collapse toggle button rendered (in the header, not duplicated in footer)
    const collapseButtons = [...html.matchAll(/<button[^>]*aria-label="Collapse[^"]*"[^>]*>/gi)];
    expect(collapseButtons).toHaveLength(1);
  });

  it("should resolve base href and navigate or reload when clicking the Spec Kit Studio logo", () => {
    expect(resolveAppBaseHref(undefined)).toBe("/");
    expect(resolveAppBaseHref({ pathname: "/studio/" })).toBe("/studio/");

    // From a hash route -> assigns base URL (navigating to base URL and triggering a full refresh)
    const assign = vi.fn();
    const reload = vi.fn();
    navigateToBaseUrlAndRefresh({
      origin: "http://127.0.0.1:5173",
      pathname: "/",
      href: "http://127.0.0.1:5173/#/projects/demo/sessions/s-1",
      assign,
      reload,
    });
    expect(assign).toHaveBeenCalledWith("http://127.0.0.1:5173/");
    expect(reload).not.toHaveBeenCalled();

    // Already on the exact base URL -> reloads in place
    const assignSame = vi.fn();
    const reloadSame = vi.fn();
    navigateToBaseUrlAndRefresh({
      origin: "http://127.0.0.1:5173",
      pathname: "/",
      href: "http://127.0.0.1:5173/",
      assign: assignSame,
      reload: reloadSame,
    });
    expect(reloadSame).toHaveBeenCalledTimes(1);
    expect(assignSame).not.toHaveBeenCalled();
  });

  it("should not highlight or expand any project in the sidebar on the initial Agent landing page until the user selects one", () => {
    const project = {
      id: "example-demo",
      path: "/tmp/example-demo",
      root: "/tmp",
      initialized: true,
      source: "registered" as const,
    };
    const session = {
      id: "s-1",
      agentId: "agy",
      agentLabel: "Google Antigravity",
      projectId: "example-demo",
      cwd: "/tmp/example-demo",
      title: "Earlier chat",
      status: "ready" as const,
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
      reopen: "replay" as const,
    };

    const baseProps = {
      client: null,
      serverInfo: null,
      baseUrl: "http://127.0.0.1:8765",
      projects: [project],
      selectedProjectId: "example-demo",
      activeSessionId: null,
      section: "agent" as const,
      sandboxSection: null,
      isReadonly: false,
      busyProjectIds: new Set<string>(),
      sessions: [session],
      sessionActions: {
        onEnd: vi.fn(),
        onRename: vi.fn(),
        onSetArchived: vi.fn(),
        onDelete: vi.fn(),
      },
      colorMode: "dark" as const,
      onSelectProject: vi.fn(),
      onSelectSection: vi.fn(),
      onSelectSandboxSection: vi.fn(),
      onOpenSpaces: vi.fn(),
      onOpenSession: vi.fn(),
      onNewChat: vi.fn(),
      onProjectsChanged: vi.fn(),
      onOpenPalette: vi.fn(),
      onRefresh: vi.fn(),
      onToggleColorMode: vi.fn(),
      onOpenSettings: vi.fn(),
    };

    // Initial landing (#/): Agent landing uses example-demo, but no project row is active yet.
    const landingHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AppSideNav {...baseProps} activeProjectId={null} />
      </Theme>,
    );
    const projectsSectionStart = landingHtml.indexOf(">Projects<");
    expect(projectsSectionStart).toBeGreaterThan(-1);
    const projectsSectionHtml = landingHtml.slice(projectsSectionStart);
    expect(projectsSectionHtml).toContain("example-demo");
    expect(projectsSectionHtml).not.toContain('data-selected="selected"');
    expect(projectsSectionHtml).toContain('aria-expanded="false"');

    // After clicking example-demo (#/projects/example-demo): project row becomes active.
    const clickedHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AppSideNav {...baseProps} activeProjectId="example-demo" />
      </Theme>,
    );
    const clickedProjectsHtml = clickedHtml.slice(clickedHtml.indexOf(">Projects<"));
    expect(clickedProjectsHtml).toContain('data-selected="selected"');
  });

  it("should resolve active sidebar project only when the route explicitly targets a project", () => {
    expect(resolveActiveSidebarProjectId({ page: "detail", projectId: null, section: "agent" }, "example-demo")).toBeNull();
    expect(
      resolveActiveSidebarProjectId({ page: "detail", projectId: "example-demo", section: "agent" }, "example-demo"),
    ).toBe("example-demo");
    expect(
      resolveActiveSidebarProjectId(
        { page: "detail", projectId: "example-demo", section: "agent", sessionId: "s-1" },
        "example-demo",
      ),
    ).toBe("example-demo");
    expect(resolveActiveSidebarProjectId({ page: "group", groupId: "g-1", section: "agent" }, "example-demo")).toBeNull();
    expect(resolveActiveSidebarProjectId({ page: "erd", projectId: "erd-1" }, "example-demo")).toBeNull();
    expect(resolveActiveSidebarProjectId({ page: "sandbox", section: "sandboxes" }, "example-demo")).toBeNull();
    expect(resolveActiveSidebarProjectId({ page: "detail", projectId: "deleted", section: "agent" }, "example-demo")).toBeNull();
  });
});
