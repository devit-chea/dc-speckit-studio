import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useOptionalPanelRegistryController } from "./panel-registry-context";
import type { PanelSlot } from "./panel-shortcut-bindings";
import { readPanelVisibility, writePanelVisibility } from "./panel-visibility-storage";

export interface RegisterStudioPanelOptions {
  slot: PanelSlot;
  label: string;
  isOpen: boolean;
  setOpen: (next: boolean) => void;
  isEnabled?: boolean;
}

/**
 * Registers an externally controlled panel into Studio's spatial shortcut slot registry.
 * Cleans up automatically on unmount or when `isEnabled` becomes false.
 */
export function useRegisterStudioPanel({
  slot,
  label,
  isOpen,
  setOpen,
  isEnabled = true,
}: RegisterStudioPanelOptions): void {
  const controller = useOptionalPanelRegistryController();
  const registrationId = useId();
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;

  useEffect(() => {
    if (!controller || !isEnabled) return;
    controller.register({
      id: registrationId,
      slot,
      label,
      isOpen,
      setOpen: (next) => setOpenRef.current(next),
      toggle: () => setOpenRef.current(!isOpenRef.current),
    });
  }, [controller, isEnabled, registrationId, slot, label, isOpen]);

  useEffect(() => {
    if (!controller || !isEnabled) return;
    return () => {
      controller.unregister(registrationId, slot);
    };
  }, [controller, isEnabled, registrationId, slot]);
}

export interface UseStudioPanelOptions {
  slot: PanelSlot;
  label: string;
  storageKey: string;
  defaultOpen?: boolean;
  isEnabled?: boolean;
}

export interface StudioPanelHandle {
  isOpen: boolean;
  setOpen: (next: boolean) => void;
  toggle: () => void;
}

/**
 * Manages persisted open/closed panel visibility and registers the panel into
 * Studio's unified keyboard shortcut slot registry.
 */
export function useStudioPanel({
  slot,
  label,
  storageKey,
  defaultOpen = true,
  isEnabled = true,
}: UseStudioPanelOptions): StudioPanelHandle {
  const [isOpen, setIsOpenState] = useState<boolean>(() => readPanelVisibility(storageKey, defaultOpen));
  const storageKeyRef = useRef(storageKey);

  useEffect(() => {
    if (storageKeyRef.current !== storageKey) {
      storageKeyRef.current = storageKey;
      setIsOpenState(readPanelVisibility(storageKey, defaultOpen));
    }
  }, [storageKey, defaultOpen]);

  const setOpen = useCallback(
    (next: boolean) => {
      setIsOpenState(next);
      writePanelVisibility(storageKey, next);
    },
    [storageKey],
  );

  const toggle = useCallback(() => {
    setIsOpenState((prev) => {
      const next = !prev;
      writePanelVisibility(storageKey, next);
      return next;
    });
  }, [storageKey]);

  useRegisterStudioPanel({
    slot,
    label,
    isOpen,
    setOpen,
    isEnabled,
  });

  return { isOpen, setOpen, toggle };
}
