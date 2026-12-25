import { useChatLayoutContext } from "@astryxdesign/core/Chat";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AT_BOTTOM_THRESHOLD_PX } from "./chat-scroll-button";
import type { TurnSnapshot } from "./conversation-turns";
import {
  computeAnchorScrollDelta,
  computeTurnWindowPlan,
  DEFAULT_OVERSCAN_PX,
  TurnLayoutIndex,
  WINDOWING_TURN_THRESHOLD,
  type TurnWindowPlan,
} from "./turn-layout-index";

const DEFAULT_VIEWPORT_HEIGHT_PX = 800;
const BALANCED_GAP_PX = 16;
const COMPACT_GAP_PX = 8;

export interface UseTurnWindowOptions {
  snapshots: readonly TurnSnapshot[];
  sessionKey?: string | null;
  density: "compact" | "balanced";
  messageListRef: RefObject<HTMLDivElement | null>;
  isBusy: boolean;
}

export interface UseTurnWindowResult {
  layoutIndex: TurnLayoutIndex;
  plan: TurnWindowPlan;
  registerTurnNode: (turnId: string, node: HTMLElement | null) => void;
  requestJumpToTurn: (turnId: string) => void;
  clearJumpTarget: () => void;
}

interface ViewportSample {
  scrollTop: number | null;
  viewportHeight: number;
  isBottomAnchored: boolean;
}

function findEnclosingTurnId(node: Node | null, listEl: HTMLElement): string | null {
  let current: Node | null = node;
  while (current && current !== listEl) {
    if (current instanceof HTMLElement) {
      const turnId = current.getAttribute("data-turn-window-id");
      if (turnId) return turnId;
    }
    current = current.parentNode;
  }
  return null;
}

/**
 * Flow-based variable-height turn windowing hook for `ConversationView`.
 * - Bypasses windowing for short conversations (`<= 24` turns).
 * - Starts bottom-anchored on initial open of long sessions so the latest turns mount immediately.
 * - Uses one pooled `ResizeObserver` to measure mounted turns and adjust `scrollTop` smoothly
 *   when upper turns change height while reading history.
 * - Pins active live turn, text selection turn, keyboard focus turn, and step-rail jump target.
 */
export function useTurnWindow({
  snapshots,
  sessionKey,
  density,
  messageListRef,
  isBusy,
}: UseTurnWindowOptions): UseTurnWindowResult {
  const layoutContext = useChatLayoutContext();
  const scrollContainerRef = layoutContext?.scrollContainerRef;
  const gapPx = density === "compact" ? COMPACT_GAP_PX : BALANCED_GAP_PX;

  const indexRef = useRef<TurnLayoutIndex | null>(null);
  if (!indexRef.current) {
    indexRef.current = new TurnLayoutIndex();
  }
  const layoutIndex = indexRef.current;

  const prevSessionKeyRef = useRef(sessionKey);
  if (prevSessionKeyRef.current !== sessionKey) {
    prevSessionKeyRef.current = sessionKey;
    layoutIndex.clear();
  }

  // Keep layoutIndex prefix sums synchronously up-to-date with the current snapshots.
  layoutIndex.syncTurns(snapshots, gapPx);

  const [viewport, setViewport] = useState<ViewportSample>({
    scrollTop: null,
    viewportHeight: DEFAULT_VIEWPORT_HEIGHT_PX,
    isBottomAnchored: true,
  });
  const [layoutRevision, setLayoutRevision] = useState(0);
  const [selectionTurnId, setSelectionTurnId] = useState<string | null>(null);
  const [focusTurnId, setFocusTurnId] = useState<string | null>(null);
  const [jumpTurnId, setJumpTurnId] = useState<string | null>(null);

  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  // Reset viewport & island state whenever the active session changes.
  useEffect(() => {
    setViewport({
      scrollTop: null,
      viewportHeight: scrollContainerRef?.current?.clientHeight || DEFAULT_VIEWPORT_HEIGHT_PX,
      isBottomAnchored: true,
    });
    setSelectionTurnId(null);
    setFocusTurnId(null);
    setJumpTurnId(null);
  }, [sessionKey, scrollContainerRef]);

  const shouldWindow = snapshots.length > WINDOWING_TURN_THRESHOLD;

  // Track scroll position & viewport size via one rAF-throttled listener when windowing is active.
  useEffect(() => {
    if (!shouldWindow) return;
    const scrollEl = scrollContainerRef?.current;
    if (!scrollEl) return;

    let rafId = 0;
    const syncScroll = () => {
      rafId = 0;
      const scrollTop = scrollEl.scrollTop;
      const viewportHeight = Math.max(120, scrollEl.clientHeight);
      const distanceFromBottom = Math.max(0, scrollEl.scrollHeight - scrollTop - viewportHeight);
      const isBottomAnchored = distanceFromBottom <= AT_BOTTOM_THRESHOLD_PX;

      setViewport((prev) => {
        if (
          prev.scrollTop !== null &&
          Math.abs(prev.scrollTop - scrollTop) < 32 &&
          prev.viewportHeight === viewportHeight &&
          prev.isBottomAnchored === isBottomAnchored
        ) {
          return prev;
        }
        return { scrollTop, viewportHeight, isBottomAnchored };
      });
    };

    const scheduleSync = () => {
      if (rafId !== 0) return;
      rafId = requestAnimationFrame(syncScroll);
    };

    scheduleSync();
    scrollEl.addEventListener("scroll", scheduleSync, { passive: true });
    window.addEventListener("resize", scheduleSync);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(scheduleSync);
      resizeObserver.observe(scrollEl);
    }

    return () => {
      if (rafId !== 0) cancelAnimationFrame(rafId);
      scrollEl.removeEventListener("scroll", scheduleSync);
      window.removeEventListener("resize", scheduleSync);
      resizeObserver?.disconnect();
    };
  }, [shouldWindow, scrollContainerRef]);

  // Pooled ResizeObserver for mounted turn elements + upward scroll anchoring (active only when windowing).
  const turnNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const nodeToTurnIdRef = useRef<WeakMap<Element, string>>(new WeakMap());
  const observerRef = useRef<ResizeObserver | null>(null);
  const previousRangeRef = useRef<{ startIndex: number; endIndex: number }>({ startIndex: 0, endIndex: -1 });

  useEffect(() => {
    if (!shouldWindow || typeof ResizeObserver === "undefined") return;
    let pendingRevisionFrame = 0;
    const observer = new ResizeObserver((entries) => {
      const scrollEl = scrollContainerRef?.current;
      let totalAnchorDelta = 0;
      let anyChanged = false;

      const currentScrollTop = scrollEl?.scrollTop ?? 0;
      const isLockedToBottom =
        !scrollEl ||
        Math.max(0, scrollEl.scrollHeight - currentScrollTop - scrollEl.clientHeight) <= AT_BOTTOM_THRESHOLD_PX;

      for (const entry of entries) {
        const turnId = nodeToTurnIdRef.current.get(entry.target);
        if (!turnId) continue;
        const measuredHeight =
          entry.borderBoxSize?.[0]?.blockSize ?? (entry.target as HTMLElement).getBoundingClientRect().height;
        const change = layoutIndex.recordMeasuredHeight(turnId, measuredHeight);
        if (!change.changed) continue;
        anyChanged = true;
        totalAnchorDelta += computeAnchorScrollDelta({
          previousTop: change.previousTop,
          previousBottom: change.previousBottom,
          wasMeasured: change.wasMeasured,
          deltaPx: change.deltaPx,
          scrollTop: currentScrollTop,
          isLockedToBottom,
        });
      }

      if (scrollEl && totalAnchorDelta !== 0) {
        scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop + totalAnchorDelta);
      }

      if (anyChanged && pendingRevisionFrame === 0) {
        // Only trigger a React window re-plan if the updated geometry actually shifted
        // which turn indices fall inside the viewport + overscan range. Mounted in-view
        // disclosure/tool-call toggles never change top/bottom spacer heights and must not
        // re-render ConversationView mid-animation.
        const currentViewport = viewportRef.current;
        if (currentViewport.scrollTop !== null && !currentViewport.isBottomAnchored) {
          const nextRange = layoutIndex.findVisibleRange(
            scrollEl ? scrollEl.scrollTop : currentViewport.scrollTop,
            currentViewport.viewportHeight,
            DEFAULT_OVERSCAN_PX,
          );
          const prevRange = previousRangeRef.current;
          if (nextRange.startIndex !== prevRange.startIndex || nextRange.endIndex !== prevRange.endIndex) {
            pendingRevisionFrame = requestAnimationFrame(() => {
              pendingRevisionFrame = 0;
              setLayoutRevision((r) => r + 1);
            });
          }
        }
      }
    });

    observerRef.current = observer;
    for (const el of turnNodesRef.current.values()) {
      observer.observe(el);
    }

    return () => {
      if (pendingRevisionFrame !== 0) cancelAnimationFrame(pendingRevisionFrame);
      observer.disconnect();
      observerRef.current = null;
    };
  }, [shouldWindow, layoutIndex, scrollContainerRef]);

  const registerTurnNode = useCallback((turnId: string, node: HTMLElement | null) => {
    const prev = turnNodesRef.current.get(turnId);
    if (prev === node) return;
    if (prev) {
      observerRef.current?.unobserve(prev);
      turnNodesRef.current.delete(turnId);
    }
    if (node) {
      nodeToTurnIdRef.current.set(node, turnId);
      turnNodesRef.current.set(turnId, node);
      observerRef.current?.observe(node);
    }
  }, []);

  // Retention island: pin the turn containing any active non-collapsed DOM text selection.
  useEffect(() => {
    if (!shouldWindow || typeof document === "undefined") return;
    const onSelectionChange = () => {
      const listEl = messageListRef.current;
      if (!listEl) return;
      const selection = document.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setSelectionTurnId((prev) => (prev === null ? prev : null));
        return;
      }
      const turnId = findEnclosingTurnId(selection.anchorNode, listEl);
      setSelectionTurnId((prev) => (prev === turnId ? prev : turnId));
    };
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, [shouldWindow, messageListRef]);

  // Retention island: pin the turn containing keyboard focus.
  useEffect(() => {
    if (!shouldWindow) return;
    const listEl = messageListRef.current;
    if (!listEl) return;

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      const turnId = findEnclosingTurnId(target, listEl);
      setFocusTurnId((prev) => (prev === turnId ? prev : turnId));
    };
    const onFocusOut = (event: FocusEvent) => {
      const nextTarget = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (nextTarget && listEl.contains(nextTarget)) return;
      setFocusTurnId((prev) => (prev === null ? prev : null));
    };

    listEl.addEventListener("focusin", onFocusIn);
    listEl.addEventListener("focusout", onFocusOut);
    return () => {
      listEl.removeEventListener("focusin", onFocusIn);
      listEl.removeEventListener("focusout", onFocusOut);
    };
  }, [shouldWindow, messageListRef]);

  const requestJumpToTurn = useCallback((turnId: string) => {
    setJumpTurnId(turnId);
  }, []);

  const clearJumpTarget = useCallback(() => {
    setJumpTurnId(null);
  }, []);

  const plan = useMemo(() => {
    void layoutRevision;
    const pinnedIndices: number[] = [];
    if (isBusy && snapshots.length > 0) {
      pinnedIndices.push(snapshots.length - 1);
    }
    if (selectionTurnId) {
      const idx = layoutIndex.getTurnIndex(selectionTurnId);
      if (idx !== -1) pinnedIndices.push(idx);
    }
    if (focusTurnId) {
      const idx = layoutIndex.getTurnIndex(focusTurnId);
      if (idx !== -1) pinnedIndices.push(idx);
    }
    if (jumpTurnId) {
      const idx = layoutIndex.getTurnIndex(jumpTurnId);
      if (idx !== -1) pinnedIndices.push(idx);
    }

    const nextPlan = computeTurnWindowPlan(layoutIndex, {
      scrollTop: viewport.scrollTop,
      viewportHeight: viewport.viewportHeight,
      overscanPx: DEFAULT_OVERSCAN_PX,
      isBottomAnchored: viewport.isBottomAnchored,
      pinnedIndices,
    });
    previousRangeRef.current = { startIndex: nextPlan.rangeStart, endIndex: nextPlan.rangeEnd };
    return nextPlan;
  }, [layoutIndex, layoutRevision, viewport, isBusy, snapshots.length, selectionTurnId, focusTurnId, jumpTurnId]);

  return {
    layoutIndex,
    plan,
    registerTurnNode,
    requestJumpToTurn,
    clearJumpTarget,
  };
}
