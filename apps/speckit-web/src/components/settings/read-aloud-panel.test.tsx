import { Theme } from "@astryxdesign/core/theme";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { DEFAULT_SPEECH_SETTINGS, saveSpeechSettings } from "../agent/speech/speech-settings.js";
import { ReadAloudPanel } from "./read-aloud-panel";

function renderPanel(): string {
  return renderToStaticMarkup(
    <Theme theme={themes[defaultThemeSlug]} mode="dark">
      <ReadAloudPanel />
    </Theme>,
  );
}

afterEach(() => {
  saveSpeechSettings(DEFAULT_SPEECH_SETTINGS);
});

describe("ReadAloudPanel", () => {
  it("renders enabled read-aloud, voice, and speed controls with local-save explanation", () => {
    const html = renderPanel();
    expect(html).toContain("Text to speech");
    expect(html).toContain("Read aloud");
    expect(html).toContain("Show read-aloud controls for agent responses and Spaces documents");
    expect(html).toContain("Voice");
    expect(html).toContain("Speed");
    expect(html).toContain("Heart");
    expect(html).toContain("1×");
    expect(html).toContain("Saved in this browser.");
    expect(html).toContain("stored locally in this browser");
  });

  it("reflects saved disabled, voice, and speed values", () => {
    saveSpeechSettings({ enabled: false, voice: "am_michael", speed: 1.2 });
    const html = renderPanel();
    expect(html).toContain("Michael");
    expect(html).toContain("1.2×");
    expect(html).toContain("Read aloud voice");
    expect(html).toContain("Read aloud speed");
  });
});
