import { Badge } from "@astryxdesign/core/Badge";
import { Icon } from "@astryxdesign/core/Icon";
import { SideNavItem } from "@astryxdesign/core/SideNav";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";
import { sessionActivity, type SessionActivity } from "../../acp/session-activity";
import type { SessionSummary } from "../../acp/types";
import {
  ACTIVITY_DISPLAY,
  cannotReopenNote,
  groupSessionsWithChildren,
  SessionActionsMenu,
  sessionTitle,
  type SessionActionHandlers,
} from "../agent/session-list";
import { SandboxBadge } from "../agent/sandbox-badge";
import { SIDEBAR_SESSION_LIMIT, visibleSidebarSessions } from "./project-sessions";

/** Everything a session row's ⋮ menu needs; the dialogs it opens live at the sidebar level. */
export interface SessionRowMenu {
  isReadonly: boolean;
  actions: SessionActionHandlers;
  onRenameStart: (session: SessionSummary) => void;
  onDeleteStart: (session: SessionSummary) => void;
}

/** Activities worth a colored dot in the sidebar; quiet chats show no icon. */
const ATTENTION_ACTIVITIES: ReadonlySet<SessionActivity> = new Set(["needs-you", "working", "failed"]);

interface ProjectSessionNavItemsProps {
  sessions: SessionSummary[];
  /** The session to highlight, or null when the Agent page of this project is not showing. */
  selectedSessionId: string | null;
  onOpen: (sessionId: string) => void;
  menu: SessionRowMenu;
}

/** Nested sidebar rows for one project's sessions, capped with a "Show more" toggle. */
export function ProjectSessionNavItems({ sessions, selectedSessionId, onOpen, menu }: ProjectSessionNavItemsProps) {
  const [isShowingAll, setIsShowingAll] = useState(false);
  const [expandedParents, setExpandedParents] = useState<ReadonlySet<string>>(() => new Set());

  const grouped = useMemo(() => groupSessionsWithChildren(sessions), [sessions]);
  const topLevelSessions = useMemo(() => grouped.map((g) => g.parent), [grouped]);
  const childrenByParent = useMemo(
    () => new Map(grouped.map((g) => [g.parent.id, g.children] as const)),
    [grouped],
  );
  // Keep a parent visible in the capped slice if one of its delegated children is currently selected.
  const selectedTopLevelId = useMemo(() => {
    if (!selectedSessionId) return null;
    const owner = grouped.find(
      (g) => g.parent.id === selectedSessionId || g.children.some((c) => c.id === selectedSessionId),
    );
    return owner ? owner.parent.id : selectedSessionId;
  }, [grouped, selectedSessionId]);

  const visible = visibleSidebarSessions(topLevelSessions, selectedTopLevelId, isShowingAll);
  const hiddenCount = topLevelSessions.length - SIDEBAR_SESSION_LIMIT;
  // All rows shown because the selected one was past the limit: nothing to toggle.
  const isToggleShown = hiddenCount > 0 && (isShowingAll || visible.length < topLevelSessions.length);

  const toggleParent = (parentId: string) => {
    setExpandedParents((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) next.delete(parentId);
      else next.add(parentId);
      return next;
    });
  };

  const renderRow = (session: SessionSummary, opts: { isNestedChild?: boolean; childCount?: number } = {}) => {
    const activity = sessionActivity(session);
    const dot = ACTIVITY_DISPLAY[activity];
    const hasChildren = (opts.childCount ?? 0) > 0;
    const isDelegatedOrphan = !opts.isNestedChild && Boolean(session.parentSessionId);

    const endBadge = session.sandbox ? (
      <SandboxBadge sandbox={session.sandbox} />
    ) : hasChildren ? (
      <Badge label={`${opts.childCount} sub`} variant="neutral" />
    ) : isDelegatedOrphan ? (
      <Badge label="Delegated" variant="neutral" />
    ) : undefined;

    return (
      <div
        key={session.id}
        className={opts.isNestedChild ? "sk-delegated-tree-child" : undefined}
        data-delegated-child={opts.isNestedChild ? "true" : undefined}
      >
        <SideNavItem
          size="sm"
          label={sessionTitle(session)}
          endContent={endBadge}
          icon={
            ATTENTION_ACTIVITIES.has(activity) ? (
              <StatusDot
                variant={dot.variant}
                label={`${dot.label}${cannotReopenNote(session)}`}
                tooltip={`${dot.label}${cannotReopenNote(session)}`}
                isPulsing={activity === "working"}
              />
            ) : hasChildren ? (
              <Icon
                icon={expandedParents.has(session.id) ? ChevronDown : ChevronRight}
                size="xsm"
              />
            ) : undefined
          }
          isSelected={session.id === selectedSessionId}
          onClick={() => {
            if (hasChildren && session.id === selectedSessionId) {
              toggleParent(session.id);
            } else {
              onOpen(session.id);
            }
          }}
          actions={
            <SessionActionsMenu
              session={session}
              orientation="vertical"
              isReadonly={menu.isReadonly}
              isRegenerating={menu.actions.regeneratingSessionIds?.has(session.id) ?? false}
              onRenameStart={menu.onRenameStart}
              onDeleteStart={menu.onDeleteStart}
              onRegenerateTitle={menu.actions.onRegenerateTitle}
              onEnd={menu.actions.onEnd}
              onSetArchived={menu.actions.onSetArchived}
            />
          }
        />
      </div>
    );
  };

  return (
    <>
      {visible.map((session) => {
        const children = childrenByParent.get(session.id) ?? [];
        const hasSelectedChild = children.some((c) => c.id === selectedSessionId);
        const isExpanded = expandedParents.has(session.id) || hasSelectedChild;
        return (
          <div key={session.id}>
            {renderRow(session, { childCount: children.length })}
            {children.length > 0 && isExpanded && children.map((child) => renderRow(child, { isNestedChild: true }))}
          </div>
        );
      })}
      {isToggleShown && (
        <SideNavItem
          size="sm"
          label={isShowingAll ? "Show fewer" : `Show ${hiddenCount} more`}
          icon={<Icon icon={isShowingAll ? ChevronUp : ChevronDown} size="xsm" />}
          onClick={() => setIsShowingAll((value) => !value)}
        />
      )}
    </>
  );
}
