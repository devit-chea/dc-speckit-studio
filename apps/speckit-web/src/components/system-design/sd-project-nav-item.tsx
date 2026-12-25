import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNavItem, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { Spinner } from "@astryxdesign/core/Spinner";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import type { SdConversationSummary, SdProjectSummary } from "@speckit-studio/client/browser";
import { Archive, MoreHorizontal, Network, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { sessionActivity, type SessionActivity } from "../../acp/session-activity";
import type { SessionSummary } from "../../acp/types";
import { ACTIVITY_DISPLAY, cannotReopenNote } from "../agent/session-list";

const ATTENTION_ACTIVITIES: ReadonlySet<SessionActivity> = new Set(["needs-you", "working", "failed"]);

export interface SdProjectNavItemProps {
  project: SdProjectSummary;
  conversations: readonly SdConversationSummary[];
  gatewaySessions?: readonly SessionSummary[];
  isBusy?: boolean;
  isSelected: boolean;
  activeConversationId: string | null;
  isReadonly: boolean;
  onSelectProject: () => void;
  onSelectConversation: (conversationId: string) => void;
  onNewChat: () => void;
  onRenameConversation?: (conv: SdConversationSummary) => void;
  onArchiveConversation?: (conv: SdConversationSummary) => void;
  onDeleteConversation?: (conv: SdConversationSummary) => void;
}

export function SdProjectNavItem(props: SdProjectNavItemProps) {
  const {
    project,
    conversations,
    gatewaySessions = [],
    isBusy = false,
    isSelected,
    activeConversationId,
    isReadonly,
  } = props;
  const { isCollapsed: isRail } = useSideNavCollapse();
  const hasSelectedConv = Boolean(
    isSelected && activeConversationId && conversations.some((c) => c.id === activeConversationId),
  );
  const [isExpanded, setIsExpanded] = useState(isSelected);

  useEffect(() => {
    if (hasSelectedConv) setIsExpanded(true);
  }, [hasSelectedConv]);

  const gatewaySessionById = new Map<string, SessionSummary>();
  for (const s of gatewaySessions) gatewaySessionById.set(s.id, s);

  const isAnyBusy = Boolean(isBusy || gatewaySessions.some((s) => s.isBusy));
  const busyLabel = `Agent running in ${project.name}`;

  return (
    <SideNavItem
      label={`${project.name} (${project.counts.elements})`}
      icon={
        isRail && isAnyBusy ? (
          <Spinner size="md" aria-label={busyLabel} />
        ) : (
          <Icon icon={Network} size="sm" />
        )
      }
      endContent={!isRail && isAnyBusy ? <Spinner size="sm" aria-label={busyLabel} /> : undefined}
      isSelected={isSelected && (!isExpanded || !hasSelectedConv)}
      collapsible={
        conversations.length > 0
          ? {
              isCollapsed: !isExpanded,
              onCollapsedChange: (isCollapsed) => setIsExpanded(!isCollapsed),
            }
          : false
      }
      onClick={props.onSelectProject}
      actions={
        !isReadonly ? (
          <IconButton
            label={`New chat in ${project.name}`}
            tooltip="Start new system design agent chat"
            size="sm"
            variant="ghost"
            icon={<Icon icon={Plus} size="sm" />}
            onClick={(e) => {
              e.stopPropagation();
              props.onNewChat();
            }}
          />
        ) : undefined
      }
    >
      {conversations.map((conv) => {
        const isConvSelected = isSelected && activeConversationId === conv.id;
        const matchedSession = conv.gatewaySessionId ? gatewaySessionById.get(conv.gatewaySessionId) : undefined;
        let activity: SessionActivity = matchedSession
          ? sessionActivity(matchedSession)
          : conv.status === "error"
            ? "failed"
            : "idle";
        if (activity === "idle" && isConvSelected && isBusy) activity = "working";
        const dot = ACTIVITY_DISPLAY[activity];
        const statusLabel = matchedSession ? `${dot.label}${cannotReopenNote(matchedSession)}` : dot.label;

        const menuOptions: DropdownMenuOption[] = [
          ...(props.onRenameConversation
            ? [{ label: "Rename", icon: <Icon icon={Pencil} size="sm" />, onClick: () => props.onRenameConversation?.(conv) }]
            : []),
          ...(props.onArchiveConversation
            ? [{ label: "Archive", icon: <Icon icon={Archive} size="sm" />, onClick: () => props.onArchiveConversation?.(conv) }]
            : []),
          ...(props.onDeleteConversation
            ? [
                { type: "divider" as const },
                {
                  label: "Delete",
                  variant: "destructive" as const,
                  icon: <Icon icon={Trash2} size="sm" />,
                  onClick: () => props.onDeleteConversation?.(conv),
                },
              ]
            : []),
        ];

        return (
          <SideNavItem
            key={conv.id}
            size="sm"
            label={conv.title || "New Chat"}
            icon={
              ATTENTION_ACTIVITIES.has(activity) ? (
                <StatusDot
                  variant={dot.variant}
                  label={statusLabel}
                  tooltip={statusLabel}
                  isPulsing={activity === "working"}
                />
              ) : undefined
            }
            isSelected={isConvSelected}
            onClick={() => props.onSelectConversation(conv.id)}
            actions={
              !isReadonly && menuOptions.length > 0 ? (
                <HStack gap={0} onClick={(e) => e.stopPropagation()}>
                  <DropdownMenu
                    items={menuOptions}
                    hasChevron={false}
                    alignment="end"
                    button={{
                      label: `Actions for ${conv.title}`,
                      isIconOnly: true,
                      size: "sm",
                      variant: "ghost",
                      icon: <Icon icon={MoreHorizontal} size="xsm" />,
                    }}
                  />
                </HStack>
              ) : undefined
            }
          />
        );
      })}
    </SideNavItem>
  );
}
