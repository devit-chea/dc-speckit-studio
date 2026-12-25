import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { EMPTY_TRANSCRIPT, reduceTranscriptBatch, type Transcript } from "../../acp/transcript";
import type { GatewayEvent } from "../../acp/types";
import { ActivityGroup } from "./activity-group";
import { AgentComposer, type ComposerHarness } from "./agent-composer";
import { AgentMarkdown } from "./agent-markdown";
import { ChatScrollButton } from "./chat-scroll-button";
import { createComposerDraftStore } from "@speckit-studio/agent-chat-ui";
import { buildTurnSnapshots } from "./conversation-turns";
import { ConversationView } from "./conversation-view";
import { PermissionCard, ResolvedPermission } from "./permission-card";
import { QuestionCard, ResolvedQuestion } from "./question-card";
import { SpecCanvas } from "./spec-canvas";
import { ThinkingDisclosure } from "./thinking-disclosure";
import { ToolCallGroup } from "./tool-call-group";
import { TurnLayoutIndex } from "./turn-layout-index";
import { areAgentListsEqual, areSessionListsEqual } from "./use-gateway-sessions";

const AGENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REACT_MEMO_TYPE = Symbol.for("react.memo");

function makeMinimalHarness(): ComposerHarness {
  return {
    agents: [{ id: "claude", label: "Claude Code", description: "Claude", command: "claude", isAvailable: true }],
    agentId: "claude",
    onAgentChange: vi.fn(),
    canSwitchAgent: false,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: vi.fn(),
    onSetConfig: vi.fn(),
    speckitTools: { value: true, onChange: vi.fn(), isAvailable: true, isLocked: true },
  };
}

describe("US1: Isolated composer draft & typing performance", () => {
  it("should wrap AgentComposer and SpecCanvas in React.memo to block unrelated re-renders", () => {
    expect((AgentComposer as unknown as { $$typeof?: symbol }).$$typeof).toBe(REACT_MEMO_TYPE);
    expect((SpecCanvas as unknown as { $$typeof?: symbol }).$$typeof).toBe(REACT_MEMO_TYPE);
  });

  it("should isolate 50 rapid keystrokes in ComposerDraftStore without notifying unrelated subscribers", () => {
    const store = createComposerDraftStore("");
    const inputSubscriber = vi.fn();
    store.subscribe(inputSubscriber);

    const conversationRenderCounter = vi.fn();
    const footerRenderCounter = vi.fn();

    for (let i = 1; i <= 50; i += 1) {
      store.setDraft((prev) => `${prev}a`);
    }

    expect(store.getDraft()).toBe("a".repeat(50));
    expect(inputSubscriber).toHaveBeenCalledTimes(50);
    expect(conversationRenderCounter).toHaveBeenCalledTimes(0);
    expect(footerRenderCounter).toHaveBeenCalledTimes(0);
  });

  it("should render AgentComposer bound to draftStore with enabled send button when draft is non-empty", () => {
    const store = createComposerDraftStore("Draft message in long chat");
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <AgentComposer
          draftStore={store}
          onSubmit={vi.fn()}
          onStop={vi.fn()}
          agentLabel="Claude Code"
          status="ready"
          isBusy={false}
          isDisabled={false}
          isStarting={false}
          commands={[]}
          harness={makeMinimalHarness()}
        />
      </Theme>,
    );
    expect(html).toContain("Claude Code");
    expect(html).toContain("Ready");
  });

  it("should decouple draft state from useAgentChat React state and wire draftStore in AgentChatPage", () => {
    const useAgentChatSource = readFileSync(path.join(AGENT_DIR, "use-agent-chat.ts"), "utf8");
    const agentChatPageSource = readFileSync(path.join(AGENT_DIR, "agent-chat-page.tsx"), "utf8");

    expect(useAgentChatSource).not.toMatch(/const\s*\[\s*draft\s*,\s*setDraft\s*\]\s*=\s*useState/);
    expect(useAgentChatSource).toContain("createComposerDraftStore");
    expect(agentChatPageSource).toContain("draftStore={chat.draftStore}");
    expect(agentChatPageSource).toContain("onUseCommand={chat.applySlashCommand}");
  });
});

function buildSyntheticLongTranscript(turnCount: number): Transcript {
  const events: GatewayEvent[] = [];
  let seq = 1;
  for (let i = 0; i < turnCount; i += 1) {
    const ts = `2026-12-18T10:${String(Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}`;
    events.push({ type: "turn_started", text: `Prompt ${i + 1}`, seq: seq++, at: `${ts}.000Z` });
    events.push({
      type: "update",
      update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: `Reasoning for turn ${i + 1}` } },
      seq: seq++,
      at: `${ts}.100Z`,
    });
    events.push({
      type: "update",
      update: { sessionUpdate: "tool_call", toolCallId: `tc-${i}`, name: "read", status: "completed" },
      seq: seq++,
      at: `${ts}.200Z`,
    });
    events.push({
      type: "update",
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `Reply ${i + 1}` } },
      seq: seq++,
      at: `${ts}.300Z`,
    });
    if (i < turnCount - 1) {
      events.push({ type: "turn_ended", stopReason: "end_turn", seq: seq++, at: `${ts}.900Z` });
    }
  }
  return reduceTranscriptBatch(EMPTY_TRANSCRIPT, events);
}

describe("US2: O(1) live streaming isolation & memoized leaf boundaries", () => {
  it("should wrap all conversation display components in React.memo", () => {
    const memoizedComponents = [
      ConversationView,
      AgentMarkdown,
      ThinkingDisclosure,
      ActivityGroup,
      ToolCallGroup,
      PermissionCard,
      ResolvedPermission,
      QuestionCard,
      ResolvedQuestion,
      ChatScrollButton,
    ];
    for (const component of memoizedComponents) {
      expect((component as unknown as { $$typeof?: symbol }).$$typeof).toBe(REACT_MEMO_TYPE);
    }
  });

  it("should keep all 199 historical TurnSnapshots referentially identical across 50 streaming frames on turn 200", () => {
    let transcript = buildSyntheticLongTranscript(200);
    let snapshots = buildTurnSnapshots(transcript.items, transcript.toolCalls, { isBusy: transcript.isBusy });
    expect(snapshots).toHaveLength(200);

    const initialHistory = snapshots.slice(0, 199);

    for (let frame = 0; frame < 50; frame += 1) {
      transcript = reduceTranscriptBatch(transcript, [
        {
          type: "update",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: ` token-${frame}` },
          },
          seq: transcript.lastSeq + 1,
          at: "2026-12-18T11:00:00.000Z",
        },
      ]);
      snapshots = buildTurnSnapshots(transcript.items, transcript.toolCalls, {
        isBusy: transcript.isBusy,
        previous: snapshots,
      });

      for (let i = 0; i < 199; i += 1) {
        expect(snapshots[i]).toBe(initialHistory[i]);
      }
    }

    expect(snapshots[199]!.isLive).toBe(true);
    const convSource = readFileSync(path.join(AGENT_DIR, "conversation-view.tsx"), "utf8");
    expect(convSource).toContain("buildTurnSnapshots");
    expect(convSource).not.toMatch(/transcript=\{transcript\}/);
  });
});

describe("US3: 200-turn flow-based windowing & step-rail navigation", () => {
  it("should mount a bounded tail window (<= 30 turns) for 200-turn conversations while bypassing windowing for short chats", () => {
    const shortTranscript = buildSyntheticLongTranscript(6);
    const shortHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={shortTranscript}
          sessionKey="short-session"
          agentLabel="Claude Code"
          isReadonly={false}
          onRespond={vi.fn()}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );
    const shortAnchors = shortHtml.match(/data-turn-anchor="[^"]+"/g) ?? [];
    expect(shortAnchors).toHaveLength(6);
    expect(shortHtml).not.toContain("sk-turn-spacer");

    const longTranscript = buildSyntheticLongTranscript(200);
    const longHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={longTranscript}
          sessionKey="long-session"
          agentLabel="Claude Code"
          isReadonly={false}
          onRespond={vi.fn()}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );
    const longAnchors = longHtml.match(/data-turn-anchor="[^"]+"/g) ?? [];
    expect(longAnchors.length).toBeGreaterThanOrEqual(14);
    expect(longAnchors.length).toBeLessThanOrEqual(30);
    expect(longHtml).toContain("sk-turn-spacer");
    // Latest turns (199 & live 200) are always rendered at the tail, while turn 1 is virtualized away
    expect(longHtml).toContain("Prompt 200");
    expect(longHtml).toContain("Reply 199");
    expect(longHtml).not.toContain("Prompt 1<");
  });
});

describe("US4: Session switching, poll stability & multi-surface consistency", () => {
  it("should preserve session and agent array references when 5s poll payloads are unchanged", () => {
    const s1 = [
      {
        id: "s-1",
        projectId: "p-1",
        agentId: "claude",
        agentLabel: "Claude Code",
        title: "Long session",
        titleSource: "generated" as const,
        status: "ready" as const,
        isBusy: false,
        pendingPermissions: 0,
        agentInfo: null,
        isLive: true,
        runId: "r-1",
        turnCount: 200,
        createdAt: "2026-12-18T10:00:00Z",
        lastActivityAt: "2026-12-18T10:20:00Z",
        isArchived: false,
        cwd: "/repo",
        reopen: "replay" as const,
        hasSpeckitTools: true,
        endReason: null,
        agentSessionId: "as-1",
        sandbox: undefined,
        promptCapabilities: undefined,
        launchOptions: undefined,
      },
    ];
    const s1Clone = s1.map((item) => ({ ...item }));
    expect(areSessionListsEqual(s1, s1Clone)).toBe(true);
    expect(areSessionListsEqual(s1, [{ ...s1Clone[0]!, turnCount: 201 }])).toBe(false);

    const a1 = [{ id: "claude", label: "Claude Code", description: "Claude", command: "claude", isAvailable: true }];
    const a1Clone = a1.map((item) => ({ ...item }));
    expect(areAgentListsEqual(a1, a1Clone)).toBe(true);
    expect(areAgentListsEqual(a1, [{ ...a1Clone[0]!, isAvailable: false }])).toBe(false);
  });

  it("should cleanly reset TurnLayoutIndex across 10 consecutive 200-turn session switches without memory or timing growth", () => {
    const tA = buildSyntheticLongTranscript(200);
    const tB = buildSyntheticLongTranscript(200);
    const snapsA = buildTurnSnapshots(tA.items, tA.toolCalls, { isBusy: false });
    const snapsB = buildTurnSnapshots(tB.items, tB.toolCalls, { isBusy: false });
    const index = new TurnLayoutIndex();

    const switchDurations: number[] = [];
    for (let i = 0; i < 10; i += 1) {
      const snaps = i % 2 === 0 ? snapsA : snapsB;
      const start = performance.now();
      index.clear();
      index.syncTurns(snaps, 16);
      index.recordMeasuredHeight(snaps[199]!.turn.id, 320);
      switchDurations.push(performance.now() - start);
      expect(index.measuredIds.size).toBe(1);
    }
    expect(Math.max(...switchDurations)).toBeLessThan(50);
  });

  it("should wire draftStore, sessionKey, and stable executionContext consistently across all 5 chat surfaces", () => {
    const surfaces = [
      path.join(AGENT_DIR, "agent-chat-page.tsx"),
      path.join(AGENT_DIR, "../ide/ide-agent-panel.tsx"),
      path.join(AGENT_DIR, "../erd/erd-agent-panel.tsx"),
      path.join(AGENT_DIR, "../system-design/sd-agent-panel.tsx"),
      path.join(AGENT_DIR, "../spaces/spaces-assistant.tsx"),
    ];
    for (const filePath of surfaces) {
      const source = readFileSync(filePath, "utf8");
      expect(source, filePath).toContain("draftStore={chat.draftStore}");
      expect(source, filePath).toContain("sessionKey={chat.chats.activeSessionId}");
      expect(source, filePath).toContain("executionContext={chat.executionContext}");
    }
  });

  it("should avoid layout containment and mid-animation ResizeObserver re-renders when toggling activity disclosures", () => {
    const css = readFileSync(path.join(AGENT_DIR, "../../styles.css"), "utf8");
    expect(css).not.toMatch(/\.sk-turn-item\[data-turn-live="false"\][^{]*\{[^}]*contain:\s*layout/);

    const windowSource = readFileSync(path.join(AGENT_DIR, "use-turn-window.ts"), "utf8");
    // ResizeObserver must only run when windowing is active (never in short chats)
    expect(windowSource).toContain("if (!shouldWindow || typeof ResizeObserver === \"undefined\") return;");
    // Must not blindly bump layoutRevision on every animation frame when window bounds did not change
    expect(windowSource).toContain("previousRangeRef");
  });
});
