export const PANEL_VISIBILITY_PREFIX = "speckit-studio:panel-open:";

function resolveStorage(explicit?: Storage | null): Storage | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPanelVisibility(
  panelKey: string,
  defaultOpen: boolean,
  storage?: Storage | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return defaultOpen;
  try {
    const raw = store.getItem(`${PANEL_VISIBILITY_PREFIX}${panelKey}`);
    if (raw === "1") return true;
    if (raw === "0") return false;
    return defaultOpen;
  } catch {
    return defaultOpen;
  }
}

export function writePanelVisibility(
  panelKey: string,
  isOpen: boolean,
  storage?: Storage | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(`${PANEL_VISIBILITY_PREFIX}${panelKey}`, isOpen ? "1" : "0");
  } catch {
    // Ignore storage quota or private-mode restrictions; in-memory state remains active.
  }
}
