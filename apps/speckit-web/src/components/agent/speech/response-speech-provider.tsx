import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { SpeechController, type SpeechTransport } from "./speech-controller.js";
import { loadSpeechSettings, subscribeSpeechSettings } from "./speech-settings.js";

const SpeechContext = createContext<SpeechController | null>(null);

export interface ResponseSpeechProviderProps {
  /** Existing BrowserSpecKitRestClient (or compatible fake transport in tests). */
  client?: SpeechTransport | null;
  /** Optional pre-built controller (tests/embedded usage). */
  controller?: SpeechController;
  children: ReactNode;
}

export function ResponseSpeechProvider({ client, controller, children }: ResponseSpeechProviderProps) {
  const resolved = useMemo(
    () => controller ?? new SpeechController({ transport: client ?? null }),
    [controller, client],
  );
  const disposeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Cancel a pending dispose scheduled by StrictMode's mount -> cleanup -> mount cycle.
    if (disposeTimerRef.current !== null) {
      clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    void resolved.refreshAvailability();
    let lastProbe = Date.now();
    const recheckOnReturn = () => {
      const now = Date.now();
      if (now - lastProbe < 5_000) return;
      lastProbe = now;
      void resolved.refreshAvailability();
    };
    const onPageHide = () => resolved.handlePageHide();
    const onBeforeUnload = () => resolved.handlePageHide();
    const onVisibilityChange = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState === "hidden") resolved.handleVisibilityHidden();
      else {
        resolved.handleVisibilityVisible();
        recheckOnReturn();
      }
    };
    const onFocus = () => recheckOnReturn();
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      resolved.handlePageHide();
      // Defer disposal so StrictMode can immediately remount and cancel it; a real
      // unmount still disposes the controller/sink on the next tick.
      if (disposeTimerRef.current !== null) clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = setTimeout(() => {
        disposeTimerRef.current = null;
        void resolved.dispose();
      }, 0);
    };
  }, [resolved]);

  useEffect(() => {
    return subscribeSpeechSettings(() => {
      if (!loadSpeechSettings().enabled) resolved.handlePageHide();
    });
  }, [resolved]);

  return <SpeechContext.Provider value={resolved}>{children}</SpeechContext.Provider>;
}

export function useSpeechController(): SpeechController | null {
  return useContext(SpeechContext);
}
