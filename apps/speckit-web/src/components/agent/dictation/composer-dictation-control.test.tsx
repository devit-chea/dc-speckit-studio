import { Theme } from "@astryxdesign/core/theme";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../../astryx-themes";
import { ComposerDictationControl } from "./composer-dictation-control.js";
import { ComposerDictationFeedback } from "./dictation-feedback.js";
import { DictationProvider } from "./dictation-provider.js";
import { DictationController } from "./dictation-controller.js";
import { FakeDictationTransport } from "./__tests__/dictation-test-support.js";
import { saveVoiceDictationEnabled } from "./dictation-settings.js";

function renderWithController(controller: DictationController, node: ReactNode): string {
  return renderToStaticMarkup(
    createElement(Theme, {
      theme: themes[defaultThemeSlug],
      mode: "dark",
      children: createElement(DictationProvider, { controller, children: node }),
    }),
  );
}

async function setupController() {
  const transport = new FakeDictationTransport();
  transport.startedAt = Date.now();
  const controller = new DictationController({ transport });
  controller.registerComposer("owner", {
    contextKey: "project:ctx",
    canDictate: true,
    onInsertTranscript: () => true,
  });
  return { transport, controller };
}

function renderControl(
  controller: DictationController,
  props: { ownerId?: string; canDictate?: boolean; compact?: boolean } = {},
): string {
  return renderWithController(
    controller,
    createElement(ComposerDictationControl, {
      ownerId: props.ownerId ?? "owner",
      canDictate: props.canDictate ?? true,
      isCompact: props.compact ?? false,
    }),
  );
}

function renderFeedback(
  controller: DictationController,
  props: { ownerId?: string; canDictate?: boolean; compact?: boolean } = {},
): string {
  return renderWithController(
    controller,
    createElement(ComposerDictationFeedback, {
      ownerId: props.ownerId ?? "owner",
      canDictate: props.canDictate ?? true,
      isCompact: props.compact ?? false,
    }),
  );
}

describe("ComposerDictationControl & Feedback SSR states", () => {
  it("renders unavailable disabled control with visible reason, guidance, and Check again", async () => {
    const transport = new FakeDictationTransport();
    transport.capabilities = {
      ok: true,
      available: false,
      reason: "hex_not_running",
      message: "Voice dictation needs the Hex desktop app running on this computer.",
      guidance: "Open Hex and keep it running, then check again.",
      maxDurationMs: 300_000,
      stopTimeoutMs: 55_000,
    };
    const controller = new DictationController({ transport });
    await controller.refreshCapabilities();
    const html = renderControl(controller);
    expect(html).toContain('aria-label="Voice dictation unavailable"');
    expect(html).toContain("disabled");
    const feedback = renderFeedback(controller);
    expect(feedback).toContain("Voice dictation needs the Hex desktop app running on this computer.");
    expect(feedback).toContain("Open Hex and keep it running, then check again.");
    expect(feedback).toContain("Check again");
    expect(feedback).toContain('role="status"');
  });

  it("renders idle available microphone control and no cancel button", async () => {
    const { controller } = await setupController();
    await controller.refreshCapabilities();
    const html = renderControl(controller);
    expect(html).toContain('aria-label="Start voice dictation"');
    expect(html).not.toContain("Cancel voice dictation");
    expect(html).not.toContain('aria-disabled="true"');
  });

  it("renders recording + level state with enabled stop label and separate cancel control", async () => {
    const { transport, controller } = await setupController();
    await controller.refreshCapabilities();
    await controller.start("owner");
    transport.emitRecording();
    transport.emitLevel(-20, -4);
    const html = renderControl(controller);
    expect(html).toContain('aria-label="Stop voice dictation"');
    expect(html).toContain('aria-label="Cancel voice dictation"');
    expect(html).not.toContain('aria-disabled="true"');
    const feedback = renderFeedback(controller);
    expect(feedback).not.toContain("Recording…");
  });

  it("renders transcribing spinner/status and still exposes Cancel", async () => {
    const { transport, controller } = await setupController();
    await controller.refreshCapabilities();
    await controller.start("owner");
    transport.emitRecording();
    await controller.stop("owner");
    transport.emitTranscribing();
    const html = renderControl(controller);
    expect(html).toContain('aria-label="Transcribing voice dictation…"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('aria-label="Cancel voice dictation"');
    const feedback = renderFeedback(controller);
    expect(feedback).not.toContain("Transcribing voice dictation…");
  });

  it("renders errors as alert with message, guidance, Try again, and Dismiss", async () => {
    const { transport, controller } = await setupController();
    await controller.refreshCapabilities();
    await controller.start("owner");
    transport.emitRecording();
    transport.emitError("microphone_unavailable", "raw", "server guidance");
    const feedback = renderFeedback(controller);
    expect(feedback).toContain('role="alert"');
    expect(feedback).toContain("Hex can&#x27;t access the microphone.");
    expect(feedback).toContain("Allow microphone access for Hex in your system privacy settings, then try again.");
    expect(feedback).toContain("Try again");
    expect(feedback).toContain("Dismiss");
    // Error phase still allows a fresh attempt.
    const control = renderControl(controller);
    expect(control).toContain('aria-label="Start voice dictation"');
  });

  it("renders neutral status notices for no speech and auto-stop without alert role, and hides cancellation", async () => {
    const { transport, controller } = await setupController();
    await controller.refreshCapabilities();
    await controller.start("owner");
    transport.emitRecording();
    await controller.stop("owner");
    transport.emitResult("   ", 10, false);
    let feedback = renderFeedback(controller);
    expect(feedback).toContain("No speech was recognized. Nothing was added to your draft.");
    expect(feedback).toContain('role="status"');
    expect(feedback).not.toContain('role="alert"');

    await controller.start("owner");
    transport.emitRecording();
    await controller.stop("owner");
    transport.emitResult("Done", 10, true);
    feedback = renderFeedback(controller);
    expect(feedback).toContain("Recording stopped at the 5-minute limit.");
    expect(feedback).toContain('role="status"');

    await controller.start("owner");
    transport.emitRecording();
    await controller.cancel("owner");
    feedback = renderFeedback(controller);
    expect(feedback).not.toContain("Dictation cancelled.");
  });

  it("shows busy state in other composers, disabled-composer state, and compact sizing", async () => {
    const { transport, controller } = await setupController();
    await controller.refreshCapabilities();
    await controller.start("owner");
    transport.emitRecording();
    const other = renderControl(controller, { ownerId: "other-owner" });
    expect(other).toContain('aria-label="Voice dictation is active in another composer"');
    expect(other).toContain('aria-disabled="true"');
    expect(renderFeedback(controller, { ownerId: "other-owner" })).toContain(
      "Dictation is active in another composer.",
    );

    await controller.cancel("owner");
    const disabled = renderControl(controller, { ownerId: "owner", canDictate: false });
    expect(disabled).toContain('aria-label="Voice dictation unavailable while the composer is disabled"');
    expect(renderFeedback(controller, { ownerId: "owner", canDictate: false })).toContain(
      "Voice dictation is unavailable while the composer is read-only or disabled.",
    );

    const compact = renderControl(controller, { ownerId: "owner", compact: true });
    expect(compact).toContain('aria-label="Start voice dictation"');
  });

  it("renders nothing when voice dictation is disabled in local settings", async () => {
    saveVoiceDictationEnabled(false);
    try {
      const { controller } = await setupController();
      await controller.refreshCapabilities();
      expect(renderControl(controller)).not.toContain("Start voice dictation");
      expect(renderFeedback(controller)).not.toContain("Voice dictation status");
    } finally {
      saveVoiceDictationEnabled(true);
    }
  });

  it("renders safely without a DictationProvider (disabled unavailable with guidance)", () => {
    const html = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        mode: "dark",
        children: createElement(ComposerDictationControl, { ownerId: "owner", canDictate: true }),
      }),
    );
    expect(html).toContain('aria-label="Voice dictation unavailable"');
    expect(html).toContain('aria-disabled="true"');
    const feedback = renderToStaticMarkup(
      createElement(Theme, {
        theme: themes[defaultThemeSlug],
        mode: "dark",
        children: createElement(ComposerDictationFeedback, { ownerId: "owner", canDictate: true }),
      }),
    );
    expect(feedback).toContain("Voice dictation isn&#x27;t available in this view.");
    expect(feedback).toContain("Check again");
  });
});
