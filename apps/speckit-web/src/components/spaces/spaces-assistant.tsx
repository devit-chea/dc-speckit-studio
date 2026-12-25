import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { ChatLayout } from "@astryxdesign/core/Chat";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Outline, type OutlineItem } from "@astryxdesign/core/Outline";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Section } from "@astryxdesign/core/Section";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Bot, CheckCircle2, Circle, ListChecks, ListTree, Plus, Sparkles } from "lucide-react";
import { useCallback } from "react";
import { GatewayOffline } from "../agent/agent-chat-page";
import { AgentComposer } from "../agent/agent-composer";
import { ChatScrollButton } from "../agent/chat-scroll-button";
import { ConversationView } from "../agent/conversation-view";
import type { FileMention } from "../agent/file-mentions";
import { HarnessLogo } from "../agent/harness-logo";
import type { AgentChatController } from "../agent/use-agent-chat";
import type { SddStatusData } from "../../utils/sdd-status";
import { computeNextRecommendation, STAGES } from "../../utils/stages";
import {
  computeDocumentStats,
  docLeafFilename,
  inferDocLanguage,
  isDirty,
  SPACES_PANE_HEADER_HEIGHT,
  type OpenDocument,
  type TaskItem,
} from "./spaces-docs";
import { EndedSessionBanner, SessionList, sessionTitle } from "../agent/session-list";

const CHAT_FILL = { flex: 1, minHeight: 0 } as const;

export type AssistantView = "outline" | "tasks" | "agent";

interface SpacesAssistantProps {
  view: AssistantView;
  onViewChange: (view: AssistantView) => void;
  activeDocument?: OpenDocument | null;
  outlineItems: OutlineItem[];
  isMarkdown: boolean;
  featureId: string;
  sddStatus: SddStatusData | null;
  tasks: TaskItem[];
  onOpenTasks: () => void;
  hasGateway: boolean;
  agentChat: AgentChatController;
  fileMentions: FileMention[];
  isReadonly: boolean;
}

export function SpacesAssistant(props: SpacesAssistantProps) {
  const doneCount = props.tasks.filter((t) => t.done).length;
  return (
    <VStack height="100%">
      <Section
        variant="transparent"
        height={SPACES_PANE_HEADER_HEIGHT}
        paddingInline={0}
        paddingBlock={0}
        dividers={["bottom"]}
      >
        <VStack height="100%" width="100%" justify="end">
          <TabList
            value={props.view}
            onChange={(v) => props.onViewChange(v as AssistantView)}
            size="md"
            layout="fill"
          >
            <Tab value="outline" label="Outline" icon={<Icon icon={ListTree} size="xsm" />} />
            <Tab
              value="tasks"
              label="Tasks"
              icon={<Icon icon={ListChecks} size="xsm" />}
              endContent={
                props.tasks.length > 0 ? <Badge label={`${doneCount}/${props.tasks.length}`} variant="neutral" /> : undefined
              }
            />
            <Tab
              value="agent"
              label="Agent"
              icon={<Icon icon={Bot} size="xsm" />}
              endContent={props.agentChat.live.transcript.isBusy ? <Badge label="running" variant="info" /> : undefined}
            />
          </TabList>
        </VStack>
      </Section>
      {props.view === "agent" ? (
        <StackItem size="fill" isScrollable={false}>
          <AgentRailView
            featureId={props.featureId}
            sddStatus={props.sddStatus}
            hasGateway={props.hasGateway}
            chat={props.agentChat}
            fileMentions={props.fileMentions}
            isReadonly={props.isReadonly}
          />
        </StackItem>
      ) : (
        <StackItem size="fill" isScrollable>
          <VStack padding={4} gap={4}>
            {props.view === "outline" && (
              <OutlineView
                document={props.activeDocument ?? null}
                items={props.outlineItems}
                isMarkdown={props.isMarkdown}
              />
            )}
            {props.view === "tasks" && (
              <TasksView
                featureId={props.featureId}
                tasks={props.tasks}
                doneCount={doneCount}
                onOpenTasks={props.onOpenTasks}
              />
            )}
          </VStack>
        </StackItem>
      )}
    </VStack>
  );
}

function OutlineView({
  document,
  items,
  isMarkdown,
}: {
  document: OpenDocument | null;
  items: OutlineItem[];
  isMarkdown: boolean;
}) {
  const stats = document ? computeDocumentStats(document.content) : null;
  const lang = document ? inferDocLanguage(document.doc) : null;

  return (
    <VStack gap={4} width="100%">
      {document && stats && lang && (
        <>
          <Collapsible
            defaultIsOpen={false}
            chevronPosition="end"
            trigger={
              <Text type="label" color="secondary">
                Document Properties
              </Text>
            }
          >
            <VStack paddingBlockStart={2} width="100%">
              <MetadataList style={{ gap: "var(--spacing-1) var(--spacing-3)" }}>
                <MetadataListItem label="File">{docLeafFilename(document.doc)}</MetadataListItem>
                <MetadataListItem label="Language">{lang.label}</MetadataListItem>
                <MetadataListItem label="Status">
                  {isDirty(document) ? "Modified" : document.isMissing ? "New file" : "Saved"}
                </MetadataListItem>
                <MetadataListItem label="Lines">
                  <Text type="inherit" hasTabularNumbers>
                    {stats.lines}
                  </Text>
                </MetadataListItem>
                {isMarkdown && (
                  <MetadataListItem label="Words">
                    <Text type="inherit" hasTabularNumbers>
                      {stats.words}
                    </Text>
                  </MetadataListItem>
                )}
                <MetadataListItem label="Size">{stats.byteSize}</MetadataListItem>
                {isMarkdown && (
                  <MetadataListItem label="Headings">
                    <Text type="inherit" hasTabularNumbers>
                      {items.length}
                    </Text>
                  </MetadataListItem>
                )}
              </MetadataList>
            </VStack>
          </Collapsible>
          <Divider />
        </>
      )}

      <VStack gap={2} width="100%">
        <Text type="label" color="secondary">
          Headings
        </Text>
        {items.length === 0 ? (
          <Text type="supporting" color="secondary">
            {isMarkdown ? "Add headings to see an outline." : "Heading outline is available for Markdown documents."}
          </Text>
        ) : (
          <Outline items={items} density="compact" hasScrollOnClick />
        )}
      </VStack>
    </VStack>
  );
}

interface TasksViewProps {
  featureId: string;
  tasks: TaskItem[];
  doneCount: number;
  onOpenTasks: () => void;
}

function TasksView({ featureId, tasks, doneCount, onOpenTasks }: TasksViewProps) {
  if (!featureId || tasks.length === 0) {
    return (
      <EmptyState
        isCompact
        headingLevel={3}
        icon={<Icon icon={ListChecks} size="md" color="secondary" />}
        title="No tasks yet"
        description="Run /speckit.tasks to break the plan into tasks.md."
      />
    );
  }
  const isComplete = doneCount === tasks.length;
  return (
    <VStack gap={3}>
      <HStack justify="between" align="center" gap={2}>
        <Text weight="semibold">{isComplete ? "All tasks done" : `${tasks.length - doneCount} open`}</Text>
        <Button label="Open tasks.md" size="sm" variant="ghost" onClick={onOpenTasks} />
      </HStack>
      <ProgressBar
        label="Task completion"
        isLabelHidden
        value={doneCount}
        max={Math.max(1, tasks.length)}
        hasValueLabel
        formatValueLabel={(v, m) => `${v}/${m}`}
        variant={isComplete ? "success" : "accent"}
      />
      <List density="compact">
        {tasks.map((t) => (
          <ListItem
            key={t.line}
            align="first-line"
            label={
              <Text color={t.done ? "secondary" : "primary"} hasStrikethrough={t.done}>
                {t.id ? `${t.id} ${t.text}` : t.text}
              </Text>
            }
            startContent={
              <Icon
                icon={t.done ? CheckCircle2 : Circle}
                size="xsm"
                color={t.done ? "success" : "secondary"}
                label={t.done ? "Done" : "Open"}
              />
            }
          />
        ))}
      </List>
    </VStack>
  );
}

interface AgentRailViewProps {
  featureId: string;
  sddStatus: SddStatusData | null;
  hasGateway: boolean;
  chat: AgentChatController;
  fileMentions: FileMention[];
  isReadonly: boolean;
}

function AgentRailView({ featureId, sddStatus, hasGateway, chat, fileMentions, isReadonly }: AgentRailViewProps) {
  const handleSubmit = useCallback(() => {
    void chat.submit();
  }, [chat.submit]);
  const handleStop = useCallback(() => {
    void chat.live.cancel();
  }, [chat.live.cancel]);
  const handleRespond = useCallback(
    (requestId: string, optionId: string | null) => {
      void chat.live.respond(requestId, optionId);
    },
    [chat.live.respond],
  );

  if (!hasGateway) {
    return (
      <Center height="100%" padding={4}>
        <EmptyState
          isCompact
          headingLevel={3}
          icon={<Icon icon={Bot} size="md" color="secondary" />}
          title="Agent unavailable"
          description="Connect to a Spec Kit server to chat with an agent."
        />
      </Center>
    );
  }
  if (chat.isOffline) {
    return <GatewayOffline isCompact message={chat.chats.gatewayError!} onRetry={() => void chat.chats.refresh()} />;
  }

  const feature = sddStatus?.features.find((f) => f.id === featureId) ?? sddStatus?.features[0] ?? null;
  const next = computeNextRecommendation(sddStatus, feature);
  const nextStage = STAGES.find((s) => s.id === next.phase);
  const suggestions = [
    ...(nextStage?.starters.slice(0, 2).map((s) => `/speckit.${nextStage.id} ${s}`) ?? []),
    "Review the open document for gaps or ambiguities",
  ];

  return (
    <VStack height="100%">
      <HStack paddingInline={3} paddingBlock={2} gap={1.5} align="center" justify="between">
        <Text type="supporting" color="secondary" maxLines={1}>
          {(chat.chats.activeSession && sessionTitle(chat.chats.activeSession)) || featureId || "Project agent"}
        </Text>
        <HStack gap={1} align="center">
          <SessionList {...chat.sessionList} />
          <Button
            label="New chat"
            size="sm"
            variant="secondary"
            icon={<Icon icon={Plus} size="xsm" />}
            onClick={() => void chat.startNewChat()}
          />
        </HStack>
      </HStack>
      <Divider />
      <StackItem size="fill" isScrollable={false}>
        <VStack height="100%" className="sk-chat-workspace-stage">
          <ChatLayout
            density="compact"
            style={CHAT_FILL}
            scrollButton={
              <ChatScrollButton sessionKey={chat.chats.activeSessionId} transcript={chat.live.transcript} />
            }
            composer={
              <VStack gap={2}>
                {chat.error && (
                  <Banner
                    status="error"
                    title="Agent request failed"
                    description={chat.error}
                    isDismissable
                    onDismiss={chat.dismissError}
                  />
                )}
                {chat.sessionBanner && <EndedSessionBanner {...chat.sessionBanner} />}
                {chat.live.transcript.status === "failed" && chat.live.transcript.statusMessage && (
                  <Banner status="error" title="Agent stopped" description={chat.live.transcript.statusMessage} />
                )}
                <AgentComposer
                  draftStore={chat.draftStore}
                  dictationContextKey={`${featureId}:${chat.chats.activeSessionId ?? "new"}`}
                  value={chat.draftStore ? undefined : chat.draft}
                  onChange={chat.draftStore ? undefined : chat.setDraft}
                  onSubmit={handleSubmit}
                  onStop={handleStop}
                  agentLabel={chat.agentLabel}
                  status={chat.chats.activeSessionId ? chat.live.transcript.status : null}
                  isBusy={chat.live.transcript.isBusy}
                  isDisabled={chat.isDisabled}
                  isStarting={chat.chats.isCreating}
                  commands={chat.live.transcript.commands}
                  mentions={fileMentions}
                  harness={chat.harness}
                  attachments={chat.attachments}
                  isCompact
                  elevation="none"
                />
              </VStack>
            }
            emptyState={
              chat.live.isLoadingHistory ? (
                <Center height="100%" padding={4}>
                  <Spinner size="md" label="Loading conversation…" />
                </Center>
              ) : (
                <VStack width="100%" gap={3} padding={3}>
                  <VStack gap={1}>
                    <HStack gap={1.5} align="center">
                      <HarnessLogo harness={chat.harness.agentId} size="sm" fallbackColor="accent" />
                      <Text weight="semibold">Chat with {chat.agentLabel}</Text>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {featureId ? `Working on ${featureId}. ` : ""}The open document reloads when a turn finishes,
                      unless it has unsaved edits. Type / for commands or @ to mention files.
                    </Text>
                  </VStack>
                  <VStack gap={1}>
                    <Text type="supporting" weight="semibold" color="secondary">
                      Start with
                    </Text>
                    <List density="compact">
                      {suggestions.map((suggestion) => (
                        <ListItem
                          key={suggestion}
                          align="first-line"
                          startContent={<Icon icon={Sparkles} size="xsm" color="secondary" />}
                          label={<Text type="supporting">{suggestion}</Text>}
                          onClick={() => chat.setDraft(suggestion)}
                        />
                      ))}
                    </List>
                  </VStack>
                </VStack>
              )
            }
          >
            {chat.hasConversation ? (
              <ConversationView
                transcript={chat.live.transcript}
                sessionKey={chat.chats.activeSessionId}
                agentId={chat.harness.agentId}
                agentLabel={chat.agentLabel}
                isReadonly={isReadonly}
                isConnecting={chat.isConnecting}
                pendingFirstTurn={chat.pendingFirstTurn}
                executionContext={chat.executionContext}
                density="compact"
                onRespond={handleRespond}
                onRespondQuestion={chat.live.respondQuestion}
              />
            ) : null}
          </ChatLayout>
        </VStack>
      </StackItem>
    </VStack>
  );
}
