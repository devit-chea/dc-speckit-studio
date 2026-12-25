import { describe, expect, it } from "vitest";
import { createPanelRegistryController } from "../panel-registry-context";
import { readPanelVisibility, writePanelVisibility } from "../panel-visibility-storage";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => Array.from(map.keys())[index] ?? null,
    removeItem: (key) => {
      map.delete(key);
    },
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

/** Simulates a persisted Studio panel bound to both storage and the central registry controller. */
function mountPersistedPanel(
  controller: ReturnType<typeof createPanelRegistryController>,
  storage: Storage,
  opts: { id: string; slot: "left-sub-panel" | "right-sub-panel" | "primary-nav" | "nested-outline"; label: string; storageKey: string; defaultOpen?: boolean },
) {
  let isOpen = readPanelVisibility(opts.storageKey, opts.defaultOpen ?? true, storage);
  const sync = () => {
    controller.register({
      id: opts.id,
      slot: opts.slot,
      label: opts.label,
      isOpen,
      setOpen: (next) => {
        isOpen = next;
        writePanelVisibility(opts.storageKey, next, storage);
        sync();
      },
      toggle: () => {
        isOpen = !isOpen;
        writePanelVisibility(opts.storageKey, isOpen, storage);
        sync();
      },
    });
  };
  sync();

  return {
    get isOpen() {
      return isOpen;
    },
    // Simulates toolbar button click
    clickButton: () => {
      isOpen = !isOpen;
      writePanelVisibility(opts.storageKey, isOpen, storage);
      sync();
    },
    // Simulates ResizeHandle drag-to-collapse / drag-to-expand callback
    onDragCollapseChange: (isCollapsed: boolean) => {
      isOpen = !isCollapsed;
      writePanelVisibility(opts.storageKey, isOpen, storage);
      sync();
    },
    // Simulates contextual auto-open (e.g. searching/jumping to a table or selecting a sandbox)
    contextualAutoOpen: () => {
      if (!isOpen) {
        isOpen = true;
        writePanelVisibility(opts.storageKey, true, storage);
        sync();
      }
    },
    unmount: () => controller.unregister(opts.id, opts.slot),
  };
}

describe("Panel persistence, contextual auto-open, and bidirectional sync (US3)", () => {
  it("should persist shortcut-toggled visibility across simulated page reloads", () => {
    const storage = createMemoryStorage();

    // Session 1: collapse left catalog and right agent panel via shortcuts
    const ctrl1 = createPanelRegistryController();
    const erdLeft = mountPersistedPanel(ctrl1, storage, {
      id: "erd-left-1",
      slot: "left-sub-panel",
      label: "Schema Catalog",
      storageKey: "erd-catalog",
    });
    const agentRight = mountPersistedPanel(ctrl1, storage, {
      id: "agent-right-1",
      slot: "right-sub-panel",
      label: "Spec, Agent & Skills panel",
      storageKey: "agent-spec-canvas",
    });

    ctrl1.executeAction("toggle-left-panel");
    ctrl1.executeAction("toggle-right-panel");
    expect(erdLeft.isOpen).toBe(false);
    expect(agentRight.isOpen).toBe(false);

    // Session 2 (reload): fresh controller and fresh mounts restore collapsed preferences
    const ctrl2 = createPanelRegistryController();
    const erdLeftReloaded = mountPersistedPanel(ctrl2, storage, {
      id: "erd-left-2",
      slot: "left-sub-panel",
      label: "Schema Catalog",
      storageKey: "erd-catalog",
    });
    const agentRightReloaded = mountPersistedPanel(ctrl2, storage, {
      id: "agent-right-2",
      slot: "right-sub-panel",
      label: "Spec, Agent & Skills panel",
      storageKey: "agent-spec-canvas",
    });

    expect(erdLeftReloaded.isOpen).toBe(false);
    expect(agentRightReloaded.isOpen).toBe(false);
    expect(ctrl2.getSnapshot().panels["left-sub-panel"]?.isOpen).toBe(false);
    expect(ctrl2.getSnapshot().panels["right-sub-panel"]?.isOpen).toBe(false);
  });

  it("should honor contextual auto-open when a panel was collapsed and persist the reopened state", () => {
    const storage = createMemoryStorage();
    const controller = createPanelRegistryController();
    const erdRight = mountPersistedPanel(controller, storage, {
      id: "erd-right",
      slot: "right-sub-panel",
      label: "Inspector & AI Agent",
      storageKey: "erd-inspector",
    });

    // User collapses via shortcut
    controller.executeAction("toggle-right-panel");
    expect(erdRight.isOpen).toBe(false);
    expect(readPanelVisibility("erd-inspector", true, storage)).toBe(false);

    // User clicks a table in search -> contextual auto-open surfaces inspector
    erdRight.contextualAutoOpen();
    expect(erdRight.isOpen).toBe(true);
    expect(controller.getSnapshot().panels["right-sub-panel"]?.isOpen).toBe(true);
    expect(readPanelVisibility("erd-inspector", false, storage)).toBe(true);
  });

  it("should stay bidirectionally synchronized across keyboard shortcuts, toolbar clicks, and ResizeHandle drags", () => {
    const storage = createMemoryStorage();
    const controller = createPanelRegistryController();
    const left = mountPersistedPanel(controller, storage, {
      id: "spaces-left",
      slot: "left-sub-panel",
      label: "Documents",
      storageKey: "spaces-documents",
    });
    const right = mountPersistedPanel(controller, storage, {
      id: "spaces-right",
      slot: "right-sub-panel",
      label: "Assistant",
      storageKey: "spaces-assistant",
    });

    // Drag-to-collapse left panel
    left.onDragCollapseChange(true);
    expect(controller.getSnapshot().panels["left-sub-panel"]?.isOpen).toBe(false);
    expect(readPanelVisibility("spaces-documents", true, storage)).toBe(false);

    // Enter Zen mode -> collapses remaining open right panel, saves snapshot { left: false, right: true }
    controller.executeAction("toggle-zen-mode");
    expect(controller.getSnapshot().isZen).toBe(true);
    expect(controller.getZenSnapshot()).toEqual({ leftSubPanel: false, rightSubPanel: true });

    // Drag-to-expand left panel -> clears stale Zen snapshot and updates registry + storage
    left.onDragCollapseChange(false);
    expect(left.isOpen).toBe(true);
    expect(right.isOpen).toBe(false);
    expect(controller.getZenSnapshot()).toBeNull();
    expect(controller.getSnapshot().isZen).toBe(false);

    // Click right toolbar button -> opens right panel and syncs everywhere
    right.clickButton();
    expect(right.isOpen).toBe(true);
    expect(controller.getSnapshot().panels["right-sub-panel"]?.isOpen).toBe(true);
    expect(readPanelVisibility("spaces-assistant", false, storage)).toBe(true);
  });
});
