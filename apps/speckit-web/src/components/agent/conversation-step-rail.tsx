import { useChatLayoutContext } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  computeVisibleTurns,
  MIN_TURNS_FOR_RAIL,
  type ConversationTurn,
  type TurnSpan,
  type VisibleTurnsResult,
} from "./conversation-turns";
import type { TurnLayoutIndex } from "./turn-layout-index";

const JUMP_TOP_OFFSET_PX = 20;
const JUMP_SETTLE_MS = 550;
const HIGHLIGHT_DURATION_MS = 950;
const POPOVER_OPEN_DELAY_MS = 70;
const POPOVER_CLOSE_DELAY_MS = 140;
const MAX_VIRTUAL_JUMP_REFINE_FRAMES = 8;

export interface ConversationStepRailProps {
  turns: ConversationTurn[];
  scrollContainerRef: RefObject<HTMLElement | null>;
  messageListRef: RefObject<HTMLElement | null>;
  /** Shared O(log N) geometry index for zero-DOM-scan scroll-spy and virtualized turn jumps. */
  layoutIndex?: TurnLayoutIndex;
  /** Pins an off-screen turn into the windowed conversation view during a virtual jump. */
  onRequestJumpToTurn?: (turnId: string) => void;
  /** Clears the jump pin once scroll navigation settles. */
  onJumpSettled?: () => void;
}

/**
 * Connects ConversationStepRail to the enclosing Astryx ChatLayout scroll container
 * and portals it into the non-scrolling `.sk-chat-workspace-stage` wrapper so it stays
 * fixed beside the viewport without inflating ChatLayout's scrollHeight.
 */
export const ConversationStepRailPortal = memo(function ConversationStepRailPortal({
  turns,
  messageListRef,
  layoutIndex,
  onRequestJumpToTurn,
  onJumpSettled,
}: {
  turns: ConversationTurn[];
  messageListRef: RefObject<HTMLElement | null>;
  layoutIndex?: TurnLayoutIndex;
  onRequestJumpToTurn?: (turnId: string) => void;
  onJumpSettled?: () => void;
}) {
  const layoutContext = useChatLayoutContext();
  const scrollContainerRef = layoutContext?.scrollContainerRef;
  const [stageEl, setStageEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const scrollEl = scrollContainerRef?.current;
    if (!scrollEl) {
      setStageEl(null);
      return;
    }
    setStageEl(scrollEl.closest<HTMLElement>(".sk-chat-workspace-stage") ?? scrollEl.parentElement);
  }, [scrollContainerRef]);

  if (!stageEl || !scrollContainerRef || turns.length < MIN_TURNS_FOR_RAIL) {
    return null;
  }

  return createPortal(
    <ConversationStepRail
      turns={turns}
      scrollContainerRef={scrollContainerRef}
      messageListRef={messageListRef}
      layoutIndex={layoutIndex}
      onRequestJumpToTurn={onRequestJumpToTurn}
      onJumpSettled={onJumpSettled}
    />,
    stageEl,
  );
});

function escapeAttributeValue(value: string): string {
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, "\\$&");
}

function measureComposerDockHeight(scrollEl: HTMLElement): number {
  if (scrollEl.children.length < 2) return 0;
  const dock = scrollEl.lastElementChild;
  if (!dock || !(dock instanceof HTMLElement)) return 0;
  const height = dock.getBoundingClientRect().height;
  // Cap so an unusually tall dock/banner never collapses the measurable message viewport.
  return Math.min(height, scrollEl.clientHeight * 0.55);
}

function measureTurnSpans(
  turns: ConversationTurn[],
  scrollEl: HTMLElement,
  messageListEl: HTMLElement,
): TurnSpan[] {
  const containerTop = scrollEl.getBoundingClientRect().top;
  const byTurnId = new Map<string, { top: number; bottom: number }>();

  const nodes = messageListEl.querySelectorAll<HTMLElement>("[data-turn-id]");
  for (const node of nodes) {
    const turnId = node.getAttribute("data-turn-id");
    if (!turnId) continue;
    const rect = node.getBoundingClientRect();
    const top = rect.top - containerTop;
    const bottom = rect.bottom - containerTop;
    const existing = byTurnId.get(turnId);
    if (existing) {
      existing.top = Math.min(existing.top, top);
      existing.bottom = Math.max(existing.bottom, bottom);
    } else {
      byTurnId.set(turnId, { top, bottom });
    }
  }

  const spans: TurnSpan[] = [];
  for (const turn of turns) {
    const bounds = byTurnId.get(turn.id);
    if (bounds) {
      spans.push({ id: turn.id, top: bounds.top, bottom: bounds.bottom });
    }
  }
  return spans;
}

function areVisibleResultsEqual(a: VisibleTurnsResult, b: VisibleTurnsResult): boolean {
  if (a.primaryId !== b.primaryId) return false;
  if (a.visibleIds.length !== b.visibleIds.length) return false;
  for (let i = 0; i < a.visibleIds.length; i += 1) {
    if (a.visibleIds[i] !== b.visibleIds[i]) return false;
  }
  return true;
}

/**
 * Vertical step rail anchored to the left edge of a conversation viewport.
 * Each horizontal dash represents one user turn (prompt + assistant reply),
 * lighting up every turn currently in view and revealing an interactive
 * turn index on hover or keyboard focus for one-click jumping.
 */
export const ConversationStepRail = memo(function ConversationStepRail({
  turns,
  scrollContainerRef,
  messageListRef,
  layoutIndex,
  onRequestJumpToTurn,
  onJumpSettled,
}: ConversationStepRailProps) {
  const [visible, setVisible] = useState<VisibleTurnsResult>(() => {
    const last = turns[turns.length - 1];
    return last ? { visibleIds: [last.id], primaryId: last.id } : { visibleIds: [], primaryId: null };
  });
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [hoveredTurnId, setHoveredTurnId] = useState<string | null>(null);

  const navRef = useRef<HTMLElement | null>(null);
  const trackRef = useRef<HTMLOListElement | null>(null);
  const popoverListRef = useRef<HTMLOListElement | null>(null);
  const tickButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpRefineRafRef = useRef<number>(0);
  const highlightCleanupRef = useRef<(() => void) | null>(null);
  const jumpingToIdRef = useRef<string | null>(null);
  const cachedDockHeightRef = useRef<number>(0);
  const turnsRef = useRef(turns);
  turnsRef.current = turns;
  const layoutIndexRef = useRef(layoutIndex);
  layoutIndexRef.current = layoutIndex;
  const onRequestJumpToTurnRef = useRef(onRequestJumpToTurn);
  onRequestJumpToTurnRef.current = onRequestJumpToTurn;
  const onJumpSettledRef = useRef(onJumpSettled);
  onJumpSettledRef.current = onJumpSettled;

  const clearHoverTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const syncVisibleTurns = useCallback(() => {
    const currentTurns = turnsRef.current;
    if (currentTurns.length < MIN_TURNS_FOR_RAIL) return;
    if (jumpingToIdRef.current) return;

    const scrollEl = scrollContainerRef.current;
    const listEl = messageListRef.current;
    if (!scrollEl || !listEl) return;

    const dockHeight = cachedDockHeightRef.current || measureComposerDockHeight(scrollEl);
    const viewportHeight = Math.max(120, scrollEl.clientHeight - dockHeight);
    const scrollTop = scrollEl.scrollTop;
    const distanceFromBottom = Math.max(0, scrollEl.scrollHeight - scrollTop - scrollEl.clientHeight);

    const index = layoutIndexRef.current;
    let next: VisibleTurnsResult;
    if (index && index.turnIds.length > 0) {
      next = index.computeVisibleTurns(scrollTop, viewportHeight, distanceFromBottom);
    } else {
      const spans = measureTurnSpans(currentTurns, scrollEl, listEl);
      if (spans.length === 0) return;
      next = computeVisibleTurns(spans, {
        viewportHeight,
        scrollTop,
        distanceFromBottom,
      });
    }
    setVisible((prev) => (areVisibleResultsEqual(prev, next) ? prev : next));
  }, [scrollContainerRef, messageListRef]);

  const hasRailTurns = turns.length >= MIN_TURNS_FOR_RAIL;

  // Subscribe scroll and resize listeners ONCE per scroll container (never re-subscribe on streaming chunks).
  useEffect(() => {
    if (!hasRailTurns) return;

    const scrollEl = scrollContainerRef.current;
    const listEl = messageListRef.current;
    if (!scrollEl || !listEl) return;

    cachedDockHeightRef.current = measureComposerDockHeight(scrollEl);

    let rafId = 0;
    const scheduleSync = () => {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncVisibleTurns();
      });
    };

    const handleViewportResize = () => {
      cachedDockHeightRef.current = measureComposerDockHeight(scrollEl);
      scheduleSync();
    };

    const handleScrollEnd = () => {
      if (jumpingToIdRef.current) {
        jumpingToIdRef.current = null;
        if (jumpLockTimerRef.current) {
          clearTimeout(jumpLockTimerRef.current);
          jumpLockTimerRef.current = null;
        }
        onJumpSettledRef.current?.();
      }
      scheduleSync();
    };

    scheduleSync();
    scrollEl.addEventListener("scroll", scheduleSync, { passive: true });
    scrollEl.addEventListener("scrollend", handleScrollEnd);
    window.addEventListener("resize", handleViewportResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(handleViewportResize);
      observer.observe(scrollEl);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      scrollEl.removeEventListener("scroll", scheduleSync);
      scrollEl.removeEventListener("scrollend", handleScrollEnd);
      window.removeEventListener("resize", handleViewportResize);
      observer?.disconnect();
    };
  }, [hasRailTurns, scrollContainerRef, messageListRef, syncVisibleTurns]);

  // Re-sync once when the total turn count changes (new turn added), without tearing down listeners.
  const turnCount = turns.length;
  useEffect(() => {
    if (turnCount < MIN_TURNS_FOR_RAIL) return;
    const frame = requestAnimationFrame(() => syncVisibleTurns());
    return () => cancelAnimationFrame(frame);
  }, [turnCount, syncVisibleTurns]);

  // Cleanup timers, animation frames, and highlight attributes on unmount.
  useEffect(() => {
    return () => {
      clearHoverTimers();
      if (jumpLockTimerRef.current) clearTimeout(jumpLockTimerRef.current);
      if (jumpRefineRafRef.current) cancelAnimationFrame(jumpRefineRafRef.current);
      highlightCleanupRef.current?.();
    };
  }, [clearHoverTimers]);

  // Keep the primary dash visible if a long conversation overflows the rail height.
  useEffect(() => {
    if (!visible.primaryId || !trackRef.current) return;
    const activeBtn = tickButtonRefs.current.get(visible.primaryId);
    if (!activeBtn || typeof activeBtn.scrollIntoView !== "function") return;
    activeBtn.scrollIntoView({ block: "nearest" });
  }, [visible.primaryId]);

  // When the preview popover opens, bring the primary turn row into view inside the popover list.
  useEffect(() => {
    if (!isPopoverOpen || !visible.primaryId || !popoverListRef.current) return;
    const escaped = escapeAttributeValue(visible.primaryId);
    const activeRow = popoverListRef.current.querySelector<HTMLElement>(`[data-popover-turn-id="${escaped}"]`);
    if (activeRow && typeof activeRow.scrollIntoView === "function") {
      activeRow.scrollIntoView({ block: "nearest" });
    }
  }, [isPopoverOpen, visible.primaryId]);

  const pulseTurnHighlight = useCallback((anchor: HTMLElement) => {
    highlightCleanupRef.current?.();
    anchor.setAttribute("data-turn-highlight", "true");
    const highlightTimer = setTimeout(() => {
      anchor.removeAttribute("data-turn-highlight");
      highlightCleanupRef.current = null;
    }, HIGHLIGHT_DURATION_MS);
    highlightCleanupRef.current = () => {
      clearTimeout(highlightTimer);
      anchor.removeAttribute("data-turn-highlight");
    };
  }, []);

  const jumpToTurn = useCallback(
    (turnId: string, options?: { closePopover?: boolean }) => {
      const scrollEl = scrollContainerRef.current;
      const listEl = messageListRef.current;
      if (!scrollEl || !listEl) return;

      const escaped = escapeAttributeValue(turnId);
      const findAnchor = () =>
        listEl.querySelector<HTMLElement>(`[data-turn-anchor="${escaped}"]`) ??
        listEl.querySelector<HTMLElement>(`[data-turn-id="${escaped}"]`);

      const existingAnchor = findAnchor();
      const indexOffset = layoutIndexRef.current?.getTurnOffset(turnId);
      if (!existingAnchor && !indexOffset) return;

      const prefersReducedMotion =
        typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

      // Optimistically highlight the target turn and avoid mid-flight strobing across intermediate turns.
      jumpingToIdRef.current = turnId;
      if (jumpLockTimerRef.current) clearTimeout(jumpLockTimerRef.current);
      if (jumpRefineRafRef.current) {
        cancelAnimationFrame(jumpRefineRafRef.current);
        jumpRefineRafRef.current = 0;
      }
      setVisible({ visibleIds: [turnId], primaryId: turnId });

      const maxScrollTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      if (existingAnchor) {
        const containerTop = scrollEl.getBoundingClientRect().top;
        const anchorTop = existingAnchor.getBoundingClientRect().top;
        const targetTop = Math.max(
          0,
          Math.min(maxScrollTop, scrollEl.scrollTop + (anchorTop - containerTop) - JUMP_TOP_OFFSET_PX),
        );
        scrollEl.scrollTo({
          top: targetTop,
          behavior: prefersReducedMotion ? "instant" : "smooth",
        });
        pulseTurnHighlight(existingAnchor);
      } else if (indexOffset) {
        // Phase 1: Pin target turn into the mounted window and scroll immediately to its indexed offset.
        onRequestJumpToTurnRef.current?.(turnId);
        const listOffsetTop = listEl.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
        const estimatedTop = Math.max(0, Math.min(maxScrollTop, listOffsetTop + indexOffset.top - JUMP_TOP_OFFSET_PX));
        scrollEl.scrollTo({ top: estimatedTop, behavior: "instant" });

        // Phase 2: Once the target turn mounts in the DOM, refine scrollTop to land pixel-accurately.
        let attempts = 0;
        const refine = () => {
          jumpRefineRafRef.current = 0;
          const mounted = findAnchor();
          if (mounted) {
            const containerTop = scrollEl.getBoundingClientRect().top;
            const anchorTop = mounted.getBoundingClientRect().top;
            const drift = anchorTop - containerTop - JUMP_TOP_OFFSET_PX;
            if (Math.abs(drift) > 4) {
              const clampedMax = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
              scrollEl.scrollTo({
                top: Math.max(0, Math.min(clampedMax, scrollEl.scrollTop + drift)),
                behavior: "instant",
              });
            }
            pulseTurnHighlight(mounted);
            return;
          }
          attempts += 1;
          if (attempts < MAX_VIRTUAL_JUMP_REFINE_FRAMES) {
            jumpRefineRafRef.current = requestAnimationFrame(refine);
          }
        };
        jumpRefineRafRef.current = requestAnimationFrame(refine);
      }

      jumpLockTimerRef.current = setTimeout(() => {
        jumpingToIdRef.current = null;
        jumpLockTimerRef.current = null;
        onJumpSettledRef.current?.();
        syncVisibleTurns();
      }, prefersReducedMotion || !existingAnchor ? 80 : JUMP_SETTLE_MS);

      if (options?.closePopover) {
        clearHoverTimers();
        setIsPopoverOpen(false);
        setHoveredTurnId(null);
      }
    },
    [scrollContainerRef, messageListRef, syncVisibleTurns, clearHoverTimers, pulseTurnHighlight],
  );

  const handleMouseEnter = useCallback(() => {
    clearHoverTimers();
    openTimerRef.current = setTimeout(() => {
      setIsPopoverOpen(true);
    }, POPOVER_OPEN_DELAY_MS);
  }, [clearHoverTimers]);

  const handleMouseLeave = useCallback(() => {
    clearHoverTimers();
    closeTimerRef.current = setTimeout(() => {
      setIsPopoverOpen(false);
      setHoveredTurnId(null);
    }, POPOVER_CLOSE_DELAY_MS);
  }, [clearHoverTimers]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === "Escape") {
        clearHoverTimers();
        setIsPopoverOpen(false);
        setHoveredTurnId(null);
        return;
      }

      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") {
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const currentId =
        activeEl?.getAttribute("data-tick-turn-id") ?? activeEl?.getAttribute("data-popover-turn-id");
      if (!currentId) return;

      const currentIdx = turns.findIndex((t) => t.id === currentId);
      if (currentIdx === -1) return;

      let nextIdx = currentIdx;
      if (event.key === "ArrowDown") nextIdx = Math.min(turns.length - 1, currentIdx + 1);
      else if (event.key === "ArrowUp") nextIdx = Math.max(0, currentIdx - 1);
      else if (event.key === "Home") nextIdx = 0;
      else if (event.key === "End") nextIdx = turns.length - 1;

      if (nextIdx === currentIdx) return;
      event.preventDefault();

      const nextTurn = turns[nextIdx]!;
      const isInPopover = Boolean(activeEl?.hasAttribute("data-popover-turn-id"));
      if (isInPopover && popoverListRef.current) {
        const escaped = escapeAttributeValue(nextTurn.id);
        popoverListRef.current.querySelector<HTMLButtonElement>(`[data-popover-turn-id="${escaped}"]`)?.focus();
      } else {
        tickButtonRefs.current.get(nextTurn.id)?.focus();
      }
      setHoveredTurnId(nextTurn.id);
    },
    [turns, clearHoverTimers],
  );

  if (turns.length < MIN_TURNS_FOR_RAIL) {
    return null;
  }

  const visibleSet = new Set(visible.visibleIds);

  return (
    <nav
      ref={navRef}
      className="sk-step-rail"
      aria-label="Conversation turns"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={() => {
        clearHoverTimers();
        setIsPopoverOpen(true);
      }}
      onBlur={(event) => {
        if (navRef.current && event.relatedTarget instanceof Node && navRef.current.contains(event.relatedTarget)) {
          return;
        }
        clearHoverTimers();
        setIsPopoverOpen(false);
        setHoveredTurnId(null);
      }}
      onKeyDown={handleKeyDown}
    >
      <ol ref={trackRef} className="sk-step-rail-track">
        {turns.map((turn) => {
          const isTurnVisible = visibleSet.has(turn.id);
          const isPrimary = visible.primaryId === turn.id;
          const isHovered = hoveredTurnId === turn.id;
          return (
            <li key={turn.id} className="sk-step-rail-tick-row">
              <button
                ref={(el) => {
                  if (el) tickButtonRefs.current.set(turn.id, el);
                  else tickButtonRefs.current.delete(turn.id);
                }}
                type="button"
                className="sk-step-rail-tick"
                data-tick-turn-id={turn.id}
                data-visible={isTurnVisible ? "true" : undefined}
                data-primary={isPrimary ? "true" : undefined}
                data-hovered={isHovered ? "true" : undefined}
                data-live={turn.isLive ? "true" : undefined}
                aria-current={isPrimary ? "location" : undefined}
                aria-label={`Jump to turn ${turn.index}: ${turn.label}`}
                onMouseEnter={() => setHoveredTurnId(turn.id)}
                onClick={() => jumpToTurn(turn.id)}
              >
                <span className="sk-step-rail-bar" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>

      {isPopoverOpen && (
        <section className="sk-step-rail-popover" aria-label="Jump to conversation turn">
          <VStack gap={0} className="sk-step-rail-popover-card">
            <HStack
              align="center"
              justify="between"
              paddingInline={3}
              paddingBlock={2}
              className="sk-step-rail-popover-header"
            >
              <Text size="xsm" weight="semibold" color="secondary">
                Conversation
              </Text>
              <Text size="xsm" color="secondary">
                {`${turns.length} turns`}
              </Text>
            </HStack>
            <ol ref={popoverListRef} className="sk-step-rail-list">
              {turns.map((turn) => {
                const isTurnVisible = visibleSet.has(turn.id);
                const isPrimary = visible.primaryId === turn.id;
                const isHovered = hoveredTurnId === turn.id;
                return (
                  <li key={turn.id} className="sk-step-rail-list-item">
                    <button
                      type="button"
                      className="sk-step-rail-item"
                      data-popover-turn-id={turn.id}
                      data-visible={isTurnVisible ? "true" : undefined}
                      data-primary={isPrimary ? "true" : undefined}
                      data-hovered={isHovered ? "true" : undefined}
                      aria-current={isPrimary ? "location" : undefined}
                      onMouseEnter={() => setHoveredTurnId(turn.id)}
                      onClick={() => jumpToTurn(turn.id, { closePopover: true })}
                    >
                      <span className="sk-step-rail-item-indicator" aria-hidden="true" />
                      <span className="sk-step-rail-item-index" aria-hidden="true">
                        {turn.index}
                      </span>
                      <span className="sk-step-rail-item-label">
                        <Text size="xsm" maxLines={2} color={isTurnVisible || isHovered ? "primary" : "secondary"}>
                          {turn.label}
                        </Text>
                      </span>
                      {turn.isLive && <span className="sk-step-rail-live-dot" aria-label="Streaming" />}
                    </button>
                  </li>
                );
              })}
            </ol>
          </VStack>
        </section>
      )}
    </nav>
  );
});
