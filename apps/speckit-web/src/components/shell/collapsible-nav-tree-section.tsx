import { Icon } from "@astryxdesign/core/Icon";
import { SideNavItem, SideNavSection, useSideNavCollapse } from "@astryxdesign/core/SideNav";
import { Text } from "@astryxdesign/core/Text";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import type { ComponentType, SVGProps } from "react";

export interface NavTreeEntry<T extends string> {
  id: T;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

export interface CollapsibleNavTreeSectionProps<T extends string> {
  id: string;
  title: string;
  railIcon: ComponentType<SVGProps<SVGSVGElement>>;
  entries: readonly NavTreeEntry<T>[];
  activeId: T | null;
  isDisabled: boolean;
  onSelect: (id: T) => void;
}

export function buildNavTreeItems<T extends string>({
  id,
  title,
  entries,
  activeId,
  isDisabled,
  onSelect,
}: Omit<CollapsibleNavTreeSectionProps<T>, "railIcon">): TreeListItemData[] {
  return [
    {
      id,
      label: (
        <Text type="label" color="secondary" maxLines={1}>
          {title}
        </Text>
      ),
      isExpanded: false,
      children: entries.map((entry) => ({
        id: `${id}-${entry.id}`,
        label: entry.label,
        startContent: <Icon icon={entry.icon} size="sm" />,
        isSelected: activeId === entry.id,
        isDisabled,
        onClick: () => onSelect(entry.id),
      })),
    },
  ];
}

/**
 * Collapsible sidebar navigation section backed by Astryx `TreeList`, collapsed by default.
 * Falls back to a single `SideNavItem` with nested submenu items while the sidebar is in icon-rail mode.
 */
export function CollapsibleNavTreeSection<T extends string>({
  id,
  title,
  railIcon,
  entries,
  activeId,
  isDisabled,
  onSelect,
}: CollapsibleNavTreeSectionProps<T>) {
  const { isCollapsed: isRail } = useSideNavCollapse();
  const hasActiveEntry = activeId !== null && entries.some((entry) => entry.id === activeId);

  if (isRail) {
    return (
      <SideNavSection title={title} isHeaderHidden>
        <SideNavItem
          label={title}
          icon={<Icon icon={railIcon} size="sm" />}
          isSelected={hasActiveEntry}
          isDisabled={isDisabled}
        >
          {entries.map((entry) => (
            <SideNavItem
              key={entry.id}
              label={entry.label}
              icon={<Icon icon={entry.icon} size="sm" />}
              isSelected={activeId === entry.id}
              isDisabled={isDisabled}
              onClick={() => onSelect(entry.id)}
            />
          ))}
        </SideNavItem>
      </SideNavSection>
    );
  }

  const items = buildNavTreeItems({ id, title, entries, activeId, isDisabled, onSelect });

  return (
    <SideNavSection title={title} isHeaderHidden>
      <TreeList items={items} density="balanced" variant="lineGuides" />
    </SideNavSection>
  );
}
