import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Theme } from "@astryxdesign/core/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { AgentComposer, type ComposerHarness } from "./agent-composer";
import { DictationController } from "./dictation/dictation-controller";
import { DictationProvider } from "./dictation/dictation-provider";
import { FakeDictationTransport } from "./dictation/__tests__/dictation-test-support.js";

const COMPONENTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DICTATION_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "dictation");

function harness(): ComposerHarness {
  const noop = () => {};
  return {
    agents: [{ id: "claude", label: "Claude", command: "claude", description: "Claude", isAvailable: true }],
    agentId: "claude",
    onAgentChange: noop,
    canSwitchAgent: true,
    modes: null,
    configOptions: [],
    usage: null,
    onSetMode: noop,
    onSetConfig: noop,
    speckitTools: { value: true, onChange: noop, isAvailable: true, isLocked: false },
  };
}

function collectFiles(dir: string, extensions: readonly string[]): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "__tests__") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) results.push(...collectFiles(full, extensions));
    else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext)) && !entry.name.includes(".test.")) {
      results.push(full);
    }
  }
  return results;
}

const noop = () => {};

function renderComposer(controller: DictationController | null, props: Record<string, unknown> = {}) {
  const tree = createElement(AgentComposer, {
    draftStore: undefined,
    value: "Draft",
    onChange: noop,
    onSubmit: noop,
    onStop: noop,
    agentLabel: "Claude",
    status: "ready",
    isBusy: false,
    isDisabled: false,
    isStarting: false,
    commands: [],
    harness: harness(),
    ...props,
  });
  const wrapped = controller
    ? createElement(DictationProvider, { controller, children: tree })
    : tree;
  return renderToStaticMarkup(createElement(Theme, { theme: themes[defaultThemeSlug], mode: "dark", children: wrapped }));
}

describe("AgentComposer dictation integration", () => {
  it("renders the microphone control and status region inside the shared composer without breaking existing controls", async () => {
    const transport = new FakeDictationTransport();
    const controller = new DictationController({ transport });
    await controller.refreshCapabilities();
    const html = renderComposer(controller, { dictationContextKey: "project:session-1" });
    expect(html).toContain('aria-label="Start voice dictation"');
    expect(html).toContain('aria-label="Voice dictation status"');
    expect(html).toContain("data-dictation-composer=");
    expect(html).toContain('contentEditable="true"');
    expect(html).toContain('aria-label="Message Claude"');
  });

  it("renders disabled/unavailable guidance safely without a provider and in compact mode", () => {
    const html = renderComposer(null, { isCompact: true });
    expect(html).toContain('aria-label="Voice dictation unavailable"');
    expect(html).toContain("Voice dictation isn&#x27;t available in this view.");
    expect(html).toContain('contentEditable="true"');
  });

  it("never imports browser SpeechRecognition or Astryx cloud dictation hooks in dictation modules", () => {
    const files = collectFiles(DICTATION_DIR, [".ts", ".tsx"]);
    expect(files.length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const rel = path.relative(COMPONENTS_DIR, file);
      if (/\buseChatDictation\b|\buseSpeechRecognition\b|\bwebkitSpeechRecognition\b|\bSpeechRecognition\b/.test(source)) {
        violations.push(`${rel}: forbidden browser/Web Speech dictation API reference`);
      }
      if (/\bsubmit\(|\bonSubmit\b/.test(source) && !file.endsWith("use-composer-dictation.ts")) {
        // The dictation module must never submit a message; only the composer owns onSubmit.
        violations.push(`${rel}: unexpected submit reference`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("passes a stable dictationContextKey from all five shared composer surfaces", () => {
    const files = [
      "agent/agent-chat-page.tsx",
      "ide/ide-agent-panel.tsx",
      "erd/erd-agent-panel.tsx",
      "system-design/sd-agent-panel.tsx",
      "spaces/spaces-assistant.tsx",
    ];
    for (const rel of files) {
      const source = readFileSync(path.join(COMPONENTS_DIR, rel), "utf8");
      expect(source, rel).toContain("dictationContextKey=");
    }
  });
});
