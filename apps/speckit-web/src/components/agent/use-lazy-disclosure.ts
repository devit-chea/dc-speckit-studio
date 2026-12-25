import { useEffect, useRef, useState } from "react";

/** Hold window safely exceeding Astryx `--duration-medium` + spring settle so close glides never snap early. */
const DEFAULT_EXIT_HOLD_MS = 500;

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Lazily mounts heavy collapsible disclosure bodies (Markdown thoughts, multi-step activity branches)
 * only while open, holding them briefly on close when `hasAnimatedLayout` is active so Astryx's
 * Collapsible exit transition plays cleanly before reclaiming DOM nodes.
 */
export function useLazyDisclosureMount(
  isOpen: boolean,
  hasAnimatedLayout: boolean,
  exitHoldMs: number = DEFAULT_EXIT_HOLD_MS,
): boolean {
  const wasOpenRef = useRef(isOpen);
  const [isHoldingExit, setIsHoldingExit] = useState(false);

  // When transitioning open -> closed with animatedLayout, keep mounted during this commit
  // so Collapsible's exit transition has content to animate, then unmount after `exitHoldMs`.
  const isClosingNow = wasOpenRef.current && !isOpen && hasAnimatedLayout && !prefersReducedMotion() && typeof window !== "undefined";

  useEffect(() => {
    const prevOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (isOpen) {
      setIsHoldingExit(false);
      return;
    }
    if (!prevOpen || !hasAnimatedLayout || prefersReducedMotion() || typeof window === "undefined") {
      setIsHoldingExit(false);
      return;
    }
    setIsHoldingExit(true);
    const timer = window.setTimeout(() => {
      setIsHoldingExit(false);
    }, exitHoldMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isOpen, hasAnimatedLayout, exitHoldMs]);

  return isOpen || isClosingNow || isHoldingExit;
}
