import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { ScrollableArea } from "@astryxdesign/core/ScrollableArea";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  CanonicalSchemaDocument,
  SubDiagramMode,
  SubDiagramSummary,
} from "@speckit-studio/client/browser";
import { Folder, Globe, Layers, LayoutGrid } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  DOMAIN_ICON_COLOR,
  resolveDiagramDomains,
  suggestDiagramName,
} from "./erd-diagram-utils";

export interface ErdDiagramDialogPayload {
  name: string;
  mode: SubDiagramMode;
  domainIds: string[];
  autoLayout: boolean;
}

export interface ErdDiagramDialogProps {
  isOpen: boolean;
  schema: CanonicalSchemaDocument;
  editingDiagram?: SubDiagramSummary | null;
  initialMode?: SubDiagramMode;
  initialDomainIds?: string[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (payload: ErdDiagramDialogPayload) => Promise<void> | void;
}

export function ErdDiagramDialog(props: ErdDiagramDialogProps) {
  const { isOpen, schema, editingDiagram, initialMode, initialDomainIds } = props;
  const hasDomains = schema.domains.length > 0;

  const [mode, setMode] = useState<SubDiagramMode>("all");
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [hasCustomName, setHasCustomName] = useState(false);
  const [autoLayout, setAutoLayout] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const tableCountByDomain = useMemo(() => {
    const counts = new Map<string, number>();
    for (const table of schema.tables) {
      if (!table.domainId) continue;
      counts.set(table.domainId, (counts.get(table.domainId) ?? 0) + 1);
    }
    return counts;
  }, [schema.tables]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingDiagram) {
      const resolvedDomains = resolveDiagramDomains(editingDiagram, schema.domains);
      const resolvedIds = resolvedDomains.map((d) => d.id);
      const resolvedMode: SubDiagramMode =
        editingDiagram.mode === "all"
          ? "all"
          : editingDiagram.mode === "domain" || resolvedIds.length > 0
            ? "domain"
            : "custom";
      setMode(resolvedMode);
      setSelectedDomainIds(resolvedMode === "domain" ? resolvedIds : []);
      setName(editingDiagram.name);
      setHasCustomName(true);
      setAutoLayout(resolvedMode !== "custom");
      return;
    }

    const nextMode: SubDiagramMode =
      initialMode ?? (initialDomainIds && initialDomainIds.length > 0 ? "domain" : hasDomains ? "domain" : "all");
    const nextDomainIds =
      nextMode === "domain"
        ? (initialDomainIds ?? []).filter((id) => schema.domains.some((d) => d.id === id))
        : [];
    setMode(nextMode);
    setSelectedDomainIds(nextDomainIds);
    setName(suggestDiagramName(nextMode, nextDomainIds, schema.domains));
    setHasCustomName(false);
    setAutoLayout(nextMode !== "custom");
  }, [isOpen, editingDiagram, initialMode, initialDomainIds, schema.domains, hasDomains]);

  const handleModeChange = (nextMode: SubDiagramMode) => {
    setMode(nextMode);
    if (nextMode !== "custom") {
      setAutoLayout(true);
    }
    if (!hasCustomName) {
      setName(suggestDiagramName(nextMode, selectedDomainIds, schema.domains));
    }
  };

  const handleDomainIdsChange = (nextIds: string[]) => {
    setSelectedDomainIds(nextIds);
    if (!hasCustomName && mode === "domain") {
      setName(suggestDiagramName("domain", nextIds, schema.domains));
    }
  };

  const matchedTableCount = useMemo(() => {
    if (mode === "all") return schema.tables.length;
    if (mode === "custom") return editingDiagram ? editingDiagram.tableCount : 0;
    const set = new Set(selectedDomainIds);
    return schema.tables.filter((t) => t.domainId !== null && set.has(t.domainId)).length;
  }, [mode, schema.tables, selectedDomainIds, editingDiagram]);

  const canSubmit =
    Boolean(name.trim()) &&
    !isSubmitting &&
    (mode !== "domain" || selectedDomainIds.length > 0);

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsSubmitting(true);
    try {
      await props.onSubmit({
        name: name.trim(),
        mode,
        domainIds: mode === "domain" ? selectedDomainIds : [],
        autoLayout,
      });
      props.onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(open) => {
        if (!open && !isSubmitting) props.onOpenChange(false);
      }}
      width={500}
      padding={5}
    >
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title={editingDiagram ? `Edit "${editingDiagram.name}"` : "New Sub-Diagram View"}
            onOpenChange={(open) => {
              if (!open && !isSubmitting) props.onOpenChange(false);
            }}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              <VStack gap={1.5}>
                <Text type="label" color="secondary">
                  Canvas Scope
                </Text>
                <SegmentedControl
                  label="Sub-diagram scope"
                  size="sm"
                  value={mode}
                  onChange={(v) => handleModeChange(v as SubDiagramMode)}
                >
                  <SegmentedControlItem
                    value="all"
                    label="All Domains"
                    icon={<Icon icon={Globe} size="xsm" />}
                  />
                  <SegmentedControlItem
                    value="domain"
                    label="Combine Domains"
                    icon={<Icon icon={Layers} size="xsm" />}
                    isDisabled={!hasDomains}
                  />
                  <SegmentedControlItem
                    value="custom"
                    label="Custom"
                    icon={<Icon icon={LayoutGrid} size="xsm" />}
                  />
                </SegmentedControl>
              </VStack>

              <TextInput
                label="View name"
                size="sm"
                width="100%"
                placeholder={
                  mode === "all"
                    ? "e.g. Overview"
                    : mode === "domain"
                      ? "e.g. Identity + Roles"
                      : "e.g. Checkout Flow"
                }
                hasAutoFocus
                value={name}
                onChange={(v) => {
                  setName(v);
                  setHasCustomName(v.trim().length > 0);
                }}
                onEnter={() => void handleSubmit()}
              />

              {mode === "all" && (
                <Section variant="muted" padding={3}>
                  <HStack gap={2} align="center">
                    <Icon icon={Globe} size="sm" color="blue" />
                    <VStack gap={0.5}>
                      <Text size="sm" weight="semibold">
                        Combined full-schema canvas
                      </Text>
                      <Text type="supporting" size="xsm">
                        {`Includes all ${schema.tables.length} tables across ${schema.domains.length} domain${schema.domains.length === 1 ? "" : "s"}, organized into color-coded domain containers.`}
                      </Text>
                    </VStack>
                  </HStack>
                </Section>
              )}

              {mode === "domain" && (
                <VStack gap={2}>
                  <HStack justify="between" align="center" gap={2}>
                    <Text type="label" color="secondary">
                      {`Select domains to combine (${selectedDomainIds.length}/${schema.domains.length})`}
                    </Text>
                    <HStack gap={1} align="center">
                      <Button
                        label="Select all"
                        size="sm"
                        variant="ghost"
                        isDisabled={selectedDomainIds.length === schema.domains.length}
                        onClick={() => handleDomainIdsChange(schema.domains.map((d) => d.id))}
                      />
                      <Button
                        label="Clear"
                        size="sm"
                        variant="ghost"
                        isDisabled={selectedDomainIds.length === 0}
                        onClick={() => handleDomainIdsChange([])}
                      />
                    </HStack>
                  </HStack>

                  <ScrollableArea
                    label="Domains to combine"
                    axis="block"
                    style={{ maxHeight: 220 }}
                  >
                    <CheckboxList
                      label="Domains to include"
                      isLabelHidden
                      density="compact"
                      value={selectedDomainIds}
                      onChange={handleDomainIdsChange}
                    >
                      {schema.domains.map((dom) => {
                        const count = tableCountByDomain.get(dom.id) ?? 0;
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
                    </CheckboxList>
                  </ScrollableArea>

                  <Text type="supporting" size="xsm" hasTabularNumbers>
                    {selectedDomainIds.length === 0
                      ? "Pick at least one domain to combine on the canvas."
                      : `Will include ${matchedTableCount} table${matchedTableCount === 1 ? "" : "s"} from ${selectedDomainIds.length} domain${selectedDomainIds.length === 1 ? "" : "s"}.`}
                  </Text>
                </VStack>
              )}

              {mode === "custom" && (
                <Text type="supporting" size="sm">
                  {editingDiagram
                    ? "Keeps your current placed tables. Add or remove tables anytime from the Entities tree or canvas."
                    : "Starts an empty custom canvas view so you can hand-pick tables from the Entities tree."}
                </Text>
              )}

              {mode !== "custom" && (
                <CheckboxInput
                  label="Auto-layout grouped by domain"
                  description="Arranges tables into dashed color-coded domain containers on the canvas."
                  size="sm"
                  value={autoLayout}
                  onChange={setAutoLayout}
                />
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button
                label="Cancel"
                variant="ghost"
                isDisabled={isSubmitting}
                onClick={() => props.onOpenChange(false)}
              />
              <Button
                label={
                  isSubmitting
                    ? "Saving…"
                    : editingDiagram
                      ? "Save View"
                      : "Create View"
                }
                variant="primary"
                isDisabled={!canSubmit}
                onClick={() => void handleSubmit()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
