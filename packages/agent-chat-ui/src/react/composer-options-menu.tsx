import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SlidersHorizontal } from "lucide-react";
import { Fragment } from "react";
import type { ComposerOptionSection, ComposerOptionsMenuConfig } from "./types.js";

/** Medium max width for the composer Options menu so long descriptions wrap cleanly. */
const OPTIONS_MENU_STYLE = { maxInlineSize: "min(400px, calc(100vw - var(--spacing-8, 32px)))" } as const;

export interface ComposerOptionsMenuContentProps {
  sections: readonly ComposerOptionSection[];
}

/** Renders declarative grouped checkbox and radio sections inside a DropdownMenu. */
export function ComposerOptionsMenuContent({ sections }: ComposerOptionsMenuContentProps) {
  const visibleSections = sections.filter((section) => section.items.length > 0);
  if (visibleSections.length === 0) return null;

  return (
    <>
      {visibleSections.map((section, index) => (
        <Fragment key={section.id}>
          {index > 0 && <DropdownMenuDivider />}
          <DropdownMenuGroup title={section.title}>
            {section.items.map((item) =>
              item.kind === "checkbox" ? (
                <DropdownMenuCheckboxItem
                  key={item.id}
                  label={item.label}
                  description={item.description}
                  value={item.checked}
                  isDisabled={item.isDisabled}
                  onChange={item.onChange}
                />
              ) : (
                <DropdownMenuRadioGroup
                  key={item.id}
                  label={item.label}
                  value={item.value}
                  hasCloseOnSelect={item.hasCloseOnSelect ?? false}
                  onChange={item.onChange}
                >
                  {item.options.map((opt) => (
                    <DropdownMenuRadioItem
                      key={opt.value}
                      value={opt.value}
                      label={opt.label}
                      description={opt.description}
                      isDisabled={opt.isDisabled ?? item.isDisabled}
                    />
                  ))}
                </DropdownMenuRadioGroup>
              ),
            )}
          </DropdownMenuGroup>
        </Fragment>
      ))}
    </>
  );
}

export interface ComposerOptionsMenuProps {
  config: ComposerOptionsMenuConfig;
}

/** Trigger + dropdown menu for host-supplied session options; omitted cleanly when no sections are visible. */
export function ComposerOptionsMenu({ config }: ComposerOptionsMenuProps) {
  const hasVisibleSections = config.sections.some((section) => section.items.length > 0);
  if (!hasVisibleSections) return null;

  return (
    <DropdownMenu
      renderTrigger={(triggerProps) => (
        <IconButton
          {...triggerProps}
          label={config.label ?? "Agent options"}
          tooltip={config.tooltip ?? "Options"}
          size="sm"
          variant="ghost"
          icon={<Icon icon={SlidersHorizontal} size="sm" />}
        />
      )}
      style={OPTIONS_MENU_STYLE}
      menuWidth={config.menuWidth ?? 300}
      menuMaxHeight={config.menuMaxHeight ?? 480}
    >
      <ComposerOptionsMenuContent sections={config.sections} />
    </DropdownMenu>
  );
}
