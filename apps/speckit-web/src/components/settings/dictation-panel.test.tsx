import { Theme } from "@astryxdesign/core/theme";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DictationModelsResponse } from "@speckit-studio/client/browser";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import {
  buildDictationModelOptions,
  DictationPanel,
  DictationSettingsContent,
  type DictationSettingsView,
} from "./dictation-panel";
import { SettingsDialog } from "./settings-dialog";
import { ShortcutsPanel } from "./shortcuts-panel";

function renderTheme(node: ReactNode): string {
  return renderToStaticMarkup(createElement(Theme, { theme: themes[defaultThemeSlug], mode: "dark", children: node }));
}

const readyCatalog: DictationModelsResponse = {
  ok: true,
  available: true,
  models: [
    {
      id: "parakeet_unified_en",
      name: "Parakeet Unified English",
      installed: true,
      selected: true,
      languages: ["en"],
      size: "731 MB",
      source: "hex",
    },
    {
      id: "cohere_transcribe",
      name: "Cohere Transcribe",
      installed: true,
      selected: false,
      languages: ["en", "es"],
      size: "900 MB",
      source: "download",
    },
    {
      id: "parakeet_v3",
      name: "Parakeet v3",
      installed: false,
      selected: false,
      languages: ["en", "es", "auto"],
      size: "739 MB",
      source: "download",
      supportsLanguageDetection: true,
    },
  ],
  selected: { model: "parakeet_unified_en", name: "Parakeet Unified English", language: "en" },
  canSelect: true,
  busy: false,
  preparing: false,
};

describe("Voice dictation settings panel", () => {
  it("renders current model, language, installed summary, and a refresh action", () => {
    const html = renderTheme(
      <DictationSettingsContent
        view={{ status: "ready", catalog: readyCatalog }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(html).toContain("Voice dictation");
    expect(html).toContain("Current model");
    expect(html).toContain("Parakeet Unified English");
    expect(html).toContain("parakeet_unified_en");
    expect(html).toContain("Language: en");
    expect(html).toContain("Dictation model");
    expect(html).toContain("2 of 3 Hex models installed");
    expect(html).toContain("Refresh models");
    expect(html).toContain("Hex owns downloads, verification, and model loading.");
  });

  it("disables uninstalled models, saving state, and busy catalogs in options", () => {
    const options = buildDictationModelOptions(readyCatalog);
    expect(options.find((option) => option.value === "parakeet_unified_en")).toMatchObject({ disabled: false });
    expect(options.find((option) => option.value === "cohere_transcribe")).toMatchObject({ disabled: false });
    expect(options.find((option) => option.value === "parakeet_v3")).toMatchObject({ disabled: true });
    expect(options.find((option) => option.value === "parakeet_v3")?.description).toContain("Not installed in Hex");

    const saving = buildDictationModelOptions(readyCatalog, "cohere_transcribe");
    expect(saving.every((option) => option.disabled)).toBe(true);
    const blocked = buildDictationModelOptions({ ...readyCatalog, canSelect: false, busy: true });
    expect(blocked.every((option) => option.disabled)).toBe(true);
  });

  it("shows busy guidance, saving status, and accessible success/error notices", () => {
    const busy = renderTheme(
      <DictationSettingsContent
        view={{ status: "ready", catalog: { ...readyCatalog, busy: true, canSelect: false } }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(busy).toContain("Finish the current dictation before switching models.");

    const saving = renderTheme(
      <DictationSettingsContent
        view={{ status: "ready", catalog: readyCatalog, savingModel: "cohere_transcribe" }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(saving).toContain("Switching Hex dictation model to Cohere Transcribe…");

    const error = renderTheme(
      <DictationSettingsContent
        view={{
          status: "ready",
          catalog: readyCatalog,
          notice: {
            kind: "error",
            text: "That voice dictation model isn't installed in Hex.",
            guidance: "Install it in the Hex desktop app first, then check again.",
          },
        }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(error).toContain('role="alert"');
    expect(error).toContain("Install it in the Hex desktop app first, then check again.");

    const success = renderTheme(
      <DictationSettingsContent
        view={{
          status: "ready",
          catalog: readyCatalog,
          notice: { kind: "info", text: "Voice dictation model switched to Cohere Transcribe." },
        }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(success).toContain('role="status"');
    expect(success).toContain("Voice dictation model switched to Cohere Transcribe.");
  });

  it("renders loading, unavailable, and error states with retry/check-again actions", () => {
    const loading = renderTheme(
      <DictationSettingsContent view={{ status: "loading", catalog: null }} onRefresh={() => {}} onSelectModel={() => {}} />,
    );
    expect(loading).toContain("Checking Hex voice dictation models");
    expect(loading).toContain("Checking voice dictation models");

    const unavailableView: DictationSettingsView = {
      status: "unavailable",
      catalog: null,
      error: {
        kind: "error",
        text: "Voice dictation needs the Hex desktop app running on this computer.",
        guidance: "Open Hex and keep it running, then check again.",
      },
    };
    const unavailable = renderTheme(
      <DictationSettingsContent view={unavailableView} onRefresh={() => {}} onSelectModel={() => {}} />,
    );
    expect(unavailable).toContain("Voice dictation needs the Hex desktop app running on this computer.");
    expect(unavailable).toContain("Open Hex and keep it running, then check again.");
    expect(unavailable).toContain("Check again");

    const error = renderTheme(
      <DictationSettingsContent
        view={{
          status: "error",
          catalog: null,
          error: { kind: "error", text: "Studio couldn't reach its local dictation service.", guidance: "Try again." },
        }}
        onRefresh={() => {}}
        onSelectModel={() => {}}
      />,
    );
    expect(error).toContain('role="alert"');
    expect(error).toContain("Try again");
  });

  it("shows connection guidance safely without a dictation client, and loads with one", () => {
    const noClient = renderTheme(<DictationPanel client={null} />);
    expect(noClient).toContain("Voice dictation settings need a Studio connection.");
    expect(noClient).toContain("Connect to a Studio server");
    expect(noClient).toContain("Show the microphone control in the agent chat composer");
    expect(noClient).toContain("Saved in this browser.");

    const withClient = renderTheme(
      <DictationPanel
        client={{
          getDictationModels: vi.fn(async () => readyCatalog),
          setDictationModel: vi.fn(async () => readyCatalog),
        }}
      />,
    );
    expect(withClient).toContain("Checking Hex voice dictation models");
  });

  it("registers a Voice dictation Settings section and documents the dictation shortcut", () => {
    const noop = () => {};
    const html = renderTheme(
      <SettingsDialog
        isOpen
        onOpenChange={noop}
        colorMode="dark"
        onColorModeChange={noop}
        chatWidth="default"
        onChatWidthChange={noop}
        isAutoTitleEnabled
        onAutoTitleEnabledChange={noop}
        serverUrl=""
        gatewayUrl=""
        sandboxUrl=""
        token="test-token"
        serverInfo={null}
        onSaveConnection={noop}
        initialSection="dictation"
      />,
    );
    expect(html).toContain("Voice dictation");
    expect(html).toContain("Choose the local Hex speech model used for agent composer dictation.");
    expect(html).toContain("Voice dictation settings need a Studio connection.");

    const macShortcuts = renderTheme(<ShortcutsPanel platform="mac" />);
    expect(macShortcuts).toContain("Start or stop dictation in the agent composer");
    expect(macShortcuts).toContain('aria-label="⌘⇧SPACE"');
    const otherShortcuts = renderTheme(<ShortcutsPanel platform="other" />);
    expect(otherShortcuts).toContain('aria-label="Control + Shift + SPACE"');
  });
});
