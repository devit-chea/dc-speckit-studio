import { createContext, useContext, useEffect, useMemo, type ReactNode } from "react";
import { DictationController, type DictationTransport } from "./dictation-controller.js";
import { isDictationShortcutEvent } from "./dictation-shortcut.js";
import { loadVoiceDictationEnabled, useVoiceDictationEnabled } from "./dictation-settings.js";

const DictationContext = createContext<DictationController | null>(null);

export interface DictationProviderProps {
  /** Existing BrowserSpecKitRestClient (or compatible fake transport in tests). */
  client?: DictationTransport | null;
  /** Optional pre-built controller (tests/embedded usage). */
  controller?: DictationController;
  children: ReactNode;
}

export function DictationProvider({ client, controller, children }: DictationProviderProps) {
  const resolved = useMemo(
    () => controller ?? new DictationController({ transport: client ?? null }),
    [controller, client],
  );
  const isEnabled = useVoiceDictationEnabled();
  useEffect(() => {
    if (isEnabled) return;
    resolved.cancelActive({ silent: true });
  }, [isEnabled, resolved]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!loadVoiceDictationEnabled() || !isDictationShortcutEvent(event)) return;
      const target = event.target instanceof Element ? event.target : null;
      const composer = target?.closest<HTMLElement>("[data-dictation-composer]") ?? null;
      const focusedOwnerId = composer?.dataset.dictationComposer || undefined;
      if (resolved.toggleFromShortcut(focusedOwnerId)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [resolved]);
  return <DictationContext.Provider value={resolved}>{children}</DictationContext.Provider>;
}

export function useDictationController(): DictationController | null {
  return useContext(DictationContext);
}
