import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import {
  clearSpeechFocusHighlight,
  collectDomWords,
  makeDomWordRange,
  prefersReducedMotion,
  resolveMappedWord,
  setSpeechFocusHighlight,
  type DomWord,
} from "../agent/speech/speech-focus-highlight.js";
import type { SpeakableReplyPlan } from "../agent/speech/speech-text.js";
import type { SpeechPlaybackView } from "../agent/speech/speech-view-model.js";
import {
  buildSegmentDomMaps,
  buildTimedWords,
  computeAutoScrollTop,
  computePlaybackPositionMs,
  findActiveWordIndex,
  type TimedSpeechWord,
} from "./speech-highlight.js";

interface HighlightIndex {
  domWords: DomWord[];
  segmentMaps: Array<Array<number | null>>;
}

export interface DocumentSpeechHighlightProps {
  viewportRef: RefObject<HTMLElement | null>;
  replyKey: string;
  active: SpeechPlaybackView | null;
  plan: SpeakableReplyPlan;
  enabled: boolean;
  /** Changes when the rendered document surface remounts/changes layout. */
  resetKey: string;
  /** When false, the user has taken over scrolling; highlights continue without moving the viewport. */
  autoScrollEnabled?: boolean;
  /** Called when the user scrolls manually so the Spaces UI can pause auto-scroll and offer resume. */
  onUserScroll?: () => void;
}

/**
 * Spaces read-aloud annotation: highlights only the active spoken word with the
 * CSS Custom Highlight API (no overlay above the text) and auto-scrolls the
 * document viewport to keep the current word visible.
 */
export function DocumentSpeechHighlight(props: DocumentSpeechHighlightProps) {
  const { viewportRef, replyKey, active, plan, enabled, resetKey } = props;
  const activeRef = useRef(active);
  const planRef = useRef(plan);
  const autoScrollEnabledRef = useRef(props.autoScrollEnabled ?? true);
  const onUserScrollRef = useRef(props.onUserScroll);
  activeRef.current = active;
  planRef.current = plan;
  autoScrollEnabledRef.current = props.autoScrollEnabled ?? true;
  onUserScrollRef.current = props.onUserScroll;
  const ownedActiveKey =
    active && active.replyKey === replyKey && active.contentFingerprint === plan.fingerprint
      ? active.replyKey
      : null;

  useEffect(() => {
    const viewport = viewportRef.current;
    const owned = ownedActiveKey !== null;
    if (!enabled || !viewport || !owned) {
      clearSpeechFocusHighlight();
      return;
    }

    let disposed = false;
    let index: HighlightIndex | null = null;
    let indexDirty = true;
    let lastWordKey = "";
    let lastWordRange: Range | null = null;
    let lastTimedKey = "";
    let lastProgrammaticScrollTop = viewport.scrollTop;
    let timedWords: TimedSpeechWord[] = [];

    const rebuildIndex = () => {
      const domWords = collectDomWords(viewport);
      index = {
        domWords,
        segmentMaps: buildSegmentDomMaps(
          planRef.current.segments,
          domWords.map((word) => word.token),
        ),
      };
      indexDirty = false;
      lastWordKey = "";
      lastWordRange = null;
    };

    const observer = new MutationObserver(() => {
      indexDirty = true;
    });
    observer.observe(viewport, { childList: true, subtree: true, characterData: true });

    const markUserScroll = () => {
      onUserScrollRef.current?.();
    };
    const onViewportScroll = () => {
      if (Math.abs(viewport.scrollTop - lastProgrammaticScrollTop) > 2) {
        markUserScroll();
      }
    };
    const onViewportKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "PageUp" ||
        event.key === "PageDown" ||
        event.key === "ArrowUp" ||
        event.key === "ArrowDown" ||
        event.key === "Home" ||
        event.key === "End" ||
        event.key === " "
      ) {
        markUserScroll();
      }
    };
    const onViewportPointerDown = (event: PointerEvent) => {
      // Scrollbar drags target the viewport element itself rather than document content.
      if (event.target === viewport) markUserScroll();
    };
    viewport.addEventListener("wheel", markUserScroll, { passive: true });
    viewport.addEventListener("touchmove", markUserScroll, { passive: true });
    viewport.addEventListener("pointerdown", onViewportPointerDown);
    viewport.addEventListener("scroll", onViewportScroll, { passive: true });
    viewport.addEventListener("keydown", onViewportKeyDown);

    let frame = 0;
    const tick = () => {
      if (disposed) return;
      const current = activeRef.current;
      const currentPlan = planRef.current;
      if (!current || current.replyKey !== replyKey || current.contentFingerprint !== currentPlan.fingerprint) {
        clearSpeechFocusHighlight();
        lastWordKey = "";
        lastWordRange = null;
        frame = requestAnimationFrame(tick);
        return;
      }
      if (current.phase === "preparing") {
        clearSpeechFocusHighlight();
        lastWordKey = "";
        lastWordRange = null;
        frame = requestAnimationFrame(tick);
        return;
      }
      if (indexDirty || !index) rebuildIndex();
      const domWords = index!.domWords;
      const segmentMap = index!.segmentMaps[current.segmentIndex];
      const segmentText = currentPlan.segments[current.segmentIndex];
      if (!segmentMap || !segmentText || segmentMap.length === 0) {
        clearSpeechFocusHighlight();
        lastWordKey = "";
        lastWordRange = null;
        frame = requestAnimationFrame(tick);
        return;
      }
      const positionMs = computePlaybackPositionMs(current, Date.now());
      const timedKey = `${current.segmentIndex}:${current.segmentDurationMs}:${segmentText.length}`;
      if (timedKey !== lastTimedKey) {
        timedWords = buildTimedWords(segmentText, current.segmentDurationMs);
        lastTimedKey = timedKey;
      }
      const wordIndex = findActiveWordIndex(timedWords, positionMs);
      if (wordIndex < 0) {
        clearSpeechFocusHighlight();
        lastWordKey = "";
        lastWordRange = null;
        frame = requestAnimationFrame(tick);
        return;
      }
      const timedWord = timedWords[wordIndex]!;
      const wordKey = `${current.segmentIndex}:${wordIndex}:${current.segmentDurationMs}:${current.contentFingerprint}`;
      if (wordKey !== lastWordKey) {
        const mappedIndex = resolveMappedWord(segmentMap, wordIndex, timedWords, timedWord.sentenceIndex);
        const domWord = mappedIndex !== null ? domWords[mappedIndex] : undefined;
        const range = domWord ? makeDomWordRange(domWord, domWord) : null;
        if (range && !range.collapsed) setSpeechFocusHighlight(range);
        else clearSpeechFocusHighlight();
        lastWordKey = wordKey;
        lastWordRange = range && !range.collapsed ? range : null;
      }
      if (current.phase === "paused" && wordKey === lastWordKey) {
        frame = requestAnimationFrame(tick);
        return;
      }
      if (autoScrollEnabledRef.current && current.phase === "playing" && lastWordRange) {
        const rect = lastWordRange.getBoundingClientRect();
        const viewportRect = viewport.getBoundingClientRect();
        if (viewport.clientHeight > 0 && rect.height > 0) {
          const targetTop = computeAutoScrollTop({
            wordTop: rect.top,
            wordHeight: rect.height,
            viewportTop: viewportRect.top,
            viewportHeight: viewport.clientHeight,
            scrollTop: viewport.scrollTop,
            scrollHeight: viewport.scrollHeight,
            clientHeight: viewport.clientHeight,
            targetRatio: 0.42,
          });
          const diff = targetTop - viewport.scrollTop;
          if (Math.abs(diff) > 0.5) {
            viewport.scrollTop = prefersReducedMotion() ? targetTop : viewport.scrollTop + diff * 0.14;
            lastProgrammaticScrollTop = viewport.scrollTop;
          } else if (diff !== 0) {
            viewport.scrollTop = targetTop;
            lastProgrammaticScrollTop = viewport.scrollTop;
          }
        }
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.removeEventListener("wheel", markUserScroll);
      viewport.removeEventListener("touchmove", markUserScroll);
      viewport.removeEventListener("pointerdown", onViewportPointerDown);
      viewport.removeEventListener("scroll", onViewportScroll);
      viewport.removeEventListener("keydown", onViewportKeyDown);
      clearSpeechFocusHighlight();
    };
  }, [enabled, replyKey, plan.fingerprint, viewportRef, resetKey, ownedActiveKey]);

  return null;
}
