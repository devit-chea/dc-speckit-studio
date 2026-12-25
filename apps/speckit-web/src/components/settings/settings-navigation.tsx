import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SideNav, SideNavItem, SideNavSection } from "@astryxdesign/core/SideNav";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { PANEL_GROUPS, PANELS, type SettingsSectionId } from "./settings-registry";
import { type SettingsSearch, SettingsSearchInput, SettingsSearchResults } from "./settings-search";

export function SettingsSideNav({
  titleId,
  search,
  activePanel,
  onSelectPanel,
}: {
  titleId: string;
  search: SettingsSearch;
  activePanel: SettingsSectionId;
  onSelectPanel: (panel: SettingsSectionId) => void;
}) {
  return (
    <SideNav
      aria-label="Settings sections"
      header={
        <HStack gap={2} align="center" paddingInline={2} minHeight={32}>
          <Heading level={4} accessibilityLevel={1} id={titleId}>
            Settings
          </Heading>
        </HStack>
      }
      topContent={<SettingsSearchInput search={search} />}
    >
      {search.isActive ? (
        <SettingsSearchResults
          results={search.results}
          activeIndex={search.activeIndex}
          onActiveIndexChange={search.setActiveIndex}
          onSelect={(setting) => onSelectPanel(setting.panel)}
        />
      ) : (
        PANEL_GROUPS.map((group) => (
          <SideNavSection key={group.label} title={group.label}>
            {group.panels.map((panel) => (
              <SideNavItem
                key={panel.id}
                label={panel.label}
                icon={<Icon icon={panel.icon} size="sm" color="primary" />}
                isSelected={panel.id === activePanel}
                onClick={() => onSelectPanel(panel.id)}
              />
            ))}
          </SideNavSection>
        ))
      )}
    </SideNav>
  );
}

export function SettingsNarrowHeader({
  titleId,
  search,
  activePanel,
  onSelectPanel,
  onClose,
}: {
  titleId: string;
  search: SettingsSearch;
  activePanel: SettingsSectionId;
  onSelectPanel: (panel: SettingsSectionId) => void;
  onClose: () => void;
}) {
  return (
    <VStack gap={0}>
      <HStack gap={2} align="center" paddingInline={3} paddingBlock={3}>
        <StackItem size="fill">
          <Text type="label" as="h1" id={titleId}>
            Settings
          </Text>
        </StackItem>
        <IconButton
          label="Close"
          variant="ghost"
          size="sm"
          icon={<Icon icon="close" size="sm" />}
          onClick={onClose}
        />
      </HStack>
      <Divider />
      <VStack paddingInline={3} paddingBlock={2}>
        <SettingsSearchInput search={search} />
      </VStack>
      {!search.isActive && (
        <>
          <HStack
            as="nav"
            aria-label="Settings sections"
            gap={1}
            wrap="nowrap"
            isScrollable
            paddingInline={3}
            paddingBlock={2}
          >
            {PANELS.map((panel) => (
              <StackItem key={panel.id} size="static">
                <Button
                  label={panel.label}
                  icon={<Icon icon={panel.icon} size="sm" />}
                  variant={panel.id === activePanel ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => onSelectPanel(panel.id)}
                />
              </StackItem>
            ))}
          </HStack>
          <Divider />
        </>
      )}
    </VStack>
  );
}
