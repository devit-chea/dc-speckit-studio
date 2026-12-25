import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Center } from "@astryxdesign/core/Center";
import { ChatComposerDrawer, ChatLayout } from "@astryxdesign/core/Chat";
import { DropdownMenu, type DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ResizeHandle, useResizable } from "@astryxdesign/core/Resizable";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  SYSTEM_PROFILE_MAP,
  type ArchitectureViewDocument,
  type BrowserSystemDesignClient,
  type CanonicalSystemDesignDocument,
  type SdConversationScope,
  type SdProposalDocument,
  type SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import {
  Bot,
  Maximize2,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AcpGatewayClient } from "../../acp/gateway-client";
import { wrapInjectedContext } from "../../acp/injected-context";
import { type ChatWidth, formatError } from "../../api";
import { AgentComposer } from "../agent/agent-composer";
import { ChatScrollButton } from "../agent/chat-scroll-button";
import { ConversationView } from "../agent/conversation-view";
import { HarnessLogo } from "../agent/harness-logo";
import { EndedSessionBanner } from "../agent/session-list";
import { useAgentChat } from "../agent/use-agent-chat";
import { SdProposalReview } from "./sd-proposal-review";
import { useSdConversations } from "./use-sd-conversations";

const EMPTY_MENTIONS: never[] = [];

export interface ParsedFencedSdProposal {
  title: string;
  rationale: string;
  operations: SystemDesignMutationOp[];
}

export const SD_PROMPT_STARTERS = [
  {
    id: "requirements_scope",
    label: "1. Requirements & Scope",
    prompt:
      "Analyze the system goals and define bounded contexts, actors, external systems, and core scope. Stage updates via sd_propose_changes (or a ```system-design-proposal JSON block).",
  },
  {
    id: "nfr_capacity",
    label: "2. NFRs & Capacity Sizing",
    prompt:
      "Define measurable Non-Functional Requirements (latency, availability, throughput, security) and back-of-the-envelope capacity estimates using create_nfr and upsert_capacity_estimate via sd_propose_changes.",
  },
  {
    id: "context_containers",
    label: "3. C4 Context & Containers",
    prompt:
      "Design the L1 System Context and L2 Container architecture (services, gateways, databases, caches, queues) with trust boundaries and protocol-labeled relationships via sd_propose_changes.",
  },
  {
    id: "components",
    label: "4. Component Decomposition",
    prompt:
      "Decompose the selected container into cohesive L3 internal components and interfaces using create_element (kind=component) via sd_propose_changes.",
  },
  {
    id: "runtime_flows",
    label: "5. Runtime Flows",
    prompt:
      "Author step-by-step Runtime Flows covering the primary request path, asynchronous fanout, and failure handling via create_flow in sd_propose_changes.",
  },
  {
    id: "deployment",
    label: "6. Deployment & Scaling",
    prompt:
      "Model production multi-AZ deployment nodes and redundant container placements (eliminating single points of failure) using create_deployment_node and upsert_deployment_placement via sd_propose_changes.",
  },
  {
    id: "threat_bottleneck",
    label: "7. Threat & Bottleneck Audit",
    prompt:
      "Run sd_list_diagnostics and audit trust boundaries, public-to-datastore exposure, circular synchronous dependencies, and scaling bottlenecks. Cite entities with [[element:key]], [[flow:key]], and [[adr:number]], and propose mitigations.",
  },
  {
    id: "draft_adrs",
    label: "8. Draft ADRs",
    prompt:
      "Draft Architecture Decision Records (ADRs) capturing key architectural trade-offs and linking affected elements using create_adr via sd_propose_changes.",
  },
] as const;

export function extractFencedSdProposals(markdown: string): {
  proposals: ParsedFencedSdProposal[];
  parseError: string | null;
} {
  const regex = /```system-design-proposal\s*\n([\s\S]*?)```/gi;
  const proposals: ParsedFencedSdProposal[] = [];
  let parseError: string | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(markdown)) !== null) {
    try {
      const parsed = JSON.parse(match[1]!) as Partial<ParsedFencedSdProposal>;
      if (!parsed.title || !Array.isArray(parsed.operations) || parsed.operations.length === 0) {
        parseError = "system-design-proposal block must include non-empty title and operations array.";
        continue;
      }
      proposals.push({
        title: parsed.title,
        rationale: parsed.rationale ?? "",
        operations: parsed.operations,
      });
    } catch (e) {
      parseError = `Malformed system-design-proposal JSON: ${e instanceof Error ? e.message : String(e)}`;
    }
  }
  return { proposals, parseError };
}

export interface SdCitation {
  kind: "element" | "flow" | "adr";
  ref: string;
}

export function extractSdCitations(markdown: string): SdCitation[] {
  const seen = new Set<string>();
  const citations: SdCitation[] = [];
  const re = /\[\[(element|flow|adr):([^\]]+)\]\]/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(markdown)) !== null) {
    const kind = m[1]!.toLowerCase() as SdCitation["kind"];
    const ref = m[2]!.trim();
    const key = `${kind}:${ref}`;
    if (!seen.has(key)) {
      seen.add(key);
      citations.push({ kind, ref });
    }
  }
  return citations;
}

export interface SdAgentPanelProps {
  client: BrowserSystemDesignClient;
  gateway: AcpGatewayClient | null;
  projectId: string;
  projectName?: string;
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  selectedElementId: string | null;
  proposals: readonly SdProposalDocument[];
  requestedConversationId?: string;
  layout?: "sidebar" | "center";
  chatWidth?: ChatWidth;
  isReadonly: boolean;
  isAutoTitleEnabled?: boolean;
  onToggleLayout?: () => void;
  onProposalsChanged: () => Promise<void>;
  onConversationsChanged?: () => void;
  onSelectConversationRoute?: (conversationId: string | undefined) => void;
  onApplyProposal: (proposalId: string, selectedIndices: number[], confirmDestructive: boolean) => Promise<void>;
  onRejectProposal: (proposalId: string) => Promise<void>;
  onJumpToElement: (elementKeyOrId: string) => void;
  onJumpToFlow: (flowKeyOrId: string) => void;
  onJumpToAdr: () => void;
}

const NEW_CHAT_VALUE = "__new__";

export function SdAgentPanel(props: SdAgentPanelProps) {
  const [scope, setScope] = useState<SdConversationScope>(props.selectedElementId ? "selected_element" : "active_view");
  const [activeConvId, setActiveConvId] = useState<string | null>(
    props.requestedConversationId && props.requestedConversationId !== "new" ? props.requestedConversationId : null,
  );
  const [showProposals, setShowProposals] = useState(true);
  const [stageError, setStageError] = useState<string | null>(null);
  const [unresumableBanner, setUnresumableBanner] = useState<string | null>(null);
  const [dismissedFencedText, setDismissedFencedText] = useState<string | null>(null);
  const attemptedRestoreRef = useRef<Set<string>>(new Set());

  const convs = useSdConversations(props.client, props.projectId, props.onConversationsChanged);

  useEffect(() => {
    if (props.requestedConversationId === "new") {
      setActiveConvId(null);
    } else if (props.requestedConversationId) {
      setActiveConvId(props.requestedConversationId);
    }
  }, [props.requestedConversationId]);

  const activeConv = useMemo(
    () => (activeConvId ? (convs.conversations.find((c) => c.id === activeConvId) ?? null) : null),
    [activeConvId, convs.conversations],
  );

  useEffect(() => {
    if (activeConv?.defaultScope) setScope(activeConv.defaultScope);
  }, [activeConv?.id, activeConv?.defaultScope]);

  const selectedElement = props.model.elements.find((e) => e.id === props.selectedElementId) ?? null;

  const scopeSummary = useMemo(() => {
    if (scope === "selected_element" && selectedElement) {
      return `Element "${selectedElement.name}" (${selectedElement.key}) + neighborhood`;
    }
    if (scope === "active_view" && props.activeView) {
      return `View "${props.activeView.name}" (${props.activeView.viewType})`;
    }
    if (scope === "bounded_context" && props.activeView?.boundedContextId) {
      const bc = props.model.boundedContexts.find((b) => b.id === props.activeView?.boundedContextId);
      return `Bounded Context "${bc?.name ?? "Active"}"`;
    }
    return `Project (${props.model.elements.length} elements, ${props.model.runtimeFlows.length} flows, ${props.model.adrs.length} ADRs)`;
  }, [scope, selectedElement, props.activeView, props.model]);

  const transformPrompt = useCallback(
    (userText: string) => {
      const convTag = activeConvId ? ` | Conversation: ${activeConvId}` : "";
      const activeProfiles = props.model.profiles ?? [];
      const profileLine =
        activeProfiles.length > 0
          ? `Active System Profiles: ${activeProfiles
              .map((p) => `${p} (${SYSTEM_PROFILE_MAP.get(p)?.agentFocusHint ?? ""})`)
              .join("; ")}`
          : `Active System Profiles: general_hybrid (all domains freely supported).`;
      const contextBody = [
        `[System Design Context Scope: ${scopeSummary} | Project: ${props.projectId}${convTag} | Revision: ${props.model.revision}]`,
        profileLine,
        `Read MCP skill resources skill://system-design-studio/SKILL.md and skill://system-design-studio/references/operations-schema.md before staging proposals.`,
        `Use MCP tools (sd_get_summary, sd_search_architecture, sd_get_element_neighborhood, sd_get_flow, sd_list_governance, sd_list_diagnostics, sd_propose_changes) or read architecture-summary.json & governance.json.`,
        `NEVER mutate architecture directly; stage every mutation via sd_propose_changes (pass projectId="${props.projectId}"${activeConvId ? ` and conversationId="${activeConvId}"` : ""}) or a \`\`\`system-design-proposal JSON block. Cite entities as [[element:key]], [[flow:key]], [[adr:number]].`,
      ].join("\n");
      return wrapInjectedContext(
        { label: "System Design Context", summary: `${scopeSummary} · Rev ${props.model.revision}`, content: contextBody },
        userText,
      );
    },
    [scopeSummary, props.projectId, props.model.revision, props.model.profiles, activeConvId],
  );

  const chat = useAgentChat({
    gateway: props.gateway,
    projectId: `sysdesign:${props.projectId}`,
    isGroup: true,
    initialSessionId: activeConv?.gatewaySessionId ?? null,
    isReadonly: props.isReadonly,
    isAutoTitleEnabled: props.isAutoTitleEnabled ?? true,
    transformPrompt,
    onSessionSynced: (summary) => {
      void convs.syncGatewaySession(summary, scope, activeConvId).then((saved) => {
        if (saved && saved.id !== activeConvId) {
          setActiveConvId(saved.id);
          props.onSelectConversationRoute?.(saved.id);
        }
      });
    },
    onTurnFinished: () => {
      void props.onProposalsChanged();
      void convs.refresh();
    },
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

  // Restore saved gateway / harness session when switching persisted conversations
  useEffect(() => {
    setUnresumableBanner(null);
    if (convs.isLoading) return;
    if (!activeConv) {
      if (chat.chats.activeSessionId !== null) chat.chats.setActiveSessionId(null);
      return;
    }
    const wantedGwId = activeConv.gatewaySessionId;
    if (!wantedGwId) {
      if (chat.chats.activeSessionId !== null) chat.chats.setActiveSessionId(null);
      return;
    }
    const known = chat.chats.sessions.some((s) => s.id === wantedGwId);
    if (known) {
      if (chat.chats.activeSessionId !== wantedGwId) chat.chats.setActiveSessionId(wantedGwId);
      return;
    }
    if (props.gateway && activeConv.harnessSessionId && activeConv.agentId && !attemptedRestoreRef.current.has(activeConv.id)) {
      attemptedRestoreRef.current.add(activeConv.id);
      const gw = props.gateway;
      void (async () => {
        try {
          const res = await gw.createSession({
            agentId: activeConv.agentId!,
            projectId: `sysdesign:${props.projectId}`,
            withSpeckitTools: true,
            restoreAgentSessionId: activeConv.harnessSessionId!,
          });
          await convs.updateConversation(activeConv.id, {
            gatewaySessionId: res.session.id,
            harnessSessionId: res.session.agentSessionId ?? activeConv.harnessSessionId,
            status: "idle",
          });
          chat.chats.setActiveSessionId(res.session.id);
        } catch {
          setUnresumableBanner(
            `Saved harness session (${activeConv.harnessSessionId ?? wantedGwId}) is no longer active in the gateway. You can start a fresh continuation without losing any architecture data.`,
          );
        }
      })();
    } else if (chat.chats.sessions.length > 0 && !known) {
      setUnresumableBanner(
        `Saved harness session (${activeConv.harnessSessionId ?? wantedGwId}) is no longer active in the gateway. You can start a fresh continuation without losing any architecture data.`,
      );
    }
  }, [convs.isLoading, activeConv, chat.chats, props.gateway]);

  const { latestFencedProposals, fencedParseError, lastAgentText } = useMemo(() => {
    const agentTexts = chat.live.transcript.items
      .filter((item): item is Extract<typeof item, { kind: "agent" }> => item.kind === "agent")
      .map((item) => item.text);
    const lastText = agentTexts[agentTexts.length - 1] ?? "";
    const fenced = extractFencedSdProposals(lastText);
    return {
      latestFencedProposals: dismissedFencedText === lastText ? [] : fenced.proposals,
      fencedParseError: dismissedFencedText === lastText ? null : fenced.parseError,
      lastAgentText: lastText,
    };
  }, [chat.live.transcript.items, dismissedFencedText]);

  const handleStageFenced = async (proposal: ParsedFencedSdProposal) => {
    setStageError(null);
    try {
      await props.client.stageSystemDesignProposal(props.projectId, {
        title: proposal.title,
        rationale: proposal.rationale,
        conversationId: activeConvId,
        sessionId: chat.chats.activeSessionId,
        source: "fenced_fallback",
        operations: proposal.operations,
      });
      setDismissedFencedText(lastAgentText);
      await props.onProposalsChanged();
    } catch (err) {
      setStageError(formatError(err));
    }
  };

  const pendingProposals = props.proposals.filter((p) => p.status === "pending");
  const isCenter = props.layout === "center";
  const chatWidth = props.chatWidth ?? "default";
  const chatDensity = isCenter && chatWidth === "default" ? "spacious" : "balanced";
  const chatClassName = isCenter && chatWidth === "wide" ? "sk-chat-wide" : undefined;
  const composerResize = useResizable({
    defaultSize: 132,
    minSize: 112,
    maxSize: 420,
    autoSaveId: "sd-agent-composer-height",
  });

  const proposalDrawer =
    pendingProposals.length > 0 ? (
      <ChatComposerDrawer
        count={pendingProposals.length}
        label={pendingProposals.length === 1 ? "Pending architecture proposal" : "Pending architecture proposals"}
        isCollapsed={!showProposals}
        onCollapsedChange={(c) => setShowProposals(!c)}
      >
        <ScrollableArea
          label="Pending architecture proposals"
          axis="block"
          overscroll="contain"
          width="100%"
          style={{ maxHeight: "min(360px, 42vh)" }}
        >
          <SdProposalReview
            proposals={pendingProposals}
            isReadonly={props.isReadonly}
            onApply={async (proposalId, selectedIndices, confirmDestructive) => {
              await props.onApplyProposal(proposalId, selectedIndices, confirmDestructive);
              setDismissedFencedText(lastAgentText);
              await props.onProposalsChanged();
            }}
            onReject={async (proposalId) => {
              await props.onRejectProposal(proposalId);
              setDismissedFencedText(lastAgentText);
              await props.onProposalsChanged();
            }}
          />
        </ScrollableArea>
      </ChatComposerDrawer>
    ) : undefined;

  const selectorOptions = [
    { value: NEW_CHAT_VALUE, label: "New Chat" },
    ...convs.conversations.map((c) => ({ value: c.id, label: c.title || "New Chat" })),
  ];

  const convActions: DropdownMenuOption[] = [
    {
      label: "Rename conversation",
      icon: <Icon icon={Pencil} size="sm" />,
      onClick: () => {
        if (!activeConv || props.isReadonly) return;
        const next = window.prompt("Rename conversation", activeConv.title);
        if (next?.trim()) void convs.updateConversation(activeConv.id, { title: next.trim() });
      },
    },
    { type: "divider" },
    {
      label: "Delete conversation",
      variant: "destructive",
      icon: <Icon icon={Trash2} size="sm" />,
      onClick: () => {
        if (!activeConv || props.isReadonly) return;
        if (!window.confirm(`Delete conversation "${activeConv.title}"?`)) return;
        chat.startNewChat();
        setActiveConvId(null);
        void convs.deleteConversation(activeConv.id, true);
      },
    },
  ];

  return (
    <VStack width="100%" height="100%" gap={0} aria-label="System Design AI Agent workspace">
      <Section variant="transparent" paddingInline={3} paddingBlock={2} dividers={["bottom"]}>
        <VStack gap={2}>
          <HStack gap={2} align="center" justify="between" width="100%">
            <Selector
              label="Conversation"
              isLabelHidden
              size="sm"
              startIcon={<Icon icon={MessageSquare} size="sm" />}
              options={selectorOptions}
              value={activeConvId ?? NEW_CHAT_VALUE}
              onChange={(val) => {
                if (!val || val === NEW_CHAT_VALUE) {
                  chat.startNewChat();
                  setActiveConvId(null);
                  props.onSelectConversationRoute?.("new");
                } else {
                  setActiveConvId(val);
                  props.onSelectConversationRoute?.(val);
                }
              }}
            />
            <HStack gap={1} align="center">
              <IconButton
                label="New conversation"
                tooltip="Start new system design chat"
                size="sm"
                variant="secondary"
                isDisabled={props.isReadonly}
                icon={<Icon icon={Plus} size="sm" />}
                onClick={() => {
                  chat.startNewChat();
                  setActiveConvId(null);
                  props.onSelectConversationRoute?.("new");
                }}
              />
              {props.onToggleLayout && (
                <IconButton
                  label={isCenter ? "Dock AI Agent in sidebar" : "Expand AI Agent to center"}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={isCenter ? PanelRight : Maximize2} size="sm" />}
                  onClick={props.onToggleLayout}
                />
              )}
              {activeConv && !props.isReadonly && (
                <DropdownMenu
                  items={convActions}
                  hasChevron={false}
                  alignment="end"
                  button={{
                    label: "Conversation actions",
                    isIconOnly: true,
                    size: "sm",
                    variant: "ghost",
                    icon: <Icon icon={MoreHorizontal} size="sm" />,
                  }}
                />
              )}
            </HStack>
          </HStack>

          <SegmentedControl
            label="System Design AI context scope"
            size="sm"
            layout="fill"
            value={scope}
            onChange={(v) => setScope(v as SdConversationScope)}
          >
            <SegmentedControlItem value="selected_element" label="Element" isDisabled={!selectedElement} />
            <SegmentedControlItem value="active_view" label="View" isDisabled={!props.activeView} />
            <SegmentedControlItem value="bounded_context" label="Context" isDisabled={!props.activeView?.boundedContextId} />
            <SegmentedControlItem value="project_summary" label="Project" />
          </SegmentedControl>
        </VStack>
      </Section>

      <VStack width="100%" className="sk-chat-workspace-stage" style={{ flex: 1, minHeight: 0 }}>
        <ChatLayout
          density={chatDensity}
          className={chatClassName}
          style={{ flex: 1, minHeight: 0 }}
          scrollButton={
            <ChatScrollButton sessionKey={chat.chats.activeSessionId} transcript={chat.live.transcript} />
          }
          composer={
            <VStack gap={2} width="100%">
              {convs.error && <Banner status="error" title="Conversation error" description={convs.error} />}
              {stageError && <Banner status="error" title="Could not stage proposal" description={stageError} onDismiss={() => setStageError(null)} />}
              {fencedParseError && <Banner status="warning" title="Proposal block parse issue" description={fencedParseError} />}
              {unresumableBanner && (
                <Banner
                  status="warning"
                  title="Saved harness session cannot be resumed"
                  description={unresumableBanner}
                  endContent={
                    <Button
                      label="Start New Continuation"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setUnresumableBanner(null);
                        chat.startNewChat();
                        setActiveConvId(null);
                      }}
                    />
                  }
                />
              )}
              {!props.gateway && (
                <Banner
                  status="info"
                  title="Agent gateway offline"
                  description="Manual modeling, diagnostics, snapshots, code views, and exports remain fully functional."
                />
              )}
              {chat.live.transcript.status === "failed" && chat.live.transcript.statusMessage && (
                <Banner status="error" title="Agent stopped" description={chat.live.transcript.statusMessage} />
              )}
              {chat.sessionBanner && <EndedSessionBanner {...chat.sessionBanner} />}

              {latestFencedProposals.length > 0 && !props.isReadonly && (
                <HStack gap={2} wrap="wrap">
                  {latestFencedProposals.map((fp, i) => (
                    <Button
                      key={`${fp.title}_${i}`}
                      label={`Stage Proposal: ${fp.title} (${fp.operations.length} ops)`}
                      size="sm"
                      variant="secondary"
                      icon={<Icon icon={Sparkles} size="sm" />}
                      onClick={() => void handleStageFenced(fp)}
                    />
                  ))}
                </HStack>
              )}

              <ResizeHandle
                direction="vertical"
                isReversed
                isAlwaysVisible={false}
                resizable={composerResize.props}
                label="Resize AI agent composer height"
              />
              <VStack
                width="100%"
                className="sk-sd-composer-resizable"
                style={{ minHeight: composerResize.size }}
              >
                <AgentComposer
                  draftStore={chat.draftStore}
                  dictationContextKey={`${props.projectId}:${chat.chats.activeSessionId ?? activeConv?.id ?? "new"}`}
                  onSubmit={handleSubmit}
                  onStop={handleStop}
                  agentLabel={chat.agentLabel}
                  status={chat.chats.activeSessionId ? chat.live.transcript.status : null}
                  isBusy={chat.live.transcript.isBusy}
                  isDisabled={chat.isDisabled || !props.gateway}
                  isStarting={chat.chats.isCreating}
                  commands={chat.live.transcript.commands}
                  mentions={EMPTY_MENTIONS}
                  harness={chat.harness}
                  attachments={chat.attachments}
                  drawer={proposalDrawer}
                />
              </VStack>
            </VStack>
          }
          emptyState={
            convs.isLoading ? (
              <Center height="100%" padding={4}>
                <Spinner size="md" label="Loading conversations…" />
              </Center>
            ) : (
              <VStack gap={4} padding={isCenter ? 6 : 4}>
                <HStack gap={2} align="center">
                  <HarnessLogo harness={chat.harness.agentId ?? chat.agentLabel} size="md" fallbackColor="accent" />
                  <Heading level={3}>System Design Agent — {props.projectName ?? props.model.name}</Heading>
                </HStack>
                <Text type="supporting" color="secondary">
                  Co-design C4 architecture, runtime flows, deployment topology, NFRs, capacity sizing, and ADRs in{" "}
                  {scopeSummary}. Every mutation stages a human-reviewed Change Proposal with single-step Undo.
                </Text>
                <VStack gap={2}>
                  <Text type="supporting" weight="semibold">
                    Guided Agentic Workflow Starters
                  </Text>
                  <HStack gap={2} wrap="wrap">
                    {SD_PROMPT_STARTERS.map((s) => (
                      <Token
                        key={s.id}
                        label={s.label}
                        icon={<Icon icon={Sparkles} size="xsm" />}
                        onClick={() => chat.setDraft(s.prompt)}
                      />
                    ))}
                  </HStack>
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
              isReadonly={props.isReadonly}
              isConnecting={chat.isConnecting}
              pendingFirstTurn={chat.pendingFirstTurn}
              executionContext={chat.executionContext}
              onRespond={handleRespond}
              onRespondQuestion={chat.live.respondQuestion}
            />
          ) : null}
        </ChatLayout>
      </VStack>
    </VStack>
  );
}
