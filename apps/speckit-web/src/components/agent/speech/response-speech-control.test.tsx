import { Theme } from "@astryxdesign/core/theme";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ResponseSpeechControl } from "./response-speech-control.js";
import { ResponseSpeechProvider } from "./response-speech-provider.js";
import { SpeechController } from "./speech-controller.js";
import { FakeSpeechSink, FakeSpeechTransport } from "./__tests__/speech-test-support.js";
import { DEFAULT_SPEECH_SETTINGS, saveSpeechSettings } from "./speech-settings.js";

function makeController(options: { transport?: FakeSpeechTransport; sink?: FakeSpeechSink; isAudioSupported?: () => boolean } = {}) {
  const transport = options.transport ?? new FakeSpeechTransport();
  const sink = options.sink ?? new FakeSpeechSink();
  const controller = new SpeechController({
    transport,
    sink,
    isAudioSupported: options.isAudioSupported ?? (() => true),
  });
  return { controller, transport, sink };
}

function renderControl(
  controller: SpeechController,
  props: { replyKey?: string; rawReplyMarkdown?: string } = {},
): string {
  const node: ReactNode = createElement(ResponseSpeechProvider, {
    controller,
    children: createElement(ResponseSpeechControl, {
      replyKey: props.replyKey ?? "session:block",
      rawReplyMarkdown: props.rawReplyMarkdown ?? "Hello from Kokoro.",
    }),
  });
  return renderToStaticMarkup(
    createElement(Theme, {
      theme: themes[defaultThemeSlug],
      mode: "dark",
      children: node,
    }),
  );
}

async function availableController() {
  const setup = makeController();
  await setup.controller.refreshAvailability();
  return setup;
}

function longMarkdown(): string {
  const sentence = (word: string) => `${`${word} `.repeat(48)}end.`;
  return `${sentence("Alpha")} ${sentence("Beta")} ${sentence("Gamma")}`;
}

describe("ResponseSpeechControl SSR states", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders the idle read-aloud control with an accessible name when available", async () => {
    const { controller } = await availableController();
    const html = renderControl(controller);
    expect(html).toContain('data-response-speech="idle"');
    expect(html).toContain('aria-label="Read response aloud"');
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("renders checking and unavailable controls as focusable aria-disabled with reason and revealable guidance", async () => {
    const checking = makeController();
    const checkingHtml = renderControl(checking.controller);
    expect(checkingHtml).toContain('data-response-speech="checking"');
    expect(checkingHtml).toContain('aria-disabled="true"');
    expect(checkingHtml).toContain("Checking read-aloud availability");

    const unavailable = makeController();
    unavailable.transport.capabilities = {
      ok: true,
      available: false,
      reason: "speech_model_missing",
      guidance: "Download the Kokoro model into /tmp/kokoro",
    };
    await unavailable.controller.refreshAvailability();
    let html = renderControl(unavailable.controller);
    expect(html).toContain('data-response-speech="unavailable"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Download the Kokoro model into /tmp/kokoro");
    unavailable.controller.showAvailabilityNotice("session:block");
    html = renderControl(unavailable.controller);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Read aloud is unavailable because the Kokoro voice model isn&#x27;t installed.");
    expect(html).toContain("Download the Kokoro model into /tmp/kokoro");
    expect(html).toContain("Check again");
    expect(html).toContain("Dismiss");
  });

  it("renders no-prose and too-long disabled explanations with info notices and no synthesis", async () => {
    const { controller, transport } = await availableController();
    const codeHtml = renderControl(controller, { rawReplyMarkdown: "```ts\nconst x = 1;\n```" });
    expect(codeHtml).toContain('data-response-speech="no_prose"');
    expect(codeHtml).toContain('aria-disabled="true"');
    expect(codeHtml).toContain("This response has no readable text to speak.");
    await controller.play("session:block", "```ts\nconst x = 1;\n```");
    const codeNotice = renderControl(controller, { rawReplyMarkdown: "```ts\nconst x = 1;\n```" });
    expect(codeNotice).toContain('role="status"');
    expect(codeNotice).toContain("This response has no readable text to speak.");
    expect(codeNotice).not.toContain("Try again");
    expect(codeNotice).not.toContain('role="alert"');

    const tooLong = renderControl(controller, { rawReplyMarkdown: "a".repeat(20_001) });
    expect(tooLong).toContain('data-response-speech="too_long"');
    expect(tooLong).toContain('aria-disabled="true"');
    expect(tooLong).toContain("This response is too long to read aloud (over 20,000 characters).");
    expect(transport.synthCalls).toHaveLength(0);
    expect(transport.acquireCalls).toBe(0);
  });

  it("renders preparing, playing, paused, and completed states with accessible actions and progress", async () => {
    const preparing = await availableController();
    let gateResolve!: (value: ArrayBuffer) => void;
    preparing.transport.synthHandler = () => new Promise<ArrayBuffer>((resolve) => { gateResolve = resolve; });
    const preparingPlay = preparing.controller.play("session:block", "Hello from Kokoro.");
    await vi.waitFor(() => expect(preparing.transport.synthCalls).toHaveLength(1));
    const preparingHtml = renderControl(preparing.controller);
    expect(preparingHtml).toContain('data-response-speech="preparing"');
    expect(preparingHtml).toContain("Preparing to read aloud");
    expect(preparingHtml).toContain('aria-label="Cancel reading aloud"');
    expect(preparingHtml).toContain('role="status"');
    expect(preparingHtml).toContain('aria-live="polite"');

    gateResolve(new ArrayBuffer(4));
    await vi.waitFor(() => expect(preparing.sink.pending.length).toBe(1));
    let playingHtml = renderControl(preparing.controller);
    expect(playingHtml).toContain('data-response-speech="playing"');
    expect(playingHtml).toContain('aria-label="Pause reading response"');
    expect(playingHtml).toContain('aria-label="Stop reading response"');
    expect(playingHtml).toContain("Reading response aloud");
    expect(playingHtml).toContain('role="status"');
    expect(playingHtml).toContain("sk-speech-reading-indicator");

    await preparing.controller.pause();
    const pausedHtml = renderControl(preparing.controller);
    expect(pausedHtml).toContain('data-response-speech="paused"');
    expect(pausedHtml).toContain('aria-label="Resume reading response"');
    expect(pausedHtml).toContain('aria-label="Stop reading response"');
    expect(pausedHtml).toContain("Paused");
    expect(pausedHtml).not.toContain("sk-speech-reading-indicator");

    await preparing.controller.resume();
    preparing.sink.completeNext("ended");
    await preparingPlay;
    await vi.waitFor(() => expect(preparing.controller.getSnapshot().active).toBeNull());
    const completedHtml = renderControl(preparing.controller);
    expect(completedHtml).toContain('data-response-speech="idle"');
    expect(completedHtml).toContain('aria-label="Read response aloud"');
    expect(completedHtml).not.toContain("Finished reading response.");
    expect(completedHtml).not.toContain("data-speech-notice");
    expect(completedHtml).not.toContain('role="alert"');
  });

  it("renders multi-segment progress and compact wrap-safe layout container", async () => {
    const { controller, sink } = await availableController();
    const playPromise = controller.play("session:block", longMarkdown());
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    const html = renderControl(controller, { rawReplyMarkdown: longMarkdown() });
    expect(html).toContain("Reading · 1 of 3");
    expect(html).toContain('data-response-speech="playing"');
    expect(html).toContain("min-width:0");
    expect(html).toContain('aria-label="Pause reading response"');
    expect(html).toContain('aria-label="Stop reading response"');
    sink.completeNext("ended");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    sink.completeNext("ended");
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    sink.completeNext("ended");
    await playPromise;
  });

  it("renders busy/error notices as alerts with Try again and Dismiss, retryable and safe", async () => {
    const { controller, transport } = await availableController();
    transport.acquireError = Object.assign(new Error("private details"), { code: "speech_busy" });
    await controller.play("session:block", "Hello from Kokoro.");
    const html = renderControl(controller);
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-live="assertive"');
    expect(html).toContain("Another Studio window is currently reading aloud.");
    expect(html).toContain("Try again when it finishes.");
    expect(html).toContain("Try again");
    expect(html).toContain("Dismiss");
    expect(html).not.toContain("private details");
  });

  it("renders nothing when read aloud is disabled in local settings", async () => {
    saveSpeechSettings({ enabled: false });
    try {
      const { controller } = await availableController();
      expect(renderControl(controller)).not.toContain("Read response aloud");
    } finally {
      saveSpeechSettings(DEFAULT_SPEECH_SETTINGS);
    }
  });

  it("keeps the control accessible without a provider by degrading to unavailable", () => {
    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        mode: "dark",
        children: createElement(ResponseSpeechControl, {
          replyKey: "session:block",
          rawReplyMarkdown: "Hello from Kokoro.",
        }),
      }),
    );
    expect(html).toContain('aria-label="Read response aloud"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Read aloud isn&#x27;t available in this view.");
  });
});
