export interface ComposerDraftStore {
  getDraft(): string;
  setDraft(next: string | ((prev: string) => string)): void;
  clear(): void;
  /** Replaces a leading `/command ` prefix with `command`, reading the live draft synchronously. */
  applySlashCommand(command: string): void;
  subscribe(listener: () => void): () => void;
}

/**
 * Lightweight external store that isolates per-keystroke composer draft updates from
 * parent pages, conversation transcripts, and composer footers.
 */
export function createComposerDraftStore(initialDraft = ""): ComposerDraftStore {
  let draft = initialDraft;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const setDraft = (next: string | ((prev: string) => string)) => {
    const resolved = typeof next === "function" ? next(draft) : next;
    if (resolved === draft) return;
    draft = resolved;
    notify();
  };

  return {
    getDraft: () => draft,
    setDraft,
    clear: () => {
      if (draft === "") return;
      draft = "";
      notify();
    },
    applySlashCommand: (command: string) => {
      setDraft((prev) => command + prev.replace(/^\/\S+\s*/, ""));
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
