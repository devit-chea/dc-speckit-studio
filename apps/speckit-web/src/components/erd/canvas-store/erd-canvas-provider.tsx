import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStore } from "zustand";
import {
  createErdCanvasStore,
  type ErdCanvasRenderer,
  type ErdCanvasStore,
  type ErdCanvasStoreActions,
  type ErdCanvasStoreApi,
} from "./erd-canvas-store";

const ErdCanvasStoreContext = createContext<ErdCanvasStoreApi | null>(null);

export interface ErdCanvasStoreProviderProps {
  initialRenderer?: ErdCanvasRenderer;
  initialZoom?: number;
  /** Optional externally created store instance (primarily for deterministic testing). */
  store?: ErdCanvasStoreApi;
  children: ReactNode;
}

/**
 * Provides a scoped Zustand vanilla store instance for a single ERD canvas mount.
 * Context holds ONLY the immutable StoreApi reference so store mutations trigger 0 Context re-renders.
 */
export function ErdCanvasStoreProvider({
  initialRenderer,
  initialZoom,
  store: externalStore,
  children,
}: ErdCanvasStoreProviderProps) {
  const [internalStore] = useState<ErdCanvasStoreApi>(() =>
    externalStore ?? createErdCanvasStore({ initialRenderer, initialZoom }),
  );
  return (
    <ErdCanvasStoreContext.Provider value={externalStore ?? internalStore}>
      {children}
    </ErdCanvasStoreContext.Provider>
  );
}

/** Returns the raw StoreApi for imperative getState() inside high-frequency event handlers. */
export function useErdCanvasStoreApi(): ErdCanvasStoreApi {
  const store = useContext(ErdCanvasStoreContext);
  if (!store) {
    throw new Error("useErdCanvasStoreApi must be used within <ErdCanvasStoreProvider>");
  }
  return store;
}

/** Subscribes to a selected slice using Object.is equality. */
export function useErdCanvasStore<T>(selector: (state: ErdCanvasStore) => T): T {
  const store = useErdCanvasStoreApi();
  return useStore(store, selector);
}

const NOOP_UNSUBSCRIBE = () => {};
const NOOP_SUBSCRIBE = () => NOOP_UNSUBSCRIBE;

/**
 * Safe optional store subscriber for custom React Flow nodes, edges, and standalone
 * toolbar mounts so they subscribe directly to O(1) visual slices inside
 * `<ErdCanvasStoreProvider>` while still working cleanly in isolated unit tests.
 */
export function useOptionalErdCanvasStore<T>(
  selector: (state: ErdCanvasStore) => T,
  fallback: T,
): T {
  const store = useContext(ErdCanvasStoreContext);
  return useSyncExternalStore(
    store ? store.subscribe : NOOP_SUBSCRIBE,
    () => (store ? selector(store.getState()) : fallback),
    () => (store ? selector(store.getState()) : fallback),
  );
}

/** Returns the reference-stable actions object (never triggers re-renders). */
export function useErdCanvasActions(): ErdCanvasStoreActions {
  const store = useErdCanvasStoreApi();
  return store.getState().actions;
}

/** Optional actions accessor for components that may render outside `<ErdCanvasStoreProvider>` in tests. */
export function useOptionalErdCanvasActions(): ErdCanvasStoreActions | null {
  const store = useContext(ErdCanvasStoreContext);
  return store ? store.getState().actions : null;
}
