import { SideNav } from "@astryxdesign/core/SideNav";
import { Theme } from "@astryxdesign/core/theme";
import type {
  BrowserSpecKitRestClient,
  GroupDeletionPreview,
  GroupInfo,
  ProjectInfo,
} from "@speckit-studio/client/browser";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { SpecCanvas } from "../agent/spec-canvas";
import { filterUngroupedProjects } from "../shell/app-side-nav";
import { DeleteGroupDialog } from "./delete-group-dialog";
import { GroupMembersPanel } from "./group-members-panel";
import { GroupNavItem, healthLabel } from "./group-nav-item";

function renderThemed(node: ReactElement): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      {node}
    </Theme>,
  );
}

const fakeClient = {} as BrowserSpecKitRestClient;

const sampleGroup: GroupInfo = {
  id: "commerce-stack",
  name: "Commerce Stack",
  description: "API + Web + Shared UI",
  path: "/home/dev/.local/state/speckit-rest/groups/commerce-stack",
  initialized: false,
  members: [
    {
      alias: "api",
      path: "/repos/api-service",
      projectId: "api-service",
      isStandaloneRegistered: true,
      hasSpecify: true,
      health: "healthy",
      addedAt: "2026-12-03T10:00:00.000Z",
    },
    {
      alias: "shared-ui",
      path: "/repos/shared-ui",
      projectId: null,
      isStandaloneRegistered: false,
      hasSpecify: false,
      health: "broken_target",
      healthMessage: 'Linked folder "/repos/shared-ui" no longer exists',
      addedAt: "2026-12-03T10:01:00.000Z",
    },
    {
      alias: "worker",
      path: "/repos/worker",
      projectId: null,
      isStandaloneRegistered: false,
      hasSpecify: false,
      health: "missing_link",
      healthMessage: 'Symlink "worker" is missing from the group directory',
      addedAt: "2026-12-03T10:02:00.000Z",
    },
  ],
  createdAt: "2026-12-03T09:59:00.000Z",
  updatedAt: "2026-12-03T10:02:00.000Z",
};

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

describe("Project Groups Web UI (W3, W4, W5)", () => {
  it("W3: should hide grouped projects from the top-level ungrouped Projects list and restore them when groupIds is empty", () => {
    const grouped: ProjectInfo = {
      id: "api-service",
      path: "/repos/api-service",
      root: "/repos/api-service",
      initialized: true,
      source: "registered",
      groupIds: ["commerce-stack"],
    };
    const standalone: ProjectInfo = {
      id: "solo-app",
      path: "/repos/solo-app",
      root: "/repos/solo-app",
      initialized: true,
      source: "registered",
      groupIds: [],
    };

    expect(filterUngroupedProjects([grouped, standalone]).map((p) => p.id)).toEqual(["solo-app"]);

    const afterUnlink = { ...grouped, groupIds: [] };
    expect(filterUngroupedProjects([afterUnlink, standalone]).map((p) => p.id)).toEqual(["api-service", "solo-app"]);
  });

  it("W4: should show the Initialize .specify CTA on uninitialized groups without failing", () => {
    const html = renderThemed(
      createElement(GroupMembersPanel, {
        group: sampleGroup,
        client: fakeClient,
        availableProjects: [],
        isReadonly: false,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );

    expect(html).toContain("Group .specify is not initialized yet");
    expect(html).toContain("Initialize .specify");
  });

  it("W5: should render accessible icon + text health cues, recovery actions, and DeleteGroupDialog safety disclosures", () => {
    // Health label mapping covers every non-healthy state with explicit text
    expect(healthLabel("broken_target")).toBe("Missing target");
    expect(healthLabel("missing_link")).toBe("Missing symlink");
    expect(healthLabel("inaccessible")).toBe("Inaccessible");
    expect(healthLabel("drifted_link")).toBe("Link drifted");
    expect(healthLabel("unexpected_entry")).toBe("Unexpected entry");

    // Sidebar group item shows nested members and issue count text
    const navHtml = renderThemed(
      <SideNav>
        <GroupNavItem
          group={sampleGroup}
          sessions={[]}
          isGroupSelected
          isShowingGroupAgent={false}
          activeSessionId={null}
          selectedProjectId={null}
          isBusy={false}
          isReadonly={false}
          onSelectGroup={vi.fn()}
          onOpenMembers={vi.fn()}
          onSelectMemberProject={vi.fn()}
          onNewChat={vi.fn()}
          onOpenSession={vi.fn()}
          sessionMenu={noopMenu}
          onOpenSpaces={vi.fn()}
          onInitSpecify={vi.fn()}
          onRenameStart={vi.fn()}
          onDeleteStart={vi.fn()}
        />
      </SideNav>,
    );
    expect(navHtml).toContain("Commerce Stack");
    expect(navHtml).toContain("2 issues");
    expect(navHtml).toContain("Missing target");

    // GroupMembersPanel renders recovery buttons (Open project specs, Repair link, Relink, Unlink)
    const panelHtml = renderThemed(
      createElement(GroupMembersPanel, {
        group: sampleGroup,
        client: fakeClient,
        availableProjects: [],
        isReadonly: false,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );
    expect(panelHtml).toContain("Open project specs");
    expect(panelHtml).toContain("Repair link");
    expect(panelHtml).toContain("Relink");
    expect(panelHtml).toContain("Unlink");
    expect(panelHtml).toContain("Missing target");
    expect(panelHtml).toContain("Missing symlink");

    const initializedPanelHtml = renderThemed(
      createElement(GroupMembersPanel, {
        group: { ...sampleGroup, initialized: true },
        client: fakeClient,
        availableProjects: [],
        isReadonly: false,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );
    expect(initializedPanelHtml).toContain("Use Spaces in this group to manage cross-project specifications.");
    expect(initializedPanelHtml).not.toContain("Focus Workspace");

    // DeleteGroupDialog displays owned entries and explicit non-deletion guarantee
    const preview: GroupDeletionPreview = {
      groupId: sampleGroup.id,
      groupPath: sampleGroup.path,
      hasSpecify: true,
      ownedEntries: [
        { name: ".specify", kind: "directory" },
        { name: "NOTES.md", kind: "file" },
      ],
      linkedMembers: [{ alias: "api", path: "/repos/api-service" }],
    };
    const deleteHtml = renderThemed(
      createElement(DeleteGroupDialog, {
        group: sampleGroup,
        client: fakeClient,
        initialPreview: preview,
        onClose: vi.fn(),
        onDeleted: vi.fn(),
      }),
    );
    expect(deleteHtml).toContain("External repositories are never deleted");
    expect(deleteHtml).toContain(".specify/");
    expect(deleteHtml).toContain("NOTES.md");
    expect(deleteHtml).toContain("/repos/api-service");
    expect(deleteHtml).toContain("Delete group");
  });

  it("should render nested multiple sessions and new-chat actions under each group sub-project like standalone projects", () => {
    const memberSessions: SessionSummary[] = [
      {
        id: "sess-1",
        agentId: "claude",
        agentLabel: "Claude",
        projectId: "api-service",
        cwd: "/repos/api-service",
        title: "Refactor auth",
        status: "ready",
        endReason: null,
        isLive: true,
        isBusy: false,
        pendingPermissions: 0,
        hasSpeckitTools: true,
        turnCount: 2,
        createdAt: "2026-12-03T10:00:00.000Z",
        lastActivityAt: "2026-12-03T10:05:00.000Z",
        agentInfo: null,
        runId: "run-1",
        reopen: "replay",
      },
      {
        id: "sess-2",
        agentId: "agy",
        agentLabel: "Antigravity",
        projectId: "api-service",
        cwd: "/repos/api-service",
        title: "Fix pagination",
        status: "closed",
        endReason: "user",
        isLive: false,
        isBusy: false,
        pendingPermissions: 0,
        hasSpeckitTools: true,
        turnCount: 1,
        createdAt: "2026-12-03T09:00:00.000Z",
        lastActivityAt: "2026-12-03T09:10:00.000Z",
        agentInfo: null,
        runId: null,
        reopen: "replay",
      },
    ];

    const html = renderThemed(
      <SideNav>
        <GroupNavItem
          group={sampleGroup}
          sessions={[]}
          allSessions={memberSessions}
          isGroupSelected={false}
          isShowingGroupAgent={false}
          activeSessionId={null}
          selectedProjectId="api-service"
          isShowingProjectAgent
          activeProjectSessionId="sess-1"
          isBusy={false}
          busyProjectIds={new Set(["api-service"])}
          isReadonly={false}
          onSelectGroup={vi.fn()}
          onOpenMembers={vi.fn()}
          onSelectMemberProject={vi.fn()}
          onOpenMemberSession={vi.fn()}
          onNewMemberChat={vi.fn()}
          onOpenMemberSpaces={vi.fn()}
          onNewChat={vi.fn()}
          onOpenSession={vi.fn()}
          sessionMenu={noopMenu}
          onOpenSpaces={vi.fn()}
          onInitSpecify={vi.fn()}
          onRenameStart={vi.fn()}
          onDeleteStart={vi.fn()}
        />
      </SideNav>,
    );

    expect(html).toContain("Refactor auth");
    expect(html).toContain("Fix pagination");
    expect(html).toContain("New chat in api");
    expect(html).toContain("Agent running in api");
  });

  it("should render unselected groups collapsed by default even when they have members and sessions, matching ProjectNavItem", () => {
    const html = renderThemed(
      <SideNav>
        <GroupNavItem
          group={sampleGroup}
          sessions={[]}
          isGroupSelected={false}
          isShowingGroupAgent={false}
          activeSessionId={null}
          selectedProjectId={null}
          isBusy={false}
          isReadonly={false}
          onSelectGroup={vi.fn()}
          onOpenMembers={vi.fn()}
          onSelectMemberProject={vi.fn()}
          onNewChat={vi.fn()}
          onOpenSession={vi.fn()}
          sessionMenu={noopMenu}
          onOpenSpaces={vi.fn()}
          onInitSpecify={vi.fn()}
          onRenameStart={vi.fn()}
          onDeleteStart={vi.fn()}
        />
      </SideNav>,
    );

    expect(html).toContain('aria-label="Expand Commerce Stack"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("should render the Members tab inside the right-hand SpecCanvas panel for an active Project Group", () => {
    const html = renderThemed(
      <SpecCanvas
        client={fakeClient}
        projectId={sampleGroup.id}
        groupWorkspace={{
          group: sampleGroup,
          availableProjects: [],
          onRefreshGroup: vi.fn(),
          onOpenMemberProject: vi.fn(),
          onDeleteRequest: vi.fn(),
        }}
        initialTab="members"
        status={null}
        isStatusLoading={false}
        session={null}
        commands={[]}
        isReadonly={false}
        onUseCommand={vi.fn()}
        onRefreshStatus={vi.fn()}
      />,
    );

    expect(html).toContain("Members");
    expect(html).toContain("Linked folders (3)");
    expect(html).toContain("Link folder");
    expect(html).toContain("Missing target");
    expect(html).toContain("Repair");
    expect(html).toContain("Relink");
  });

  it("US4: should render accessible Agent Skill status badges, sync/refresh controls, readonly disablement, and DeleteGroupDialog managedEntries separation", () => {
    const syncedGroup: GroupInfo = {
      ...sampleGroup,
      skill: {
        name: "project-group-workspace",
        version: "1.0.0",
        status: "synced",
        paths: [".agents/skills/project-group-workspace", ".claude/skills/project-group-workspace"],
        catalogUri: "skill://project-group-workspace/SKILL.md",
        lastSyncedAt: "2026-12-11T06:00:00.000Z",
      },
    };
    const missingGroup: GroupInfo = {
      ...sampleGroup,
      skill: {
        ...syncedGroup.skill!,
        status: "missing",
        message: "Managed skill files are missing. Run Sync skill to restore.",
      },
    };
    const outdatedGroup: GroupInfo = {
      ...sampleGroup,
      skill: {
        ...syncedGroup.skill!,
        status: "outdated",
        message: "Managed skill files are out of date.",
      },
    };
    const errorGroup: GroupInfo = {
      ...sampleGroup,
      skill: {
        ...syncedGroup.skill!,
        status: "error",
        message: "Unexpected symbolic link at .agents",
      },
    };

    const syncedHtml = renderThemed(
      createElement(GroupMembersPanel, {
        group: syncedGroup,
        client: fakeClient,
        availableProjects: [],
        isReadonly: false,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );
    expect(syncedHtml).toContain("Agent skill synced");
    expect(syncedHtml).toContain("Refresh skill");

    const missingHtml = renderThemed(
      createElement(GroupMembersPanel, {
        group: missingGroup,
        client: fakeClient,
        availableProjects: [],
        isReadonly: false,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );
    expect(missingHtml).toContain("Skill missing");
    expect(missingHtml).toContain("Managed skill files are missing");
    expect(missingHtml).toContain("Sync skill");

    const outdatedReadonlyHtml = renderThemed(
      createElement(GroupMembersPanel, {
        group: outdatedGroup,
        client: fakeClient,
        availableProjects: [],
        isReadonly: true,
        onRefresh: vi.fn(),
        onOpenMemberProject: vi.fn(),
        onOpenGroupSpecs: vi.fn(),
        onDeleteRequest: vi.fn(),
      }),
    );
    expect(outdatedReadonlyHtml).toContain("Skill outdated");
    expect(outdatedReadonlyHtml).toContain("Managed skill files are out of date.");
    expect(outdatedReadonlyHtml).toMatch(/disabled/i);

    const errorCanvasHtml = renderThemed(
      <SpecCanvas
        client={fakeClient}
        projectId={errorGroup.id}
        groupWorkspace={{
          group: errorGroup,
          availableProjects: [],
          onRefreshGroup: vi.fn(),
          onOpenMemberProject: vi.fn(),
          onDeleteRequest: vi.fn(),
        }}
        initialTab="members"
        status={null}
        isStatusLoading={false}
        session={null}
        commands={[]}
        isReadonly={false}
        onUseCommand={vi.fn()}
        onRefreshStatus={vi.fn()}
      />,
    );
    expect(errorCanvasHtml).toContain("Skill error");
    expect(errorCanvasHtml).toContain("Unexpected symbolic link at .agents");
    expect(errorCanvasHtml).toContain("Retry sync");

    // DeleteGroupDialog with ONLY managedEntries (ownedEntries = []) must NOT warn about permanent user data loss
    const cleanDeleteHtml = renderThemed(
      createElement(DeleteGroupDialog, {
        group: syncedGroup,
        client: fakeClient,
        initialPreview: {
          groupId: syncedGroup.id,
          groupPath: syncedGroup.path,
          hasSpecify: false,
          ownedEntries: [],
          managedEntries: [
            { name: ".agents/skills/project-group-workspace", kind: "directory" },
            { name: ".claude/skills/project-group-workspace", kind: "directory" },
          ],
          linkedMembers: [{ alias: "api", path: "/repos/api-service" }],
        },
        onClose: vi.fn(),
        onDeleted: vi.fn(),
      }),
    );
    expect(cleanDeleteHtml).not.toContain("Group-owned files will be permanently deleted");
    expect(cleanDeleteHtml).toContain("no group-owned files");
    expect(cleanDeleteHtml).toContain("Studio-managed agent skill files");
  });
});
