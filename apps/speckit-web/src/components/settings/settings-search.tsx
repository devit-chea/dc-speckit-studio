import { Icon } from "@astryxdesign/core/Icon";
import { ListItem } from "@astryxdesign/core/List";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { ChevronRight, Search } from "lucide-react";
import { type ComponentProps, useEffect, useMemo, useState } from "react";
import {
  PANEL_BY_ID,
  SEARCHABLE_SETTINGS,
  type SearchableSetting,
  type SettingsSectionId,
} from "./settings-registry";

function settingMatchesSearch(setting: SearchableSetting, normalizedQuery: string): boolean {
  return (
    setting.title.toLowerCase().includes(normalizedQuery) ||
    setting.description.toLowerCase().includes(normalizedQuery) ||
    PANEL_BY_ID[setting.panel].label.toLowerCase().includes(normalizedQuery)
  );
}

export function useSettingsSearch(onSelectPanel: (panel: SettingsSectionId) => void) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const normalized = query.trim().toLowerCase();
  const isActive = normalized.length > 0;

  const results = useMemo(
    () => (isActive ? SEARCHABLE_SETTINGS.filter((setting) => settingMatchesSearch(setting, normalized)) : []),
    [isActive, normalized],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [normalized]);

  const onKeyDown: ComponentProps<"input">["onKeyDown"] = (event) => {
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      return;
    }
    if (!isActive || results.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const result = results[activeIndex];
      if (result) {
        onSelectPanel(result.panel);
      }
    }
  };

  return {
    query,
    setQuery,
    isActive,
    results,
    activeIndex,
    setActiveIndex,
    onKeyDown,
    activeResultId: isActive && results.length > 0 ? `settings-search-result-${activeIndex}` : undefined,
  };
}

export type SettingsSearch = ReturnType<typeof useSettingsSearch>;

export function SettingsSearchInput({ search }: { search: SettingsSearch }) {
  return (
    <TextInput
      label="Search settings"
      isLabelHidden
      placeholder="Search settings"
      size="sm"
      width="100%"
      hasClear
      startIcon={Search}
      role="combobox"
      aria-autocomplete="list"
      aria-controls="settings-search-results"
      aria-expanded={search.isActive ? search.results.length > 0 : false}
      aria-activedescendant={search.activeResultId}
      value={search.query}
      onChange={search.setQuery}
      onKeyDown={search.onKeyDown}
    />
  );
}

export function SettingsSearchResults({
  results,
  activeIndex,
  onActiveIndexChange,
  onSelect,
}: {
  results: readonly SearchableSetting[];
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onSelect: (setting: SearchableSetting) => void;
}) {
  if (results.length === 0) {
    return (
      <VStack id="settings-search-results" gap={0.5} padding={2}>
        <Text type="label">No settings found</Text>
        <Text type="supporting" color="secondary">
          Try theme, chat, connection, or shortcuts.
        </Text>
      </VStack>
    );
  }

  return (
    <VStack as="ul" gap={0} id="settings-search-results" role="listbox" aria-label="Search results" isScrollable>
      {results.map((setting, index) => (
        <ListItem
          key={`${setting.panel}-${setting.title}`}
          id={`settings-search-result-${index}`}
          role="option"
          aria-selected={index === activeIndex}
          label={setting.title}
          description={`${PANEL_BY_ID[setting.panel].label} · ${setting.description}`}
          startContent={<Icon icon={setting.icon} size="sm" color="secondary" />}
          endContent={<Icon icon={ChevronRight} size="sm" color="secondary" />}
          isSelected={index === activeIndex}
          onMouseEnter={() => onActiveIndexChange(index)}
          onClick={() => onSelect(setting)}
        />
      ))}
    </VStack>
  );
}
