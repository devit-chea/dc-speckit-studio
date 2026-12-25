import { ChatLayoutScrollButton, useChatLayoutContext } from "@astryxdesign/core/Chat";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import type { Transcript, TranscriptItem } from "../../acp/transcript";

/** Matches Astryx `useChatStreamScroll` default threshold for showing the scroll-to-bottom button. */
export const SCROLL_BUTTON_THRESHOLD_PX = 100;
/** Matches Astryx `useChatStreamScroll` default threshold for re-locking at the bottom. */
export const AT_BOTTOM_THRESHOLD_PX = 10;

export interface ScrollTrackerState {
  /** True while anchored to the latest messages (user has not scrolled up). */
  isFollowing: boolean;
  /** True while scrolled above the bottom threshold and not following. */
  isScrolledUp: boolean;
  /** True when new conversation content arrived while unlocked above the bottom. */
  hasNewMessages: boolean;
}

export const INITIAL_SCROLL_TRACKER_STATE: ScrollTrackerState = {
  isFollowing: true,
  isScrolledUp: false,
  hasNewMessages: false,
};

export interface ScrollPositionSample {
  scrollTop: number;
  lastScrollTop: number;
  distanceFromBottom: number;
}

/**
 * Pure transition for scroll/scrollend events.
 * Dismisses `hasNewMessages` as soon as the user scrolls back into the bottom threshold
 * (unlike Astryx's default `useChatNewMessages`, which only clears on button click).
 */
export function reduceScrollPosition(state: ScrollTrackerState, sample: ScrollPositionSample): ScrollTrackerState {
  const { scrollTop, lastScrollTop, distanceFromBottom } = sample;
  const isScrollingUp = scrollTop < lastScrollTop;
  const landedAtBottom = distanceFromBottom < 1;

  let isFollowing = state.isFollowing;
  if (isScrollingUp && !landedAtBottom) {
    isFollowing = false;
  } else if (distanceFromBottom <= AT_BOTTOM_THRESHOLD_PX) {
    isFollowing = true;
  }

  const isScrolledUp = !isFollowing && distanceFromBottom > SCROLL_BUTTON_THRESHOLD_PX;
  const hasNewMessages = isFollowing || distanceFromBottom <= SCROLL_BUTTON_THRESHOLD_PX ? false : state.hasNewMessages;

  if (
    isFollowing === state.isFollowing &&
    isScrolledUp === state.isScrolledUp &&
    hasNewMessages === state.hasNewMessages
  ) {
    return state;
  }
  return { isFollowing, isScrolledUp, hasNewMessages };
}

/**
 * Pure transition when visible transcript content grows (new message or streamed chunk).
 * Never flashes the button while locked onto the stream.
 */
export function reduceScrollActivity(
  state: ScrollTrackerState,
  sample: { distanceFromBottom: number },
): ScrollTrackerState {
  if (state.isFollowing) {
    return state;
  }
  if (sample.distanceFromBottom <= SCROLL_BUTTON_THRESHOLD_PX) {
    if (!state.isScrolledUp && !state.hasNewMessages) return state;
    return { ...state, isScrolledUp: false, hasNewMessages: false };
  }
  if (state.isScrolledUp && state.hasNewMessages) {
    return state;
  }
  return { ...state, isScrolledUp: true, hasNewMessages: true };
}

/** Pure guard: while locked onto the stream bottom, activity updates never need a synchronous `scrollHeight` read. */
export function shouldMeasureScrollActivity(state: ScrollTrackerState): boolean {
  return !state.isFollowing;
}

/** Pure transition when the user clicks the scroll-to-bottom / "New messages" button. */
export function reduceScrollJump(): ScrollTrackerState {
  return INITIAL_SCROLL_TRACKER_STATE;
}

function itemFingerprint(item: TranscriptItem | undefined): string {
  if (!item) return "";
  switch (item.kind) {
    case "user":
    case "agent":
    case "thought":
    case "notice":
      return `${item.id}:${item.text.length}`;
    case "tools":
      return `${item.id}:${item.toolCallIds.length}`;
    case "permission":
      return `${item.id}:${item.resolution ? 1 : 0}`;
    case "question":
      return `${item.id}:${item.resolution ? 1 : 0}`;
  }
}

/** Changes only when rendered transcript items change (ignores metadata-only events like session_title). */
export function transcriptActivityKey(transcript: Transcript): string {
  const count = transcript.items.length;
  if (count === 0) return "0";
  return `${count}:${itemFingerprint(transcript.items[count - 1])}`;
}

function measureDistanceFromBottom(el: HTMLElement): number {
  return Math.max(0, el.scrollHeight - el.scrollTop - el.clientHeight);
}

interface ChatScrollButtonProps {
  /** Resets scroll tracking when switching chats or starting a new conversation. */
  sessionKey: string | null;
  transcript: Transcript;
}

/**
 * Scroll-to-bottom / "New messages" button for Astryx `ChatLayout`.
 * Replaces ChatLayout's built-in scroll button because Astryx v0.7.17's internal
 * `useChatNewMessages` only clears `hasNewMessages` on click and leaves the pill
 * stuck visible after the user manually scrolls to the end.
 */
export const ChatScrollButton = memo(function ChatScrollButton({ sessionKey, transcript }: ChatScrollButtonProps) {
  const layoutContext = useChatLayoutContext();
  const scrollContainerRef = layoutContext?.scrollContainerRef;
  const activityKey = transcriptActivityKey(transcript);

  const [state, setState] = useState<ScrollTrackerState>(INITIAL_SCROLL_TRACKER_STATE);
  const stateRef = useRef(state);
  stateRef.current = state;

  const lastScrollTopRef = useRef(0);
  const prevActivityKeyRef = useRef(activityKey);
  const prevSessionKeyRef = useRef(sessionKey);
  const settleAfterJumpRef = useRef<(() => void) | null>(null);

  const applyState = useCallback((next: ScrollTrackerState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  // Reset tracking when switching sessions or clearing the conversation.
  useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey || activityKey === "0") {
      prevSessionKeyRef.current = sessionKey;
      prevActivityKeyRef.current = activityKey;
      settleAfterJumpRef.current?.();
      settleAfterJumpRef.current = null;
      const el = scrollContainerRef?.current;
      lastScrollTopRef.current = el?.scrollTop ?? 0;
      applyState(INITIAL_SCROLL_TRACKER_STATE);
    }
  }, [sessionKey, activityKey, scrollContainerRef, applyState]);

  // Listen to scroll/scrollend on ChatLayout's scroll container and viewport resizes.
  useEffect(() => {
    const el = scrollContainerRef?.current;
    if (!el) return;
    lastScrollTopRef.current = el.scrollTop;

    const handleScroll = () => {
      const scrollTop = el.scrollTop;
      const distanceFromBottom = measureDistanceFromBottom(el);
      const next = reduceScrollPosition(stateRef.current, {
        scrollTop,
        lastScrollTop: lastScrollTopRef.current,
        distanceFromBottom,
      });
      lastScrollTopRef.current = scrollTop;
      applyState(next);
    };

    const handleScrollEnd = () => {
      const scrollTop = el.scrollTop;
      const distanceFromBottom = measureDistanceFromBottom(el);
      const next = reduceScrollPosition(stateRef.current, {
        scrollTop,
        lastScrollTop: scrollTop,
        distanceFromBottom,
      });
      lastScrollTopRef.current = scrollTop;
      applyState(next);
    };

    el.addEventListener("scroll", handleScroll, { passive: true });
    el.addEventListener("scrollend", handleScrollEnd);
    window.addEventListener("resize", handleScrollEnd);
    return () => {
      el.removeEventListener("scroll", handleScroll);
      el.removeEventListener("scrollend", handleScrollEnd);
      window.removeEventListener("resize", handleScrollEnd);
      settleAfterJumpRef.current?.();
      settleAfterJumpRef.current = null;
    };
  }, [scrollContainerRef, applyState]);

  // Flag "New messages" when visible transcript content grows while scrolled up.
  useEffect(() => {
    if (prevActivityKeyRef.current === activityKey) return;
    prevActivityKeyRef.current = activityKey;
    if (activityKey === "0") return;
    if (!shouldMeasureScrollActivity(stateRef.current)) return;
    const el = scrollContainerRef?.current;
    if (!el) return;
    const next = reduceScrollActivity(stateRef.current, {
      distanceFromBottom: measureDistanceFromBottom(el),
    });
    applyState(next);
  }, [activityKey, scrollContainerRef, applyState]);

  const handleClick = useCallback(() => {
    settleAfterJumpRef.current?.();
    settleAfterJumpRef.current = null;
    applyState(reduceScrollJump());
    const el = scrollContainerRef?.current;
    if (!el) return;

    const prefersReducedMotion =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const targetTop = Math.max(0, el.scrollHeight - el.clientHeight);
    el.scrollTo({ top: targetTop, behavior: prefersReducedMotion ? "instant" : "smooth" });

    // If streaming extends scrollHeight during the smooth scroll, snap to the final bottom
    // on scrollend (unless the user manually scrolled back up mid-flight) so ChatLayout re-locks.
    if (!prefersReducedMotion) {
      const onJumpEnd = () => {
        el.removeEventListener("scrollend", onJumpEnd);
        settleAfterJumpRef.current = null;
        if (stateRef.current.isFollowing && measureDistanceFromBottom(el) > AT_BOTTOM_THRESHOLD_PX) {
          el.scrollTo({ top: Math.max(0, el.scrollHeight - el.clientHeight), behavior: "instant" });
          lastScrollTopRef.current = el.scrollTop;
        }
      };
      el.addEventListener("scrollend", onJumpEnd, { once: true });
      settleAfterJumpRef.current = () => el.removeEventListener("scrollend", onJumpEnd);
    }
  }, [scrollContainerRef, applyState]);

  return (
    <ChatLayoutScrollButton
      isVisible={state.isScrolledUp || state.hasNewMessages}
      label={state.hasNewMessages ? "New messages" : undefined}
      onClick={handleClick}
    />
  );
});
