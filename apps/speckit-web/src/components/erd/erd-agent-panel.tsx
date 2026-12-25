import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { ChatComposerDrawer, ChatLayout } from "@astryxdesign/core/Chat";
import { Divider } from "@astryxdesign/core/Divider";
import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserErdClient,
  CanonicalSchemaDocument,
  ChangeProposalDocument,
  ErdConversationScope,
  SchemaMutationOp,
  SubDiagramDocument,
} from "@speckit-studio/client/browser";
import {
  Bot,
  Database,
  Layers,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Table2,
  Trash2,
} from "lucide-react";
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { wrapInjectedContext } from "../../acp/injected-context";
import { type ChatWidth, formatError } from "../../api";
import { AgentComposer } from "../agent/agent-composer";
import { AgentPlan } from "../agent/agent-plan";
import { ChatScrollButton } from "../agent/chat-scroll-button";
import { ConversationView } from "../agent/conversation-view";
import { HarnessLogo } from "../agent/harness-logo";
import { EndedSessionBanner } from "../agent/session-list";
import { useAgentChat } from "../agent/use-agent-chat";
import { ErdProposalReview } from "./erd-proposal-review";
import { useErdConversations } from "./use-erd-conversations";

export type ErdContextScope = ErdConversationScope;
const EMPTY_MENTIONS: never[] = [];

export interface ParsedFencedProposal {
  title: string;
  rationale: string;
  operations: SchemaMutationOp[];
}

export const ERD_PROMPT_STARTERS = [
  {
    id: "design_domain",
    label: "Design New Domain",
    prompt:
      "Design a production-ready business domain with normalized tables, primary keys, foreign-key relationships, and indexes. Propose the changes using erd_propose_changes (or an ```erd-proposal JSON block).",
  },
  {
    id: "extend_entities",
    label: "Add / Modify Entities",
    prompt:
      "Extend the entities in scope with audit fields, status tracking, and missing relationships without duplicating existing tables. Submit via erd_propose_changes.",
  },
  {
    id: "audit_quality",
    label: "Audit Production Readiness",
    prompt:
      "Review the schema in scope for missing primary keys, unindexed foreign keys, normalization issues, and naming consistency. Cite tables using [[table:name]] and propose fixes.",
  },
  {
    id: "impact_analysis",
    label: "Impact Analysis",
    prompt:
      "Analyze all downstream tables, relationships, and indexes affected if we refactor the selected table. Cite every impacted table using [[table:name]].",
  },
  {
    id: "slice_diagram",
    label: "Slice Focused Sub-Diagram",
    prompt:
      "Create a focused sub-diagram grouping the most tightly connected entities for this domain or cross-cutting concern using create_sub_diagram in erd_propose_changes.",
  },
] as const;

/** Extracts fenced ```erd-proposal JSON blocks from assistant replies (zero-MCP fallback). */
export function extractFencedProposals(markdown: string): {
  proposals: ParsedFencedProposal[];
  parseError: string | null;
} {
  const regex = /```erd-proposal\s*\n([\s\S]*?)```/gi;
  const proposals: ParsedFencedProposal[] = [];
  let parseError: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    try {
      const parsed = JSON.parse(match[1]!) as Partial<ParsedFencedProposal>;
      if (!parsed.title || !Array.isArray(parsed.operations) || parsed.operations.length === 0) {
        parseError = "erd-proposal block must include non-empty title and operations array.";
        continue;
      }
      proposals.push({
        title: parsed.title,
        rationale: parsed.rationale ?? "",
        operations: parsed.operations,
      });
    } catch (e) {
      parseError = `Malformed erd-proposal JSON: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { proposals, parseError };
}

export interface ErdAgentPanelProps {
  client: BrowserErdClient;
  gateway: AcpGatewayClient | null;
  projectId: string;
  projectName?: string;
  schema: CanonicalSchemaDocument;
  activeDiagram: SubDiagramDocument | null;
  selectedTableId: string | null;
  proposals: ChangeProposalDocument[];
  /** Conversation ID or "new" requested by route/sidebar. */
  requestedConversationId?: string;
  /** "center" renders the spacious main-body conversation like AgentChatPage; "sidebar" fits the right inspector. */
  layout?: "sidebar" | "center";
  /** Matches normal project AgentChatPage column width setting when layout="center". */
  chatWidth?: ChatWidth;
  isReadonly: boolean;
  isAutoTitleEnabled?: boolean;
  onToggleLayout?: () => void;
  onProposalsChanged: () => Promise<void>;
  onConversationsChanged?: () => void;
  onSelectConversationRoute?: (conversationId: string | undefined) => void;
  onApplyProposal: (proposalId: string, selectedIndexes: number[], confirmDestructive: boolean) => Promise<void>;
  onRejectProposal: (proposalId: string) => Promise<void>;
}

export function isAwaitingErdConversationLoad(input: {
  requestedConversationId?: string;
  isLoadingConversations: boolean;
  isRestoringHarness: boolean;
  isLoadingHistory: boolean;
  hasGateway: boolean;
  targetGatewaySessionId: string | null;
  activeGatewaySessionId: string | null;
}): boolean {
  if (input.isLoadingHistory || input.isRestoringHarness) return true;
  if (input.requestedConversationId === "new") return false;
  if (input.isLoadingConversations) return true;
  if (
    input.hasGateway &&
    input.targetGatewaySessionId &&
    input.activeGatewaySessionId !== input.targetGatewaySessionId
  ) {
    return true;
  }
  return false;
}

const NEW_CHAT_VALUE = "__new__";
const HEADER_DIVIDER_STYLE: CSSProperties = {
  alignSelf: "center",
  height: "var(--spacing-4)",
};

export function ErdAgentPanel(props: ErdAgentPanelProps) {
  const [scope, setScope] = useState<ErdContextScope>(props.selectedTableId ? "selected_table" : "active_diagram");
  const [showProposals, setShowProposals] = useState(true);
  const [stageError, setStageError] = useState<string | null>(null);
  const restoredAttemptedRef = useRef<Set<string>>(new Set());

  const convs = useErdConversations({
    client: props.client,
    gateway: props.gateway,
    projectId: props.projectId,
    requestedConversationId: props.requestedConversationId,
    onConversationsChanged: props.onConversationsChanged,
    onSelectConversationRoute: props.onSelectConversationRoute,
  });

  // Sync scope default when switching saved conversations
  useEffect(() => {
    if (convs.activeConversation?.defaultScope) {
      setScope(convs.activeConversation.defaultScope);
    }
  }, [convs.activeConversation?.id, convs.activeConversation?.defaultScope]);

  const selectedTable = props.schema.tables.find((t) => t.id === props.selectedTableId) ?? null;

  const scopeSummary = useMemo(() => {
    if (scope === "selected_table" && selectedTable) {
      return `Table "${selectedTable.name}" + 1-hop`;
    }
    if (scope === "active_diagram" && props.activeDiagram) {
      return `Diagram "${props.activeDiagram.name}" (${props.activeDiagram.nodes.length} tables)`;
    }
    return `Project (${props.schema.tables.length} tables, ${props.schema.domains.length} domains)`;
  }, [scope, selectedTable, props.activeDiagram, props.schema.tables.length, props.schema.domains.length]);

  const transformPrompt = useCallback(
    (userText: string) => {
      const convTag = convs.activeConversationId ? ` | Conversation: ${convs.activeConversationId}` : "";
      const contextBody = [
        `[ERD Context Scope: ${scopeSummary} | Project: ${props.projectId}${convTag} | Revision: ${props.schema.revision}]`,
        `Before proposing schema edits, read MCP skill resources skill://erd-schema-designer/SKILL.md and skill://erd-schema-designer/references/operations-schema.md for the exact SchemaMutationOp format and validation rules.`,
        `Use MCP tools (erd_get_summary, erd_search_schema, erd_get_table_neighborhood, erd_list_diagnostics, erd_propose_changes) or read catalog-summary.json & domains/*.json.`,
        `Never edit schema directly; submit schema edits via erd_propose_changes (pass projectId="${props.projectId}"${convs.activeConversationId ? ` and conversationId="${convs.activeConversationId}"` : ""}) or an \`\`\`erd-proposal JSON block. Cite tables as [[table:name]].`,
      ].join("\n");
      return wrapInjectedContext(
        {
          label: "ERD Context",
          summary: `${scopeSummary} · Rev ${props.schema.revision}`,
          content: contextBody,
        },
        userText,
      );
    },
    [scopeSummary, props.projectId, props.schema.revision, convs.activeConversationId],
  );

  const targetGatewaySessionId = convs.activeConversation?.gatewaySessionId ?? null;

  const chat = useAgentChat({
    gateway: props.gateway,
    projectId: `erd:${props.projectId}`,
    isGroup: true,
    initialSessionId: targetGatewaySessionId,
    isReadonly: props.isReadonly,
    isAutoTitleEnabled: props.isAutoTitleEnabled ?? true,
    transformPrompt,
    onSessionSynced: (summary) => {
      void convs.syncGatewaySession(summary, scope);
    },
    onTurnFinished: () => {
      void props.onProposalsChanged();
      void convs.refresh();
    },
  });

  // Switch active gateway session whenever the user picks a different persisted conversation
  useEffect(() => {
    if (convs.isLoading) return;
    if (!convs.activeConversation) {
      if (chat.chats.activeSessionId !== null) {
        chat.chats.setActiveSessionId(null);
      }
      return;
    }

    const wantedId = convs.activeConversation.gatewaySessionId;
    if (!wantedId) {
      if (chat.chats.activeSessionId !== null) chat.chats.setActiveSessionId(null);
      return;
    }

    const knownInGateway = chat.chats.sessions.some((s) => s.id === wantedId);
    if (knownInGateway) {
      if (chat.chats.activeSessionId !== wantedId) {
        chat.chats.setActiveSessionId(wantedId);
      }
      return;
    }

    // If gateway loaded agents/sessions and doesn't have `wantedId`, attempt direct restore from saved `harnessSessionId`
    if (
      props.gateway &&
      chat.chats.agents.length > 0 &&
      convs.activeConversation.harnessSessionId &&
      convs.activeConversation.agentId &&
      !restoredAttemptedRef.current.has(convs.activeConversation.id)
    ) {
      restoredAttemptedRef.current.add(convs.activeConversation.id);
      void convs.restoreMissingHarnessSession(convs.activeConversation).then((restoredGwId) => {
        if (restoredGwId) {
          void chat.chats.refresh().then(() => chat.chats.setActiveSessionId(restoredGwId));
        }
      });
    } else if (chat.chats.activeSessionId !== wantedId) {
      chat.chats.setActiveSessionId(wantedId);
    }
  }, [
    convs.isLoading,
    convs.activeConversation?.id,
    convs.activeConversation?.gatewaySessionId,
    convs.activeConversation?.harnessSessionId,
    convs.activeConversation?.agentId,
    chat.chats.agents.length,
    chat.chats.sessions,
    chat.chats.activeSessionId,
    props.gateway,
  ]);

  // Extract fallback fenced proposals from assistant replies in the live transcript
  const { latestFencedProposals, fencedParseError } = useMemo(() => {
    const assistantTexts = chat.live.transcript.items
      .filter((item): item is Extract<typeof item, { kind: "agent" }> => item.kind === "agent")
      .map((item) => item.text);
    const lastText = assistantTexts[assistantTexts.length - 1] ?? "";
    const fenced = extractFencedProposals(lastText);
    return {
      latestFencedProposals: fenced.proposals,
      fencedParseError: fenced.parseError,
    };
  }, [chat.live.transcript.items]);

  const handleStageFencedProposal = async (proposal: ParsedFencedProposal) => {
    setStageError(null);
    try {
      await props.client.stageErdProposal(props.projectId, {
        title: proposal.title,
        rationale: proposal.rationale,
        conversationId: convs.activeConversationId,
        sessionId: chat.chats.activeSessionId,
        source: "chat_block",
        operations: proposal.operations,
      });
      await props.onProposalsChanged();
    } catch (e) {
      setStageError(formatError(e));
    }
  };

  const pendingProposals = props.proposals.filter((p) => p.status === "pending");
  const prevPendingCountRef = useRef(pendingProposals.length);
  useEffect(() => {
    if (pendingProposals.length > prevPendingCountRef.current) {
      setShowProposals(true);
    }
    prevPendingCountRef.current = pendingProposals.length;
  }, [pendingProposals.length]);

  const proposalDrawer =
    pendingProposals.length > 0 ? (
      <ChatComposerDrawer
        count={pendingProposals.length}
        label={pendingProposals.length === 1 ? "Pending change proposal" : "Pending change proposals"}
        isCollapsed={!showProposals}
        onCollapsedChange={(collapsed) => setShowProposals(!collapsed)}
      >
        <ScrollableArea
          label="Pending change proposals"
          axis="block"
          overscroll="contain"
          width="100%"
          style={{ maxHeight: "min(360px, 42vh)" }}
        >
          <ErdProposalReview
            proposals={pendingProposals}
            isReadonly={props.isReadonly}
            variant="embedded"
            onApply={props.onApplyProposal}
            onReject={props.onRejectProposal}
          />
        </ScrollableArea>
      </ChatComposerDrawer>
    ) : undefined;
  const selectorOptions = useMemo(
    () => [
      { value: NEW_CHAT_VALUE, label: "New Chat" },
      ...convs.conversations.map((c) => ({
        value: c.id,
        label: c.title || "Untitled Chat",
      })),
    ],
    [convs.conversations],
  );

  const handleSelectFromDropdown = (val: string | undefined) => {
    if (!val || val === NEW_CHAT_VALUE) {
      chat.startNewChat();
      convs.startNewConversation();
    } else {
      convs.selectConversation(val);
    }
  };

  const handleRenameActive = () => {
    if (!convs.activeConversation || props.isReadonly) return;
    const next = window.prompt("Rename conversation", convs.activeConversation.title);
    if (next?.trim()) {
      void convs.renameConversation(convs.activeConversation.id, next.trim());
    }
  };

  const handleDeleteActive = () => {
    if (!convs.activeConversation || props.isReadonly) return;
    if (!window.confirm(`Delete conversation "${convs.activeConversation.title}"?`)) return;
    chat.startNewChat();
    void convs.deleteConversation(convs.activeConversation.id);
  };

  const harnessShortId = convs.activeConversation?.harnessSessionId
    ? convs.activeConversation.harnessSessionId.slice(0, 12)
    : null;

  const scopeIcon =
    scope === "selected_table" && selectedTable
      ? Table2
      : scope === "active_diagram" && props.activeDiagram
        ? Layers
        : Database;

  const conversationMenuItems: DropdownMenuOption[] = [
    {
      label: "Rename conversation",
      icon: <Icon icon={Pencil} size="sm" />,
      onClick: handleRenameActive,
    },
    { type: "divider" },
    {
      label: "Delete conversation",
      variant: "destructive",
      icon: <Icon icon={Trash2} size="sm" />,
      onClick: handleDeleteActive,
    },
  ];

  const starterMenuItems: DropdownMenuOption[] = ERD_PROMPT_STARTERS.map((s) => ({
    id: s.id,
    label: s.label,
    icon: <Icon icon={Sparkles} size="sm" color="secondary" />,
    isDisabled: props.isReadonly || chat.isDisabled,
    onClick: () => chat.setDraft(s.prompt),
  }));

  const isCenterLayout = props.layout === "center";
  const chatWidth = props.chatWidth ?? "default";
  const chatDensity = isCenterLayout && chatWidth === "default" ? "spacious" : "balanced";
  const chatClassName = isCenterLayout && chatWidth === "wide" ? "sk-chat-wide" : undefined;
  const projectDisplayName = props.projectName ?? props.projectId;
  const isSwitchingGatewaySession = Boolean(
    props.gateway &&
      targetGatewaySessionId &&
      chat.chats.activeSessionId !== targetGatewaySessionId,
  );
  const isAwaitingConversation = isAwaitingErdConversationLoad({
    requestedConversationId: props.requestedConversationId,
    isLoadingConversations: convs.isLoading,
    isRestoringHarness: convs.isRestoringHarness,
    isLoadingHistory: chat.live.isLoadingHistory,
    hasGateway: Boolean(props.gateway),
    targetGatewaySessionId,
    activeGatewaySessionId: chat.chats.activeSessionId,
  });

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

  return (
    <VStack gap={0} style={{ height: "100%", minHeight: 0 }}>
      {/* Conversation & Context Header */}
      {isCenterLayout ? (
        <Toolbar
          label="ERD AI conversation controls"
          size="sm"
          gap={2}
          variant="section"
          dividers={["bottom"]}
          startContent={
            <HStack gap={1.5} align="center">
              <Selector
                label="Conversation"
                isLabelHidden
                size="sm"
                variant="ghost"
                width={220}
                startIcon={<Icon icon={MessageSquare} size="sm" color="secondary" />}
                value={convs.activeConversationId ?? NEW_CHAT_VALUE}
                onChange={handleSelectFromDropdown}
                options={selectorOptions}
              />
              <IconButton
                label="New conversation"
                tooltip="Start a new schema agent conversation"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Plus} size="sm" />}
                isDisabled={props.isReadonly}
                onClick={() => {
                  chat.startNewChat();
                  convs.startNewConversation();
                }}
              />
              {convs.activeConversation && !props.isReadonly && (
                <DropdownMenu
                  items={conversationMenuItems}
                  hasChevron={false}
                  alignment="start"
                  button={{
                    label: "Conversation actions",
                    isIconOnly: true,
                    size: "sm" as const,
                    variant: "ghost" as const,
                    icon: <Icon icon={MoreHorizontal} size="sm" />,
                  }}
                />
              )}
              <Divider orientation="vertical" style={HEADER_DIVIDER_STYLE} />
              <HStack gap={1} align="center">
                <Icon icon={scopeIcon} size="xsm" color="secondary" />
                <Text type="supporting" size="xsm" maxLines={1}>
                  {scopeSummary}
                </Text>
              </HStack>
            </HStack>
          }
          endContent={
            <HStack gap={1.5} align="center">
              <SegmentedControl
                label="ERD AI context scope"
                size="sm"
                value={scope}
                onChange={(v) => setScope(v as ErdContextScope)}
              >
                <SegmentedControlItem value="selected_table" label="Table" isDisabled={!selectedTable} />
                <SegmentedControlItem value="active_diagram" label="Sub-Diagram" isDisabled={!props.activeDiagram} />
                <SegmentedControlItem value="project_summary" label="Project" />
              </SegmentedControl>
              {pendingProposals.length > 0 && (
                <Button
                  label={`Proposals (${pendingProposals.length})`}
                  size="sm"
                  variant="secondary"
                  icon={<Icon icon={Sparkles} size="sm" />}
                  onClick={() => setShowProposals((v) => !v)}
                />
              )}
              <DropdownMenu
                items={starterMenuItems}
                alignment="end"
                button={{
                  label: "Starters",
                  size: "sm",
                  variant: "ghost",
                  icon: <Icon icon={Sparkles} size="sm" />,
                }}
              />
              {props.onToggleLayout && (
                <IconButton
                  label="Dock AI Agent in right sidebar"
                  tooltip="Dock in sidebar beside Canvas"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={PanelRight} size="sm" />}
                  onClick={props.onToggleLayout}
                />
              )}
            </HStack>
          }
        />
      ) : (
      <Section variant="transparent" paddingInline={4} paddingBlock={3} dividers={["bottom"]}>
        <VStack gap={2}>
          {/* Row 1: Conversation switcher + actions */}
          <HStack gap={1.5} align="center" justify="between">
            <div style={{ flex: 1, minWidth: 0 }}>
              <Selector
                label="Conversation"
                isLabelHidden
                size="sm"
                width="100%"
                startIcon={<Icon icon={MessageSquare} size="sm" color="secondary" />}
                value={convs.activeConversationId ?? NEW_CHAT_VALUE}
                onChange={handleSelectFromDropdown}
                options={selectorOptions}
              />
            </div>
            <HStack gap={1} align="center">
              <IconButton
                label="New conversation"
                tooltip="Start a new schema agent conversation"
                size="sm"
                variant="secondary"
                icon={<Icon icon={Plus} size="sm" />}
                isDisabled={props.isReadonly}
                onClick={() => {
                  chat.startNewChat();
                  convs.startNewConversation();
                }}
              />
              {props.onToggleLayout && (
                <IconButton
                  label="Expand AI Agent to center"
                  tooltip="Open conversation in center view"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Maximize2} size="sm" />}
                  onClick={props.onToggleLayout}
                />
              )}
              {convs.activeConversation && !props.isReadonly && (
                <DropdownMenu
                  items={conversationMenuItems}
                  hasChevron={false}
                  alignment="end"
                  button={{
                    label: "Conversation actions",
                    isIconOnly: true,
                    size: "sm" as const,
                    variant: "ghost" as const,
                    icon: <Icon icon={MoreHorizontal} size="sm" />,
                  }}
                />
              )}
            </HStack>
          </HStack>

          {/* Row 2: Full-width Context Scope control */}
          <SegmentedControl
            label="ERD AI context scope"
            size="sm"
            layout="fill"
            value={scope}
            onChange={(v) => setScope(v as ErdContextScope)}
          >
            <SegmentedControlItem value="selected_table" label="Selected Table" isDisabled={!selectedTable} />
            <SegmentedControlItem value="active_diagram" label="Sub-Diagram" isDisabled={!props.activeDiagram} />
            <SegmentedControlItem value="project_summary" label="Project Summary" />
          </SegmentedControl>

          {/* Row 3: Calm scope & session metadata + Starters menu / Proposals toggle */}
          <HStack gap={2} align="center" justify="between">
            <VStack gap={0.5} style={{ flex: 1, minWidth: 0 }}>
              <HStack gap={1.5} align="center">
                <Icon icon={scopeIcon} size="xsm" color="secondary" />
                <Text type="supporting" size="xsm" maxLines={1}>
                  {scopeSummary}
                </Text>
              </HStack>
              {harnessShortId && (
                <Text type="supporting" size="2xs" hasTabularNumbers maxLines={1}>
                  {`${convs.activeConversation?.agentLabel ?? "Harness"} · ${harnessShortId}`}
                </Text>
              )}
            </VStack>
            <HStack gap={1} align="center">
              {pendingProposals.length > 0 && (
                <Button
                  label={`Proposals (${pendingProposals.length})`}
                  size="sm"
                  variant="secondary"
                  icon={<Icon icon={Sparkles} size="sm" />}
                  onClick={() => setShowProposals((v) => !v)}
                />
              )}
              <DropdownMenu
                items={starterMenuItems}
                alignment="end"
                button={{
                  label: "Starters",
                  size: "sm",
                  variant: "ghost",
                  icon: <Icon icon={Sparkles} size="sm" />,
                }}
              />
            </HStack>
          </HStack>
        </VStack>
      </Section>
      )}

      {/* Rich Conversation View + Docked Studio AgentComposer */}
      <div className="sk-chat-workspace-stage" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <ChatLayout
          density={chatDensity}
          className={chatClassName}
          style={{ flex: 1, minHeight: 0 }}
          scrollButton={
            <ChatScrollButton sessionKey={chat.chats.activeSessionId} transcript={chat.live.transcript} />
          }
          composer={
            <VStack gap={2}>
              {convs.error && (
                <Banner status="error" title="ERD conversation error" description={convs.error} onDismiss={convs.dismissError} />
              )}
              {stageError && (
                <Banner status="error" title="Could not stage proposal" description={stageError} onDismiss={() => setStageError(null)} />
              )}
              {fencedParseError && <Banner status="warning" title="Proposal block parse issue" description={fencedParseError} />}
              {chat.isOffline && (
                <Banner
                  status="warning"
                  title="Agent gateway offline"
                  description={chat.chats.gatewayError ?? "Start speckit-acp to chat with the schema agent."}
                />
              )}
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
              {convs.activeConversation?.harnessSessionId &&
                !chat.chats.activeSessionId &&
                !convs.isRestoringHarness &&
                props.gateway && (
                  <HStack gap={2} align="center" justify="between">
                    <Text size="xsm" color="secondary">
                      Saved harness session ({convs.activeConversation.harnessSessionId.slice(0, 14)}…)
                    </Text>
                    <Button
                      label="Restore Harness Session"
                      size="sm"
                      variant="secondary"
                      icon={<Icon icon={RotateCcw} size="sm" />}
                      isDisabled={props.isReadonly}
                      onClick={() => {
                        if (!convs.activeConversation) return;
                        void convs.restoreMissingHarnessSession(convs.activeConversation).then((gwId) => {
                          if (gwId) void chat.chats.refresh().then(() => chat.chats.setActiveSessionId(gwId));
                        });
                      }}
                    />
                  </HStack>
                )}

              {/* Fenced Proposal Fallback */}
              {!props.isReadonly && latestFencedProposals.length > 0 && (
                <HStack gap={1} wrap="wrap" align="center">
                  {latestFencedProposals.map((fp, idx) => (
                    <Button
                      key={idx}
                      label={`Stage Proposal: ${fp.title}`}
                      size="sm"
                      variant="primary"
                      onClick={() => void handleStageFencedProposal(fp)}
                    />
                  ))}
                </HStack>
              )}

              <AgentPlan plan={chat.live.transcript.plan} />
              {chat.live.transcript.status === "failed" && chat.live.transcript.statusMessage && (
                <Banner status="error" title="Agent stopped" description={chat.live.transcript.statusMessage} />
              )}

              <AgentComposer
                draftStore={chat.draftStore}
                dictationContextKey={`${props.projectId}:${chat.chats.activeSessionId ?? convs.activeConversation?.id ?? "new"}`}
                onSubmit={handleSubmit}
                onStop={handleStop}
                agentLabel={chat.agentLabel}
                status={chat.chats.activeSessionId ? chat.live.transcript.status : null}
                isBusy={chat.live.transcript.isBusy}
                isDisabled={chat.isDisabled || !props.gateway}
                isStarting={chat.chats.isCreating || convs.isRestoringHarness}
                commands={chat.live.transcript.commands}
                mentions={EMPTY_MENTIONS}
                harness={chat.harness}
                attachments={chat.attachments}
                drawer={proposalDrawer}
              />
            </VStack>
          }
          emptyState={
            isAwaitingConversation ? (
              <Center height="100%" padding={isCenterLayout ? 6 : 4}>
                <Spinner
                  size={isCenterLayout ? "lg" : "md"}
                  label={convs.isRestoringHarness ? "Restoring harness session…" : "Loading conversation…"}
                />
              </Center>
            ) : isCenterLayout ? (
              <VStack gap={6} padding={6}>
                <VStack gap={2}>
                  <HStack gap={2} align="center">
                    <HarnessLogo
                      harness={chat.harness.agentId ?? chat.agentLabel}
                      size="lg"
                      fallbackColor="accent"
                    />
                    <Heading level={2} type="display-3">
                      What are we designing in {projectDisplayName}?
                    </Heading>
                  </HStack>
                  <Text color="secondary">
                    {`${chat.agentLabel.charAt(0).toUpperCase()}${chat.agentLabel.slice(1)}`} works with your isolated
                    ERD schema ({scopeSummary}). Every schema edit stages a human-reviewed Change Proposal and saves
                    its harness session to this project.
                  </Text>
                </VStack>
                <VStack gap={2}>
                  <Text weight="semibold">Start with</Text>
                  <HStack gap={2} wrap="wrap">
                    {ERD_PROMPT_STARTERS.map((starter) => (
                      <Token
                        key={starter.id}
                        label={starter.label}
                        icon={<Icon icon={Sparkles} size="xsm" />}
                        onClick={() => chat.setDraft(starter.prompt)}
                      />
                    ))}
                  </HStack>
                </VStack>
              </VStack>
            ) : (
              <Center height="100%" padding={4}>
                <VStack gap={2} align="center" style={{ maxWidth: 320, textAlign: "center" }}>
                  <Icon icon={Bot} size="md" />
                  <Text size="sm" weight="semibold">
                    AI Schema Architect
                  </Text>
                  <Text size="xsm" color="secondary">
                    Ask to design domains, add normalized tables, audit indexes, or slice sub-diagrams. Every edit
                    stages a human-reviewed Change Proposal and saves its harness session to this project.
                  </Text>
                </VStack>
              </Center>
            )
          }
        >
          {chat.hasConversation && !isSwitchingGatewaySession ? (
            <ConversationView
              transcript={chat.live.transcript}
              sessionKey={chat.chats.activeSessionId}
              agentId={chat.harness.agentId}
              agentLabel={chat.agentLabel}
              isReadonly={props.isReadonly}
              isConnecting={chat.isConnecting}
              pendingFirstTurn={chat.pendingFirstTurn}
              executionContext={chat.executionContext}
              onRespond={handleRespond}
              onRespondQuestion={chat.live.respondQuestion}
            />
          ) : null}
        </ChatLayout>
      </div>
    </VStack>
  );
}
