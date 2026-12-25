import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { SdProposalDocument, SystemDesignMutationOp } from "@speckit-studio/client/browser";
import { useState } from "react";

function describeOp(op: SystemDesignMutationOp): string {
  switch (op.op) {
    case "create_element":
      return `Create ${op.kind} "${op.name}" (${op.key})`;
    case "update_element":
      return `Update element ${op.keyOrId}`;
    case "delete_element":
      return `Delete element ${op.keyOrId}`;
    case "create_relationship":
      return `Connect ${op.sourceKeyOrId} → ${op.targetKeyOrId} ("${op.label}")`;
    case "create_flow":
      return `Create Runtime Flow "${op.name}" (${op.steps?.length ?? 0} steps)`;
    case "create_nfr":
      return `Add NFR "${op.title}" (${op.targetMetric})`;
    case "upsert_capacity_estimate":
      return `Size workload "${op.name}" (${op.workloadModel ?? "user_traffic"}${op.dau !== undefined ? ` · ${op.dau.toLocaleString()} DAU` : ""})`;
    case "create_adr":
      return `Record ADR "${op.title}"`;
    case "update_project_profiles":
      return `Update System Profiles (${op.profiles.join(", ") || "general_hybrid"})`;
    case "upsert_diagnostic_waiver":
      return `Waive ${op.code} on ${op.entityKeyOrId}`;
    case "delete_diagnostic_waiver":
      return `Restore ${op.code} check on ${op.entityKeyOrId}`;
    default:
      return op.op.replace(/_/g, " ");
  }
}

export interface SdProposalReviewProps {
  proposals: readonly SdProposalDocument[];
  isReadonly: boolean;
  onApply: (proposalId: string, selectedIndices: number[], confirmDestructive: boolean) => Promise<void>;
  onReject: (proposalId: string) => Promise<void>;
}

export function SdProposalReview({ proposals, isReadonly, onApply, onReject }: SdProposalReviewProps) {
  const pending = proposals.filter((p) => p.status === "pending");
  const [deselected, setDeselected] = useState<Record<string, number[]>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  if (pending.length === 0) return null;

  return (
    <VStack gap={3} width="100%" aria-label="Pending architecture change proposals">
      {pending.map((p) => {
        const excluded = new Set(deselected[p.id] ?? []);
        const selectedIndices = p.operations.map((_, idx) => idx).filter((idx) => !excluded.has(idx));
        const isBusy = busyId === p.id;

        const toggleIdx = (idx: number, isChecked: boolean) => {
          setDeselected((prev) => {
            const set = new Set(prev[p.id] ?? []);
            if (isChecked) set.delete(idx);
            else set.add(idx);
            return { ...prev, [p.id]: [...set] };
          });
        };

        return (
          <Card key={p.id} padding={3}>
            <VStack gap={2} width="100%">
              <HStack justify="between" align="center" width="100%" wrap="wrap">
                <VStack gap={0}>
                  <Text type="body" weight="semibold">
                    {p.title}
                  </Text>
                  <Text type="supporting" color="secondary">
                    {p.operations.length} operation(s) · base rev {p.baseRevision}
                  </Text>
                </VStack>
                <HStack gap={1}>
                  <Token label={p.validation.valid ? "Valid" : "Invalid"} size="sm" color={p.validation.valid ? "blue" : "red"} />
                  {p.blastRadius.isDestructive && <Token label="Destructive" size="sm" color="red" />}
                </HStack>
              </HStack>

              {p.rationale && <Text type="supporting">{p.rationale}</Text>}

              {!p.validation.valid && (
                <Banner
                  status="error"
                  title="Proposal validation failed"
                  description={p.validation.errors.map((e) => `Op #${e.opIndex + 1}: ${e.message}`).join(" | ")}
                />
              )}

              {p.blastRadius.isDestructive && (
                <Banner status="warning" title="Blast radius" description={p.blastRadius.summary} />
              )}

              <VStack gap={1} width="100%">
                {p.operations.map((op, idx) => (
                  <CheckboxInput
                    key={`${p.id}_${idx}`}
                    label={describeOp(op)}
                    value={!excluded.has(idx)}
                    isDisabled={isReadonly || isBusy}
                    onChange={(checked) => toggleIdx(idx, checked)}
                  />
                ))}
              </VStack>

              {!isReadonly && (
                <HStack gap={2}>
                  <Button
                    label={isBusy ? "Applying…" : `Approve & Apply (${selectedIndices.length})`}
                    size="sm"
                    variant="primary"
                    isDisabled={!p.validation.valid || selectedIndices.length === 0 || isBusy}
                    onClick={async () => {
                      setBusyId(p.id);
                      try {
                        await onApply(p.id, selectedIndices, true);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  />
                  <Button
                    label="Reject"
                    size="sm"
                    variant="ghost"
                    isDisabled={isBusy}
                    onClick={async () => {
                      setBusyId(p.id);
                      try {
                        await onReject(p.id);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                  />
                </HStack>
              )}
            </VStack>
          </Card>
        );
      })}
    </VStack>
  );
}
