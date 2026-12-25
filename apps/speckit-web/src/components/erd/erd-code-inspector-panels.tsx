import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { Section } from "@astryxdesign/core/Section";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@astryxdesign/core/SegmentedControl";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ErdDiagnostic,
  ErdImportPreview,
} from "@speckit-studio/client/browser";
import {
  AlertCircle,
  AlertTriangle,
  Braces,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Folder,
  Link2,
  Pencil,
  Search,
  Table2,
  X,
} from "lucide-react";
import { useMemo } from "react";
import type { ErdCodeFileSpec, SchemaCodeSymbol } from "./erd-code-utils";

export interface ErdCodeActivityEntry {
  id: string;
  label: string;
  time: string;
  variant?: "neutral" | "success" | "warning" | "error" | "accent";
}

const SYMBOL_ICON: Record<SchemaCodeSymbol["kind"], typeof Table2> = {
  table: Table2,
  enum: Braces,
  relationship: Link2,
};

export interface ErdCodeOutlinePanelProps {
  symbols: readonly SchemaCodeSymbol[];
  activeSymbolId: string | null;
  filterQuery: string;
  onChangeFilterQuery: (value: string) => void;
  onSelectSymbol: (symbol: SchemaCodeSymbol) => void;
}

export function ErdCodeOutlinePanel({
  symbols,
  activeSymbolId,
  filterQuery,
  onChangeFilterQuery,
  onSelectSymbol,
}: ErdCodeOutlinePanelProps) {
  const filteredSymbols = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return symbols;
    return symbols.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.detail && s.detail.toLowerCase().includes(q)) ||
        String(s.startLine).includes(q),
    );
  }, [symbols, filterQuery]);

  const treeItems = useMemo<TreeListItemData[]>(() => {
    const groups: Array<{
      id: string;
      prefix: string;
      kind: SchemaCodeSymbol["kind"];
      defaultExpanded: boolean;
    }> = [
      { id: "grp_tables", prefix: "TABLES", kind: "table", defaultExpanded: true },
      { id: "grp_enums", prefix: "ENUMS", kind: "enum", defaultExpanded: true },
      { id: "grp_relations", prefix: "RELATIONS", kind: "relationship", defaultExpanded: true },
    ];

    const isSearching = filterQuery.trim().length > 0;
    const result: TreeListItemData[] = [];

    for (const grp of groups) {
      const members = filteredSymbols.filter((s) => s.kind === grp.kind);
      if (members.length === 0) continue;
      result.push({
        id: grp.id,
        label: (
          <Text size="sm" weight="medium" maxLines={1}>
            {`${grp.prefix} (${members.length})`}
          </Text>
        ),
        startContent: <Icon icon={Folder} size="xsm" color="secondary" />,
        isExpanded: isSearching || grp.defaultExpanded,
        children: members.map((sym) => {
          const isSelected = activeSymbolId === sym.id;
          return {
            id: sym.id,
            isSelected,
            label: (
              <Text size="sm" weight={isSelected ? "semibold" : "normal"} maxLines={1}>
                {sym.name}
              </Text>
            ),
            startContent: (
              <Icon
                icon={SYMBOL_ICON[sym.kind]}
                size="xsm"
                color={isSelected ? "accent" : "secondary"}
              />
            ),
            endContent: (
              <Text
                type="supporting"
                size="xsm"
                color="secondary"
                hasTabularNumbers
              >
                {`L${sym.startLine}`}
              </Text>
            ),
            onClick: () => onSelectSymbol(sym),
          };
        }),
      });
    }

    return result;
  }, [filteredSymbols, activeSymbolId, filterQuery, onSelectSymbol]);

  return (
    <VStack gap={0} width="100%" aria-label="Schema symbol outline">
      <Section
        variant="transparent"
        paddingInline={3}
        paddingBlock={2}
        dividers={["bottom"]}
      >
        <VStack gap={2} width="100%">
          <HStack justify="between" align="center" width="100%">
            <Text type="label" color="secondary">
              Outline
            </Text>
            <Badge label={symbols.length} variant="neutral" />
          </HStack>
          <TextInput
            type="search"
            label="Filter schema symbols"
            isLabelHidden
            size="sm"
            width="100%"
            startIcon={<Icon icon={Search} size="xsm" />}
            hasClear
            placeholder="Filter outline…"
            value={filterQuery}
            onChange={onChangeFilterQuery}
          />
        </VStack>
      </Section>

      <Section variant="transparent" paddingInline={2} paddingBlock={2}>
        {symbols.length === 0 ? (
          <EmptyState
            isCompact
            title="No symbols"
            description="No navigable symbols in this format."
          />
        ) : treeItems.length === 0 ? (
          <EmptyState
            isCompact
            title="No matches"
            description={`No outline symbols match "${filterQuery.trim()}".`}
            actions={
              <Button
                label="Clear filter"
                size="sm"
                variant="secondary"
                onClick={() => onChangeFilterQuery("")}
              />
            }
          />
        ) : (
          <TreeList items={treeItems} density="compact" variant="lineGuides" />
        )}
      </Section>
    </VStack>
  );
}

export type ErdCodeBottomTab = "problems" | "output" | "preview";

export interface ErdCodeBottomPanelProps {
  height: number;
  activeTab: ErdCodeBottomTab;
  onChangeTab: (tab: ErdCodeBottomTab) => void;
  onCollapse: () => void;
  diagnostics: readonly ErdDiagnostic[];
  outputLog: string;
  importPreview: ErdImportPreview | null;
  effectiveApplyMode: "replace" | "merge";
  onJumpToDiagnostic: (diagnostic: ErdDiagnostic) => void;
}

export function ErdCodeBottomPanel({
  height,
  activeTab,
  onChangeTab,
  onCollapse,
  diagnostics,
  outputLog,
  importPreview,
  effectiveApplyMode,
  onJumpToDiagnostic,
}: ErdCodeBottomPanelProps) {
  return (
    <VStack
      gap={0}
      height={height}
      width="100%"
      style={{ flexShrink: 0, overflow: "hidden" }}
      aria-label="ERD Code IDE console panel"
    >
      <Section
        variant="transparent"
        paddingInline={3}
        paddingBlock={1}
        dividers={["bottom"]}
      >
        <HStack justify="between" align="center" width="100%" gap={2}>
          <TabList
            value={activeTab}
            onChange={(v) => onChangeTab(v as ErdCodeBottomTab)}
            size="sm"
            hasDivider={false}
          >
            <Tab
              value="problems"
              label={
                diagnostics.length > 0
                  ? `Problems (${diagnostics.length})`
                  : "Problems"
              }
            />
            <Tab value="output" label="Output" />
            {importPreview && <Tab value="preview" label="Import Preview" />}
          </TabList>
          <IconButton
            label="Close console panel"
            tooltip="Close console panel"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="xsm" />}
            onClick={onCollapse}
          />
        </HStack>
      </Section>

      <StackItem size="fill" style={{ minHeight: 0, overflow: "auto" }}>
        {activeTab === "problems" && (
          <Section variant="transparent" paddingInline={3} paddingBlock={2}>
            {diagnostics.length === 0 ? (
              <HStack gap={2} align="center" paddingBlock={2}>
                <Icon icon={CheckCircle2} size="sm" color="success" />
                <Text type="supporting" color="secondary">
                  No active schema diagnostics in this workspace.
                </Text>
              </HStack>
            ) : (
              <List density="compact" edge="outset" hasDividers>
                {diagnostics.map((d) => (
                  <ListItem
                    key={d.id}
                    itemKey={d.id}
                    align="start"
                    startContent={
                      <Icon
                        icon={d.severity === "error" ? AlertCircle : AlertTriangle}
                        size="xsm"
                        color={d.severity === "error" ? "error" : "warning"}
                      />
                    }
                    label={
                      <HStack gap={1.5} align="center" wrap="wrap">
                        <Text type="code" size="xsm" color="secondary">
                          {d.code}
                        </Text>
                        <Text size="sm">{d.message}</Text>
                      </HStack>
                    }
                    onClick={() => onJumpToDiagnostic(d)}
                  />
                ))}
              </List>
            )}
          </Section>
        )}

        {activeTab === "output" && (
          <CodeBlock
            code={outputLog}
            language="bash"
            container="section"
            hasLanguageLabel={false}
            hasCopyButton={false}
            size="sm"
            width="100%"
          />
        )}

        {activeTab === "preview" && importPreview && (
          <Section variant="transparent" padding={3}>
            <VStack gap={2} width="100%">
              <HStack gap={2} align="center" wrap="wrap">
                <Badge
                  label={`Mode: ${effectiveApplyMode}`}
                  variant="info"
                />
                <Text type="supporting" size="xsm" color="secondary">
                  {`${importPreview.summary.tables} tables · ${importPreview.summary.columns} columns · ${importPreview.summary.relationships} relationships · ${importPreview.summary.enums} enums`}
                </Text>
              </HStack>
              {importPreview.warnings.length > 0 ? (
                <VStack gap={1}>
                  {importPreview.warnings.map((w, i) => (
                    <HStack key={i} gap={1.5} align="center">
                      <Icon icon={AlertTriangle} size="xsm" color="warning" />
                      <Text type="supporting" size="xsm" color="secondary">
                        {w}
                      </Text>
                    </HStack>
                  ))}
                </VStack>
              ) : (
                <HStack gap={1.5} align="center">
                  <Icon icon={CheckCircle2} size="xsm" color="success" />
                  <Text type="supporting" size="xsm" color="secondary">
                    Parse succeeded with zero warnings. Click Apply to update the canonical schema.
                  </Text>
                </HStack>
              )}
            </VStack>
          </Section>
        )}
      </StackItem>
    </VStack>
  );
}

export interface ErdCodePropertiesPanelProps {
  activeTab: "properties" | "activity";
  onChangeTab: (tab: "properties" | "activity") => void;
  filename: string;
  projectId: string;
  scopeLabel: string;
  activeFile: ErdCodeFileSpec;
  lineCount: number;
  byteSize: string;
  revision: number;
  scopedTableCount: number;
  totalTableCount: number;
  columnCount: number;
  enumCount: number;
  relationshipCount: number;
  activeSymbol: SchemaCodeSymbol | null;
  isReadonly: boolean;
  isEditing: boolean;
  activity: readonly ErdCodeActivityEntry[];
  onInspectSelectedTable?: () => void;
  onToggleEdit: () => void;
  onCopy: () => void;
  onDownload: () => void;
}

export function ErdCodePropertiesPanel({
  activeTab,
  onChangeTab,
  filename,
  projectId,
  scopeLabel,
  activeFile,
  lineCount,
  byteSize,
  revision,
  scopedTableCount,
  totalTableCount,
  columnCount,
  enumCount,
  relationshipCount,
  activeSymbol,
  isReadonly,
  isEditing,
  activity,
  onInspectSelectedTable,
  onToggleEdit,
  onCopy,
  onDownload,
}: ErdCodePropertiesPanelProps) {
  return (
    <VStack
      gap={3}
      padding={3}
      height="100%"
      width="100%"
      aria-label="Schema file properties"
    >
      <SegmentedControl
        label="Properties panel sections"
        value={activeTab}
        onChange={(v) => onChangeTab(v as "properties" | "activity")}
        size="sm"
        layout="fill"
      >
        <SegmentedControlItem label="Properties" value="properties" />
        <SegmentedControlItem label="Activity" value="activity" />
      </SegmentedControl>

      {activeTab === "properties" ? (
        <VStack gap={3} style={{ flex: 1, minHeight: 0 }}>
          <VStack gap={0.5}>
            <Heading level={4} maxLines={1}>
              {filename}
            </Heading>
            <Text type="supporting" size="xsm" color="secondary" maxLines={1}>
              {`${projectId} / ${scopeLabel}`}
            </Text>
          </VStack>

          <MetadataList style={{ gap: "var(--spacing-1) var(--spacing-3)" }}>
            <MetadataListItem label="Format">{activeFile.label}</MetadataListItem>
            <MetadataListItem label="Scope">{scopeLabel}</MetadataListItem>
            <MetadataListItem label="Lines">
              <Text type="inherit" hasTabularNumbers>
                {lineCount}
              </Text>
            </MetadataListItem>
            <MetadataListItem label="Size">{byteSize}</MetadataListItem>
            <MetadataListItem label="Revision">{`rev ${revision}`}</MetadataListItem>
            <MetadataListItem label="Tables">
              {scopedTableCount === totalTableCount
                ? String(totalTableCount)
                : `${scopedTableCount} / ${totalTableCount}`}
            </MetadataListItem>
            <MetadataListItem label="Columns">
              {String(columnCount)}
            </MetadataListItem>
            <MetadataListItem label="Enums / Refs">
              {`${enumCount} / ${relationshipCount}`}
            </MetadataListItem>
            {activeSymbol && (
              <MetadataListItem label="Selected">
                {`${activeSymbol.name} (L${activeSymbol.startLine})`}
              </MetadataListItem>
            )}
          </MetadataList>

          <VStack gap={1.5} width="100%" style={{ marginTop: "auto" }}>
            {activeSymbol?.tableId && onInspectSelectedTable && (
              <Button
                label="Inspect Table"
                size="sm"
                variant="secondary"
                width="100%"
                icon={<Icon icon={ExternalLink} size="xsm" />}
                onClick={onInspectSelectedTable}
              />
            )}
            {!isReadonly && activeFile.isEditable && (
              <Button
                label={isEditing ? "Exit Edit Mode" : "Edit Source"}
                size="sm"
                variant="secondary"
                width="100%"
                icon={<Icon icon={Pencil} size="xsm" />}
                onClick={onToggleEdit}
              />
            )}
            <Button
              label="Copy Source"
              size="sm"
              variant="secondary"
              width="100%"
              icon={<Icon icon={Copy} size="xsm" />}
              onClick={onCopy}
            />
            <Button
              label="Download File"
              size="sm"
              variant="secondary"
              width="100%"
              icon={<Icon icon={Download} size="xsm" />}
              onClick={onDownload}
            />
          </VStack>
        </VStack>
      ) : (
        <VStack gap={1} style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
          <List density="compact" edge="outset">
            {activity.map((item) => (
              <ListItem
                key={item.id}
                itemKey={item.id}
                startContent={
                  <StatusDot
                    variant={item.variant ?? "neutral"}
                    label={item.label}
                  />
                }
                label={
                  <Text size="sm" maxLines={2}>
                    {item.label}
                  </Text>
                }
                endContent={
                  <Text
                    type="supporting"
                    size="xsm"
                    color="secondary"
                    maxLines={1}
                    hasTabularNumbers
                  >
                    {item.time}
                  </Text>
                }
              />
            ))}
          </List>
        </VStack>
      )}
    </VStack>
  );
}
