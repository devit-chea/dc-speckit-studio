import { Button } from "@astryxdesign/core/Button";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Popover } from "@astryxdesign/core/Popover";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ErdDomain,
  SubDiagramMode,
} from "@speckit-studio/client/browser";
import {
  BookmarkPlus,
  ChevronDown,
  CircleDashed,
  Folder,
  Globe,
  Layers,
  RotateCcw,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  type CanvasDomainSelection,
  DOMAIN_ICON_COLOR,
  UNASSIGNED_DOMAIN_KEY,
} from "./erd-diagram-utils";

export interface ErdCanvasDomainCombinerProps {
  domains: readonly ErdDomain[];
  tableCountByDomain: ReadonlyMap<string, number>;
  unassignedTableCount: number;
  placedDomainKeys: readonly string[];
  diagramMode: SubDiagramMode;
  liveSelection: CanvasDomainSelection;
  isReadonly: boolean;
  isCompact?: boolean;
  onChangeLiveSelection: (selection: CanvasDomainSelection) => void;
  onCombineAllDomains?: () => void;
  onSaveAsDiagram?: (payload: { mode: SubDiagramMode; domainIds: string[] }) => void;
}

export function ErdCanvasDomainCombiner(props: ErdCanvasDomainCombinerProps) {
  const [isOpen, setIsOpen] = useState(false);

  const allKeys = useMemo(() => {
    const keys = props.domains.map((d) => d.id);
    if (props.unassignedTableCount > 0) {
      keys.push(UNASSIGNED_DOMAIN_KEY);
    }
    return keys;
  }, [props.domains, props.unassignedTableCount]);

  const checkedKeys = useMemo(() => {
    if (props.liveSelection === "__all__") return allKeys;
    if (Array.isArray(props.liveSelection)) return props.liveSelection;
    return [...props.placedDomainKeys];
  }, [props.liveSelection, allKeys, props.placedDomainKeys]);

  const isLiveOverride = props.liveSelection !== null;
  const isShowingAllDomains =
    props.liveSelection === "__all__" ||
    (props.liveSelection === null && props.diagramMode === "all");

  const triggerLabel = useMemo(() => {
    if (props.liveSelection === "__all__") return "All Domains";
    if (Array.isArray(props.liveSelection)) {
      if (props.liveSelection.length === 0) return "0 Domains";
      if (props.liveSelection.length === 1) {
        const only = props.liveSelection[0]!;
        if (only === UNASSIGNED_DOMAIN_KEY) return "Unassigned";
        return props.domains.find((d) => d.id === only)?.name ?? "1 Domain";
      }
      return `${props.liveSelection.length} Domains`;
    }
    if (props.diagramMode === "all") return "All Domains";
    return "Domains";
  }, [props.liveSelection, props.diagramMode, props.domains]);

  const handleToggleKeys = (nextKeys: string[]) => {
    if (allKeys.length > 0 && nextKeys.length === allKeys.length) {
      props.onChangeLiveSelection("__all__");
      return;
    }
    props.onChangeLiveSelection(nextKeys);
  };

  const handleCombineAll = () => {
    if (props.onCombineAllDomains && !props.isReadonly) {
      props.onChangeLiveSelection(null);
      props.onCombineAllDomains();
    } else {
      props.onChangeLiveSelection("__all__");
    }
    setIsOpen(false);
  };

  const handleSaveAsDiagram = () => {
    if (!props.onSaveAsDiagram || props.liveSelection === null) return;
    if (props.liveSelection === "__all__") {
      props.onSaveAsDiagram({ mode: "all", domainIds: [] });
    } else {
      const domainIds = props.liveSelection.filter((id) => id !== UNASSIGNED_DOMAIN_KEY);
      props.onSaveAsDiagram({
        mode: domainIds.length > 0 ? "domain" : "custom",
        domainIds,
      });
    }
    setIsOpen(false);
  };

  const canSaveAsDiagram =
    !props.isReadonly &&
    Boolean(props.onSaveAsDiagram) &&
    isLiveOverride &&
    checkedKeys.length > 0;

  return (
    <Popover
      label="Combine domains on canvas"
      placement="below"
      alignment="start"
      width={300}
      padding={3}
      isOpen={isOpen}
      onOpenChange={setIsOpen}
      content={
        <VStack gap={2}>
          <VStack gap={0.5}>
            <Text size="sm" weight="semibold">
              Combine Domains on Canvas
            </Text>
            <Text type="supporting" size="xsm">
              Combine all domains or pick any subset to inspect cross-domain links together.
            </Text>
          </VStack>

          <Button
            label="Combine All Domains"
            size="sm"
            variant={isShowingAllDomains ? "secondary" : "primary"}
            width="100%"
            icon={<Icon icon={Globe} size="sm" />}
            onClick={handleCombineAll}
          />

          <Divider />

          <HStack justify="between" align="center" gap={2}>
            <Text type="label" color="secondary">
              {`Visible domains (${checkedKeys.length}/${allKeys.length})`}
            </Text>
            <HStack gap={0.5} align="center">
              <Button
                label="All"
                size="sm"
                variant="ghost"
                isDisabled={checkedKeys.length === allKeys.length}
                onClick={() => props.onChangeLiveSelection("__all__")}
              />
              {isLiveOverride && (
                <Button
                  label="Reset"
                  size="sm"
                  variant="ghost"
                  onClick={() => props.onChangeLiveSelection(null)}
                />
              )}
            </HStack>
          </HStack>

          <ScrollableArea
            label="Canvas domain toggles"
            axis="block"
            style={{ maxHeight: 240 }}
          >
            <CheckboxList
              label="Toggle domains on canvas"
              isLabelHidden
              density="compact"
              value={checkedKeys}
              onChange={handleToggleKeys}
            >
              {props.domains.map((dom) => {
                const count = props.tableCountByDomain.get(dom.id) ?? 0;
                return (
                  <CheckboxListItem
                    key={dom.id}
                    value={dom.id}
                    aria-label={`${dom.name} (${count} tables)`}
                    label={
                      <HStack gap={1.5} align="center">
                        <Icon
                          icon={Folder}
                          size="sm"
                          color={DOMAIN_ICON_COLOR[dom.colorToken]}
                        />
                        <Text size="sm" maxLines={1}>
                          {dom.name}
                        </Text>
                      </HStack>
                    }
                    endContent={
                      <Text type="supporting" size="xsm" hasTabularNumbers>
                        {count}
                      </Text>
                    }
                  />
                );
              })}
              {props.unassignedTableCount > 0 && (
                <CheckboxListItem
                  value={UNASSIGNED_DOMAIN_KEY}
                  aria-label={`Unassigned (${props.unassignedTableCount} tables)`}
                  label={
                    <HStack gap={1.5} align="center">
                      <Icon icon={CircleDashed} size="sm" color="secondary" />
                      <Text size="sm" color="secondary" maxLines={1}>
                        Unassigned
                      </Text>
                    </HStack>
                  }
                  endContent={
                    <Text type="supporting" size="xsm" hasTabularNumbers>
                      {props.unassignedTableCount}
                    </Text>
                  }
                />
              )}
            </CheckboxList>
          </ScrollableArea>

          {isLiveOverride && (
            <>
              <Divider />
              <HStack justify="between" align="center" gap={1.5}>
                <Button
                  label="Reset"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={RotateCcw} size="sm" />}
                  onClick={() => {
                    props.onChangeLiveSelection(null);
                    setIsOpen(false);
                  }}
                />
                {canSaveAsDiagram && (
                  <Button
                    label="Save as View…"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={BookmarkPlus} size="sm" />}
                    onClick={handleSaveAsDiagram}
                  />
                )}
              </HStack>
            </>
          )}
        </VStack>
      }
    >
      <Button
        label={triggerLabel}
        size="sm"
        variant={isLiveOverride ? "secondary" : "ghost"}
        isIconOnly={props.isCompact}
        tooltip={
          props.isCompact
            ? `${triggerLabel} — Combine or filter domains`
            : "Combine all domains or filter domains on canvas"
        }
        icon={
          <Icon
            icon={isShowingAllDomains ? Globe : Layers}
            size="sm"
            color={isLiveOverride || isShowingAllDomains ? "blue" : "secondary"}
          />
        }
        endContent={
          props.isCompact ? undefined : <Icon icon={ChevronDown} size="sm" />
        }
      />
    </Popover>
  );
}
