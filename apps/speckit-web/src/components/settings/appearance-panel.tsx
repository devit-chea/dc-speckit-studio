import { AspectRatio } from "@astryxdesign/core/AspectRatio";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { SelectableCard } from "@astryxdesign/core/SelectableCard";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Theme } from "@astryxdesign/core/theme";
import { VStack } from "@astryxdesign/core/VStack";
import { type LucideIcon, Moon, Palette, Sun } from "lucide-react";
import { defaultThemeSlug, themes } from "../../astryx-themes";
import { SettingsCard, SettingsRow } from "./settings-primitives";

const THEME_CHOICES: readonly { value: "light" | "dark"; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

function ThemePreviewCanvas({ mode }: { mode: "light" | "dark" }) {
  return (
    <Theme theme={themes[defaultThemeSlug]} mode={mode}>
      <VStack padding={2} gap={1.5} height="100%" className="sk-settings-preview-muted">
        <VStack gap={1} align="center">
          <VStack className="sk-settings-preview-bar sk-settings-preview-bar--wide" />
          <VStack className="sk-settings-preview-bar" />
        </VStack>
        <StackItem size="fill">
          <VStack padding={2} gap={1} justify="center" height="100%" className="sk-settings-preview-content">
            {[0, 1, 2].map((bar) => (
              <VStack key={bar} className="sk-settings-preview-bar" />
            ))}
          </VStack>
        </StackItem>
      </VStack>
    </Theme>
  );
}

function ThemeChoiceCards({
  value,
  onChange,
}: {
  value: "light" | "dark";
  onChange: (mode: "light" | "dark") => void;
}) {
  return (
    <Grid role="radiogroup" aria-label="Color theme" columns={{ minWidth: 120, max: 2 }} gap={2} maxWidth={340}>
      {THEME_CHOICES.map((choice) => {
        const isSelected = choice.value === value;
        return (
          <SelectableCard
            key={choice.value}
            label={choice.label}
            isSelected={isSelected}
            padding={2}
            onChange={() => {
              if (!isSelected) {
                onChange(choice.value);
              }
            }}
          >
            <VStack gap={1.5}>
              <VStack className="sk-settings-preview-inert">
                <AspectRatio ratio={3 / 2}>
                  <VStack aria-hidden="true" height="100%" className="sk-settings-preview-clip">
                    <ThemePreviewCanvas mode={choice.value} />
                  </VStack>
                </AspectRatio>
              </VStack>
              <HStack gap={1} align="center" justify="center">
                <Icon icon={choice.icon} size="sm" color="secondary" />
                <Text type="supporting" weight={isSelected ? "semibold" : undefined}>
                  {choice.label}
                </Text>
              </HStack>
            </VStack>
          </SelectableCard>
        );
      })}
    </Grid>
  );
}

export function AppearancePanel({
  colorMode,
  onColorModeChange,
}: {
  colorMode: "light" | "dark";
  onColorModeChange: (mode: "light" | "dark") => void;
}) {
  return (
    <VStack gap={5}>
      <SettingsCard title="Theme">
        <SettingsRow
          title="Color theme"
          icon={Palette}
          description="Changes apply right away and are remembered in this browser."
          detail={<ThemeChoiceCards value={colorMode} onChange={onColorModeChange} />}
        />
      </SettingsCard>
    </VStack>
  );
}
