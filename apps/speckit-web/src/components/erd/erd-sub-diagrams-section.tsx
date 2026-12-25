import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import {
  DropdownMenu,
  type DropdownMenuOption,
} from "@astryxdesign/core/DropdownMenu";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { InputGroup } from "@astryxdesign/core/InputGroup";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSchemaDocument,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  Globe,
  Layers,
  LayoutGrid,
  MoreHorizontal,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  DOMAIN_ICON_COLOR,
  classifySubDiagrams,
  formatDiagramSubtitle,
  resolveDiagramDomains,
} from "./erd-diagram-utils";

const FILTER_THRESHOLD = 6;
const SCROLL_LIST_MAX_HEIGHT = 236;

export interface ErdSubDiagramsSectionProps {
  schema: CanonicalSchemaDocument;
  diagrams: SubDiagramSummary[];
  activeDiagramId: string | null;
  activeDomainId: string | null;
  isReadonly: boolean;
  onSelectDiagram: (diagramId: string) => void;
  onCreateDiagram: (name: string, domainId?: string | null) => void;
  onOpenCreateDiagram?: () => void;
  onEditDiagram?: (diagram: SubDiagramSummary) => void;
  onRenameDiagram?: (diagramId: string, name: string) => void | Promise<void>;
  onDuplicateDiagram?: (diagramId: string) => void | Promise<void>;
  onDeleteDiagram?: (diagramId: string) => void | Promise<void>;
  onCombineAllDomains?: () => void;
}

export function ErdSubDiagramsSection(props: ErdSubDiagramsSectionProps) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [filterQuery, setFilterQuery] = useState("");
  const [isInlineCreating, setIsInlineCreating] = useState(false);
  const [newDiagramName, setNewDiagramName] = useState("");
  const [renamingDiagramId, setRenamingDiagramId] = useState<string | null>(null);
  const [renameDiagramValue, setRenameDiagramValue] = useState("");
  const [deletingDiagram, setDeletingDiagram] = useState<SubDiagramSummary | null>(null);
  const [isDeletingDiagram, setIsDeletingDiagram] = useState(false);

  const filteredDiagrams = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return props.diagrams;
    return props.diagrams.filter((d) => {
      if (d.name.toLowerCase().includes(q)) return true;
      const matched = resolveDiagramDomains(d, props.schema.domains);
      return matched.some((dom) => dom.name.toLowerCase().includes(q));
    });
  }, [props.diagrams, props.schema.domains, filterQuery]);

  const classified = useMemo(
    () => classifySubDiagrams(filteredDiagrams, props.schema.domains),
    [filteredDiagrams, props.schema.domains],
  );

  const hasAnyOverviewInProject = useMemo(
    () => props.diagrams.some((d) => d.mode === "all"),
    [props.diagrams],
  );

  const showFilter = props.diagrams.length > FILTER_THRESHOLD;
  const secondaryCount = classified.domainViews.length + classified.customViews.length;
  const shouldScrollSecondary = secondaryCount > FILTER_THRESHOLD;
  const hasSecondaryGroupLabels =
    (classified.overview.length > 0 && secondaryCount > 0) ||
    (classified.domainViews.length > 0 && classified.customViews.length > 0);

  const handleTriggerNewDiagram = () => {
    setIsExpanded(true);
    if (props.onOpenCreateDiagram) {
      props.onOpenCreateDiagram();
      return;
    }
    setIsInlineCreating((cur) => !cur);
  };

  const submitInlineDiagram = () => {
    const name = newDiagramName.trim();
    if (!name) return;
    props.onCreateDiagram(name, props.activeDomainId);
    setNewDiagramName("");
    setIsInlineCreating(false);
  };

  const startRenameDiagram = (diagram: SubDiagramSummary) => {
    setIsInlineCreating(false);
    setRenamingDiagramId(diagram.id);
    setRenameDiagramValue(diagram.name);
  };

  const cancelRenameDiagram = () => {
    setRenamingDiagramId(null);
    setRenameDiagramValue("");
  };

  const submitRenameDiagram = async (diagram: SubDiagramSummary) => {
    const trimmed = renameDiagramValue.trim();
    if (!trimmed) return;
    if (trimmed === diagram.name) {
      cancelRenameDiagram();
      return;
    }
    await props.onRenameDiagram?.(diagram.id, trimmed);
    cancelRenameDiagram();
  };

  const confirmDeleteDiagram = async () => {
    if (!deletingDiagram || !props.onDeleteDiagram) return;
    setIsDeletingDiagram(true);
    try {
      await props.onDeleteDiagram(deletingDiagram.id);
      setDeletingDiagram(null);
    } finally {
      setIsDeletingDiagram(false);
    }
  };

  const renderDiagramRow = (d: SubDiagramSummary) => {
    const isActive = d.id === props.activeDiagramId;
    const isRenaming = renamingDiagramId === d.id;

    if (isRenaming) {
      return (
        <InputGroup key={d.id} label={`Rename ${d.name}`} isLabelHidden size="sm">
          <TextInput
            label={`Rename ${d.name}`}
            isLabelHidden
            size="sm"
            hasAutoFocus
            value={renameDiagramValue}
            onChange={setRenameDiagramValue}
            onEnter={() => void submitRenameDiagram(d)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                cancelRenameDiagram();
              }
            }}
          />
          <Button
            label="Save"
            size="sm"
            variant="primary"
            isDisabled={!renameDiagramValue.trim()}
            onClick={() => void submitRenameDiagram(d)}
          />
          <IconButton
            label="Cancel rename"
            tooltip="Cancel"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="sm" />}
            onClick={cancelRenameDiagram}
          />
        </InputGroup>
      );
    }

    const matchedDomains = resolveDiagramDomains(d, props.schema.domains);
    const subtitle = formatDiagramSubtitle(d, props.schema.domains);

    const startIcon =
      d.mode === "all" ? (
        <Icon icon={Globe} size="sm" color={isActive ? "blue" : "secondary"} />
      ) : matchedDomains.length === 1 ? (
        <Icon
          icon={Folder}
          size="sm"
          color={DOMAIN_ICON_COLOR[matchedDomains[0]!.colorToken]}
        />
      ) : matchedDomains.length > 1 ? (
        <Icon
          icon={Layers}
          size="sm"
          color={DOMAIN_ICON_COLOR[matchedDomains[0]!.colorToken]}
        />
      ) : (
        <Icon icon={LayoutGrid} size="sm" color={isActive ? "primary" : "secondary"} />
      );

    const canDelete = props.diagrams.length > 1;
    const editOptions: DropdownMenuOption[] = [
      ...(props.onEditDiagram
        ? [
            {
              label: "Edit domains & scope…",
              icon: <Icon icon={SlidersHorizontal} size="sm" />,
              onClick: () => props.onEditDiagram?.(d),
            },
          ]
        : []),
      ...(props.onRenameDiagram
        ? [
            {
              label: "Rename",
              icon: <Icon icon={Pencil} size="sm" />,
              onClick: () => startRenameDiagram(d),
            },
          ]
        : []),
      ...(props.onDuplicateDiagram
        ? [
            {
              label: "Duplicate",
              icon: <Icon icon={Copy} size="sm" />,
              onClick: () => void props.onDuplicateDiagram?.(d.id),
            },
          ]
        : []),
    ];

    const menuOptions: DropdownMenuOption[] = [
      ...editOptions,
      ...(props.onDeleteDiagram
        ? [
            ...(editOptions.length > 0 ? [{ type: "divider" as const }] : []),
            {
              label: "Delete",
              variant: "destructive" as const,
              icon: <Icon icon={Trash2} size="sm" />,
              isDisabled: !canDelete,
              description: canDelete ? undefined : "At least one sub-diagram must remain",
              onClick: () => setDeletingDiagram(d),
            },
          ]
        : []),
    ];

    return (
      <ListItem
        key={d.id}
        itemKey={d.id}
        isSelected={isActive}
        startContent={startIcon}
        label={
          <Text size="sm" weight={isActive ? "semibold" : "normal"} maxLines={1}>
            {d.name}
          </Text>
        }
        description={subtitle}
        endContent={
          <HStack gap={1} align="center">
            <Text type="supporting" size="xsm" hasTabularNumbers>
              {d.tableCount}
            </Text>
            {!props.isReadonly && menuOptions.length > 0 && (
              <HStack
                gap={0}
                className="sk-erd-diagram-row-actions"
                onClick={(e) => e.stopPropagation()}
              >
                <DropdownMenu
                  items={menuOptions}
                  hasChevron={false}
                  alignment="end"
                  button={{
                    label: `Actions for ${d.name}`,
                    isIconOnly: true,
                    size: "sm",
                    variant: "ghost",
                    icon: <Icon icon={MoreHorizontal} size="xsm" />,
                  }}
                />
              </HStack>
            )}
          </HStack>
        }
        onClick={() => props.onSelectDiagram(d.id)}
      />
    );
  };

  const secondaryContent = (
    <VStack gap={2}>
      {classified.domainViews.length > 0 && (
        <VStack gap={0.5}>
          {hasSecondaryGroupLabels && (
            <HStack justify="between" align="center" paddingInline={1}>
              <Text type="supporting" size="xsm" color="secondary" weight="medium">
                Domain views
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {classified.domainViews.length}
              </Text>
            </HStack>
          )}
          <List density="compact" edge="outset">
            {classified.domainViews.map(renderDiagramRow)}
          </List>
        </VStack>
      )}

      {classified.customViews.length > 0 && (
        <VStack gap={0.5}>
          {hasSecondaryGroupLabels && (
            <HStack justify="between" align="center" paddingInline={1}>
              <Text type="supporting" size="xsm" color="secondary" weight="medium">
                Custom views
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {classified.customViews.length}
              </Text>
            </HStack>
          )}
          <List density="compact" edge="outset">
            {classified.customViews.map(renderDiagramRow)}
          </List>
        </VStack>
      )}
    </VStack>
  );

  return (
    <>
      <Section variant="transparent" paddingInline={3} paddingBlock={2}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={1} align="center">
              <IconButton
                label={isExpanded ? "Collapse sub-diagrams" : "Expand sub-diagrams"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={isExpanded ? ChevronDown : ChevronRight} size="xsm" color="secondary" />}
                onClick={() => setIsExpanded((v) => !v)}
              />
              <Icon icon={Layers} size="sm" color="secondary" />
              <Text type="label" color="secondary">
                Sub-Diagrams
              </Text>
              <Text type="supporting" size="xsm" hasTabularNumbers>
                {props.diagrams.length}
              </Text>
            </HStack>
            {!props.isReadonly && (
              <IconButton
                label={isInlineCreating ? "Cancel new sub-diagram" : "New sub-diagram"}
                tooltip={isInlineCreating ? "Cancel" : "New sub-diagram or combine domains"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={isInlineCreating ? X : Plus} size="sm" />}
                onClick={handleTriggerNewDiagram}
              />
            )}
          </HStack>

          {isExpanded && (
            <VStack gap={2} className="sk-erd-diagram-list">
              {!props.isReadonly && isInlineCreating && (
                <InputGroup label="New sub-diagram" isLabelHidden size="sm">
                  <TextInput
                    label="Sub-diagram name"
                    isLabelHidden
                    size="sm"
                    placeholder="Diagram name..."
                    hasAutoFocus
                    value={newDiagramName}
                    onChange={setNewDiagramName}
                    onEnter={submitInlineDiagram}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setNewDiagramName("");
                        setIsInlineCreating(false);
                      }
                    }}
                  />
                  <Button
                    label="Add"
                    size="sm"
                    variant="primary"
                    isDisabled={!newDiagramName.trim()}
                    onClick={submitInlineDiagram}
                  />
                </InputGroup>
              )}

              {showFilter && (
                <TextInput
                  label="Filter sub-diagrams"
                  isLabelHidden
                  type="search"
                  size="sm"
                  width="100%"
                  startIcon="search"
                  hasClear
                  placeholder="Filter views…"
                  value={filterQuery}
                  onChange={setFilterQuery}
                />
              )}

              {props.diagrams.length === 0 ? (
                <Text type="supporting" size="sm">
                  No sub-diagrams yet
                </Text>
              ) : filteredDiagrams.length === 0 ? (
                <Text type="supporting" size="sm">
                  No matching views
                </Text>
              ) : (
                <VStack gap={2}>
                  {classified.overview.length > 0 && (
                    <List density="compact" edge="outset">
                      {classified.overview.map(renderDiagramRow)}
                    </List>
                  )}

                  {!hasAnyOverviewInProject && props.onCombineAllDomains && (
                    <Button
                      label="Combine All Domains"
                      size="sm"
                      variant="secondary"
                      width="100%"
                      icon={<Icon icon={Globe} size="sm" />}
                      onClick={props.onCombineAllDomains}
                    />
                  )}

                  {secondaryCount > 0 &&
                    (shouldScrollSecondary ? (
                      <ScrollableArea
                        label="Domain and custom sub-diagrams"
                        axis="block"
                        style={{ maxHeight: SCROLL_LIST_MAX_HEIGHT }}
                      >
                        {secondaryContent}
                      </ScrollableArea>
                    ) : (
                      secondaryContent
                    ))}
                </VStack>
              )}
            </VStack>
          )}
        </VStack>
      </Section>

      <Dialog
        isOpen={Boolean(deletingDiagram)}
        onOpenChange={(open) => {
          if (!open && !isDeletingDiagram) setDeletingDiagram(null);
        }}
        width={440}
        padding={5}
      >
        <Layout
          defaultHasDividers
          header={
            <DialogHeader
              title={`Delete "${deletingDiagram?.name ?? ""}"?`}
              onOpenChange={(open) => {
                if (!open && !isDeletingDiagram) setDeletingDiagram(null);
              }}
            />
          }
          content={
            <LayoutContent>
              <Text size="sm" color="secondary">
                This removes the saved sub-diagram view (node layout, notes, and frames). Your tables, columns, and
                relationships in the schema will not be deleted.
              </Text>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button
                  label="Cancel"
                  variant="ghost"
                  isDisabled={isDeletingDiagram}
                  onClick={() => setDeletingDiagram(null)}
                />
                <Button
                  label={isDeletingDiagram ? "Deleting…" : "Delete Sub-Diagram"}
                  variant="destructive"
                  isDisabled={isDeletingDiagram || !deletingDiagram}
                  onClick={() => void confirmDeleteDiagram()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
