import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStore } from "zustand";
import {
  createSdCanvasStore,
  type SdCanvasRenderer,
  type SdCanvasStore,
  type SdCanvasStoreActions,
  type SdCanvasStoreApi,
} from "./sd-canvas-store";

const SdCanvasStoreContext = createContext<SdCanvasStoreApi | null>(null);

export interface SdCanvasStoreProviderProps {
  initialRenderer?: SdCanvasRenderer;
  initialZoom?: number;
  /** Optional externally created store instance (primarily for deterministic testing). */
  store?: SdCanvasStoreApi;
  children: ReactNode;
}

/**
 * Provides a scoped Zustand vanilla store instance for a single System Design canvas mount.
 * Context holds ONLY the immutable StoreApi reference so store mutations trigger 0 Context re-renders.
 */
export function SdCanvasStoreProvider({
  initialRenderer,
  initialZoom,
  store: externalStore,
  children,
}: SdCanvasStoreProviderProps) {
  const [internalStore] = useState<SdCanvasStoreApi>(() =>
    externalStore ?? createSdCanvasStore({ initialRenderer, initialZoom }),
  );
  return <SdCanvasStoreContext.Provider value={externalStore ?? internalStore}>{children}</SdCanvasStoreContext.Provider>;
}

/** Returns the raw StoreApi for imperative getState() inside high-frequency event handlers. */
export function useSdCanvasStoreApi(): SdCanvasStoreApi {
  const store = useContext(SdCanvasStoreContext);
  if (!store) {
    throw new Error("useSdCanvasStoreApi must be used within <SdCanvasStoreProvider>");
  }
  return store;
}

/** Subscribes to a selected slice using Object.is equality. */
export function useSdCanvasStore<T>(selector: (state: SdCanvasStore) => T): T {
  const store = useSdCanvasStoreApi();
  return useStore(store, selector);
}

const NOOP_UNSUBSCRIBE = () => {};
const NOOP_SUBSCRIBE = () => NOOP_UNSUBSCRIBE;

/**
 * Safe optional store subscriber for custom React Flow nodes and edges so they can
 * subscribe directly to O(1) visual slices inside <SdCanvasStoreProvider> while still
 * working cleanly when mounted standalone in isolated unit tests.
 */
export function useOptionalSdCanvasStore<T>(
  selector: (state: SdCanvasStore) => T,
  fallback: T,
): T {
  const store = useContext(SdCanvasStoreContext);
  return useSyncExternalStore(
    store ? store.subscribe : NOOP_SUBSCRIBE,
    () => (store ? selector(store.getState()) : fallback),
    () => (store ? selector(store.getState()) : fallback),
  );
}

/** Returns the reference-stable actions object (never triggers re-renders). */
export function useSdCanvasActions(): SdCanvasStoreActions {
  const store = useSdCanvasStoreApi();
  return store.getState().actions;
}
