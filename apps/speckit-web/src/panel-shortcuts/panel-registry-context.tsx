import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  isBlockingOverlayActive,
  matchPanelShortcutEvent,
  type PanelShortcutAction,
  type PanelSlot,
} from "./panel-shortcut-bindings";

export interface RegisteredPanelDescriptor {
  readonly id: string;
  readonly slot: PanelSlot;
  readonly label: string;
  readonly isOpen: boolean;
  readonly setOpen: (next: boolean) => void;
  readonly toggle: () => void;
}

export interface StudioPanelSnapshot {
  readonly slot: PanelSlot;
  readonly label: string;
  readonly isOpen: boolean;
}

export interface ZenModeSnapshot {
  readonly leftSubPanel?: boolean;
  readonly rightSubPanel?: boolean;
  readonly nestedOutline?: boolean;
}

export interface StudioPanelRegistryState {
  readonly panels: Partial<Record<PanelSlot, StudioPanelSnapshot>>;
  readonly hasZenPanels: boolean;
  readonly isZen: boolean;
}

export interface StudioPanelRegistryApi extends StudioPanelRegistryState {
  executeAction: (action: PanelShortcutAction) => boolean;
}

export interface PanelRegistryController {
  register: (descriptor: RegisteredPanelDescriptor) => void;
  unregister: (id: string, slot: PanelSlot) => void;
  executeAction: (action: PanelShortcutAction) => boolean;
  getSnapshot: () => StudioPanelRegistryState;
  getZenSnapshot: () => ZenModeSnapshot | null;
  subscribe: (listener: () => void) => () => void;
}

const ZEN_SLOTS: readonly PanelSlot[] = ["left-sub-panel", "right-sub-panel", "nested-outline"];

function snapshotKeyForSlot(slot: PanelSlot): keyof ZenModeSnapshot | null {
  switch (slot) {
    case "left-sub-panel":
      return "leftSubPanel";
    case "right-sub-panel":
      return "rightSubPanel";
    case "nested-outline":
      return "nestedOutline";
    default:
      return null;
  }
}

const EMPTY_STATE: StudioPanelRegistryState = {
  panels: {},
  hasZenPanels: false,
  isZen: false,
};

export function createPanelRegistryController(): PanelRegistryController {
  const descriptors = new Map<PanelSlot, RegisteredPanelDescriptor>();
  const listeners = new Set<() => void>();
  let zenSnapshot: ZenModeSnapshot | null = null;
  let isApplyingZen = false;
  let cachedState: StudioPanelRegistryState = EMPTY_STATE;

  const computeState = (): StudioPanelRegistryState => {
    const panels: Partial<Record<PanelSlot, StudioPanelSnapshot>> = {};
    let zenCount = 0;
    let openZenCount = 0;

    for (const [slot, desc] of descriptors.entries()) {
      panels[slot] = { slot: desc.slot, label: desc.label, isOpen: desc.isOpen };
      if (ZEN_SLOTS.includes(slot)) {
        zenCount += 1;
        if (desc.isOpen) openZenCount += 1;
      }
    }

    return {
      panels,
      hasZenPanels: zenCount > 0,
      isZen: zenCount > 0 && openZenCount === 0,
    };
  };

  const emitIfChanged = () => {
    const next = computeState();
    const prev = cachedState;
    const prevKeys = Object.keys(prev.panels) as PanelSlot[];
    const nextKeys = Object.keys(next.panels) as PanelSlot[];

    let changed =
      prev.hasZenPanels !== next.hasZenPanels ||
      prev.isZen !== next.isZen ||
      prevKeys.length !== nextKeys.length;

    if (!changed) {
      for (const slot of nextKeys) {
        const a = prev.panels[slot];
        const b = next.panels[slot];
        if (!a || !b || a.label !== b.label || a.isOpen !== b.isOpen) {
          changed = true;
          break;
        }
      }
    }

    if (!changed) return;
    cachedState = next;
    for (const listener of listeners) {
      listener();
    }
  };

  const register = (descriptor: RegisteredPanelDescriptor) => {
    const previous = descriptors.get(descriptor.slot);
    const isZenSlot = ZEN_SLOTS.includes(descriptor.slot);

    if (isZenSlot) {
      const isDifferentInstance = previous && previous.id !== descriptor.id;
      const isNewlyAdded = !previous;
      const wasManuallyReopened = !isApplyingZen && previous && !previous.isOpen && descriptor.isOpen;
      if (isDifferentInstance || isNewlyAdded || wasManuallyReopened) {
        zenSnapshot = null;
      }
    }

    descriptors.set(descriptor.slot, descriptor);
    emitIfChanged();
  };

  const unregister = (id: string, slot: PanelSlot) => {
    const current = descriptors.get(slot);
    if (!current || current.id !== id) return;
    descriptors.delete(slot);
    if (ZEN_SLOTS.includes(slot)) {
      zenSnapshot = null;
    }
    emitIfChanged();
  };

  const executeAction = (action: PanelShortcutAction): boolean => {
    if (action === "toggle-primary-nav") {
      const target = descriptors.get("primary-nav");
      if (!target) return false;
      target.toggle();
      return true;
    }

    if (action === "toggle-left-panel") {
      const target = descriptors.get("left-sub-panel");
      if (!target) return false;
      zenSnapshot = null;
      target.toggle();
      return true;
    }

    if (action === "toggle-right-panel") {
      const target = descriptors.get("right-sub-panel");
      if (!target) return false;
      zenSnapshot = null;
      target.toggle();
      return true;
    }

    // toggle-zen-mode
    const activeZenPanels = ZEN_SLOTS.map((slot) => descriptors.get(slot)).filter(
      (d): d is RegisteredPanelDescriptor => Boolean(d),
    );
    if (activeZenPanels.length === 0) return false;

    const anyOpen = activeZenPanels.some((d) => d.isOpen);
    isApplyingZen = true;
    try {
      if (anyOpen) {
        const nextSnapshot: {
          leftSubPanel?: boolean;
          rightSubPanel?: boolean;
          nestedOutline?: boolean;
        } = {};
        for (const panel of activeZenPanels) {
          const key = snapshotKeyForSlot(panel.slot);
          if (key) nextSnapshot[key] = panel.isOpen;
        }
        zenSnapshot = nextSnapshot;
        for (const panel of activeZenPanels) {
          if (panel.isOpen) panel.setOpen(false);
        }
      } else {
        const saved = zenSnapshot;
        const hasRestorableOpen =
          saved !== null &&
          activeZenPanels.some((panel) => {
            const key = snapshotKeyForSlot(panel.slot);
            return key ? saved[key] === true : false;
          });

        zenSnapshot = null;
        for (const panel of activeZenPanels) {
          const key = snapshotKeyForSlot(panel.slot);
          const shouldOpen = hasRestorableOpen && key ? Boolean(saved?.[key]) : true;
          panel.setOpen(shouldOpen);
        }
      }
    } finally {
      isApplyingZen = false;
    }
    return true;
  };

  return {
    register,
    unregister,
    executeAction,
    getSnapshot: () => cachedState,
    getZenSnapshot: () => zenSnapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const PanelRegistryContext = createContext<PanelRegistryController | null>(null);

export function useOptionalPanelRegistryController(): PanelRegistryController | null {
  return useContext(PanelRegistryContext);
}

export function StudioPanelShortcutsProvider({
  isDisabled = false,
  children,
}: {
  isDisabled?: boolean;
  children: ReactNode;
}) {
  const controllerRef = useRef<PanelRegistryController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createPanelRegistryController();
  }
  const controller = controllerRef.current;

  useEffect(() => {
    if (isDisabled || typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const action = matchPanelShortcutEvent(event);
      if (!action) return;
      if (isBlockingOverlayActive(document)) return;
      if (controller.executeAction(action)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [controller, isDisabled]);

  return <PanelRegistryContext.Provider value={controller}>{children}</PanelRegistryContext.Provider>;
}

const NOOP_SUBSCRIBE = () => () => {};
const NOOP_GET_SNAPSHOT = () => EMPTY_STATE;

export function useStudioPanelRegistry(): StudioPanelRegistryApi {
  const controller = useContext(PanelRegistryContext);
  const state = useSyncExternalStore(
    controller ? controller.subscribe : NOOP_SUBSCRIBE,
    controller ? controller.getSnapshot : NOOP_GET_SNAPSHOT,
    NOOP_GET_SNAPSHOT,
  );

  return useMemo<StudioPanelRegistryApi>(
    () => ({
      ...state,
      executeAction: (action) => (controller ? controller.executeAction(action) : false),
    }),
    [controller, state],
  );
}
