import { HStack } from "@astryxdesign/core/HStack";
import { Selector, type SelectorOptionData } from "@astryxdesign/core/Selector";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { Gauge, Volume2 } from "lucide-react";
import {
  KOKORO_VOICE_OPTIONS,
  saveSpeechSettings,
  SPEECH_SPEED_OPTIONS,
  useSpeechSettings,
} from "../agent/speech/speech-settings.js";
import { SettingsCard, SettingsRow } from "./settings-primitives";

const OPTION_ROW_WIDTH = 280;

function renderVoiceOption(option: SelectorOptionData) {
  return (
    <VStack gap={0.5} width={OPTION_ROW_WIDTH}>
      <Text maxLines={1}>
        {option.label ?? option.value}
        {option.description ? ` · ${option.description}` : ""}
      </Text>
    </VStack>
  );
}

function renderSpeedOption(option: SelectorOptionData) {
  return (
    <Text maxLines={1}>{option.label ?? option.value}</Text>
  );
}

/** Local read-aloud (Kokoro TTS) settings persisted in this browser. */
export function ReadAloudPanel() {
  const settings = useSpeechSettings();
  const voiceOptions = KOKORO_VOICE_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
    description: option.description,
  }));
  const speedOptions = SPEECH_SPEED_OPTIONS.map((option) => ({
    value: String(option.value),
    label: option.label,
  }));
  const controlsDisabled = !settings.enabled;

  return (
    <VStack gap={4}>
      <SettingsCard title="Text to speech">
        <SettingsRow
          title="Read aloud"
          icon={Volume2}
          description="Show read-aloud controls for agent responses and Spaces documents and speak locally with Kokoro. Saved in this browser."
          control={
            <Switch
              label="Read aloud"
              isLabelHidden
              value={settings.enabled}
              onChange={(enabled) => saveSpeechSettings({ enabled })}
            />
          }
        />
        <SettingsRow
          title="Voice"
          icon={Volume2}
          description="Kokoro voice used for new read-aloud playback. Saved in this browser."
          control={
            <Selector
              label="Read aloud voice"
              isLabelHidden
              size="sm"
              options={voiceOptions}
              renderOption={renderVoiceOption}
              value={settings.voice}
              isDisabled={controlsDisabled}
              disabledMessage="Turn on Read aloud to choose a voice."
              onChange={(voice) => {
                if (typeof voice === "string" && voice !== settings.voice) {
                  saveSpeechSettings({ voice });
                }
              }}
            />
          }
        />
        <SettingsRow
          title="Speed"
          icon={Gauge}
          description="Speaking speed for new read-aloud playback. Saved in this browser."
          control={
            <Selector
              label="Read aloud speed"
              isLabelHidden
              size="sm"
              options={speedOptions}
              renderOption={renderSpeedOption}
              value={String(settings.speed)}
              isDisabled={controlsDisabled}
              disabledMessage="Turn on Read aloud to change speed."
              onChange={(value) => {
                if (typeof value !== "string") return;
                const speed = Number(value);
                if (Number.isFinite(speed) && speed !== settings.speed) {
                  saveSpeechSettings({ speed });
                }
              }}
            />
          }
        />
      </SettingsCard>
      <HStack gap={2} align="center" wrap="wrap">
        <Text type="supporting" color="secondary">
          Voice and speed are stored locally in this browser and sent to Studio&apos;s local Kokoro speech service for
          new playback. Changing a setting stops any active read-aloud playback.
        </Text>
      </HStack>
    </VStack>
  );
}
