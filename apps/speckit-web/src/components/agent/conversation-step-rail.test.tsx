import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { EMPTY_TRANSCRIPT, reduceTranscript, type Transcript } from "../../acp/transcript";
import type { GatewayEventBody } from "../../acp/types";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { ConversationStepRail, ConversationStepRailPortal } from "./conversation-step-rail";
import type { ConversationTurn } from "./conversation-turns";
import { ConversationView } from "./conversation-view";

const COMPONENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".tsx") && !entry.name.endsWith(".test.tsx")) {
      results.push(full);
    }
  }
  return results;
}

function buildTranscript(events: { body: GatewayEventBody; at: string }[]): Transcript {
  return events.reduce(
    (state, entry, index) => reduceTranscript(state, { ...entry.body, seq: index + 1, at: entry.at }),
    EMPTY_TRANSCRIPT,
  );
}

function makeTurn(index: number, label: string, overrides?: Partial<ConversationTurn>): ConversationTurn {
  return {
    id: `turn-${index}`,
    index,
    label,
    at: `2026-12-14T10:0${index}:00.000Z`,
    isLive: false,
    blockIds: [`turn-${index}`],
    ...overrides,
  };
}

describe("ConversationStepRail", () => {
  it("should render nothing when there are fewer than 2 turns", () => {
    const scrollRef = createRef<HTMLElement | null>();
    const listRef = createRef<HTMLElement | null>();

    const emptyHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationStepRail turns={[]} scrollContainerRef={scrollRef} messageListRef={listRef} />
      </Theme>,
    );
    expect(emptyHtml).not.toContain("sk-step-rail");

    const singleTurnHtml = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationStepRail
          turns={[makeTurn(1, "First prompt")]}
          scrollContainerRef={scrollRef}
          messageListRef={listRef}
        />
      </Theme>,
    );
    expect(singleTurnHtml).not.toContain("sk-step-rail");
  });

  it("should render one accessible dash button per turn when 2 or more turns exist", () => {
    const scrollRef = createRef<HTMLElement | null>();
    const listRef = createRef<HTMLElement | null>();
    const turns = [
      makeTurn(1, "Define user stories"),
      makeTurn(2, "Plan database schema"),
      makeTurn(3, "Implement API routes", { isLive: true }),
    ];

    const html = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]}>
        <ConversationStepRail turns={turns} scrollContainerRef={scrollRef} messageListRef={listRef} />
      </Theme>,
    );

    expect(html).toContain('aria-label="Conversation turns"');
    expect(html).toContain('aria-label="Jump to turn 1: Define user stories"');
    expect(html).toContain('aria-label="Jump to turn 2: Plan database schema"');
    expect(html).toContain('aria-label="Jump to turn 3: Implement API routes"');
    expect(html).toContain('data-live="true"');
    expect(html).toContain('aria-current="location"');
  });

  it("should tag user and assistant ChatMessage elements with matching turn ids in ConversationView", () => {
    const transcript = buildTranscript([
      { body: { type: "turn_started", text: "First question" }, at: "2026-12-14T10:00:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "First answer" } },
        },
        at: "2026-12-14T10:00:01Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-14T10:00:02Z" },
      { body: { type: "turn_started", text: "Second question" }, at: "2026-12-14T10:01:00Z" },
      {
        body: {
          type: "update",
          update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Second answer" } },
        },
        at: "2026-12-14T10:01:01Z",
      },
      { body: { type: "turn_ended", stopReason: "end_turn" }, at: "2026-12-14T10:01:02Z" },
    ]);

    const html = renderToStaticMarkup(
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

    const anchorMatches = html.match(/data-turn-anchor="[^"]+"/g) ?? [];
    const turnIdMatches = html.match(/data-turn-id="[^"]+"/g) ?? [];
    expect(anchorMatches).toHaveLength(2);
    expect(turnIdMatches).toHaveLength(4);
  });

  it("should wrap every ChatLayout surface in a sk-chat-workspace-stage container for step-rail anchoring", () => {
    const missingStage: string[] = [];
    let chatLayoutFiles = 0;

    for (const file of collectTsxFiles(COMPONENTS_DIR)) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("ChatLayout")) continue;
      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      let rendersChatLayout = false;
      const visit = (node: ts.Node) => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          node.tagName.getText() === "ChatLayout"
        ) {
          rendersChatLayout = true;
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
      if (!rendersChatLayout) continue;
      chatLayoutFiles += 1;
      if (!source.includes("sk-chat-workspace-stage")) {
        missingStage.push(path.relative(COMPONENTS_DIR, file));
      }
    }

    expect(chatLayoutFiles).toBeGreaterThanOrEqual(5);
    expect(missingStage).toEqual([]);
  });

  it("should wrap ConversationStepRail and ConversationStepRailPortal in React.memo and avoid re-subscribing listeners on turns changes", () => {
    expect((ConversationStepRail as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for("react.memo"));
    expect((ConversationStepRailPortal as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for("react.memo"));

    const railSource = readFileSync(path.join(COMPONENTS_DIR, "agent/conversation-step-rail.tsx"), "utf8");
    // Must not depend on `turns` in the scroll/ResizeObserver listener effect
    expect(railSource).not.toMatch(/},\s*\[\s*turns\s*,\s*scrollContainerRef/);
    // Must support TurnLayoutIndex O(log N) scroll-spy and two-phase jump callback
    expect(railSource).toContain("layoutIndex");
    expect(railSource).toContain("onRequestJumpToTurn");
  });
});
