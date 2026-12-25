import { Badge } from "@astryxdesign/core/Badge";
import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNavItem, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { Spinner } from "@astryxdesign/core/Spinner";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import type { GroupInfo, GroupMemberInfo } from "@speckit-studio/client/browser";
import { AlertTriangle, FolderGit2, FolderKanban, FolderSymlink, MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { SessionSummary } from "../../acp/types";
import { isProjectRowSelected } from "../shell/project-nav-item";
import { ProjectSessionNavItems, type SessionRowMenu } from "../shell/project-session-nav-items";
import { sessionsForProject } from "../shell/project-sessions";

interface GroupNavItemProps {
  group: GroupInfo;
  sessions: SessionSummary[];
  /** All workspace sessions so each linked sub-project renders its own nested session tree. */
  allSessions?: readonly SessionSummary[];
  isGroupSelected: boolean;
  isShowingGroupAgent: boolean;
  activeSessionId: string | null;
  selectedProjectId: string | null;
  isShowingProjectAgent?: boolean;
  activeProjectSessionId?: string | null;
  isBusy: boolean;
  busyProjectIds?: ReadonlySet<string>;
  isReadonly: boolean;
  onSelectGroup: () => void;
  onOpenMembers: () => void;
  onSelectMemberProject: (projectId: string) => void;
  onOpenMemberSession?: (projectId: string, sessionId: string) => void;
  onNewMemberChat?: (projectId: string) => void;
  onOpenMemberSpaces?: (projectId: string) => void;
  onOpenMemberCode?: (projectId: string) => void;
  onNewChat: () => void;
  onOpenSession: (sessionId: string) => void;
  sessionMenu: SessionRowMenu;
  onOpenSpaces: () => void;
  onInitSpecify: () => void;
  onRenameStart: () => void;
  onDeleteStart: () => void;
}

export function healthLabel(health: GroupMemberInfo["health"]): string {
  switch (health) {
    case "healthy":
      return "Healthy";
    case "broken_target":
      return "Missing target";
    case "missing_link":
      return "Missing symlink";
    case "inaccessible":
      return "Inaccessible";
    case "drifted_link":
      return "Link drifted";
    case "unexpected_entry":
      return "Unexpected entry";
  }
}

/**
 * Collapsible sidebar item for a Project Group, showing its own agent sessions
 * and nested linked member projects — where each member project expands to show
 * its own multiple sessions and New Chat / Spaces actions just like standalone projects.
 */
export function GroupNavItem(props: GroupNavItemProps) {
  const {
    group,
    sessions,
    allSessions = [],
    isGroupSelected,
    isShowingGroupAgent,
    activeSessionId,
    selectedProjectId,
    isShowingProjectAgent = false,
    activeProjectSessionId = null,
    isBusy,
    busyProjectIds,
  } = props;
  const { isCollapsed: isRail } = useSideNavCollapse();
  const hasSelectedMember = Boolean(
    selectedProjectId && group.members.some((m) => m.projectId === selectedProjectId),
  );
  const selectedSessionId =
    isShowingGroupAgent && activeSessionId && sessions.some((s) => s.id === activeSessionId) ? activeSessionId : null;
  const unhealthyCount = group.members.filter((m) => m.health !== "healthy").length;

  // Closed by default except the group (or one of its member projects) active on mount;
  // toggling collapse never selects the group, matching ProjectNavItem.
  const [isExpanded, setIsExpanded] = useState(isGroupSelected || hasSelectedMember);
  useEffect(() => {
    if (selectedSessionId || hasSelectedMember) setIsExpanded(true);
  }, [selectedSessionId, hasSelectedMember]);

  const hasChildren = sessions.length > 0 || group.members.length > 0;
  const busyLabel = `Agent running in group ${group.name}`;
  const icon =
    isRail && isBusy ? <Spinner size="md" aria-label={busyLabel} /> : <Icon icon={FolderKanban} size="sm" />;

  const endContent = !isRail ? (
    isBusy ? (
      <Spinner size="sm" aria-label={busyLabel} />
    ) : unhealthyCount > 0 ? (
      <Badge label={`${unhealthyCount} issue${unhealthyCount === 1 ? "" : "s"}`} variant="warning" />
    ) : group.initialized ? (
      <Badge label=".specify" variant="success" />
    ) : undefined
  ) : undefined;

  return (
    <SideNavItem
      label={group.name}
      icon={icon}
      endContent={endContent}
      isSelected={isGroupSelected && (!isExpanded || !selectedSessionId)}
      collapsible={
        hasChildren
          ? {
              isCollapsed: !isExpanded,
              onCollapsedChange: (isCollapsed) => setIsExpanded(!isCollapsed),
            }
          : false
      }
      onClick={props.onSelectGroup}
      actions={<GroupRowActions {...props} />}
    >
      {sessions.length > 0 && (
        <ProjectSessionNavItems
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onOpen={props.onOpenSession}
          menu={props.sessionMenu}
        />
      )}
      {group.members.map((member) => (
        <GroupMemberNavItem
          key={member.alias}
          member={member}
          sessions={member.projectId ? sessionsForProject(allSessions, member.projectId) : []}
          isSelected={Boolean(member.projectId && selectedProjectId === member.projectId)}
          isShowingAgent={Boolean(member.projectId && selectedProjectId === member.projectId && isShowingProjectAgent)}
          activeSessionId={member.projectId && selectedProjectId === member.projectId ? activeProjectSessionId : null}
          isBusy={Boolean(member.projectId && busyProjectIds?.has(member.projectId))}
          isReadonly={props.isReadonly}
          sessionMenu={props.sessionMenu}
          onOpenMembers={props.onOpenMembers}
          onSelectProject={props.onSelectMemberProject}
          onOpenSession={props.onOpenMemberSession}
          onNewChat={props.onNewMemberChat}
          onOpenSpaces={props.onOpenMemberSpaces}
          onOpenCode={props.onOpenMemberCode}
        />
      ))}
    </SideNavItem>
  );
}

interface GroupMemberNavItemProps {
  member: GroupMemberInfo;
  sessions: SessionSummary[];
  isSelected: boolean;
  isShowingAgent: boolean;
  activeSessionId: string | null;
  isBusy: boolean;
  isReadonly: boolean;
  sessionMenu: SessionRowMenu;
  onOpenMembers: () => void;
  onSelectProject: (projectId: string) => void;
  onOpenSession?: (projectId: string, sessionId: string) => void;
  onNewChat?: (projectId: string) => void;
  onOpenSpaces?: (projectId: string) => void;
  onOpenCode?: (projectId: string) => void;
}

function GroupMemberNavItem(props: GroupMemberNavItemProps) {
  const { member, sessions, isSelected, isShowingAgent, activeSessionId, isBusy, isReadonly } = props;
  const { isCollapsed: isRail } = useSideNavCollapse();
  const isUnhealthy = member.health !== "healthy";
  const projectId = !isUnhealthy ? member.projectId : null;
  const selectedSessionId =
    isShowingAgent && activeSessionId && sessions.some((s) => s.id === activeSessionId) ? activeSessionId : null;

  const [isExpanded, setIsExpanded] = useState(isSelected || Boolean(selectedSessionId));
  useEffect(() => {
    if (selectedSessionId) setIsExpanded(true);
  }, [selectedSessionId]);

  const busyLabel = `Agent running in ${member.alias}`;
  const icon =
    isRail && isBusy ? (
      <Spinner size="md" aria-label={busyLabel} />
    ) : (
      <Icon icon={isUnhealthy ? AlertTriangle : member.hasSpecify ? FolderGit2 : FolderSymlink} size="sm" />
    );

  const endContent = !isRail ? (
    isUnhealthy ? (
      <HStack gap={1} align="center">
        <StatusDot variant="warning" label={healthLabel(member.health)} />
        <Badge label={healthLabel(member.health)} variant="warning" />
      </HStack>
    ) : isBusy ? (
      <Spinner size="sm" aria-label={busyLabel} />
    ) : member.hasSpecify ? (
      <Badge label="spec" variant="neutral" />
    ) : undefined
  ) : undefined;

  const memberActions = projectId ? (
    <HStack gap={0.5} align="center">
      <DropdownMenu
        items={[
          ...(props.onOpenSpaces
            ? [{ label: "Open in Spaces", onClick: () => props.onOpenSpaces!(projectId) }]
            : []),
          ...(props.onOpenCode
            ? [{ label: "Open Read-Only IDE", onClick: () => props.onOpenCode!(projectId) }]
            : []),
          { label: "Manage in group", onClick: props.onOpenMembers },
        ]}
        hasChevron={false}
        alignment="end"
        button={{
          label: `Actions for ${member.alias}`,
          isIconOnly: true,
          size: "sm",
          variant: "ghost",
          icon: <Icon icon={MoreHorizontal} size="xsm" />,
        }}
      />
      {!isReadonly && props.onNewChat && (
        <IconButton
          label={`New chat in ${member.alias}`}
          tooltip="New chat"
          size="sm"
          variant="ghost"
          icon={<Icon icon={Plus} size="xsm" />}
          onClick={() => props.onNewChat!(projectId)}
        />
      )}
    </HStack>
  ) : undefined;

  return (
    <SideNavItem
      label={member.alias}
      icon={icon}
      endContent={endContent}
      isSelected={isProjectRowSelected({ isSelected, isExpanded, selectedSessionId })}
      collapsible={
        projectId && sessions.length > 0
          ? {
              isCollapsed: !isExpanded,
              onCollapsedChange: (isCollapsed) => setIsExpanded(!isCollapsed),
            }
          : false
      }
      onClick={() => {
        if (projectId) props.onSelectProject(projectId);
        else props.onOpenMembers();
      }}
      actions={memberActions}
    >
      {projectId && sessions.length > 0 && (
        <ProjectSessionNavItems
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onOpen={(sid) => props.onOpenSession?.(projectId, sid)}
          menu={props.sessionMenu}
        />
      )}
    </SideNavItem>
  );
}

function GroupRowActions({
  group,
  isReadonly,
  onOpenMembers,
  onNewChat,
  onOpenSpaces,
  onInitSpecify,
  onRenameStart,
  onDeleteStart,
}: GroupNavItemProps) {
  const menuItems: DropdownMenuOption[] = [
    { label: "Manage members", onClick: onOpenMembers },
    ...(group.initialized
      ? [{ label: "Open in Spaces", onClick: onOpenSpaces }]
      : !isReadonly
        ? [{ label: "Initialize .specify…", onClick: onInitSpecify }]
        : []),
    ...(!isReadonly
      ? [
          { label: "Rename group…", onClick: onRenameStart },
          { type: "divider" as const },
          { label: "Delete group…", variant: "destructive" as const, onClick: onDeleteStart },
        ]
      : []),
  ];

  return (
    <HStack gap={0.5} align="center">
      <DropdownMenu
        items={menuItems}
        hasChevron={false}
        alignment="end"
        button={{
          label: `Actions for group ${group.name}`,
          isIconOnly: true,
          size: "sm",
          variant: "ghost",
          icon: <Icon icon={MoreHorizontal} size="xsm" />,
        }}
      />
      {!isReadonly && (
        <IconButton
          label={`New chat in group ${group.name}`}
          tooltip="New group chat"
          size="sm"
          variant="ghost"
          icon={<Icon icon={Plus} size="xsm" />}
          onClick={onNewChat}
        />
      )}
    </HStack>
  );
}
