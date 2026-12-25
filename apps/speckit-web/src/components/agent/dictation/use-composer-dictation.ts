import type { ChatComposerInputHandle } from "@astryxdesign/core/Chat";
import { useCallback, useEffect, useId, useState, useSyncExternalStore, type RefObject } from "react";
import type { DictationSnapshot } from "./dictation-view-model.js";
import { noTransportCapabilities } from "./dictation-view-model.js";
import { useDictationController } from "./dictation-provider.js";

const NO_CONTROLLER_SNAPSHOT: DictationSnapshot = {
  capabilities: noTransportCapabilities(),
  phase: "unavailable",
  sessionId: null,
  ownerId: null,
  contextKey: null,
  startedAt: null,
  autoStopped: false,
  level: null,
  canDictate: true,
  notice: null,
};

const noopSubscribe = () => () => {};
const getNoControllerSnapshot = () => NO_CONTROLLER_SNAPSHOT;

/** Subscribes only the leaf dictation UI to controller snapshots (levels/status). */
export function useDictationSnapshot(): DictationSnapshot {
  const controller = useDictationController();
  return useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getSnapshot : getNoControllerSnapshot,
    controller ? controller.getSnapshot : getNoControllerSnapshot,
  );
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

export interface ComposerDictationBindingOptions {
  contextKey: string;
  canDictate: boolean;
  inputRef: RefObject<ChatComposerInputHandle | null>;
}

export interface ComposerDictationBindingResult {
  ownerId: string;
  cancelForSubmit: () => void;
}

/**
 * Registers this composer with the app-wide dictation controller without subscribing
 * to level/status snapshots (so typing/level updates never re-render AgentComposer).
 */
export function useComposerDictationBinding(
  options: ComposerDictationBindingOptions,
): ComposerDictationBindingResult {
  const controller = useDictationController();
  const ownerId = useId();
  const inputRef = options.inputRef;
  const { contextKey, canDictate } = options;

  const onInsertTranscript = useCallback(
    (transcript: string): boolean => {
      const handle = inputRef.current;
      if (!handle) return false;
      handle.focus();
      handle.insertText(transcript);
      return true;
    },
    [inputRef],
  );

  useEffect(() => {
    if (!controller) return;
    controller.registerComposer(ownerId, { contextKey, canDictate, onInsertTranscript });
    return () => controller.unregisterComposer(ownerId);
    // Registration stays alive for the lifetime of this composer instance; updates run below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, ownerId]);

  useEffect(() => {
    if (!controller) return;
    controller.updateComposer(ownerId, { contextKey, canDictate, onInsertTranscript });
  }, [controller, ownerId, contextKey, canDictate, onInsertTranscript]);

  useEffect(() => {
    if (!controller) return;
    void controller.refreshCapabilities();
    let lastProbe = Date.now();
    const recheck = () => {
      const now = Date.now();
      if (now - lastProbe < 5_000) return;
      lastProbe = now;
      void controller.refreshCapabilities();
    };
    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") recheck();
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [controller]);

  useEffect(() => {
    if (!controller) return;
    const onPageHide = () => controller.handlePageHide(ownerId);
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [controller, ownerId]);

  const cancelForSubmit = useCallback(() => {
    controller?.cancelForSubmit(ownerId);
  }, [controller, ownerId]);

  return { ownerId, cancelForSubmit };
}
