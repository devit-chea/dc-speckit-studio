import type { RefObject } from "react";
import { useEffect, useRef } from "react";
import {
  buildSegmentDomMaps,
  buildTimedWords,
  computePlaybackPositionMs,
  findActiveWordIndex,
  type TimedSpeechWord,
} from "../../spaces/speech-highlight.js";
import {
  clearSpeechFocusHighlight,
  collectDomWordsFromRoots,
  makeDomWordRange,
  resolveMappedWord,
  setSpeechFocusHighlight,
  type DomWord,
} from "./speech-focus-highlight.js";
import type { SpeakableReplyPlan } from "./speech-text.js";
import type { SpeechPlaybackView } from "./speech-view-model.js";

interface HighlightIndex {
  domWords: DomWord[];
  segmentMaps: Array<Array<number | null>>;
}

export interface ReplySpeechHighlightProps {
  /** Root element containing the reply; only `[data-agent-speech-content="true"]` prose is highlighted. */
  rootRef: RefObject<HTMLElement | null>;
  replyKey: string;
  active: SpeechPlaybackView | null;
  plan: SpeakableReplyPlan;
  enabled: boolean;
}

/**
 * Highlights the active spoken word inside an agent conversation reply using the
 * CSS Custom Highlight API. Unlike Spaces documents, this never scrolls the view.
 */
export function ReplySpeechHighlight({ rootRef, replyKey, active, plan, enabled }: ReplySpeechHighlightProps) {
  const activeRef = useRef(active);
  const planRef = useRef(plan);
  activeRef.current = active;
  planRef.current = plan;
  const ownedActiveKey =
    active && active.replyKey === replyKey && active.contentFingerprint === plan.fingerprint
      ? active.replyKey
      : null;

  useEffect(() => {
    const root = rootRef.current;
    // Inactive replies must not clear the highlight owned by another reply.
    if (!enabled || !root || ownedActiveKey === null) return;

    let disposed = false;
    let index: HighlightIndex | null = null;
    let indexDirty = true;
    let lastWordKey = "";
    let lastTimedKey = "";
    let timedWords: TimedSpeechWord[] = [];

    const rebuildIndex = () => {
      const roots = Array.from(root.querySelectorAll<HTMLElement>('[data-agent-speech-content="true"]'));
      const domWords = collectDomWordsFromRoots(roots);
      index = {
        domWords,
        segmentMaps: buildSegmentDomMaps(
          planRef.current.segments,
          domWords.map((word) => word.token),
        ),
      };
      indexDirty = false;
      lastWordKey = "";
    };

    const observer = new MutationObserver(() => {
      indexDirty = true;
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });

    let frame = 0;
    const tick = () => {
      if (disposed) return;
      const current = activeRef.current;
      const currentPlan = planRef.current;
      if (
        !current ||
        current.replyKey !== replyKey ||
        current.contentFingerprint !== currentPlan.fingerprint
      ) {
        clearSpeechFocusHighlight();
        lastWordKey = "";
        frame = requestAnimationFrame(tick);
        return;
      }
      if (current.phase === "preparing") {
        clearSpeechFocusHighlight();
        lastWordKey = "";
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
      }
      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      clearSpeechFocusHighlight();
    };
  }, [enabled, replyKey, plan.fingerprint, rootRef, ownedActiveKey]);

  return null;
}
