import { useSyncExternalStore } from "react";
import type { ComposerDraftStore } from "../core/draft-store.js";

/** Subscribes a leaf composer component to live draft text updates from `ComposerDraftStore`. */
export function useComposerDraftValue(store: ComposerDraftStore): string {
  return useSyncExternalStore(store.subscribe, store.getDraft, store.getDraft);
}
