import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import {
  createPanelRegistryController,
  StudioPanelShortcutsProvider,
  useStudioPanelRegistry,
  type PanelRegistryController,
} from "../panel-registry-context";
import type { PanelSlot } from "../panel-shortcut-bindings";

function bindTestPanel(
  controller: PanelRegistryController,
  opts: { id: string; slot: PanelSlot; label: string; initialOpen?: boolean },
) {
  let isOpen = opts.initialOpen ?? true;
  const sync = () => {
    controller.register({
      id: opts.id,
      slot: opts.slot,
      label: opts.label,
      isOpen,
      setOpen: (next) => {
        isOpen = next;
        sync();
      },
      toggle: () => {
        isOpen = !isOpen;
        sync();
      },
    });
  };
  sync();
  return {
    get isOpen() {
      return isOpen;
    },
    setOpen: (next: boolean) => {
      isOpen = next;
      sync();
    },
    unregister: () => controller.unregister(opts.id, opts.slot),
  };
}

describe("createPanelRegistryController", () => {
  it("should enforce strict spatial slot mapping and return false for unavailable slots", () => {
    const controller = createPanelRegistryController();
    const right = bindTestPanel(controller, {
      id: "agent-right",
      slot: "right-sub-panel",
      label: "Spec, Agent & Skills panel",
      initialOpen: true,
    });

    // No left sub-panel or primary-nav registered -> strict no-op
    expect(controller.executeAction("toggle-left-panel")).toBe(false);
    expect(controller.executeAction("toggle-primary-nav")).toBe(false);
    expect(right.isOpen).toBe(true);

    // Right sub-panel toggles cleanly
    expect(controller.executeAction("toggle-right-panel")).toBe(true);
    expect(right.isOpen).toBe(false);
    expect(controller.getSnapshot().panels["right-sub-panel"]?.isOpen).toBe(false);
  });

  it("should toggle primary navigation independently from Zen mode", () => {
    const controller = createPanelRegistryController();
    const nav = bindTestPanel(controller, {
      id: "nav",
      slot: "primary-nav",
      label: "Navigation sidebar",
      initialOpen: true,
    });
    const left = bindTestPanel(controller, {
      id: "erd-left",
      slot: "left-sub-panel",
      label: "Schema Catalog",
      initialOpen: true,
    });

    expect(controller.executeAction("toggle-zen-mode")).toBe(true);
    expect(left.isOpen).toBe(false);
    expect(nav.isOpen).toBe(true);

    expect(controller.executeAction("toggle-primary-nav")).toBe(true);
    expect(nav.isOpen).toBe(false);
    expect(left.isOpen).toBe(false);
  });

  it("should capture and restore exact ZenModeSnapshot including nested code outline", () => {
    const controller = createPanelRegistryController();
    const left = bindTestPanel(controller, {
      id: "left",
      slot: "left-sub-panel",
      label: "Schema Catalog",
      initialOpen: true,
    });
    const right = bindTestPanel(controller, {
      id: "right",
      slot: "right-sub-panel",
      label: "Inspector & AI Agent",
      initialOpen: false,
    });
    const outline = bindTestPanel(controller, {
      id: "outline",
      slot: "nested-outline",
      label: "Schema Outline",
      initialOpen: true,
    });

    // Enter Zen mode -> collapses open panels (left + outline), remembers right was closed
    expect(controller.executeAction("toggle-zen-mode")).toBe(true);
    expect(left.isOpen).toBe(false);
    expect(right.isOpen).toBe(false);
    expect(outline.isOpen).toBe(false);
    expect(controller.getSnapshot().isZen).toBe(true);
    expect(controller.getZenSnapshot()).toEqual({
      leftSubPanel: true,
      rightSubPanel: false,
      nestedOutline: true,
    });

    // Exit Zen mode -> restores left + outline open, keeps right closed
    expect(controller.executeAction("toggle-zen-mode")).toBe(true);
    expect(left.isOpen).toBe(true);
    expect(right.isOpen).toBe(false);
    expect(outline.isOpen).toBe(true);
    expect(controller.getSnapshot().isZen).toBe(false);
    expect(controller.getZenSnapshot()).toBeNull();
  });

  it("should open all sub-panels when exiting Zen mode if all were closed manually", () => {
    const controller = createPanelRegistryController();
    const left = bindTestPanel(controller, {
      id: "left",
      slot: "left-sub-panel",
      label: "Documents",
      initialOpen: false,
    });
    const right = bindTestPanel(controller, {
      id: "right",
      slot: "right-sub-panel",
      label: "Assistant",
      initialOpen: false,
    });

    expect(controller.getSnapshot().isZen).toBe(true);
    expect(controller.executeAction("toggle-zen-mode")).toBe(true);
    expect(left.isOpen).toBe(true);
    expect(right.isOpen).toBe(true);
  });

  it("should clear stale Zen snapshot when a panel is manually reopened via button/drag/shortcut", () => {
    const controller = createPanelRegistryController();
    const left = bindTestPanel(controller, {
      id: "left",
      slot: "left-sub-panel",
      label: "Documents",
      initialOpen: true,
    });
    const right = bindTestPanel(controller, {
      id: "right",
      slot: "right-sub-panel",
      label: "Assistant",
      initialOpen: false,
    });

    controller.executeAction("toggle-zen-mode");
    expect(controller.getZenSnapshot()).toEqual({ leftSubPanel: true, rightSubPanel: false });

    // User manually opens right panel (e.g. click or drag)
    right.setOpen(true);
    expect(controller.getZenSnapshot()).toBeNull();
    expect(left.isOpen).toBe(false);
    expect(right.isOpen).toBe(true);
  });

  it("should prevent an older unmounting route from clobbering a newer route's slot registration", () => {
    const controller = createPanelRegistryController();
    const erdLeft = bindTestPanel(controller, {
      id: "erd-route-left",
      slot: "left-sub-panel",
      label: "Schema Catalog",
      initialOpen: true,
    });
    const sdLeft = bindTestPanel(controller, {
      id: "sd-route-left",
      slot: "left-sub-panel",
      label: "Architecture Catalog",
      initialOpen: true,
    });

    // Old ERD route unmounts after SD route mounted
    erdLeft.unregister();

    expect(controller.getSnapshot().panels["left-sub-panel"]?.label).toBe("Architecture Catalog");
    expect(controller.executeAction("toggle-left-panel")).toBe(true);
    expect(sdLeft.isOpen).toBe(false);
    expect(erdLeft.isOpen).toBe(true);
  });

  it("should notify subscribers only when visible panel metadata changes", () => {
    const controller = createPanelRegistryController();
    const listener = vi.fn();
    const unsub = controller.subscribe(listener);

    const panel = bindTestPanel(controller, {
      id: "p1",
      slot: "left-sub-panel",
      label: "Catalog",
      initialOpen: true,
    });
    expect(listener).toHaveBeenCalledTimes(1);

    // Re-registering identical state does not spam listeners
    panel.setOpen(true);
    expect(listener).toHaveBeenCalledTimes(1);

    panel.setOpen(false);
    expect(listener).toHaveBeenCalledTimes(2);
    unsub();
  });

  it("should render StudioPanelShortcutsProvider safely in SSR and degrade gracefully without provider", () => {
    function Probe() {
      const reg = useStudioPanelRegistry();
      return <span data-zen={String(reg.hasZenPanels)} />;
    }

    const withoutProvider = renderToStaticMarkup(<Probe />);
    expect(withoutProvider).toContain('data-zen="false"');

    const withProvider = renderToStaticMarkup(
      <Theme theme={themes[defaultThemeSlug]} mode="light">
        <StudioPanelShortcutsProvider>
          <Probe />
        </StudioPanelShortcutsProvider>
      </Theme>,
    );
    expect(withProvider).toContain('data-zen="false"');
  });
});
