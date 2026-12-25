import type { ContextMenuItemData, ContextMenuOption } from "@astryxdesign/core/ContextMenu";
import { Icon } from "@astryxdesign/core/Icon";
import type {
  ErdRelationship,
  ErdTable,
  ReferentialAction,
  RelationshipCardinality,
} from "@speckit-studio/client/browser";
import { ArrowDownLeft, ArrowUpRight, Check, GitFork, Link2, Trash2 } from "lucide-react";

const CARDINALITY_OPTIONS: readonly RelationshipCardinality[] = ["1:1", "1:N", "0..1:N", "M:N"];
const REFERENTIAL_ACTION_OPTIONS: readonly ReferentialAction[] = [
  "NO ACTION",
  "RESTRICT",
  "CASCADE",
  "SET NULL",
  "SET DEFAULT",
];

export interface BuildErdEdgeContextMenuParams {
  readonly relationship: ErdRelationship;
  readonly sourceTable: ErdTable | undefined;
  readonly targetTable: ErdTable | undefined;
  readonly isReadonly: boolean;
  readonly onInspectTable: (tableId: string) => void;
  readonly onChangeCardinality: (relationship: ErdRelationship, cardinality: RelationshipCardinality) => void;
  readonly onChangeOnDelete: (relationship: ErdRelationship, onDelete: ReferentialAction) => void;
  readonly onRemove: (relationship: ErdRelationship) => void;
}

export function formatErdRelationshipMenuTitle(
  relationship: ErdRelationship,
  sourceTable: ErdTable | undefined,
  targetTable: ErdTable | undefined,
): string {
  const srcCol = sourceTable?.columns.find((c) => c.id === relationship.sourceColumnIds[0]);
  const tgtCol = targetTable?.columns.find((c) => c.id === relationship.targetColumnIds[0]);
  if (srcCol && tgtCol) {
    return `${srcCol.name} → ${tgtCol.name}`;
  }
  if (relationship.name.trim().length > 0) {
    return relationship.name;
  }
  const srcName = sourceTable?.name ?? relationship.sourceTableId;
  const tgtName = targetTable?.name ?? relationship.targetTableId;
  return `${srcName} → ${tgtName}`;
}

export function buildErdEdgeContextMenuItems(params: BuildErdEdgeContextMenuParams): ContextMenuOption[] {
  const {
    relationship,
    sourceTable,
    targetTable,
    isReadonly,
    onInspectTable,
    onChangeCardinality,
    onChangeOnDelete,
    onRemove,
  } = params;

  const title = formatErdRelationshipMenuTitle(relationship, sourceTable, targetTable);
  const sourceName = sourceTable?.name ?? relationship.sourceTableId;
  const targetName = targetTable?.name ?? relationship.targetTableId;

  const navigationItems: ContextMenuItemData[] = [
    {
      label: `Inspect ${sourceName}`,
      icon: <Icon icon={ArrowUpRight} size="sm" />,
      onClick: () => onInspectTable(relationship.sourceTableId),
    },
  ];

  if (relationship.targetTableId !== relationship.sourceTableId) {
    navigationItems.push({
      label: `Inspect ${targetName}`,
      icon: <Icon icon={ArrowDownLeft} size="sm" />,
      onClick: () => onInspectTable(relationship.targetTableId),
    });
  }

  const options: ContextMenuOption[] = [
    {
      type: "section",
      title,
      items: navigationItems,
    },
  ];

  if (isReadonly) {
    return options;
  }

  options.push(
    { type: "divider" },
    {
      label: `Cardinality (${relationship.cardinality})`,
      icon: <Icon icon={GitFork} size="sm" />,
      items: CARDINALITY_OPTIONS.map((cardinality) => ({
        label: cardinality,
        icon: relationship.cardinality === cardinality ? <Icon icon={Check} size="sm" /> : undefined,
        isDisabled: relationship.cardinality === cardinality,
        onClick: () => onChangeCardinality(relationship, cardinality),
      })),
    },
    {
      label: `On Delete (${relationship.onDelete})`,
      icon: <Icon icon={Link2} size="sm" />,
      items: REFERENTIAL_ACTION_OPTIONS.map((onDelete) => ({
        label: onDelete,
        icon: relationship.onDelete === onDelete ? <Icon icon={Check} size="sm" /> : undefined,
        isDisabled: relationship.onDelete === onDelete,
        onClick: () => onChangeOnDelete(relationship, onDelete),
      })),
    },
    { type: "divider" },
    {
      label: "Remove",
      variant: "destructive",
      icon: <Icon icon={Trash2} size="sm" />,
      onClick: () => onRemove(relationship),
    },
  );

  return options;
}
