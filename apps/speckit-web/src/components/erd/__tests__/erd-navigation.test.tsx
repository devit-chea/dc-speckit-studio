import { SideNav } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import type {
  ErdConversationSummary,
  ErdProjectSummary,
  GroupInfo,
  ProjectInfo,
} from "@speckit-studio/client/browser";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../../acp/types";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { buildErdHash, parseHashRoute } from "../../../routes";
import { AppSideNav } from "../../shell/app-side-nav";
import {
  resolveErdInspectorRouteOpts,
  resolveErdViewRouteOpts,
  shouldConfirmDiagramSwitch,
} from "../erd-page";
import { ErdProjectNavItem } from "../erd-project-nav-item";

describe("ERD Designer routes & sidebar multi-conversation nav — US1 & US2", () => {
  it("should parse #/erd landing route", () => {
    expect(parseHashRoute("#/erd")).toEqual({
      page: "erd",
      projectId: null,
    });
  });

  it("should build and parse deep-linked #/erd/:projectId state preserving sub-diagram, table, inspector, and session", () => {
    const hash = buildErdHash("commerce-platform", {
      view: "canvas",
      diagramId: "diag_billing",
      tableId: "tbl_invoices",
      inspector: "agent",
      sessionId: "conv_123",
    });
    expect(hash).toBe(
      "#/erd/commerce-platform?view=canvas&diagram=diag_billing&table=tbl_invoices&inspector=agent&session=conv_123",
    );
    expect(parseHashRoute(hash)).toEqual({
      page: "erd",
      projectId: "commerce-platform",
      view: "canvas",
      diagramId: "diag_billing",
      tableId: "tbl_invoices",
      inspector: "agent",
      sessionId: "conv_123",
    });
  });

  it("should render nested ERD project conversations and New Chat button in ErdProjectNavItem", () => {
    const now = "2026-12-06T00:00:00.000Z";
    const project: ErdProjectSummary = {
      id: "billing-core",
      name: "Billing Core",
      description: "",
      revision: 3,
      tableCount: 12,
      relationshipCount: 9,
      domainCount: 2,
      diagramCount: 1,
      conversationCount: 2,
      createdAt: now,
      updatedAt: now,
    };
    const conversations: ErdConversationSummary[] = [
      {
        id: "conv_1",
        projectId: "billing-core",
        gatewaySessionId: "gw_1",
        harnessSessionId: "oc_auth_1",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Better-Auth Design",
        defaultScope: "active_diagram",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "conv_2",
        projectId: "billing-core",
        gatewaySessionId: "gw_2",
        harnessSessionId: "oc_idx_2",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Index Audit",
        defaultScope: "project_summary",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <ErdProjectNavItem
          project={project}
          conversations={conversations}
          isSelected
          activeConversationId="conv_1"
          isReadonly={false}
          onSelectProject={() => {}}
          onSelectConversation={() => {}}
          onNewChat={() => {}}
        />
      </Theme>,
    );

    expect(html).toContain("Billing Core (12)");
    expect(html).toContain("Better-Auth Design");
    expect(html).toContain("Index Audit");
    expect(html).toContain('aria-label="New chat in Billing Core"');
  });

  it("should render unselected ERD projects collapsed by default even when they have conversations, matching ProjectNavItem", () => {
    const now = "2026-12-06T00:00:00.000Z";
    const project: ErdProjectSummary = {
      id: "job-recruitment",
      name: "Job Recruitment",
      description: "",
      revision: 1,
      tableCount: 44,
      relationshipCount: 30,
      domainCount: 3,
      diagramCount: 1,
      conversationCount: 2,
      createdAt: now,
      updatedAt: now,
    };
    const conversations: ErdConversationSummary[] = [
      {
        id: "conv_1",
        projectId: "job-recruitment",
        gatewaySessionId: "gw_1",
        harnessSessionId: "oc_1",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Job Recruitment Platform ERD Design",
        defaultScope: "active_diagram",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const unselectedHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SideNav>
          <ErdProjectNavItem
            project={project}
            conversations={conversations}
            isSelected={false}
            activeConversationId={null}
            isReadonly={false}
            onSelectProject={() => {}}
            onSelectConversation={() => {}}
            onNewChat={() => {}}
          />
        </SideNav>
      </Theme>,
    );

    expect(unselectedHtml).toContain('aria-label="Expand Job Recruitment (44)"');
    expect(unselectedHtml).toContain('aria-expanded="false"');
    expect(unselectedHtml).toContain('aria-hidden="true"');

    const selectedHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <SideNav>
          <ErdProjectNavItem
            project={project}
            conversations={conversations}
            isSelected
            activeConversationId={null}
            isReadonly={false}
            onSelectProject={() => {}}
            onSelectConversation={() => {}}
            onNewChat={() => {}}
          />
        </SideNav>
      </Theme>,
    );

    expect(selectedHtml).toContain('aria-label="Collapse Job Recruitment (44)"');
    expect(selectedHtml).toContain('aria-expanded="true"');
  });

  it("should not select or auto-expand the first normal project when viewing an ERD session", () => {
    const now = "2026-12-06T00:00:00.000Z";
    const erdProject: ErdProjectSummary = {
      id: "billing-core",
      name: "Billing Core",
      description: "",
      revision: 1,
      tableCount: 4,
      relationshipCount: 2,
      domainCount: 1,
      diagramCount: 1,
      conversationCount: 1,
      createdAt: now,
      updatedAt: now,
    };
    const erdConversation: ErdConversationSummary = {
      id: "conv_1",
      projectId: "billing-core",
      gatewaySessionId: "gw_erd_1",
      harnessSessionId: "oc_erd_1",
      agentId: "opencode",
      agentLabel: "OpenCode",
      title: "Better-Auth Design",
      defaultScope: "active_diagram",
      status: "ready",
      isArchived: false,
      lastActivityAt: now,
      createdAt: now,
      updatedAt: now,
    };
    const normalProject: ProjectInfo = {
      id: "normal-first",
      path: "/repos/normal-first",
      root: "/repos",
      initialized: true,
      source: "registered",
    };
    const normalSession: SessionSummary = {
      id: "s-normal-1",
      agentId: "claude",
      agentLabel: "Claude",
      projectId: "normal-first",
      cwd: "/repos/normal-first",
      title: "Normal Chat",
      status: "ready",
      endReason: null,
      isLive: true,
      isBusy: false,
      pendingPermissions: 0,
      hasSpeckitTools: true,
      turnCount: 1,
      createdAt: now,
      lastActivityAt: now,
      agentInfo: null,
      runId: "run-1",
      reopen: "replay",
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <AppSideNav
          client={null}
          serverInfo={null}
          baseUrl="http://127.0.0.1:8765"
          projects={[normalProject]}
          erdProjects={[erdProject]}
          erdConversations={[erdConversation]}
          selectedProjectId="normal-first"
          selectedErdProjectId="billing-core"
          activeErdConversationId="conv_1"
          isErdPage
          activeSessionId={null}
          section="agent"
          sandboxSection={null}
          isReadonly={false}
          busyProjectIds={new Set()}
          sessions={[normalSession]}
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

    // Normal project row must stay collapsed and unselected on ERD routes.
    expect(html).toContain('aria-label="Expand normal-first"');
    expect(html).not.toContain('aria-label="Collapse normal-first"');
    // Only the active ERD conversation row should be selected in the sidebar.
    const selectedItems = html.match(/data-selected="selected"/g) ?? [];
    expect(selectedItems).toHaveLength(1);
    expect(html).toMatch(/data-selected="selected"[^>]*>[\s\S]*?Better-Auth Design/);
  });

  it("should not select or auto-expand a group member project when viewing an ERD session", () => {
    const now = "2026-12-06T00:00:00.000Z";
    const erdProject: ErdProjectSummary = {
      id: "billing-core",
      name: "Billing Core",
      description: "",
      revision: 1,
      tableCount: 4,
      relationshipCount: 2,
      domainCount: 1,
      diagramCount: 1,
      conversationCount: 1,
      createdAt: now,
      updatedAt: now,
    };
    const erdConversation: ErdConversationSummary = {
      id: "conv_1",
      projectId: "billing-core",
      gatewaySessionId: "gw_erd_1",
      harnessSessionId: "oc_erd_1",
      agentId: "opencode",
      agentLabel: "OpenCode",
      title: "Better-Auth Design",
      defaultScope: "active_diagram",
      status: "ready",
      isArchived: false,
      lastActivityAt: now,
      createdAt: now,
      updatedAt: now,
    };
    const groupedProject: ProjectInfo = {
      id: "api-service",
      path: "/repos/api-service",
      root: "/repos",
      initialized: true,
      source: "registered",
      groupIds: ["platform"],
    };
    const group: GroupInfo = {
      id: "platform",
      name: "Platform",
      description: "",
      path: "/state/groups/platform",
      initialized: true,
      members: [
        {
          alias: "api",
          path: "/repos/api-service",
          projectId: "api-service",
          isStandaloneRegistered: true,
          hasSpecify: true,
          health: "healthy",
          addedAt: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <AppSideNav
          client={null}
          serverInfo={null}
          baseUrl="http://127.0.0.1:8765"
          projects={[groupedProject]}
          groups={[group]}
          erdProjects={[erdProject]}
          erdConversations={[erdConversation]}
          selectedProjectId="api-service"
          selectedErdProjectId="billing-core"
          activeErdConversationId="conv_1"
          isErdPage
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

    expect(html).toContain('aria-label="Expand Platform"');
    expect(html).not.toContain('aria-label="Collapse Platform"');
    const selectedItems = html.match(/data-selected="selected"/g) ?? [];
    expect(selectedItems).toHaveLength(1);
    expect(html).toMatch(/data-selected="selected"[^>]*>[\s\S]*?Better-Auth Design/);
  });

  it("should parse and build #/erd/:projectId?view=agent for center-body AI conversation view", () => {
    const hash = buildErdHash("connect-agent", {
      view: "agent",
      sessionId: "conv_overview",
    });
    expect(hash).toBe("#/erd/connect-agent?view=agent&session=conv_overview");
    expect(parseHashRoute(hash)).toEqual({
      page: "erd",
      projectId: "connect-agent",
      view: "agent",
      sessionId: "conv_overview",
    });
  });

  it("should update the ERD hash when switching between canvas, catalog, and agent views", () => {
    const catalogHash = buildErdHash(
      "connect-agent",
      resolveErdViewRouteOpts({ diagramId: "diag_overview" }, "catalog"),
    );
    expect(catalogHash).toBe(
      "#/erd/connect-agent?view=catalog&diagram=diag_overview",
    );
    expect(parseHashRoute(catalogHash)).toMatchObject({
      page: "erd",
      projectId: "connect-agent",
      view: "catalog",
      diagramId: "diag_overview",
    });

    const codeHash = buildErdHash(
      "connect-agent",
      resolveErdViewRouteOpts({ diagramId: "diag_overview" }, "code"),
    );
    expect(codeHash).toBe(
      "#/erd/connect-agent?view=code&diagram=diag_overview",
    );
    expect(parseHashRoute(codeHash)).toMatchObject({
      page: "erd",
      projectId: "connect-agent",
      view: "code",
      diagramId: "diag_overview",
    });

    const agentHash = buildErdHash(
      "connect-agent",
      resolveErdViewRouteOpts(
        { inspector: "agent", sessionId: "conv_1" },
        "agent",
      ),
    );
    expect(agentHash).toBe("#/erd/connect-agent?view=agent&session=conv_1");

    const canvasFromNewChat = buildErdHash(
      "connect-agent",
      resolveErdViewRouteOpts({ sessionId: "new" }, "canvas", {
        tableId: "t_users",
      }),
    );
    expect(canvasFromNewChat).toBe(
      "#/erd/connect-agent?view=canvas&table=t_users",
    );
  });

  it("should update the inspector query param independently of the center view param", () => {
    const checksHash = buildErdHash(
      "connect-agent",
      resolveErdInspectorRouteOpts(
        { view: "catalog", diagramId: "diag_overview" },
        "diagnostics",
      ),
    );
    expect(checksHash).toBe(
      "#/erd/connect-agent?view=catalog&diagram=diag_overview&inspector=diagnostics",
    );
    expect(parseHashRoute(checksHash)).toMatchObject({
      page: "erd",
      projectId: "connect-agent",
      view: "catalog",
      inspector: "diagnostics",
    });

    const sidebarAgentHash = buildErdHash(
      "connect-agent",
      resolveErdInspectorRouteOpts({ view: "canvas" }, "agent"),
    );
    expect(sidebarAgentHash).toBe(
      "#/erd/connect-agent?view=canvas&inspector=agent",
    );

    const snapshotsHash = buildErdHash(
      "connect-agent",
      resolveErdInspectorRouteOpts({ view: "agent", sessionId: "conv_1" }, "snapshots"),
    );
    expect(snapshotsHash).toBe(
      "#/erd/connect-agent?view=agent&inspector=snapshots&session=conv_1",
    );
  });

  it("should show project spinner and pulsing session status dot for active ERD sessions matching normal projects", () => {
    const now = "2026-12-06T00:00:00.000Z";
    const erdProject: ErdProjectSummary = {
      id: "connect-agent",
      name: "Connect Agent",
      description: "",
      revision: 7,
      tableCount: 15,
      relationshipCount: 10,
      domainCount: 2,
      diagramCount: 1,
      conversationCount: 2,
      createdAt: now,
      updatedAt: now,
    };
    const conversations: ErdConversationSummary[] = [
      {
        id: "conv_working",
        projectId: "connect-agent",
        gatewaySessionId: "gw_working",
        harnessSessionId: "oc_1",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Connect Agent ERD Overview",
        defaultScope: "active_diagram",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: "conv_idle",
        projectId: "connect-agent",
        gatewaySessionId: "gw_idle",
        harnessSessionId: "oc_2",
        agentId: "opencode",
        agentLabel: "OpenCode",
        title: "Better-auth authentication schema core",
        defaultScope: "active_diagram",
        status: "ready",
        isArchived: false,
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ];
    const erdGatewaySessions: SessionSummary[] = [
      {
        id: "gw_working",
        agentId: "opencode",
        agentLabel: "OpenCode",
        projectId: "erd:connect-agent",
        cwd: "/state/erd/connect-agent",
        title: "Connect Agent ERD Overview",
        status: "ready",
        endReason: null,
        isLive: true,
        isBusy: true,
        pendingPermissions: 0,
        hasSpeckitTools: true,
        turnCount: 2,
        createdAt: now,
        lastActivityAt: now,
        agentInfo: null,
        runId: "run-1",
        reopen: "replay",
      },
      {
        id: "gw_idle",
        agentId: "opencode",
        agentLabel: "OpenCode",
        projectId: "erd:connect-agent",
        cwd: "/state/erd/connect-agent",
        title: "Better-auth authentication schema core",
        status: "ready",
        endReason: null,
        isLive: true,
        isBusy: false,
        pendingPermissions: 0,
        hasSpeckitTools: true,
        turnCount: 1,
        createdAt: now,
        lastActivityAt: now,
        agentInfo: null,
        runId: "run-2",
        reopen: "replay",
      },
    ];

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <AppSideNav
          client={null}
          serverInfo={null}
          baseUrl="http://127.0.0.1:8765"
          projects={[]}
          erdProjects={[erdProject]}
          erdConversations={conversations}
          selectedProjectId={null}
          selectedErdProjectId="connect-agent"
          activeErdConversationId="conv_working"
          isErdPage
          activeSessionId={null}
          section="agent"
          sandboxSection={null}
          isReadonly={false}
          busyProjectIds={new Set(["erd:connect-agent"])}
          sessions={erdGatewaySessions}
          sessionActions={{
            onEnd: vi.fn(),
            onRename: vi.fn(),
            onSetArchived: vi.fn(),
            onDelete: vi.fn(),
          }}
          colorMode="dark"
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

    expect(html).toContain('aria-label="Agent running in Connect Agent"');
    expect(html).toContain('aria-label="Working"');
    // Quiet idle ERD sessions should not show a working/attention StatusDot.
    const workingDots = html.match(/aria-label="Working"/g) ?? [];
    expect(workingDots).toHaveLength(1);
  });

  it("should preserve active header-top diagram when switching between Canvas and Code views and confirm unsaved code edits before switching diagrams (US3 T017)", () => {
    // Switching Canvas -> Code -> Canvas preserves diagramId
    const toCode = resolveErdViewRouteOpts(
      { diagramId: "diag_billing", tableId: "t_invoices", inspector: "detail" },
      "code",
    );
    expect(toCode.view).toBe("code");
    expect(toCode.diagramId).toBe("diag_billing");

    const backToCanvas = resolveErdViewRouteOpts(toCode, "canvas");
    expect(backToCanvas.view).toBe("canvas");
    expect(backToCanvas.diagramId).toBe("diag_billing");

    // Confirm only when in Code view with unsaved edits and switching to a DIFFERENT diagram
    expect(
      shouldConfirmDiagramSwitch({
        viewMode: "code",
        isCodeDirty: true,
        currentDiagramId: "diag_billing",
        nextDiagramId: "diag_identity",
      }),
    ).toBe(true);

    // Same diagram: no confirmation needed
    expect(
      shouldConfirmDiagramSwitch({
        viewMode: "code",
        isCodeDirty: true,
        currentDiagramId: "diag_billing",
        nextDiagramId: "diag_billing",
      }),
    ).toBe(false);

    // Clean Code view: no confirmation needed
    expect(
      shouldConfirmDiagramSwitch({
        viewMode: "code",
        isCodeDirty: false,
        currentDiagramId: "diag_billing",
        nextDiagramId: "diag_identity",
      }),
    ).toBe(false);

    // Canvas view: no confirmation needed
    expect(
      shouldConfirmDiagramSwitch({
        viewMode: "canvas",
        isCodeDirty: true,
        currentDiagramId: "diag_billing",
        nextDiagramId: "diag_identity",
      }),
    ).toBe(false);
  });
});
