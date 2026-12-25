import { Banner } from "@astryxdesign/core/Banner";
import {
  ChatMessage,
  ChatMessageBubble,
  ChatMessageList,
  ChatMessageMetadata,
  ChatSystemMessage,
} from "@astryxdesign/core/Chat";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Timestamp } from "@astryxdesign/core/Timestamp";
import { VStack } from "@astryxdesign/core/VStack";
import { useAnimatedLayout, type AnimatedLayout } from "@astryxdesign/core/hooks";
import type { DelegatedTaskResult } from "@speckit-studio/contracts/acp";
import { Check, Copy, FileCode2 } from "lucide-react";
import { memo, useMemo, useRef, useState } from "react";
import {
  groupAssistantParts,
  replyMetadata,
  replyText,
  type AssistantRenderSegment,
  type ConversationBlock,
} from "../../acp/conversation-blocks";
import { parseInjectedContext, type InjectedContextBlock } from "../../acp/injected-context";
import { formatResponseMetadataSummary } from "../../acp/response-metadata";
import type { ToolExecutionContext } from "../../acp/tool-call-presenter";
import type { Transcript } from "../../acp/transcript";
import type { StopReason, ToolCallFields, TurnImage } from "../../acp/types";
import { ActivityGroup } from "./activity-group";
import { AgentMarkdown } from "./agent-markdown";
import { ConversationStepRailPortal } from "./conversation-step-rail";
import { buildTurnSnapshots, type ConversationTurn, type TurnSnapshot } from "./conversation-turns";
import { DelegationNoticeCard, parseDelegatedTaskNotice } from "./delegation-notice-card";
import { useTurnWindow } from "./use-turn-window";
import { HarnessAvatar } from "./harness-logo";
import { MessageImages } from "./message-images";
import { PermissionCard } from "./permission-card";
import { QuestionCard, type RespondToQuestion } from "./question-card";
import { ResponseSpeechControl } from "./speech/response-speech-control";

const COPIED_RESET_MS = 1500;

export interface PendingFirstTurn {
  text: string;
  images?: TurnImage[];
  at: string;
}

interface ConversationViewProps {
  transcript: Transcript;
  /** Active session id used to reset per-session turn layout measurements when switching chats. */
  sessionKey?: string | null;
  agentId?: string;
  agentLabel: string;
  isReadonly: boolean;
  /** True while the first session is being initialized / connected before assistant output arrives. */
  isConnecting?: boolean;
  /** Optimistic first user message shown immediately while the new session connects. */
  pendingFirstTurn?: PendingFirstTurn | null;
  /** Optional session workspace context for relative file targets and sandbox node badges. */
  executionContext?: ToolExecutionContext;
  /** Live delegated tasks for this parent session so completion notices link directly to child panes. */
  delegatedTasks?: readonly DelegatedTaskResult[];
  density?: "compact" | "balanced";
  onRespond: (requestId: string, optionId: string | null) => void;
  onRespondQuestion: RespondToQuestion;
  /** Opens a delegated child session in the side-by-side inspection pane. */
  onInspectChildSession?: (childSessionId: string) => void;
}

/** The conversation as chat turns: your messages, and one grouped reply per agent turn. */
export const ConversationView = memo(function ConversationView({
  transcript,
  sessionKey = null,
  agentId,
  agentLabel,
  isReadonly,
  isConnecting = false,
  pendingFirstTurn = null,
  executionContext,
  delegatedTasks,
  density = "balanced",
  onRespond,
  onRespondQuestion,
  onInspectChildSession,
}: ConversationViewProps) {
  // Scope layout animations to ChatMessageList rather than ChatLayout's scroll container so
  // collapsing/expanding disclosures never includes the sticky bottom composer dock as a follower.
  const messageListRef = useRef<HTMLDivElement | null>(null);
  const animatedLayout = useAnimatedLayout({
    containerRef: messageListRef,
  });
  const stableExecutionContext = useMemo<ToolExecutionContext | undefined>(
    () =>
      executionContext &&
      (executionContext.projectId !== undefined ||
        executionContext.cwd !== undefined ||
        executionContext.sandboxMode !== undefined)
        ? {
            projectId: executionContext.projectId,
            cwd: executionContext.cwd,
            sandboxMode: executionContext.sandboxMode,
          }
        : undefined,
    [executionContext?.projectId, executionContext?.cwd, executionContext?.sandboxMode],
  );

  const prevSnapshotsRef = useRef<TurnSnapshot[]>([]);
  const snapshots = useMemo(() => {
    const next = buildTurnSnapshots(transcript.items, transcript.toolCalls, {
      isBusy: transcript.isBusy,
      previous: prevSnapshotsRef.current,
    });
    prevSnapshotsRef.current = next;
    return next;
  }, [transcript.items, transcript.toolCalls, transcript.isBusy]);

  const prevStepTurnsRef = useRef<ConversationTurn[]>([]);
  const turns = useMemo(() => {
    const next: ConversationTurn[] = [];
    for (const snap of snapshots) {
      if (snap.turn.index > 0) next.push(snap.turn);
    }
    const prev = prevStepTurnsRef.current;
    if (prev.length === next.length && prev.every((t, idx) => t === next[idx])) {
      return prev;
    }
    prevStepTurnsRef.current = next;
    return next;
  }, [snapshots]);

  const lastSnapshot = snapshots[snapshots.length - 1];
  const lastBlock = lastSnapshot?.blocks[lastSnapshot.blocks.length - 1];
  const lastBlockId = lastBlock?.id;
  const hasAnyAssistantBlock = useMemo(
    () => snapshots.some((snap) => snap.blocks.some((b) => b.kind === "assistant")),
    [snapshots],
  );
  const showPendingUser = snapshots.length === 0 && pendingFirstTurn !== null;
  const showConnectingBubble = isConnecting && !hasAnyAssistantBlock;
  const showWorkingBubble = !showConnectingBubble && transcript.isBusy && lastBlock?.kind !== "assistant";
  const pendingAssistantLabel = showConnectingBubble
    ? `Connecting to ${agentLabel}…`
    : showWorkingBubble
      ? "Working"
      : null;
  const trailingStopReason = transcript.lastStopReason ?? undefined;

  const delegatedTasksById = useMemo<ReadonlyMap<string, DelegatedTaskResult> | undefined>(() => {
    if (!delegatedTasks || delegatedTasks.length === 0) return undefined;
    const map = new Map<string, DelegatedTaskResult>();
    for (const task of delegatedTasks) {
      map.set(task.taskId, task);
    }
    return map;
  }, [delegatedTasks]);

  const { layoutIndex, plan, registerTurnNode, requestJumpToTurn, clearJumpTarget } = useTurnWindow({
    snapshots,
    sessionKey,
    density,
    messageListRef,
    isBusy: transcript.isBusy,
  });

  return (
    <>
      <ConversationStepRailPortal
        turns={turns}
        messageListRef={messageListRef}
        layoutIndex={layoutIndex}
        onRequestJumpToTurn={requestJumpToTurn}
        onJumpSettled={clearJumpTarget}
      />
      <ChatMessageList ref={messageListRef} isStreaming={transcript.isBusy || isConnecting} density={density} data-turn-windowed={plan.isWindowed ? "true" : "false"}>
        {showPendingUser && (
          <ChatMessage sender="user">
            <ChatMessageBubble
              metadata={<ChatMessageMetadata timestamp={<Timestamp value={pendingFirstTurn.at} format="time" />} />}
            >
              <UserMessageContent
                text={pendingFirstTurn.text}
                images={pendingFirstTurn.images}
                animatedLayout={animatedLayout}
              />
            </ChatMessageBubble>
          </ChatMessage>
        )}
        {plan.segments.map((segment) => {
          if (segment.kind === "spacer") {
            return (
              <div
                key={segment.key}
                className="sk-turn-spacer"
                aria-hidden="true"
                style={{ height: segment.heightPx }}
              />
            );
          }
          const snapshot = snapshots[segment.index];
          if (!snapshot) return null;
          const isLastTurn = segment.index === snapshots.length - 1;
          return (
            <TurnView
              key={snapshot.turn.id}
              snapshot={snapshot}
              agentId={agentId}
              agentLabel={agentLabel}
              sessionKey={sessionKey}
              lastBlockId={isLastTurn ? lastBlockId : undefined}
              lastStopReason={isLastTurn ? trailingStopReason : undefined}
              isReadonly={isReadonly}
              executionContext={stableExecutionContext}
              delegatedTasksById={delegatedTasksById}
              animatedLayout={animatedLayout}
              registerTurnNode={registerTurnNode}
              onRespond={onRespond}
              onRespondQuestion={onRespondQuestion}
              onInspectChildSession={onInspectChildSession}
            />
          );
        })}
        {pendingAssistantLabel && (
          <ChatMessage
            sender="assistant"
            data-turn-id={turns[turns.length - 1]?.id}
            avatar={<HarnessAvatar harness={agentId ?? agentLabel} label={agentLabel} size="md" />}
            name={agentLabel}
          >
            <AssistantWorkingRow label={pendingAssistantLabel} />
          </ChatMessage>
        )}
      </ChatMessageList>
    </>
  );
});

interface TurnViewProps {
  snapshot: TurnSnapshot;
  agentId?: string;
  agentLabel: string;
  sessionKey?: string | null;
  /** Defined only for the trailing turn so historical turns keep stable memo props. */
  lastBlockId?: string;
  /** Defined only for the trailing turn so historical turns keep stable memo props. */
  lastStopReason?: StopReason;
  isReadonly: boolean;
  executionContext?: ToolExecutionContext;
  delegatedTasksById?: ReadonlyMap<string, DelegatedTaskResult>;
  animatedLayout: AnimatedLayout;
  registerTurnNode: (turnId: string, node: HTMLElement | null) => void;
  onRespond: (requestId: string, optionId: string | null) => void;
  onRespondQuestion: RespondToQuestion;
  onInspectChildSession?: (childSessionId: string) => void;
}

const TurnView = memo(function TurnView({
  snapshot,
  agentId,
  agentLabel,
  sessionKey,
  lastBlockId,
  lastStopReason,
  isReadonly,
  executionContext,
  delegatedTasksById,
  animatedLayout,
  registerTurnNode,
  onRespond,
  onRespondQuestion,
  onInspectChildSession,
}: TurnViewProps) {
  const turnId = snapshot.turn.index > 0 ? snapshot.turn.id : undefined;
  const windowTurnId = snapshot.turn.id;
  const refCallback = useMemo(
    () => (node: HTMLDivElement | null) => registerTurnNode(windowTurnId, node),
    [registerTurnNode, windowTurnId],
  );
  return (
    <div
      ref={refCallback}
      className="sk-turn-item"
      data-turn-window-id={windowTurnId}
      data-turn-live={snapshot.isLive ? "true" : "false"}
    >
      {snapshot.blocks.map((block) => {
        const isLastBlock = lastBlockId !== undefined && block.id === lastBlockId;
        return (
          <BlockView
            key={block.id}
            block={block}
            turnId={turnId}
            toolCalls={snapshot.toolCalls}
            agentId={agentId}
            agentLabel={agentLabel}
            sessionKey={sessionKey}
            isLive={snapshot.isLive && isLastBlock}
            lastStopReason={isLastBlock ? lastStopReason : undefined}
            isReadonly={isReadonly}
            executionContext={executionContext}
            delegatedTasksById={delegatedTasksById}
            animatedLayout={animatedLayout}
            onRespond={onRespond}
            onRespondQuestion={onRespondQuestion}
            onInspectChildSession={onInspectChildSession}
          />
        );
      })}
    </div>
  );
});

interface BlockViewProps {
  block: ConversationBlock;
  /** Owning user-turn id used by ConversationStepRail for scroll-spy and jump navigation. */
  turnId?: string;
  /** Scoped tool calls referenced by this turn (never the full conversation map). */
  toolCalls: Readonly<Record<string, ToolCallFields>>;
  agentId?: string;
  agentLabel: string;
  sessionKey?: string | null;
  /** The reply currently being streamed. */
  isLive: boolean;
  lastStopReason?: StopReason;
  isReadonly: boolean;
  executionContext?: ToolExecutionContext;
  delegatedTasksById?: ReadonlyMap<string, DelegatedTaskResult>;
  animatedLayout: AnimatedLayout;
  onRespond: (requestId: string, optionId: string | null) => void;
  onRespondQuestion: RespondToQuestion;
  onInspectChildSession?: (childSessionId: string) => void;
}

/** Persistent live status row anchored directly beneath the assistant's harness name. */
function AssistantWorkingRow({ label }: { label: string }) {
  return (
    <ChatMessageBubble variant="ghost" width="100%">
      <HStack gap={1.5} align="center" role="status" aria-live="polite" data-assistant-working="">
        <Spinner size="sm" aria-label={label} />
        <Text type="supporting" color="secondary">
          {label}
        </Text>
      </HStack>
    </ChatMessageBubble>
  );
}

const BlockView = memo(function BlockView({
  block,
  turnId,
  toolCalls,
  agentId,
  agentLabel,
  sessionKey,
  isLive,
  lastStopReason,
  isReadonly,
  executionContext,
  delegatedTasksById,
  animatedLayout,
  onRespond,
  onRespondQuestion,
  onInspectChildSession,
}: BlockViewProps) {
  const messageRef = useRef<HTMLElement | null>(null);
  const assistantParts = block.kind === "assistant" ? block.parts : null;
  const derived = useMemo(() => {
    if (!assistantParts) return null;
    const segments = groupAssistantParts(assistantParts);
    const lastAgentPartId = [...segments].reverse().find((s) => s.kind === "agent")?.id;
    const lastSegmentId = segments[segments.length - 1]?.id;
    const hasPendingInteraction = segments.some(
      (s) => (s.kind === "permission" || s.kind === "question") && s.resolution === null,
    );
    const meta = replyMetadata(assistantParts);
    const text = replyText(assistantParts);
    const details = formatResponseMetadataSummary(meta);
    return { segments, lastAgentPartId, lastSegmentId, hasPendingInteraction, meta, text, details };
  }, [assistantParts]);

  if (block.kind === "user") {
    return (
      <ChatMessage sender="user" data-turn-id={turnId} data-turn-anchor={turnId}>
        <ChatMessageBubble
          metadata={<ChatMessageMetadata timestamp={<Timestamp value={block.item.at} format="time" />} />}
        >
          <UserMessageContent text={block.item.text} images={block.item.images} animatedLayout={animatedLayout} />
        </ChatMessageBubble>
      </ChatMessage>
    );
  }
  if (block.kind === "notice") {
    const delegatedNotice = parseDelegatedTaskNotice(block.item.text);
    if (delegatedNotice) {
      return (
        <ChatMessage sender="system" data-turn-id={turnId}>
          <DelegationNoticeCard
            notice={delegatedNotice}
            task={delegatedTasksById?.get(delegatedNotice.taskId) ?? null}
            onInspectChildSession={onInspectChildSession}
          />
        </ChatMessage>
      );
    }
    return block.item.tone === "error" ? (
      <ChatMessage sender="system" data-turn-id={turnId}>
        <Banner status="error" title="Agent error" description={block.item.text} />
      </ChatMessage>
    ) : (
      <ChatSystemMessage>{block.item.text}</ChatSystemMessage>
    );
  }

  const { segments, lastAgentPartId, lastSegmentId, hasPendingInteraction, meta, text, details } = derived!;
  const isActivelyWorking = isLive && !hasPendingInteraction;
  const effectiveStopReason = meta.stopReason ?? lastStopReason;
  return (
    <ChatMessage
      ref={messageRef}
      sender="assistant"
      data-turn-id={turnId}
      avatar={<HarnessAvatar harness={agentId ?? agentLabel} label={agentLabel} size="md" />}
      name={agentLabel}
      metadata={
        !isLive ? (
          <ChatMessageMetadata
            timestamp={meta.at ? <Timestamp value={meta.at} format="time" /> : undefined}
            status={meta.stopReason === "error" ? "error" : undefined}
            footer={
              <HStack gap={1} align="center" wrap="wrap">
                <ResponseSpeechControl
                  replyKey={`${sessionKey ?? "live"}:${block.id}`}
                  rawReplyMarkdown={text}
                  highlightRootRef={messageRef}
                />
                {text && <CopyReplyButton text={text} />}
                {text && details && (
                  <Text type="supporting" color="secondary" maxLines={1} hasTruncateTooltip>
                    {details}
                  </Text>
                )}
              </HStack>
            }
          />
        ) : undefined
      }
    >
      {isActivelyWorking && <AssistantWorkingRow label="Working" />}
      {segments.map((segment) => (
        <ReplySegment
          key={segment.id}
          segment={segment}
          toolCalls={toolCalls}
          isLive={isLive}
          isTrailing={segment.id === lastSegmentId}
          isStreaming={isLive && segment.id === lastAgentPartId}
          isReadonly={isReadonly}
          stopReason={effectiveStopReason}
          executionContext={executionContext}
          animatedLayout={animatedLayout}
          onRespond={onRespond}
          onRespondQuestion={onRespondQuestion}
          onInspectChildSession={onInspectChildSession}
        />
      ))}
    </ChatMessage>
  );
});

const MIN_WIDTH_ZERO_STYLE = { minWidth: 0, maxWidth: "100%" } as const;

interface UserMessageContentProps {
  text: string;
  images?: TurnImage[];
  animatedLayout: AnimatedLayout;
}

/**
 * Renders a user bubble's contents, collapsing any injected system-like context blocks
 * into a compact per-message disclosure bar at the top of the bubble while keeping the
 * user's own prompt text clean.
 */
const UserMessageContent = memo(function UserMessageContent({
  text,
  images,
  animatedLayout,
}: UserMessageContentProps) {
  const parsed = useMemo(() => parseInjectedContext(text), [text]);
  const hasContexts = parsed.contexts.length > 0;
  const hasImages = Boolean(images && images.length > 0);
  const hasUserText = parsed.userText.trim().length > 0;

  if (!hasContexts && !hasImages) {
    return <AgentMarkdown density="compact">{parsed.userText}</AgentMarkdown>;
  }

  return (
    <VStack gap={2} style={MIN_WIDTH_ZERO_STYLE}>
      {hasContexts && (
        <VStack gap={1} style={MIN_WIDTH_ZERO_STYLE}>
          {parsed.contexts.map((context, index) => (
            <InjectedContextDisclosure
              key={`${context.label}-${index}`}
              context={context}
              animatedLayout={animatedLayout}
            />
          ))}
        </VStack>
      )}
      {hasImages && <MessageImages images={images!} />}
      {hasUserText && <AgentMarkdown density="compact">{parsed.userText}</AgentMarkdown>}
    </VStack>
  );
});

function InjectedContextDisclosure({
  context,
  animatedLayout,
}: {
  context: InjectedContextBlock;
  animatedLayout: AnimatedLayout;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerLabel = context.summary ? `${context.label} · ${context.summary}` : context.label;
  return (
    <VStack gap={0} className="sk-injected-context" data-injected-context="">
      <Collapsible
        isOpen={isOpen}
        onOpenChange={setIsOpen}
        chevronPosition="start"
        animatedLayout={animatedLayout}
        trigger={
          <HStack gap={1.5} align="center" style={MIN_WIDTH_ZERO_STYLE}>
            <Icon icon={FileCode2} size="xsm" color="secondary" />
            <Text size="xsm" color="secondary" maxLines={1} hasTruncateTooltip>
              {triggerLabel}
            </Text>
          </HStack>
        }
      >
        {isOpen && (
          <VStack gap={0} className="sk-injected-context-body">
            <Text size="xsm" color="secondary" display="block">
              {context.content}
            </Text>
          </VStack>
        )}
      </Collapsible>
    </VStack>
  );
}

interface ReplySegmentProps {
  segment: AssistantRenderSegment;
  toolCalls: Readonly<Record<string, ToolCallFields>>;
  isLive: boolean;
  isTrailing: boolean;
  isStreaming: boolean;
  isReadonly: boolean;
  stopReason?: StopReason;
  executionContext?: ToolExecutionContext;
  animatedLayout: AnimatedLayout;
  onRespond: (requestId: string, optionId: string | null) => void;
  onRespondQuestion: RespondToQuestion;
  onInspectChildSession?: (childSessionId: string) => void;
}

const ReplySegment = memo(function ReplySegment({
  segment,
  toolCalls,
  isLive,
  isTrailing,
  isStreaming,
  isReadonly,
  stopReason,
  executionContext,
  animatedLayout,
  onRespond,
  onRespondQuestion,
  onInspectChildSession,
}: ReplySegmentProps) {
  switch (segment.kind) {
    case "agent":
      return (
        <ChatMessageBubble variant="ghost" width="100%" data-agent-speech-content="true">
          <AgentMarkdown isStreaming={isStreaming}>{segment.text}</AgentMarkdown>
        </ChatMessageBubble>
      );
    case "activity":
      return (
        <ChatMessageBubble variant="ghost" width="100%">
          <ActivityGroup
            id={segment.id}
            steps={segment.steps}
            toolCalls={toolCalls}
            isLive={isLive}
            isTrailing={isTrailing}
            stopReason={stopReason}
            executionContext={executionContext}
            animatedLayout={animatedLayout}
            onInspectChildSession={onInspectChildSession}
          />
        </ChatMessageBubble>
      );
    case "permission":
      return (
        <PermissionCard
          item={segment}
          toolCallRecord={toolCalls[segment.toolCall.toolCallId]}
          executionContext={executionContext}
          isReadonly={isReadonly}
          animatedLayout={animatedLayout}
          onRespond={onRespond}
        />
      );
    case "question":
      return (
        <QuestionCard
          item={segment}
          isReadonly={isReadonly}
          animatedLayout={animatedLayout}
          onRespond={onRespondQuestion}
        />
      );
  }
});

function CopyReplyButton({ text }: { text: string }) {
  const [isCopied, setIsCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
    });
  };
  return (
    <IconButton
      label={isCopied ? "Copied reply" : "Copy reply"}
      tooltip={isCopied ? "Copied" : "Copy reply"}
      size="sm"
      variant="ghost"
      icon={<Icon icon={isCopied ? Check : Copy} size="xsm" />}
      onClick={copy}
    />
  );
}
