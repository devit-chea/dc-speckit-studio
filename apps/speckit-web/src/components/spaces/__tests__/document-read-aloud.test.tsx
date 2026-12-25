import { Theme } from "@astryxdesign/core/theme";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ResponseSpeechProvider } from "../../agent/speech/response-speech-provider";
import { SpeechController } from "../../agent/speech/speech-controller";
import { FakeSpeechSink, FakeSpeechTransport } from "../../agent/speech/__tests__/speech-test-support";
import { DocumentCanvas } from "../document-canvas";
import type { OpenDocument } from "../spaces-docs";

function renderWithTheme(node: ReactNode): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      {node}
    </Theme>,
  );
}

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

async function availableController() {
  const setup = makeController();
  await setup.controller.refreshAvailability();
  return setup;
}

function doc(file: string, content: string, keyPrefix = "feature:001-demo"): OpenDocument {
  return {
    key: `${keyPrefix}:${file}`,
    doc: { kind: "feature", feature: "001-demo", file },
    content,
    savedContent: content,
    isLoading: false,
    isMissing: false,
  };
}

function renderCanvas(document: OpenDocument, controller?: SpeechController, options: { openDocuments?: OpenDocument[]; isReadonly?: boolean } = {}) {
  const canvas = (
    <DocumentCanvas
      document={document}
      projectName="todo-task-api"
      openDocuments={options.openDocuments ?? [document]}
      onSelectDocument={vi.fn()}
      onCloseDocument={vi.fn()}
      viewMode="render"
      onViewModeChange={vi.fn()}
      isReadonly={options.isReadonly ?? false}
      isSaving={false}
      error={null}
      onDismissError={vi.fn()}
      onChange={vi.fn()}
      onSave={vi.fn()}
      onOpenPalette={vi.fn()}
    />
  );
  return renderWithTheme(
    controller ? (
      <ResponseSpeechProvider controller={controller}>{canvas}</ResponseSpeechProvider>
    ) : (
      canvas
    ),
  );
}

function longSpec(): string {
  return Array.from({ length: 180 }, (_, index) => `Paragraph ${index + 1}: ${"requirement detail ".repeat(8)}.`).join("\n\n");
}

describe("Spaces document read-aloud", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("should expose read spec.md aloud in a draggable floating control when the speech provider is mounted", async () => {
    const { controller } = await availableController();
    const spec = doc("spec.md", "# Spec\n\nBuild the read-aloud feature.\n\n- Requirement one\n- Requirement two");
    const html = renderCanvas(spec, controller);
    expect(html).toContain('aria-label="Read aloud control"');
    expect(html).toContain('aria-label="Move read aloud control"');
    expect(html).toContain("sk-read-aloud-float");
    expect(html).toContain('aria-label="Read spec.md aloud"');
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("should allow long spec documents above the agent reply cap and reject only above the document cap", async () => {
    const { controller } = await availableController();
    const longContent = longSpec();
    expect(longContent.length).toBeGreaterThan(20_000);
    expect(longContent.length).toBeLessThan(100_000);
    const html = renderCanvas(doc("spec.md", longContent), controller);
    expect(html).toContain('aria-label="Read spec.md aloud"');
    expect(html).not.toContain('aria-disabled="true"');

    const { controller: playingController, transport, sink } = await availableController();
    const longSpecDoc = doc("spec.md", longContent);
    const playPromise = playingController.play(`document:${longSpecDoc.key}`, longContent, { maxChars: 100_000 });
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    expect(transport.synthCalls.length).toBeGreaterThanOrEqual(1);
    playingController.stop();
    await playPromise;

    const tooLong = renderCanvas(doc("spec.md", "a".repeat(100_001)), controller);
    expect(tooLong).toContain('aria-label="Read spec.md aloud"');
    expect(tooLong).toContain('aria-disabled="true"');
    expect(tooLong).toContain("This document is too long to read aloud (over 100,000 characters).");
  });

  it("should not show document read-aloud for non-Markdown files or when no speech provider is mounted (shared read-only links)", async () => {
    const { controller } = await availableController();
    const yaml = doc("contracts/openapi.yaml", "openapi: 3.1.0\ninfo:\n  title: Demo\n");
    expect(renderCanvas(yaml, controller)).not.toContain('aria-label="Read contracts/openapi.yaml aloud"');
    const spec = doc("spec.md", "# Spec\n\nRead me.");
    expect(renderCanvas(spec)).not.toContain('aria-label="Read spec.md aloud"');
  });

  it("should show playing, paused, and error state controls with feedback in the floating control", async () => {
    const { controller, sink } = await availableController();
    const spec = doc("spec.md", "First paragraph of the specification.");
    const readKey = `document:${spec.key}`;
    const playPromise = controller.play(readKey, spec.content, { maxChars: 100_000 });
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    let html = renderCanvas(spec, controller);
    expect(html).toContain('aria-label="Pause reading spec.md"');
    expect(html).toContain('aria-label="Stop reading spec.md"');
    expect(html).toContain("Reading spec.md aloud");
    expect(html).toContain("sk-speech-reading-indicator");
    expect(html).toContain('role="status"');

    await controller.pause();
    html = renderCanvas(spec, controller);
    expect(html).toContain('aria-label="Resume reading spec.md"');
    expect(html).toContain("Paused spec.md");
    expect(html).not.toContain("sk-speech-reading-indicator");

    await controller.resume();
    sink.completeNext("ended");
    await playPromise;
    await vi.waitFor(() => expect(controller.getSnapshot().active).toBeNull());
    html = renderCanvas(spec, controller);
    expect(html).toContain('aria-label="Read spec.md aloud"');
    expect(html).not.toContain("Finished reading response.");
    expect(html).not.toContain("data-document-speech-notice");

    const busy = await availableController();
    busy.transport.acquireError = Object.assign(new Error("private busy"), { code: "speech_busy" });
    await busy.controller.play(readKey, spec.content, { maxChars: 100_000 });
    html = renderCanvas(spec, busy.controller);
    expect(html).toContain('role="alert"');
    expect(html).toContain("Another Studio window is currently reading aloud.");
    expect(html).toContain("Try again");
    expect(html).toContain("Dismiss");
    expect(html).not.toContain("private busy");
  });

  it("should stop stale document playback when switching documents or editing content", async () => {
    const { controller, sink } = await availableController();
    const spec = doc("spec.md", "Read this specification.");
    const plan = doc("plan.md", "# Plan\n\nImplementation steps.");
    const firstPlay = controller.play(`document:${spec.key}`, spec.content, { maxChars: 100_000 });
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    // Switching documents changes the hook reply key; release old document playback silently.
    controller.releaseReply(`document:${spec.key}`, "changed-fingerprint");
    expect(controller.getSnapshot().active).toBeNull();
    expect(sink.stopCalls).toBeGreaterThanOrEqual(1);
    await firstPlay;

    const secondPlay = controller.play(`document:${plan.key}`, plan.content, { maxChars: 100_000 });
    await vi.waitFor(() => expect(sink.pending.length).toBe(1));
    controller.releaseReply(`document:${plan.key}`);
    expect(controller.getSnapshot().active).toBeNull();
    await secondPlay;
  });

  it("should show unavailable read-aloud guidance for the document toolbar button", async () => {
    const { controller, transport } = makeController();
    transport.capabilities = {
      ok: true,
      available: false,
      reason: "speech_model_missing",
      guidance: "Download the Kokoro model into /tmp/kokoro",
    };
    await controller.refreshAvailability();
    const spec = doc("spec.md", "# Spec\n\nRead me.");
    let html = renderCanvas(spec, controller);
    expect(html).toContain('aria-label="Read spec.md aloud"');
    expect(html).toContain('aria-disabled="true"');
    controller.showAvailabilityNotice(`document:${spec.key}`);
    html = renderCanvas(spec, controller);
    expect(html).toContain("Read aloud is unavailable because the Kokoro voice model isn&#x27;t installed.");
    expect(html).toContain("Download the Kokoro model into /tmp/kokoro");
    expect(html).toContain("Check again");
  });
});
