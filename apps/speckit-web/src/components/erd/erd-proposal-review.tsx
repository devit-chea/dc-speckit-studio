import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { ChangeProposalDocument, SchemaMutationOp } from "@speckit-studio/client/browser";
import { Fragment, useState } from "react";

export function describeMutationOp(op: SchemaMutationOp): { kind: "add" | "modify" | "delete"; summary: string } {
  switch (op.op) {
    case "create_table":
      return { kind: "add", summary: `Create table "${op.name}" (${op.columns?.length ?? 0} cols)` };
    case "update_table":
      return { kind: "modify", summary: `Update table "${op.name ?? op.id}"` };
    case "delete_table":
      return { kind: "delete", summary: `Delete table "${op.id}"` };
    case "add_column":
      return { kind: "add", summary: `Add column "${op.column.name}" (${op.column.dataType}) on ${op.tableId}` };
    case "update_column":
      return { kind: "modify", summary: `Modify column "${op.columnId}" on ${op.tableId}` };
    case "delete_column":
      return { kind: "delete", summary: `Delete column "${op.columnId}" on ${op.tableId}` };
    case "create_relationship":
      return {
        kind: "add",
        summary: `Link ${op.sourceTableId} -> ${op.targetTableId} (${op.cardinality ?? "1:N"})`,
      };
    case "update_relationship":
      return { kind: "modify", summary: `Update relationship "${op.id}"` };
    case "delete_relationship":
      return { kind: "delete", summary: `Delete relationship "${op.id}"` };
    case "create_index":
      return { kind: "add", summary: `Create index "${op.name}" on ${op.tableId}` };
    case "delete_index":
      return { kind: "delete", summary: `Delete index "${op.indexId}" on ${op.tableId}` };
    case "create_domain":
      return { kind: "add", summary: `Create domain "${op.name}"` };
    case "delete_domain":
      return { kind: "delete", summary: `Delete domain "${op.id}"` };
    case "create_enum":
      return { kind: "add", summary: `Create enum "${op.name}"` };
    case "create_sub_diagram":
      return { kind: "add", summary: `Create sub-diagram "${op.name}"` };
    default:
      return { kind: "modify", summary: `${op.op}` };
  }
}

export interface ErdProposalReviewProps {
  proposals: ChangeProposalDocument[];
  isReadonly: boolean;
  /** "embedded" omits the outer Card wrapper so proposals sit flush inside ChatComposerDrawer. */
  variant?: "card" | "embedded";
  onApply: (proposalId: string, selectedIndexes: number[], confirmDestructive: boolean) => Promise<void>;
  onReject: (proposalId: string) => Promise<void>;
}

export function ErdProposalReview(props: ErdProposalReviewProps) {
  const [selectedByProposal, setSelectedByProposal] = useState<Record<string, Set<number>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  if (props.proposals.length === 0) {
    return (
      <Text size="sm" color="secondary">
        No Change Proposals yet. Prompt the AI agent to add, modify, or reorganize tables—every mutation arrives here
        for review before touching the schema.
      </Text>
    );
  }

  const getSelectedSet = (prop: ChangeProposalDocument): Set<number> => {
    const existing = selectedByProposal[prop.id];
    if (existing) return existing;
    return new Set(prop.operations.map((_, idx) => idx));
  };

  const toggleIndex = (prop: ChangeProposalDocument, idx: number, checked: boolean) => {
    const next = new Set(getSelectedSet(prop));
    if (checked) next.add(idx);
    else next.delete(idx);
    setSelectedByProposal((prev) => ({ ...prev, [prop.id]: next }));
  };

  const isEmbedded = props.variant === "embedded";

  return (
    <VStack gap={isEmbedded ? 2 : 3} width="100%">
      {props.proposals.map((prop, propIdx) => {
        const selected = getSelectedSet(prop);
        const isPending = prop.status === "pending";
        const isDestructive = prop.blastRadius.destructiveCount > 0;
        const content = (
          <VStack gap={2} width="100%">
            <HStack justify="between" align="center" gap={2}>
              <StackItem size="fill">
                <Text size="sm" weight="semibold">
                  {prop.title}
                </Text>
              </StackItem>
              <StackItem size="static">
                <Badge
                  label={prop.status}
                  variant={
                    prop.status === "approved" ? "success" : prop.status === "rejected" ? "neutral" : "info"
                  }
                />
              </StackItem>
            </HStack>

            {prop.rationale && (
              <Text size="xsm" color="secondary">
                {prop.rationale}
              </Text>
            )}

            {!prop.validation.isValid && (
              <Banner
                status="error"
                title={`${prop.validation.errors.length} validation error(s) — cannot apply`}
                description={prop.validation.errors.map((e) => e.message).join("; ")}
              />
            )}

            {isDestructive && (
              <Banner
                status="warning"
                title={`Destructive impact (${prop.blastRadius.destructiveCount} deletion/alteration)`}
                description={`Affects ${prop.blastRadius.affectedTables.length} tables and ${prop.blastRadius.affectedRelationships.length} relationships.`}
              />
            )}

            <VStack gap={1} width="100%">
              {prop.operations.map((op, idx) => {
                const desc = describeMutationOp(op);
                return (
                  <HStack key={idx} gap={2} align="center">
                    {isPending && (
                      <StackItem size="static">
                        <CheckboxInput
                          label={desc.summary}
                          isLabelHidden
                          size="sm"
                          value={selected.has(idx)}
                          isDisabled={props.isReadonly}
                          onChange={(checked) => toggleIndex(prop, idx, checked)}
                        />
                      </StackItem>
                    )}
                    <StackItem size="static">
                      <Badge
                        label={desc.kind.toUpperCase()}
                        variant={
                          desc.kind === "add" ? "success" : desc.kind === "delete" ? "error" : "warning"
                        }
                      />
                    </StackItem>
                    <StackItem size="fill">
                      <Text size="xsm">{desc.summary}</Text>
                    </StackItem>
                  </HStack>
                );
              })}
            </VStack>

            {isPending && !props.isReadonly && (
              <HStack gap={2} justify="end" wrap="wrap">
                <Button
                  label="Reject"
                  size="sm"
                  variant="ghost"
                  isDisabled={busyId === prop.id}
                  onClick={async () => {
                    setBusyId(prop.id);
                    try {
                      await props.onReject(prop.id);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                />
                <Button
                  label={
                    busyId === prop.id
                      ? "Applying..."
                      : isDestructive
                        ? "Confirm & Apply Diff"
                        : `Approve & Apply (${selected.size}/${prop.operations.length})`
                  }
                  size="sm"
                  variant={isDestructive ? "destructive" : "primary"}
                  isDisabled={!prop.validation.isValid || selected.size === 0 || busyId === prop.id}
                  onClick={async () => {
                    setBusyId(prop.id);
                    try {
                      await props.onApply(prop.id, [...selected].sort((a, b) => a - b), isDestructive);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                />
              </HStack>
            )}
          </VStack>
        );

        if (isEmbedded) {
          return (
            <Fragment key={prop.id}>
              {propIdx > 0 && <Divider />}
              {content}
            </Fragment>
          );
        }

        return (
          <Card key={prop.id} padding={3}>
            {content}
          </Card>
        );
      })}
    </VStack>
  );
}
