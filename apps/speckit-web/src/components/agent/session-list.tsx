import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Popover } from "@astryxdesign/core/Popover";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { History, MoreHorizontal, MoreVertical } from "lucide-react";
import { useState, type ReactNode } from "react";
import { hasUnseenActivity, sessionActivity, type SessionActivity } from "../../acp/session-activity";
import type { EndReason, ReopenMode, SessionSummary } from "../../acp/types";
import { HarnessLogo } from "./harness-logo";
import { SandboxBadge } from "./sandbox-badge";

/** data-model.md AgentSession.title: a rename is 1–120 characters after trimming. */
const TITLE_MAX_CHARS = 120;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** Text label plus dot color for each state; the label is always shown, so color never carries meaning alone. */
export const ACTIVITY_DISPLAY: Record<SessionActivity, { label: string; variant: "success" | "warning" | "error" | "accent" | "neutral" }> = {
  "needs-you": { label: "Needs you", variant: "warning" },
  working: { label: "Working", variant: "accent" },
  idle: { label: "Idle", variant: "success" },
  ended: { label: "Ended", variant: "neutral" },
  failed: { label: "Failed", variant: "error" },
};

/** What can be done to a session; shared by the Sessions list and the sidebar. */
export interface SessionActionHandlers {
  onEnd: (sessionId: string) => void;
  onRename: (sessionId: string, title: string) => void;
  onRegenerateTitle?: (sessionId: string) => void;
  regeneratingSessionIds?: ReadonlySet<string>;
  /** Archiving a running session ends it; unarchiving never restarts it. */
  onSetArchived: (sessionId: string, isArchived: boolean) => void;
  onDelete: (sessionId: string, discard?: boolean) => void | Promise<"deleted" | "unexported_changes" | "error" | void>;
}

export interface SessionListProps extends SessionActionHandlers {
  sessions: SessionSummary[];
  activeSessionId: string | null;
  isReadonly: boolean;
  seenAt: (sessionId: string) => string | null;
  onOpen: (sessionId: string) => void;
}

export function sessionTitle(session: SessionSummary): string {
  return session.title ?? `${session.agentLabel} · ${formatTime(session.createdAt)}`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** Why the open session has no running agent, shown above the disabled composer. */
export type SessionBannerKind = "ended" | "idle-evicted" | "needs-write" | "cannot-reopen";

/** Decide which banner explains an inactive open session; returns null while live. */
export function sessionBannerKindFor(input: {
  isEnded: boolean;
  openBlock: "needs-write" | "cannot-reopen" | null;
  reopenMode: ReopenMode | undefined;
  endReason: EndReason | null | undefined;
  isReadonly: boolean;
}): SessionBannerKind | null {
  if (input.openBlock) return input.openBlock;
  if (!input.isEnded) return null;
  if (input.reopenMode === "none") return "cannot-reopen";
  if (input.isReadonly) return "needs-write";
  return input.endReason === "idle_evicted" ? "idle-evicted" : "ended";
}

const SESSION_BANNER_TEXT: Record<SessionBannerKind, { title: string; description: string }> = {
  ended: { title: "This session has stopped", description: "Reopen it to continue the conversation with its agent." },
  "idle-evicted": {
    title: "This session was paused to free a slot",
    description: "Reopen it to continue where you left off with its agent.",
  },
  "needs-write": { title: "Reopening needs write access", description: "This session isn't running. A write token can reopen it." },
  "cannot-reopen": {
    title: "This agent can't reopen saved conversations",
    description: "Start a new chat to continue.",
  },
};

/** Shown above a disabled composer while a session without a running agent is open. */
export function EndedSessionBanner({ kind, onReopen }: { kind: SessionBannerKind; onReopen?: () => void }) {
  const text = SESSION_BANNER_TEXT[kind];
  const canReopen = (kind === "ended" || kind === "idle-evicted") && onReopen;
  return (
    <Banner
      status="info"
      title={text.title}
      description={text.description}
      endContent={canReopen ? <Button label="Reopen" size="sm" variant="secondary" onClick={onReopen} /> : undefined}
    />
  );
}

/** " · Can't be reopened…" for a stopped session whose agent declared neither replay nor resume. */
export function cannotReopenNote(session: SessionSummary): string {
  return !session.isLive && session.reopen === "none" ? " · Can’t be reopened with this agent" : "";
}

/** Told after a delete when the agent declared it can't delete its own copy, or didn't answer. */
export function agentKeptHistoryMessage(agentLabel: string): string {
  return `Removed from Spec Kit Studio. ${agentLabel} keeps its own copy of this conversation.`;
}

/** Non-blocking toast message when on-demand title regeneration fails or times out (contracts §D.2). */
export const REGENERATE_TITLE_FAILED_MESSAGE = "Could not regenerate title. Kept the current title.";

/** Returns an error message, or null when the title is valid. */
export function validateTitle(raw: string): string | null {
  const title = raw.trim();
  if (title.length === 0) return "Enter a name";
  if (title.length > TITLE_MAX_CHARS) return `Use at most ${TITLE_MAX_CHARS} characters`;
  if (CONTROL_CHARS.test(title)) return "Remove line breaks and control characters";
  return null;
}

/** The project's chats: running sessions, then history, then archived. Opens from a toolbar button. */
export function SessionList(props: SessionListProps) {
  const [isOpen, setIsOpen] = useState(false);
  const dialogs = useSessionDialogs(props);
  const live = props.sessions.filter((s) => s.isLive);
  const history = props.sessions.filter((s) => !s.isLive && !s.isArchived);
  const archived = props.sessions.filter((s) => !s.isLive && s.isArchived);
  const needsAttention = live.filter(
    (s) => s.id !== props.activeSessionId && (sessionActivity(s) === "needs-you" || hasUnseenActivity(s, props.seenAt(s.id))),
  ).length;

  const open = (id: string) => {
    props.onOpen(id);
    setIsOpen(false);
  };

  return (
    <>
      <Popover
        label="Sessions"
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        width={380}
        padding={1}
        alignment="end"
        content={
          <VStack gap={2}>
            <SessionGroup {...props} title="Running" sessions={live} emptyText="No running sessions" onOpen={open} onRenameStart={dialogs.startRename} onDeleteStart={dialogs.startDelete} />
            <SessionGroup {...props} title="History" sessions={history} emptyText="No past sessions yet" onOpen={open} onRenameStart={dialogs.startRename} onDeleteStart={dialogs.startDelete} />
            {archived.length > 0 && (
              <SessionGroup {...props} title="Archived" sessions={archived} emptyText="" onOpen={open} onRenameStart={dialogs.startRename} onDeleteStart={dialogs.startDelete} />
            )}
          </VStack>
        }
      >
        <Button
          label={needsAttention > 0 ? `Sessions, ${needsAttention} need attention` : "Sessions"}
          size="sm"
          variant="ghost"
          icon={<Icon icon={History} size="xsm" />}
        >
          {needsAttention > 0 ? `Sessions · ${needsAttention}` : "Sessions"}
        </Button>
      </Popover>
      {dialogs.element}
    </>
  );
}

/**
 * Rename and delete dialogs for session menus. They live outside any popover or nav row,
 * so closing the menu that opened them doesn't unmount them.
 */
export function useSessionDialogs(handlers: Pick<SessionActionHandlers, "onRename" | "onDelete">): {
  startRename: (session: SessionSummary) => void;
  startDelete: (session: SessionSummary) => void;
  element: ReactNode;
} {
  const [renaming, setRenaming] = useState<SessionSummary | null>(null);
  const [deleting, setDeleting] = useState<SessionSummary | null>(null);
  const [needsDiscardConfirm, setNeedsDiscardConfirm] = useState(false);
  const element = (
    <>
      {renaming && (
        <RenameDialog
          session={renaming}
          onClose={() => setRenaming(null)}
          onSave={(title) => {
            handlers.onRename(renaming.id, title);
            setRenaming(null);
          }}
        />
      )}
      {deleting && (
        <DeleteDialog
          session={deleting}
          hasUnexportedChanges={needsDiscardConfirm || Boolean(deleting.sandbox?.hasUnexportedChanges)}
          onClose={() => {
            setDeleting(null);
            setNeedsDiscardConfirm(false);
          }}
          onConfirm={async () => {
            const target = deleting;
            const res = await handlers.onDelete(target.id, needsDiscardConfirm);
            if (res === "unexported_changes") {
              setNeedsDiscardConfirm(true);
              return;
            }
            setDeleting(null);
            setNeedsDiscardConfirm(false);
          }}
        />
      )}
    </>
  );
  return {
    startRename: setRenaming,
    startDelete: (session) => {
      setNeedsDiscardConfirm(false);
      setDeleting(session);
    },
    element,
  };
}

interface SessionActionsMenuProps extends Pick<SessionActionHandlers, "onEnd" | "onSetArchived" | "onRegenerateTitle"> {
  session: SessionSummary;
  isReadonly: boolean;
  isRegenerating?: boolean;
  onRenameStart: (session: SessionSummary) => void;
  onDeleteStart: (session: SessionSummary) => void;
  /** Vertical dots for nav rows; horizontal in the Sessions list. */
  orientation?: "horizontal" | "vertical";
}

/** Pure builder for one session's dropdown menu options (contracts §D.2). */
export function buildSessionActionItems({
  session,
  isReadonly,
  isRegenerating = false,
  onRenameStart,
  onDeleteStart,
  onEnd,
  onSetArchived,
  onRegenerateTitle,
}: Omit<SessionActionsMenuProps, "orientation">): DropdownMenuOption[] {
  const isRegenerateDisabled =
    isReadonly || !session.isLive || session.turnCount === 0 || isRegenerating || !onRegenerateTitle;
  return [
    { label: "Rename", onClick: () => onRenameStart(session), isDisabled: isReadonly },
    {
      label: "Regenerate title",
      onClick: () => onRegenerateTitle?.(session.id),
      isDisabled: isRegenerateDisabled,
    },
    ...(session.isLive ? [{ label: "End session", onClick: () => onEnd(session.id), isDisabled: isReadonly }] : []),
    session.isArchived
      ? { label: "Unarchive", onClick: () => onSetArchived(session.id, false), isDisabled: isReadonly }
      : {
          // Archived sessions are history only, so archiving a running one stops its agent.
          label: session.isLive ? "End and archive" : "Archive",
          onClick: () => onSetArchived(session.id, true),
          isDisabled: isReadonly,
        },
    { type: "divider" },
    { label: "Delete…", variant: "destructive", onClick: () => onDeleteStart(session), isDisabled: isReadonly },
  ];
}

/** The ⋯ menu for one session: rename, regenerate title, end, archive or unarchive, delete. */
export function SessionActionsMenu({
  session,
  isReadonly,
  isRegenerating = false,
  orientation = "horizontal",
  ...props
}: SessionActionsMenuProps) {
  const actions = buildSessionActionItems({
    session,
    isReadonly,
    isRegenerating,
    onRenameStart: props.onRenameStart,
    onDeleteStart: props.onDeleteStart,
    onEnd: props.onEnd,
    onSetArchived: props.onSetArchived,
    onRegenerateTitle: props.onRegenerateTitle,
  });
  return (
    <DropdownMenu
      items={actions}
      hasChevron={false}
      alignment="end"
      button={{
        label: `Actions for ${sessionTitle(session)}`,
        isIconOnly: true,
        size: "sm",
        variant: "ghost",
        icon: <Icon icon={orientation === "vertical" ? MoreVertical : MoreHorizontal} size="xsm" />,
      }}
    />
  );
}

export interface GroupedSessionEntry {
  parent: SessionSummary;
  children: SessionSummary[];
}

/**
 * Groups delegated child sessions (`parentSessionId`) beneath their parent when both are present
 * in the same list. Orphan delegated sessions whose parent is absent stay top-level with a badge.
 */
export function groupSessionsWithChildren(sessions: readonly SessionSummary[]): GroupedSessionEntry[] {
  const byId = new Map(sessions.map((s) => [s.id, s] as const));
  const childrenByParent = new Map<string, SessionSummary[]>();
  const topLevel: SessionSummary[] = [];

  for (const session of sessions) {
    if (session.parentSessionId && session.parentSessionId !== session.id && byId.has(session.parentSessionId)) {
      const list = childrenByParent.get(session.parentSessionId);
      if (list) list.push(session);
      else childrenByParent.set(session.parentSessionId, [session]);
    } else {
      topLevel.push(session);
    }
  }

  return topLevel.map((parent) => ({
    parent,
    children: childrenByParent.get(parent.id) ?? [],
  }));
}

interface SessionGroupProps extends SessionListProps {
  title: string;
  emptyText: string;
  onRenameStart: (session: SessionSummary) => void;
  onDeleteStart: (session: SessionSummary) => void;
}

function SessionGroup({ title, emptyText, sessions, ...props }: SessionGroupProps) {
  const grouped = groupSessionsWithChildren(sessions);
  return (
    <List density="compact" header={<Text type="label">{title}</Text>}>
      {grouped.length === 0 ? (
        <ListItem label={<Text color="secondary">{emptyText}</Text>} />
      ) : (
        grouped.flatMap(({ parent, children }) => [
          <SessionRow key={parent.id} session={parent} {...props} />,
          ...children.map((child) => <SessionRow key={child.id} session={child} isNestedChild {...props} />),
        ])
      )}
    </List>
  );
}

function SessionRow({
  session,
  isNestedChild = false,
  ...props
}: Omit<SessionGroupProps, "title" | "emptyText" | "sessions"> & {
  session: SessionSummary;
  isNestedChild?: boolean;
}) {
  const activity = ACTIVITY_DISPLAY[sessionActivity(session)];
  const isActive = session.id === props.activeSessionId;
  const isUnseen = !isActive && hasUnseenActivity(session, props.seenAt(session.id));
  const isDelegatedOrphan = !isNestedChild && Boolean(session.parentSessionId);
  return (
    <div className={isNestedChild ? "sk-delegated-tree-child" : undefined}>
      <ListItem
        itemKey={session.id}
        isSelected={isActive}
        onClick={() => props.onOpen(session.id)}
        startContent={<StatusDot variant={activity.variant} label={activity.label} isPulsing={activity.label === "Working"} />}
        label={
          <HStack gap={1.5} align="center" wrap="wrap">
            <HarnessLogo harness={session.agentId} size="xsm" />
            <Text>{sessionTitle(session)}</Text>
            {isDelegatedOrphan && <Badge label="Delegated" variant="neutral" />}
            {session.sandbox && <SandboxBadge sandbox={session.sandbox} />}
          </HStack>
        }
        description={`${activity.label}${isUnseen ? " · New activity" : ""}${cannotReopenNote(session)} · ${session.agentLabel} · started ${formatTime(session.createdAt)} · active ${formatTime(session.lastActivityAt)}`}
        endContent={
          <SessionActionsMenu
            session={session}
            isReadonly={props.isReadonly}
            isRegenerating={props.regeneratingSessionIds?.has(session.id) ?? false}
            onRenameStart={props.onRenameStart}
            onDeleteStart={props.onDeleteStart}
            onRegenerateTitle={props.onRegenerateTitle}
            onEnd={props.onEnd}
            onSetArchived={props.onSetArchived}
          />
        }
      />
    </div>
  );
}

function RenameDialog({ session, onClose, onSave }: { session: SessionSummary; onClose: () => void; onSave: (title: string) => void }) {
  const [value, setValue] = useState(session.title ?? "");
  const [hasTried, setHasTried] = useState(false);
  const error = validateTitle(value);
  const save = () => {
    setHasTried(true);
    if (!error) onSave(value.trim());
  };
  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} purpose="form" padding={4}>
      <Layout
        header={<DialogHeader title="Rename session" onOpenChange={() => onClose()} />}
        content={
          <LayoutContent>
            <TextInput
              label="Name"
              value={value}
              onChange={setValue}
              onEnter={save}
              hasAutoFocus
              status={hasTried && error ? { type: "error", message: error } : undefined}
            />
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="secondary" onClick={onClose} />
              <Button label="Save" variant="primary" onClick={save} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

function DeleteDialog({
  session,
  hasUnexportedChanges,
  onClose,
  onConfirm,
}: {
  session: SessionSummary;
  hasUnexportedChanges: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} padding={4}>
      <Layout
        header={
          <DialogHeader
            title={hasUnexportedChanges ? "Discard unexported sandbox changes?" : "Delete this session?"}
            onOpenChange={() => onClose()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={3}>
              {hasUnexportedChanges && (
                <Banner
                  status="warning"
                  title="Unexported changes will be lost"
                  description={`“${sessionTitle(session)}” has changes in its isolated copy that have not been exported to a git branch yet.`}
                />
              )}
              <Text>
                “{sessionTitle(session)}” will be removed from Spec Kit Studio. {session.agentLabel}’s own copy of the
                conversation is deleted too when the agent supports it. This can’t be undone.
                {session.isLive ? " The running agent will be stopped." : ""}
              </Text>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="secondary" onClick={onClose} />
              <Button
                label={hasUnexportedChanges ? "Discard & delete" : "Delete"}
                variant="destructive"
                onClick={onConfirm}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
