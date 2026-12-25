import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { ChatLayout } from "@astryxdesign/core/Chat";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Bot, PanelRightClose, Plus, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { formatTooltipWithShortcut } from "../../panel-shortcuts/panel-shortcut-bindings";
import { GatewayOffline } from "../agent/agent-chat-page";
import { AgentComposer } from "../agent/agent-composer";
import { ChatScrollButton } from "../agent/chat-scroll-button";
import { ConversationView } from "../agent/conversation-view";
import type { FileMention } from "../agent/file-mentions";
import { HarnessLogo } from "../agent/harness-logo";
import { EndedSessionBanner, SessionList, sessionTitle } from "../agent/session-list";
import type { AgentChatController } from "../agent/use-agent-chat";

const CHAT_FILL = { flex: 1, minHeight: 0 } as const;

const IDE_AGENT_STARTERS = [
  "Summarize the current uncommitted changes and flag any risks",
  "Review the active file for edge cases, bugs, or missing validation",
  "Suggest focused unit tests for the changed files",
] as const;

export interface IdeAgentPanelProps {
  projectId: string;
  activeFile: string | null;
  hasGateway: boolean;
  chat: AgentChatController;
  fileMentions: FileMention[];
  isReadonly: boolean;
  focusTrigger: number;
  onCollapse: () => void;
}

export function IdeAgentPanel({
  projectId,
  activeFile,
  hasGateway,
  chat,
  fileMentions,
  isReadonly,
  focusTrigger,
  onCollapse,
}: IdeAgentPanelProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (focusTrigger === 0) return;
    const raf = window.requestAnimationFrame(() => {
      const root = panelRef.current;
      if (!root) return;
      const input = root.querySelector<HTMLTextAreaElement | HTMLElement>(
        "textarea, [contenteditable='true']",
      );
      if (!input) return;
      input.focus();
      if (input instanceof HTMLTextAreaElement) {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      } else if (input.isContentEditable) {
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(input);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [focusTrigger]);

  const headerTitle =
    (chat.chats.activeSession && sessionTitle(chat.chats.activeSession)) || `${projectId} Agent`;

  return (
    <div ref={panelRef} style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <HStack paddingInline={3} paddingBlock={2} gap={1.5} align="center" justify="between">
        <HStack gap={1.5} align="center" style={{ minWidth: 0 }}>
          <Icon icon={Bot} size="xsm" color="secondary" />
          <Text type="supporting" weight="semibold" maxLines={1}>
            {headerTitle}
          </Text>
        </HStack>
        <HStack gap={1} align="center">
          {hasGateway && !chat.isOffline && (
            <>
              <SessionList {...chat.sessionList} />
              <Button
                label="New chat"
                size="sm"
                variant="secondary"
                icon={<Icon icon={Plus} size="xsm" />}
                onClick={() => void chat.startNewChat()}
              />
            </>
          )}
          <IconButton
            label="Collapse Agent panel"
            tooltip={formatTooltipWithShortcut("Collapse Agent panel", "toggle-right-panel")}
            size="sm"
            variant="ghost"
            icon={<Icon icon={PanelRightClose} size="xsm" />}
            onClick={onCollapse}
          />
        </HStack>
      </HStack>
      <Divider />

      <StackItem size="fill" isScrollable={false}>
        {!hasGateway ? (
          <Center height="100%" padding={4}>
            <EmptyState
              isCompact
              headingLevel={3}
              icon={<Icon icon={Bot} size="md" color="secondary" />}
              title="Agent unavailable"
              description="Connect to the Spec Kit ACP gateway to chat with an agent from the IDE."
            />
          </Center>
        ) : chat.isOffline ? (
          <GatewayOffline
            isCompact
            message={chat.chats.gatewayError ?? "ACP gateway is unreachable."}
            onRetry={() => void chat.chats.refresh()}
          />
        ) : (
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
                    <Banner
                      status="error"
                      title="Agent stopped"
                      description={chat.live.transcript.statusMessage}
                    />
                  )}
                  <AgentComposer
                    draftStore={chat.draftStore}
                    dictationContextKey={`${projectId}:${chat.chats.activeSessionId ?? "new"}`}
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
                        Select lines in any file or diff and click Ask Agent to send code context straight into this
                        composer. The IDE refreshes automatically after each turn.
                      </Text>
                      {activeFile && (
                        <Text type="supporting" color="secondary">
                          Active file: <code>{activeFile}</code>
                        </Text>
                      )}
                    </VStack>
                    <VStack gap={1}>
                      <Text type="supporting" weight="semibold" color="secondary">
                        Start with
                      </Text>
                      <List density="compact">
                        {IDE_AGENT_STARTERS.map((suggestion) => (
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
        )}
      </StackItem>
    </div>
  );
}
