import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import {
  AT_BOTTOM_THRESHOLD_PX,
  ChatScrollButton,
  INITIAL_SCROLL_TRACKER_STATE,
  SCROLL_BUTTON_THRESHOLD_PX,
  reduceScrollActivity,
  reduceScrollJump,
  reduceScrollPosition,
  shouldMeasureScrollActivity,
  transcriptActivityKey,
} from "./chat-scroll-button";
import { EMPTY_TRANSCRIPT, reduceTranscript } from "../../acp/transcript";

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

function hasJsxAttribute(el: ts.JsxOpeningLikeElement, name: string): boolean {
  return el.attributes.properties.some((prop) => ts.isJsxAttribute(prop) && prop.name.getText() === name);
}

describe("ChatScrollButton state transitions", () => {
  it("should dismiss 'New messages' and hide the button when the user manually scrolls back to the bottom", () => {
    // Start locked at the bottom of a long conversation.
    let state = INITIAL_SCROLL_TRACKER_STATE;

    // 1. User scrolls up 800px.
    state = reduceScrollPosition(state, {
      scrollTop: 2600,
      lastScrollTop: 3400,
      distanceFromBottom: 800,
    });
    expect(state.isFollowing).toBe(false);
    expect(state.isScrolledUp).toBe(true);
    expect(state.hasNewMessages).toBe(false);

    // 2. New message arrives while user is scrolled up.
    state = reduceScrollActivity(state, { distanceFromBottom: 1200 });
    expect(state.isScrolledUp).toBe(true);
    expect(state.hasNewMessages).toBe(true);

    // 3. User scrolls partway down (still far from end): "New messages" remains visible.
    state = reduceScrollPosition(state, {
      scrollTop: 3300,
      lastScrollTop: 2600,
      distanceFromBottom: 500,
    });
    expect(state.isScrolledUp).toBe(true);
    expect(state.hasNewMessages).toBe(true);

    // 4. User scrolls into the bottom threshold (<= 100px): button and "New messages" clear.
    state = reduceScrollPosition(state, {
      scrollTop: 3750,
      lastScrollTop: 3300,
      distanceFromBottom: SCROLL_BUTTON_THRESHOLD_PX - 20,
    });
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);

    // 5. User reaches the very end (dist = 0): re-locks onto stream, button stays hidden.
    state = reduceScrollPosition(state, {
      scrollTop: 3800,
      lastScrollTop: 3750,
      distanceFromBottom: 0,
    });
    expect(state.isFollowing).toBe(true);
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);
  });

  it("should not flash 'New messages' when new content arrives while locked at the bottom", () => {
    let state = INITIAL_SCROLL_TRACKER_STATE;

    // A tall reply arrives before ChatLayout's spring catches up (momentary dist > 100).
    state = reduceScrollActivity(state, { distanceFromBottom: 420 });
    expect(state.isFollowing).toBe(true);
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);
  });

  it("should show 'New messages' if the user unlocked slightly above the bottom and a new message pushes content past threshold", () => {
    let state = INITIAL_SCROLL_TRACKER_STATE;

    // User scrolled slightly up (50px from bottom — unlocked, button not shown yet).
    state = reduceScrollPosition(state, {
      scrollTop: 950,
      lastScrollTop: 1000,
      distanceFromBottom: 50,
    });
    expect(state.isFollowing).toBe(false);
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);

    // New message grows content by 250px -> now 300px from bottom.
    state = reduceScrollActivity(state, { distanceFromBottom: 300 });
    expect(state.isScrolledUp).toBe(true);
    expect(state.hasNewMessages).toBe(true);
  });

  it("should not unlock on sub-pixel bottom bounce (rubber-banding) at the end", () => {
    let state = INITIAL_SCROLL_TRACKER_STATE;
    state = reduceScrollPosition(state, {
      scrollTop: 1999.5,
      lastScrollTop: 2000,
      distanceFromBottom: 0.5,
    });
    expect(state.isFollowing).toBe(true);
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);
  });

  it("should immediately dismiss and re-lock when the user clicks the scroll button", () => {
    const state = reduceScrollJump();
    expect(state).toEqual({
      isFollowing: true,
      isScrolledUp: false,
      hasNewMessages: false,
    });
  });

  it("should re-lock once scrolled within AT_BOTTOM_THRESHOLD_PX", () => {
    let state = reduceScrollPosition(INITIAL_SCROLL_TRACKER_STATE, {
      scrollTop: 200,
      lastScrollTop: 600,
      distanceFromBottom: 400,
    });
    expect(state.isFollowing).toBe(false);

    state = reduceScrollPosition(state, {
      scrollTop: 592,
      lastScrollTop: 200,
      distanceFromBottom: AT_BOTTOM_THRESHOLD_PX - 2,
    });
    expect(state.isFollowing).toBe(true);
    expect(state.isScrolledUp).toBe(false);
    expect(state.hasNewMessages).toBe(false);
  });

  it("should advance transcriptActivityKey only for visible conversation items, not metadata updates", () => {
    const t1 = reduceTranscript(EMPTY_TRANSCRIPT, {
      type: "turn_started",
      text: "Hello",
      seq: 1,
      at: "2026-12-01T00:00:00Z",
    });
    const k1 = transcriptActivityKey(t1);

    // Metadata-only event (session_title) should not change the visible activity key.
    const t2 = reduceTranscript(t1, {
      type: "session_title",
      title: "Greeting",
      source: "generated",
      seq: 2,
      at: "2026-12-01T00:00:01Z",
    });
    expect(transcriptActivityKey(t2)).toBe(k1);

    // Streamed assistant text changes the activity key.
    const t3 = reduceTranscript(t2, {
      type: "update",
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hi there!" } },
      seq: 3,
      at: "2026-12-01T00:00:02Z",
    });
    expect(transcriptActivityKey(t3)).not.toBe(k1);
  });
});

describe("ChatLayout scroll button wiring", () => {
  it("should pass an explicit scrollButton to every ChatLayout so Astryx's sticky New messages default is never used", () => {
    const violations: string[] = [];
    let layoutCount = 0;

    for (const file of collectTsxFiles(COMPONENTS_DIR)) {
      const rel = path.relative(COMPONENTS_DIR, file);
      const source = readFileSync(file, "utf8");
      if (!source.includes("ChatLayout")) continue;

      const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          if (node.tagName.getText() === "ChatLayout") {
            layoutCount += 1;
            if (!hasJsxAttribute(node, "scrollButton")) {
              violations.push(
                `${rel}: <ChatLayout> omits scrollButton; Astryx's default useChatNewMessages never dismisses "New messages" on manual scroll to bottom`,
              );
            }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    }

    expect(layoutCount).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });
});

describe("ChatScrollButton streaming fast-path", () => {
  it("should be memoized and skip scrollHeight layout reads while following the stream", () => {
    expect((ChatScrollButton as unknown as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for("react.memo"));
    expect(shouldMeasureScrollActivity({ isFollowing: true, isScrolledUp: false, hasNewMessages: false })).toBe(false);
    expect(shouldMeasureScrollActivity({ isFollowing: false, isScrolledUp: true, hasNewMessages: false })).toBe(true);

    const source = readFileSync(path.join(COMPONENTS_DIR, "agent/chat-scroll-button.tsx"), "utf8");
    expect(source).toContain("if (!shouldMeasureScrollActivity(stateRef.current)) return;");
  });
});
