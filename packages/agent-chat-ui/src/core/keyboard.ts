/** Interactive overlays that should consume Escape before cancelling a running turn. */
const OPEN_OVERLAY_SELECTOR = '[role="listbox"], [role="menu"], [role="dialog"], [aria-modal="true"]';

/** True when an Escape press should cancel the active turn rather than dismiss an open popup or dialog. */
export function shouldCancelTurnOnEscape(
  event: Pick<KeyboardEvent, "key" | "defaultPrevented">,
  doc: Pick<Document, "querySelector"> | null = typeof document !== "undefined" ? document : null,
): boolean {
  if (event.key !== "Escape" || event.defaultPrevented) return false;
  if (doc && doc.querySelector(OPEN_OVERLAY_SELECTOR) !== null) return false;
  return true;
}
