import fs from "node:fs";
import path from "node:path";
import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_TRANSCRIPT, reduceTranscript, type Transcript } from "../../acp/transcript";
import { wrapInjectedContext } from "../../acp/injected-context";
import type { GatewayEventBody } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ConversationView } from "./conversation-view";
import { ResponseSpeechProvider } from "./speech/response-speech-provider";
import { SpeechController } from "./speech/speech-controller";
import { FakeSpeechSink, FakeSpeechTransport } from "./speech/__tests__/speech-test-support";

function buildTranscript(events: { body: GatewayEventBody; at: string }[]): Transcript {
  return events.reduce(
    (state, entry, index) => reduceTranscript(state, { ...entry.body, seq: index + 1, at: entry.at }),
    EMPTY_TRANSCRIPT,
  );
}

function modelConfig(currentValue: string): GatewayEventBody {
  return {
    type: "session_config",
    modes: null,
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue,
        options: [
          { value: "sonnet-4-5", name: "Claude Sonnet 4.5" },
          { value: "opus-4-6", name: "Claude Opus 4.6" },
        ],
      },
    ],
  };
}

function renderConversation(transcript: Transcript): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ConversationView
        transcript={transcript}
        agentLabel="Claude Code"
        isReadonly={false}
        onRespond={() => {}}
        onRespondQuestion={async () => null}
      />
    </Theme>,
  );
}

describe("ConversationView assistant ChatMessageMetadata", () => {
  it("should render model used and duration in ChatMessageMetadata for each completed reply, preserving per-turn models", () => {
    const transcript = buildTranscript([
      { body: modelConfig("sonnet-4-5"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "First prompt" }, at: "2026-12-02T00:00:01.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "First answer." } } },
        at: "2026-12-02T00:00:02.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:05.200Z" },
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:10.000Z" },
      { body: { type: "turn_started", text: "Second prompt" }, at: "2026-12-02T00:00:11.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Second answer." } } },
        at: "2026-12-02T00:00:12.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:26.000Z" },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain('data-harness-logo="claude"');
    expect(html).toContain("Claude Sonnet 4.5 · 4.2s");
    expect(html).toContain("Claude Opus 4.6 · 15s");
    expect(html).toContain("Copy reply");
  });

  it("should render the optimistic user message and an agent-side connecting bubble while initializing a new session", () => {
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={EMPTY_TRANSCRIPT}
          agentId="agy"
          agentLabel="Google Antigravity"
          isReadonly={false}
          isConnecting
          pendingFirstTurn={{ text: "hi", at: "2026-12-02T16:41:00.000Z" }}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );
    expect(html).toContain("hi");
    expect(html).toContain('data-harness-logo="agy"');
    expect(html).toContain("Google Antigravity");
    expect(html).toContain("Connecting to Google Antigravity…");
  });

  it("should render a Working assistant bubble after turn_started while waiting for the first response chunk", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "hi" }, at: "2026-12-02T16:41:00.000Z" },
    ]);
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={transcript}
          agentId="agy"
          agentLabel="Google Antigravity"
          isReadonly={false}
          isConnecting={false}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );
    expect(html).toContain("hi");
    expect(html).toContain('data-harness-logo="agy"');
    expect(html).toContain('aria-label="Working"');
    expect(html).toContain(">Working<");
    expect(html).not.toContain("Thinking…");
    expect(html).not.toContain("Connecting to Google Antigravity…");
  });

  it("should keep Working with a spinner directly below the harness name while a parent turn stays busy after subagent tool calls complete", () => {
    const liveEvents: { body: GatewayEventBody; at: string }[] = [
      { body: { type: "turn_started", text: "Audit speckit-studio" }, at: "2026-12-02T16:41:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "agent_thought_chunk",
            content: { type: "text", text: "Broad codebase survey requires systematic examination." },
          },
        },
        at: "2026-12-02T16:41:01.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "sub1",
            name: "invoke_subagent",
            status: "completed",
          },
        },
        at: "2026-12-02T16:41:02.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "sub2",
            name: "invoke_subagent",
            status: "completed",
          },
        },
        at: "2026-12-02T16:41:02.040Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "I've kicked off two parallel audits and will synthesize once they finish." },
          },
        },
        at: "2026-12-02T16:41:03.000Z",
      },
    ];

    const liveHtml = renderConversation(buildTranscript(liveEvents));
    const harnessPos = liveHtml.indexOf("Claude Code");
    const workingPos = liveHtml.indexOf("data-assistant-working");
    const activityPos = liveHtml.indexOf("sk-activity-group");
    const markdownPos = liveHtml.lastIndexOf("astryx-markdown");

    expect(harnessPos).toBeGreaterThan(-1);
    expect(workingPos).toBeGreaterThan(harnessPos);
    expect(activityPos).toBeGreaterThan(workingPos);
    expect(markdownPos).toBeGreaterThan(activityPos);
    expect(liveHtml).toContain('aria-label="Working"');
    expect(liveHtml).toContain(">Working<");
    expect(liveHtml).toContain("1 thought · 2 tools");
    expect(liveHtml.match(/aria-label="Working"/g)).toHaveLength(1);

    const doneHtml = renderConversation(
      buildTranscript([...liveEvents, { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T16:42:00.000Z" }]),
    );
    expect(doneHtml).not.toContain("data-assistant-working");
    expect(doneHtml).not.toContain('aria-label="Working"');
    expect(doneHtml).toContain("1 thought · 2 tools");
  });

  it("should keep Working directly below the harness name even after tool calls finish and while streaming a summary response", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Run background check" }, at: "2026-12-02T16:41:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "sub1",
            name: "invoke_subagent",
            status: "completed",
          },
        },
        at: "2026-12-02T16:41:01.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "Summary of audit findings so far." },
          },
        },
        at: "2026-12-02T16:41:02.000Z",
      },
    ]);

    const html = renderConversation(transcript);
    const harnessPos = html.indexOf("Claude Code");
    const workingPos = html.indexOf("data-assistant-working");
    const toolPos = html.indexOf("sk-tool-call-group");
    const markdownPos = html.lastIndexOf("astryx-markdown");

    expect(harnessPos).toBeGreaterThan(-1);
    expect(workingPos).toBeGreaterThan(harnessPos);
    expect(toolPos).toBeGreaterThan(workingPos);
    expect(markdownPos).toBeGreaterThan(toolPos);
    expect(html).toContain('aria-label="Working"');
    expect(html).toContain(">Working<");
  });

  it("should not show a Working spinner while the agent is paused waiting for a user question response", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Confirm deploy" }, at: "2026-12-02T16:41:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Need user confirmation" } },
        },
        at: "2026-12-02T16:41:01.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t1",
            name: "read",
            status: "completed",
            locations: [{ path: "/repo/package.json" }],
          },
        },
        at: "2026-12-02T16:41:02.000Z",
      },
      {
        body: {
          type: "question_request",
          question: {
            questionId: "q-pause",
            mode: "form",
            message: "Proceed?",
            toolCallId: null,
            title: null,
            description: null,
            fields: [
              {
                key: "ok",
                kind: "boolean",
                title: "Continue?",
                description: null,
                isRequired: true,
                format: null,
                minLength: null,
                maxLength: null,
                pattern: null,
                minimum: null,
                maximum: null,
                minItems: null,
                maxItems: null,
                choices: [],
                defaultValue: null,
              },
            ],
            url: null,
            urlHost: null,
            isUrlSafe: false,
            elicitationId: null,
            unsupportedReason: null,
          },
        },
        at: "2026-12-02T16:41:03.000Z",
      },
    ]);

    const html = renderConversation(transcript);
    expect(html).not.toContain('aria-label="Working"');
    expect(html).toContain("1 thought · 1 tool");
  });

  it("should hide assistant response metadata while the turn is still streaming", () => {
    const transcript = buildTranscript([
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Streaming prompt" }, at: "2026-12-02T00:00:01.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Working..." } } },
        at: "2026-12-02T00:00:02.000Z",
      },
    ]);

    const html = renderConversation(transcript);
    expect(html).not.toContain("Claude Opus 4.6");
    expect(html).not.toContain("Copy reply");
  });

  it("should render ChatMessageMetadata error status when a turn ends with an error after partial output", () => {
    const transcript = buildTranscript([
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Run task" }, at: "2026-12-02T00:00:01.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Partial reply" } } },
        at: "2026-12-02T00:00:02.000Z",
      },
      { body: { type: "error", message: "Stream dropped" }, at: "2026-12-02T00:00:04.000Z" },
      { body: { type: "turn_ended", stopReason: "error" }, at: "2026-12-02T00:00:04.000Z" },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("Claude Opus 4.6 · 3s");
    expect(html).toContain("Failed");
  });

  it("should collapse alternating thinking and tool calls into one ActivityGroup toggle with read-only replay fidelity", () => {
    const transcript = buildTranscript([
      { body: modelConfig("opus-4-6"), at: "2026-12-02T00:00:00.000Z" },
      { body: { type: "turn_started", text: "Specify image attachments" }, at: "2026-12-02T00:00:01.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Inspect skill instructions" } } },
        at: "2026-12-02T00:00:02.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t1",
            title: "File SKILL.md",
            kind: "read",
            locations: [{ path: "/repo/SKILL.md" }],
            status: "completed",
          },
        },
        at: "2026-12-02T00:00:03.000Z",
      },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Check existing specs" } } },
        at: "2026-12-02T00:00:04.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t2",
            name: "grep",
            rawInput: { pattern: "promptCapabilities" },
            status: "completed",
          },
        },
        at: "2026-12-02T00:00:05.000Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t3",
            name: "edit",
            kind: "edit",
            status: "completed",
            content: [
              {
                type: "diff",
                path: "/repo/specs/spec.md",
                oldText: "old line",
                newText: "new line 1\nnew line 2",
              },
            ],
          },
        },
        at: "2026-12-02T00:00:06.000Z",
      },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Created the feature spec." } } },
        at: "2026-12-02T00:00:08.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-02T00:00:10.000Z" },
    ]);

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={transcript}
          agentLabel="Claude Code"
          isReadonly
          executionContext={{ cwd: "/repo", sandboxMode: "shared" }}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );

    const activityPos = html.indexOf("2 thoughts · 3 tools");
    const prosePos = html.indexOf("Created the feature spec.");
    expect(activityPos).toBeGreaterThan(-1);
    expect(prosePos).toBeGreaterThan(activityPos);
    expect(html).toContain("sk-activity-group");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="progressbar"');
  });

  it("should not fabricate 0ms durations or stuck spinners for replayed tool calls", () => {
    const transcript = buildTranscript([
      { body: { type: "reopened", mode: "replay" }, at: "2026-12-16T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "r1",
            name: "read",
            locations: [{ path: "/repo/README.md" }],
            status: "in_progress",
          },
        },
        at: "2026-12-16T10:00:00.010Z",
      },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call_update", toolCallId: "r1", status: "completed" },
        },
        at: "2026-12-16T10:00:00.015Z",
      },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Loaded." } } },
        at: "2026-12-16T10:00:00.020Z",
      },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("README.md");
    expect(html).not.toContain("0ms");
    expect(html).not.toContain("5ms");
    expect(html).not.toContain('role="progressbar"');
  });

  it("should scope useAnimatedLayout to ChatMessageList and clip vertical exit-hold overflow so the sticky composer dock never jumps", () => {
    const viewSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/agent/conversation-view.tsx"),
      "utf8",
    );
    expect(viewSource).not.toContain("scrollContainerRef");
    expect(viewSource).toContain("containerRef: messageListRef");
    expect(viewSource).toContain("<ChatMessageList ref={messageListRef}");

    const css = fs.readFileSync(path.resolve(process.cwd(), "src/styles.css"), "utf8");
    expect(css).toMatch(/\.astryx-chat-message-list\s*\{[^}]*overflow-y:\s*clip/);
    expect(css).toMatch(
      /\.astryx-chat-layout\[data-density="spacious"\]\s+\.astryx-chat-message-list\s*>\s*div\s*\{[^}]*padding-inline:\s*0/,
    );
    expect(css).toMatch(
      /\.astryx-chat-layout\[data-density="balanced"\]\s+\.astryx-chat-message-list\s*>\s*div\s*\{[^}]*padding-inline:\s*var\(--spacing-3\)/,
    );
    expect(css).toMatch(/\.astryx-chat-message-bubble\[data-variant="ghost"\]\s*\{[^}]*padding-inline:\s*0/);
  });
});

describe("ConversationView injected user context disclosure", () => {
  it("should collapse structured studio-context blocks into a compact header bar above clean user text", () => {
    const wireText = wrapInjectedContext(
      {
        label: "ERD Context",
        summary: 'Diagram "Overview" (9 tables) · Rev 5',
        content: "Before proposing schema edits, read MCP skill resources.",
      },
      "yes",
    );
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: wireText }, at: "2026-12-07T11:44:00.000Z" },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("data-injected-context");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("ERD Context · Diagram &quot;Overview&quot; (9 tables) · Rev 5");
    expect(html).toContain(">yes<");
    expect(html).not.toContain("Before proposing schema edits, read MCP skill resources.");
    expect(html).not.toContain("studio-context");
  });

  it("should collapse legacy unwrapped ERD Context Scope preambles from replayed sessions", () => {
    const legacyWireText = [
      '[ERD Context Scope: Diagram "Overview" (9 tables) | Project: house-membership | Conversation: conv_1 | Revision: 5]',
      "Before proposing schema edits, read MCP skill resources.",
      "Never edit schema directly; submit schema edits via erd_propose_changes. Cite tables as [[table:name]].",
      "",
      "Add indexes on foreign keys",
    ].join("\n");
    const transcript = buildTranscript([
      {
        body: {
          type: "update",
          update: { sessionUpdate: "user_message_chunk", content: { type: "text", text: legacyWireText } },
        },
        at: "2026-12-07T11:44:00.000Z",
      },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("data-injected-context");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("ERD Context · Diagram &quot;Overview&quot; (9 tables) · Rev 5");
    expect(html).toContain("Add indexes on foreign keys");
    expect(html).not.toContain("Never edit schema directly");
  });

  it("should render the same collapsed context bar for pendingFirstTurn without showing raw context", () => {
    const wireText = wrapInjectedContext(
      {
        label: "ERD Context",
        summary: 'Table "users" + 1-hop · Rev 2',
        content: "System instructions for ERD.",
      },
      "Add created_at column",
    );
    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={EMPTY_TRANSCRIPT}
          agentLabel="Claude Code"
          isReadonly={false}
          isConnecting
          pendingFirstTurn={{ text: wireText, at: "2026-12-07T11:44:00.000Z" }}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
        />
      </Theme>,
    );

    expect(html).toContain("data-injected-context");
    expect(html).toContain("ERD Context · Table &quot;users&quot; + 1-hop · Rev 2");
    expect(html).toContain("Add created_at column");
    expect(html).not.toContain("System instructions for ERD.");
  });

  it("should not render a context disclosure bar for normal user messages", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Explain this codebase" }, at: "2026-12-07T11:44:00.000Z" },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("Explain this codebase");
    expect(html).not.toContain("data-injected-context");
  });
});

describe("ConversationView resolved QuestionCard", () => {
  const sampleQuestion = {
    questionId: "q-1",
    mode: "form" as const,
    message: "The agent has 2 questions.",
    toolCallId: null,
    title: null,
    description: null,
    fields: [
      {
        key: "toggle",
        kind: "single_choice" as const,
        title: "How should users toggle injected context visibility?",
        description: null,
        isRequired: true,
        format: null,
        minLength: null,
        maxLength: null,
        pattern: null,
        minimum: null,
        maximum: null,
        minItems: null,
        maxItems: null,
        choices: [{ value: "per_msg", label: "Per-message toggle only", description: null }],
        defaultValue: null,
      },
      {
        key: "titles",
        kind: "boolean" as const,
        title: "Strip injected context from titles?",
        description: null,
        isRequired: false,
        format: null,
        minLength: null,
        maxLength: null,
        pattern: null,
        minimum: null,
        maximum: null,
        minItems: null,
        maxItems: null,
        choices: [],
        defaultValue: null,
      },
    ],
    url: null,
    urlHost: null,
    isUrlSafe: false,
    elicitationId: null,
    unsupportedReason: null,
  };

  it("should render answered multi-question elicitations as a structured collapsible Q&A card", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Design context toggle" }, at: "2026-12-07T11:44:00.000Z" },
      { body: { type: "question_request", question: sampleQuestion }, at: "2026-12-07T11:44:01.000Z" },
      {
        body: {
          type: "question_resolved",
          questionId: "q-1",
          outcome: "accepted",
          content: { toggle: "per_msg", titles: false },
        },
        at: "2026-12-07T11:44:10.000Z",
      },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain('data-resolved-question="answered"');
    expect(html).toContain("2 questions");
    expect(html).toContain("Answered");
    expect(html).toContain("How should users toggle injected context visibility?");
    expect(html).toContain("Per-message toggle only");
    expect(html).toContain("Strip injected context from titles?");
    expect(html).toContain(">No<");
    expect(html).not.toContain("The agent has 2 questions.:");
  });

  it("should render declined questions as a clean single-line system message without double punctuation", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Design context toggle" }, at: "2026-12-07T11:44:00.000Z" },
      { body: { type: "question_request", question: sampleQuestion }, at: "2026-12-07T11:44:01.000Z" },
      { body: { type: "question_resolved", questionId: "q-1", outcome: "declined" }, at: "2026-12-07T11:44:10.000Z" },
    ]);

    const html = renderConversation(transcript);
    expect(html).toContain("The agent has 2 questions · Declined");
    expect(html).not.toContain(".:");
  });

  it("should group answered questions under their parent ActivityGroup while keeping pending questions top-level", () => {
    const pendingTranscript = buildTranscript([
      { body: { type: "turn_started", text: "Design context toggle" }, at: "2026-12-07T11:44:00.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Checking options" } } },
        at: "2026-12-07T11:44:00.500Z",
      },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call", toolCallId: "t-ask", name: "ask_question", status: "in_progress" },
        },
        at: "2026-12-07T11:44:00.800Z",
      },
      { body: { type: "question_request", question: { ...sampleQuestion, toolCallId: "t-ask" } }, at: "2026-12-07T11:44:01.000Z" },
    ]);

    const pendingHtml = renderConversation(pendingTranscript);
    expect(pendingHtml).toContain("sk-activity-group");
    expect(pendingHtml).toContain("1 thought · 1 tool");
    expect(pendingHtml).toContain("The agent has 2 questions.");
    expect(pendingHtml).toContain("Submit");

    const resolvedTranscript = buildTranscript([
      { body: { type: "turn_started", text: "Design context toggle" }, at: "2026-12-07T11:44:00.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Checking options" } } },
        at: "2026-12-07T11:44:00.500Z",
      },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "tool_call", toolCallId: "t-ask", name: "ask_question", status: "completed" },
        },
        at: "2026-12-07T11:44:00.800Z",
      },
      { body: { type: "question_request", question: { ...sampleQuestion, toolCallId: "t-ask" } }, at: "2026-12-07T11:44:01.000Z" },
      {
        body: {
          type: "question_resolved",
          questionId: "q-1",
          outcome: "accepted",
          content: { toggle: "per_msg", titles: false },
        },
        at: "2026-12-07T11:44:10.000Z",
      },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Applying choice" } } },
        at: "2026-12-07T11:44:11.000Z",
      },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Updated." } } },
        at: "2026-12-07T11:44:12.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-07T11:44:13.000Z" },
    ]);

    const resolvedHtml = renderConversation(resolvedTranscript);
    expect(resolvedHtml.match(/sk-activity-group/g)?.length).toBe(1);
    expect(resolvedHtml).toContain("2 thoughts · 1 tool · 1 question");
    expect(resolvedHtml).toContain("Updated.");
  });

  it("should render a pending permission card with live tool context and group it once resolved", () => {
    const pendingTranscript = buildTranscript([
      { body: { type: "turn_started", text: "Run tests" }, at: "2026-12-07T11:45:00.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Need shell access" } } },
        at: "2026-12-07T11:45:00.500Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t-bash",
            name: "bash",
            rawInput: { command: "pnpm test" },
            status: "pending",
          },
        },
        at: "2026-12-07T11:45:00.800Z",
      },
      {
        body: {
          type: "permission_request",
          requestId: "perm-1",
          toolCall: { toolCallId: "t-bash", title: "Run test suite" },
          options: [
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
        at: "2026-12-07T11:45:01.000Z",
      },
    ]);

    const pendingHtml = renderConversation(pendingTranscript);
    expect(pendingHtml).toContain('data-permission-state="pending"');
    expect(pendingHtml).toContain("Run test suite");
    expect(pendingHtml).toContain("pnpm test");
    expect(pendingHtml).toContain("Approval required");
    expect(pendingHtml).toContain("Allow once");
    expect(pendingHtml).toContain("Reject");

    const resolvedTranscript = buildTranscript([
      { body: { type: "turn_started", text: "Run tests" }, at: "2026-12-07T11:45:00.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Need shell access" } } },
        at: "2026-12-07T11:45:00.500Z",
      },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "t-bash",
            name: "bash",
            rawInput: { command: "pnpm test" },
            status: "completed",
          },
        },
        at: "2026-12-07T11:45:00.800Z",
      },
      {
        body: {
          type: "permission_request",
          requestId: "perm-1",
          toolCall: { toolCallId: "t-bash", title: "Run test suite" },
          options: [
            { optionId: "allow", name: "Allow once", kind: "allow_once" },
            { optionId: "reject", name: "Reject", kind: "reject_once" },
          ],
        },
        at: "2026-12-07T11:45:01.000Z",
      },
      { body: { type: "permission_resolved", requestId: "perm-1", optionId: "allow" }, at: "2026-12-07T11:45:03.000Z" },
      {
        body: { type: "update", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Tests passed." } } },
        at: "2026-12-07T11:45:05.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-07T11:45:06.000Z" },
    ]);

    const resolvedHtml = renderConversation(resolvedTranscript);
    expect(resolvedHtml.match(/sk-activity-group/g)?.length).toBe(1);
    expect(resolvedHtml).toContain("1 thought · 1 tool · 1 permission");
    expect(resolvedHtml).not.toContain('data-permission-state="pending"');
    expect(resolvedHtml).toContain("Tests passed.");
  });

  it("should render a submitted turn_steered message in ConversationView as a normal user prompt bubble followed by live Working output", () => {
    const steeredMidTurn = buildTranscript([
      { body: { type: "turn_started", text: "Summarize every app in this repo" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Scanning apps..." } },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
      { body: { type: "turn_steered", text: "Only inspect apps/speckit-acp" }, at: "2026-12-18T10:00:02.000Z" },
    ]);

    const midHtml = renderConversation(steeredMidTurn);
    expect(midHtml).toContain("Only inspect apps/speckit-acp");
    expect(midHtml.match(/<article[^>]*data-sender="user"/g)).toHaveLength(2);
    const steerPos = midHtml.indexOf("Only inspect apps/speckit-acp");
    const workingPos = midHtml.indexOf("data-assistant-working");
    expect(steerPos).toBeGreaterThan(-1);
    expect(workingPos).toBeGreaterThan(steerPos);

    const completedSteer = buildTranscript([
      { body: { type: "turn_started", text: "Summarize every app in this repo" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Scanning apps..." } },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
      { body: { type: "turn_steered", text: "Only inspect apps/speckit-acp" }, at: "2026-12-18T10:00:02.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Summary of speckit-acp." } },
        },
        at: "2026-12-18T10:00:03.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-18T10:00:05.000Z" },
    ]);

    const doneHtml = renderConversation(completedSteer);
    expect(doneHtml).toContain("Only inspect apps/speckit-acp");
    expect(doneHtml).toContain("Summary of speckit-acp.");
    expect(doneHtml).not.toContain("data-assistant-working");
  });
});

async function availableSpeechController() {
  const controller = new SpeechController({
    transport: new FakeSpeechTransport(),
    sink: new FakeSpeechSink(),
    isAudioSupported: () => true,
  });
  await controller.refreshAvailability();
  return controller;
}

function renderConversationWithSpeech(
  transcript: Transcript,
  controller: SpeechController,
  options: { isReadonly?: boolean; sessionKey?: string } = {},
): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]}>
      <ResponseSpeechProvider controller={controller}>
        <ConversationView
          transcript={transcript}
          sessionKey={options.sessionKey ?? "session-1"}
          agentLabel="Claude Code"
          isReadonly={options.isReadonly ?? false}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
        />
      </ResponseSpeechProvider>
    </Theme>,
  );
}

describe("ConversationView read-aloud integration", () => {
  it("should render a read-aloud control for completed replies with prose and keep existing copy/details actions", async () => {
    const controller = await availableSpeechController();
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Explain the fix" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "**All tests pass.** The fix is ready." } },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-18T10:00:03.000Z" },
    ]);
    const html = renderConversationWithSpeech(transcript, controller);
    expect(html).toContain('aria-label="Read response aloud"');
    expect(html).toContain("Copy reply");
    expect(html).toContain("All tests pass.");
    expect(html).toContain('data-agent-speech-content="true"');
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("should not render read-aloud while a reply is still streaming", async () => {
    const controller = await availableSpeechController();
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Streaming prompt" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Still streaming..." } },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
    ]);
    const html = renderConversationWithSpeech(transcript, controller);
    expect(html).not.toContain('aria-label="Read response aloud"');
  });

  it("should render a disabled explanation for completed replies with no speakable prose", async () => {
    const controller = await availableSpeechController();
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Show code" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: {
            sessionUpdate: "agent_message_chunk",
            content: { type: "text", text: "```ts\nconst secret = 1;\n```" },
          },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-18T10:00:02.000Z" },
    ]);
    const html = renderConversationWithSpeech(transcript, controller);
    expect(html).toContain('aria-label="Read response aloud"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("This response has no readable text to speak.");
  });

  it("should still offer read-aloud on historical and read-only replies without altering existing actions", async () => {
    const controller = await availableSpeechController();
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "Summarize" }, at: "2026-12-18T10:00:00.000Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "A historical summary." } },
        },
        at: "2026-12-18T10:00:01.000Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-18T10:00:02.000Z" },
    ]);
    const html = renderConversationWithSpeech(transcript, controller, { isReadonly: true, sessionKey: "history-1" });
    expect(html).toContain('aria-label="Read response aloud"');
    expect(html).toContain("Copy reply");
    expect(html).toContain("A historical summary.");
    expect(html).not.toContain('data-response-speech="unavailable"');
  });
});

describe("ConversationView delegated task notices", () => {
  it("renders delegated task failure and completion notices as structured cards instead of raw centered text", () => {
    const transcript = buildTranscript([
      {
        body: {
          type: "notice",
          level: "warning",
          message:
            'Delegated task "Explore synthex_lint core package" (Claude Code, e46d2a54-01a6-4780-a92a-0af8719d212f) failed: API Error: 503 auth_unavailable',
        },
        at: "2026-12-19T00:59:00.000Z",
      },
      {
        body: {
          type: "notice",
          level: "info",
          message:
            'Delegated task "Explore docs, examples, and git context" (opencode, 187e91ed-c2aa-4e76-b179-30f871119216) completed: Found 14 docs and 3 examples.',
        },
        at: "2026-12-19T00:59:10.000Z",
      },
    ]);

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationView
          transcript={transcript}
          agentLabel="Google Antigravity"
          isReadonly={false}
          delegatedTasks={[
            {
              taskId: "e46d2a54-01a6-4780-a92a-0af8719d212f",
              parentSessionId: "parent-1",
              childSessionId: "child-1",
              projectId: "demo",
              agentId: "claude",
              agentLabel: "Claude Code",
              title: "Explore synthex_lint core package",
              role: "research",
              status: "failed",
              workState: "result_available",
              summary: null,
              error: "API Error: 503 auth_unavailable",
              createdAt: "2026-12-19T00:58:50.000Z",
              completedAt: "2026-12-19T00:59:00.000Z",
            },
          ]}
          onRespond={() => {}}
          onRespondQuestion={async () => null}
          onInspectChildSession={() => {}}
        />
      </Theme>,
    );

    expect(html).toContain('data-testid="delegation-notice-card"');
    expect(html).toContain('data-status="failed"');
    expect(html).toContain('data-status="completed"');
    expect(html).toContain("Explore synthex_lint core package");
    expect(html).toContain("Explore docs, examples, and git context");
    expect(html).toContain("Claude Code");
    expect(html).toContain("OpenCode");
    expect(html).toContain("research");
    expect(html).toContain("Inspect");
    expect(html).toContain("API Error: 503 auth_unavailable");
    expect(html).toContain("Found 14 docs and 3 examples.");
    // Raw task UUIDs are not exposed in the chat card copy
    expect(html).not.toContain("e46d2a54-01a6-4780-a92a-0af8719d212f");
    expect(html).not.toContain("187e91ed-c2aa-4e76-b179-30f871119216");
  });
});
