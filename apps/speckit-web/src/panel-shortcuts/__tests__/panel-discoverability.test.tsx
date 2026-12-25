import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { buildPanelPaletteActions, CommandPalette } from "../../components/command-palette";
import { buildShortcutsList, ShortcutsPanel } from "../../components/settings/shortcuts-panel";
import { SharedSpacesTopBar } from "../../components/spaces/shared-spaces-top-bar";
import { SpacesTopBar } from "../../components/spaces/spaces-top-bar";
import { createPanelRegistryController, StudioPanelShortcutsProvider } from "../panel-registry-context";

function renderWithTheme(node: React.ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <StudioPanelShortcutsProvider>{node}</StudioPanelShortcutsProvider>
    </Theme>,
  );
}

describe("Studio panel shortcuts discoverability (US4)", () => {
  it("should build platform-specific ShortcutsPanel entries for both macOS and Windows/Linux", () => {
    const macEntries = buildShortcutsList("mac");
    expect(macEntries.map((e) => e.keys)).toContain("⌘B");
    expect(macEntries.map((e) => e.keys)).toContain("⌥⌘B");
    expect(macEntries.map((e) => e.keys)).toContain("⌘.");
    expect(macEntries.map((e) => e.keys)).toContain("⇧⌘\\");

    const otherEntries = buildShortcutsList("other");
    expect(otherEntries.map((e) => e.keys)).toContain("Ctrl+B");
    expect(otherEntries.map((e) => e.keys)).toContain("Ctrl+Alt+B");
    expect(otherEntries.map((e) => e.keys)).toContain("Ctrl+.");
    expect(otherEntries.map((e) => e.keys)).toContain("Ctrl+Shift+\\");

    const html = renderWithTheme(<ShortcutsPanel platform="other" />);
    expect(html).toContain("Ctrl");
    expect(html).toContain("Alt");
    expect(html).toContain("Shift");
    expect(html).toContain("Show or hide right sub-sidebar panel");
    expect(html).toContain("Collapse or expand primary navigation sidebar");
  });

  it("should display left, right, and zen shortcut hints on SpacesTopBar and SharedSpacesTopBar", () => {
    const spacesHtml = renderWithTheme(
      <SpacesTopBar
        projectName="demo"
        features={[]}
        featureId=""
        onFeatureChange={() => {}}
        activeSlot="constitution"
        onSlotSelect={() => {}}
        viewMode="render"
        onViewModeChange={() => {}}
        isDirty={false}
        isSaving={false}
        canSave={false}
        onSave={() => {}}
        canReload
        onReload={() => {}}
        isZen={false}
        onToggleZen={() => {}}
        isNavigatorOpen
        onToggleNavigator={() => {}}
        isAssistantOpen
        onToggleAssistant={() => {}}
        colorMode="light"
        onToggleColorMode={() => {}}
        onOpenPalette={() => {}}
        onBack={() => {}}
        onCreateFeature={() => {}}
        isReadonly={false}
      />,
    );
    expect(spacesHtml).toContain("Hide documents panel (⌘B)");
    expect(spacesHtml).toContain("Hide assistant panel (⌥⌘B)");
    expect(spacesHtml).toContain("Zen mode (⌘.)");

    const sharedHtml = renderWithTheme(
      <SharedSpacesTopBar
        projectName="demo"
        feature="007-test"
        files={["spec.md"]}
        activeFile="spec.md"
        onSelectFile={() => {}}
        canReload
        onReload={() => {}}
        isZen={false}
        onToggleZen={() => {}}
        isNavigatorOpen
        onToggleNavigator={() => {}}
        isSidebarOpen={false}
        onToggleSidebar={() => {}}
        colorMode="light"
        onToggleColorMode={() => {}}
      />,
    );
    expect(sharedHtml).toContain("Hide documents panel (⌘B)");
    expect(sharedHtml).toContain("Show outline and tasks panel (⌥⌘B)");
    expect(sharedHtml).toContain("Zen mode (⌘.)");
  });

  it("should render CommandPalette without panel entries when no panels are registered on the view", () => {
    const html = renderWithTheme(
      <CommandPalette
        isOpen
        onOpenChange={() => {}}
        projects={[]}
        selectedProjectId={null}
        sddStatus={null}
        page="detail"
        colorMode="light"
        onSelectProject={() => {}}
        onOpenSpaces={() => {}}
        onOpenDetail={() => {}}
        onOpenSandbox={() => {}}
        onToggleColorMode={() => {}}
      />,
    );
    expect(html).toContain("Spec Kit Command Palette");
    expect(html).not.toContain("Enter Zen Mode");
  });

  it("should build contextual Command Palette actions strictly filtered to active slots and execute them cleanly", () => {
    const controller = createPanelRegistryController();
    let rightOpen = true;
    let navOpen = false;
    controller.register({
      id: "agent-right",
      slot: "right-sub-panel",
      label: "Spec, Agent & Skills panel",
      isOpen: rightOpen,
      setOpen: (next) => {
        rightOpen = next;
      },
      toggle: () => {
        rightOpen = !rightOpen;
      },
    });
    controller.register({
      id: "nav",
      slot: "primary-nav",
      label: "Navigation sidebar",
      isOpen: navOpen,
      setOpen: (next) => {
        navOpen = next;
      },
      toggle: () => {
        navOpen = !navOpen;
      },
    });

    const api = {
      ...controller.getSnapshot(),
      executeAction: controller.executeAction,
    };
    const actions = buildPanelPaletteActions(api, "other");
    expect(actions.map((a) => ({ id: a.id, label: a.label, hint: a.hint }))).toEqual([
      { id: "panel:toggle-right", label: "Hide Spec, Agent & Skills panel", hint: "Ctrl+Alt+B" },
      { id: "panel:toggle-zen", label: "Enter Zen Mode", hint: "Ctrl+." },
      { id: "panel:toggle-primary-nav", label: "Expand Navigation sidebar", hint: "Ctrl+Shift+\\" },
    ]);

    actions[0]!.onSelect();
    expect(rightOpen).toBe(false);
    actions[2]!.onSelect();
    expect(navOpen).toBe(true);
  });
});
