import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserSystemDesignClient,
  SdSnapshotSummary,
  SdStructuralDiff,
} from "@speckit-studio/client/browser";
import { useState } from "react";
import { formatError } from "../../api";

export interface SdSnapshotsPanelProps {
  client: BrowserSystemDesignClient;
  projectId: string;
  snapshots: readonly SdSnapshotSummary[];
  isReadonly: boolean;
  onChanged: () => Promise<void>;
}

export function SdSnapshotsPanel({ client, projectId, snapshots, isReadonly, onChanged }: SdSnapshotsPanelProps) {
  const [label, setLabel] = useState("");
  const [diff, setDiff] = useState<SdStructuralDiff | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!label.trim() || isReadonly) return;
    setError(null);
    try {
      await client.createSystemDesignSnapshot(projectId, { label: label.trim() });
      setLabel("");
      await onChanged();
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleCompare = async (snapshotId: string) => {
    setError(null);
    try {
      const res = await client.diffSystemDesignSnapshots(projectId, snapshotId, "current");
      setDiff(res.diff);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleRestore = async (snapshotId: string) => {
    setError(null);
    try {
      await client.restoreSystemDesignSnapshot(projectId, snapshotId, { confirm: true });
      setConfirmRestoreId(null);
      setDiff(null);
      await onChanged();
    } catch (err) {
      setError(formatError(err));
    }
  };

  return (
    <VStack gap={3} padding={4} width="100%" aria-label="Version snapshots panel">
      <Heading level={4}>Version Snapshots ({snapshots.length})</Heading>
      {error && <Banner status="error" title="Snapshot error" description={error} />}

      {!isReadonly && (
        <HStack gap={2} align="end">
          <TextInput label="Snapshot Label" size="sm" value={label} onChange={setLabel} placeholder="e.g., v1.0-rfc-review" />
          <Button label="Save Snapshot" size="sm" variant="primary" isDisabled={!label.trim()} onClick={() => void handleCreate()} />
        </HStack>
      )}

      {diff && (
        <Card padding={3}>
          <VStack gap={1}>
            <Text type="supporting" weight="semibold">
              Diff: {diff.fromLabel} → {diff.toLabel}
            </Text>
            <Text type="supporting">
              Elements: +{diff.elements.added.length} / ~{diff.elements.modified.length} / -{diff.elements.removed.length}
            </Text>
            <Text type="supporting">
              Relationships: +{diff.relationships.added.length} / ~{diff.relationships.modified.length} / -{diff.relationships.removed.length}
            </Text>
            <Text type="supporting">
              Flows: +{diff.flows.added.length} / ADRs: +{diff.adrs.added.length} / NFRs: +{diff.nfrs.added.length}
            </Text>
          </VStack>
        </Card>
      )}

      {snapshots.map((s) => (
        <Card key={s.id} padding={3}>
          <VStack gap={2}>
            <HStack justify="between" align="center" width="100%">
              <VStack gap={0}>
                <Text type="body" weight="semibold">
                  {s.label}
                </Text>
                <Text type="supporting" color="secondary">
                  rev {s.revision} · {new Date(s.createdAt).toLocaleString()}
                </Text>
              </VStack>
              <Token label={s.author} size="sm" color="default" />
            </HStack>
            <HStack gap={2}>
              <Button label="Diff vs Current" size="sm" variant="secondary" onClick={() => void handleCompare(s.id)} />
              {!isReadonly &&
                (confirmRestoreId === s.id ? (
                  <HStack gap={1}>
                    <Button label="Confirm Restore" size="sm" variant="destructive" onClick={() => void handleRestore(s.id)} />
                    <Button label="Cancel" size="sm" variant="ghost" onClick={() => setConfirmRestoreId(null)} />
                  </HStack>
                ) : (
                  <Button label="Restore" size="sm" variant="ghost" onClick={() => setConfirmRestoreId(s.id)} />
                ))}
            </HStack>
          </VStack>
        </Card>
      ))}
    </VStack>
  );
}
