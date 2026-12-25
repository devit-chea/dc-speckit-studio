import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNavItem, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { Spinner } from "@astryxdesign/core/Spinner";
import type { ProjectInfo } from "@speckit-studio/client/browser";
import { FolderGit2, MoreHorizontal, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import type { SessionSummary } from "../../acp/types";
import { ProjectSessionNavItems, type SessionRowMenu } from "./project-session-nav-items";

interface ProjectNavItemProps {
  project: ProjectInfo;
  sessions: SessionSummary[];
  isSelected: boolean;
  /** This project's Agent page is on screen, so its open chat is highlighted. */
  isShowingAgent: boolean;
  /** Open session id from the current route when this project's Agent page is shown. */
  activeSessionId: string | null;
  isBusy: boolean;
  isReadonly: boolean;
  canRemove: boolean;
  onSelect: () => void;
  onNewChat: () => void;
  onOpenSession: (sessionId: string) => void;
  sessionMenu: SessionRowMenu;
  onOpenSpaces: () => void;
  onOpenCode?: () => void;
  onRemoveStart: () => void;
}

/** Highlight the open session row instead only while it is visible under an expanded project row. */
export function isProjectRowSelected(input: {
  isSelected: boolean;
  isExpanded: boolean;
  selectedSessionId: string | null;
}): boolean {
  return input.isSelected && (!input.isExpanded || !input.selectedSessionId);
}

/**
 * A project row: clicking the project activates it (showing its Agent landing page when on Agent),
 * while SideNavItem's built-in chevron expands or collapses its sessions independently without
 * activating the project or opening any session.
 */
export function ProjectNavItem(props: ProjectNavItemProps) {
  const { project, sessions, isSelected, isShowingAgent, activeSessionId, isBusy } = props;
  const { isCollapsed: isRail } = useSideNavCollapse();
  const selectedSessionId =
    isShowingAgent && activeSessionId && sessions.some((s) => s.id === activeSessionId) ? activeSessionId : null;
  // Closed by default except the project active on mount; toggling collapse never selects the project.
  const [isExpanded, setIsExpanded] = useState(isSelected);
  useEffect(() => {
    if (selectedSessionId) setIsExpanded(true);
  }, [selectedSessionId]);

  const busyLabel = `Agent running in ${project.id}`;
  const icon = isRail && isBusy ? <Spinner size="md" aria-label={busyLabel} /> : <Icon icon={FolderGit2} size="sm" />;

  return (
    <SideNavItem
      label={project.id}
      icon={icon}
      endContent={!isRail && isBusy ? <Spinner size="sm" aria-label={busyLabel} /> : undefined}
      isSelected={isProjectRowSelected({ isSelected, isExpanded, selectedSessionId })}
      collapsible={
        sessions.length > 0
          ? {
              isCollapsed: !isExpanded,
              onCollapsedChange: (isCollapsed) => setIsExpanded(!isCollapsed),
            }
          : false
      }
      onClick={props.onSelect}
      actions={<ProjectRowActions {...props} />}
    >
      {sessions.length > 0 && (
        <ProjectSessionNavItems
          sessions={sessions}
          selectedSessionId={selectedSessionId}
          onOpen={props.onOpenSession}
          menu={props.sessionMenu}
        />
      )}
    </SideNavItem>
  );
}

function ProjectRowActions({ project, isReadonly, canRemove, onNewChat, onOpenSpaces, onOpenCode, onRemoveStart }: ProjectNavItemProps) {
  const menuItems: DropdownMenuOption[] = [
    { label: "Open in Spaces", onClick: onOpenSpaces },
    ...(onOpenCode ? [{ label: "Open Read-Only IDE", onClick: onOpenCode }] : []),
    ...(canRemove
      ? [{ type: "divider" as const }, { label: "Remove from list…", variant: "destructive" as const, onClick: onRemoveStart }]
      : []),
  ];
  return (
    <HStack gap={0.5} align="center">
      <DropdownMenu
        items={menuItems}
        hasChevron={false}
        alignment="end"
        button={{
          label: `Actions for ${project.id}`,
          isIconOnly: true,
          size: "sm",
          variant: "ghost",
          icon: <Icon icon={MoreHorizontal} size="xsm" />,
        }}
      />
      {!isReadonly && (
        <IconButton
          label={`New chat in ${project.id}`}
          tooltip="New chat"
          size="sm"
          variant="ghost"
          icon={<Icon icon={Plus} size="xsm" />}
          onClick={onNewChat}
        />
      )}
    </HStack>
  );
}
