import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { HStack } from "@astryxdesign/core/HStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserErdClient,
  SchemaDiff,
  SchemaSnapshotSummary,
} from "@speckit-studio/client/browser";
import { useState } from "react";
import { formatError } from "../../api";

export interface ErdSnapshotsPanelProps {
  client: BrowserErdClient;
  projectId: string;
  revision: number;
  snapshots: SchemaSnapshotSummary[];
  isReadonly: boolean;
  onRefreshSnapshots: () => Promise<void>;
  onRestored: () => Promise<void>;
}

export function ErdSnapshotsPanel(props: ErdSnapshotsPanelProps) {
  const [name, setName] = useState("");
  const [diff, setDiff] = useState<SchemaDiff | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCapture = async () => {
    if (!name.trim() || props.isReadonly) return;
    setIsBusy(true);
    setError(null);
    try {
      await props.client.createErdSnapshot(props.projectId, { name: name.trim() });
      setName("");
      await props.onRefreshSnapshots();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDiffCurrent = async (snapshotId: string) => {
    setError(null);
    try {
      const res = await props.client.diffErdSnapshots(props.projectId, snapshotId, "current");
      setDiff(res.diff);
    } catch (e) {
      setError(formatError(e));
    }
  };

  const handleConfirmRestore = async (snapshotId: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await props.client.restoreErdSnapshot(props.projectId, snapshotId, {
        expectedRevision: props.revision,
        confirm: true,
      });
      setConfirmRestoreId(null);
      setDiff(null);
      await props.onRestored();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <VStack gap={3} padding={4}>
      {error && <Banner status="error" title="Snapshot error" description={error} />}

      {!props.isReadonly && (
        <HStack gap={2} align="end">
          <TextInput
            label="Save named snapshot"
            size="sm"
            placeholder="e.g. v1.0-checkout"
            value={name}
            onChange={setName}
          />
          <Button
            label={isBusy ? "Saving..." : "Capture"}
            size="sm"
            variant="primary"
            isDisabled={!name.trim() || isBusy}
            onClick={() => void handleCapture()}
          />
        </HStack>
      )}

      {props.snapshots.length === 0 ? (
        <Text size="sm" color="secondary">
          No snapshots saved yet. Capture checkpoints before major refactors to compare diffs and roll back safely.
        </Text>
      ) : (
        <VStack gap={2}>
          {props.snapshots.map((snap) => (
            <Card key={snap.id} padding={3}>
              <VStack gap={2}>
                <HStack justify="between" align="center" gap={2}>
                  <Text size="sm" weight="semibold">
                    {snap.name}
                  </Text>
                  <Badge label={snap.source} variant="neutral" />
                </HStack>
                <Text size="xsm" color="secondary">
                  rev {snap.baseRevision} · {snap.tableCount} tables · {snap.relationshipCount} relations
                </Text>
                <HStack gap={2}>
                  <Button
                    label="Diff vs Current"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleDiffCurrent(snap.id)}
                  />
                  {!props.isReadonly &&
                    (confirmRestoreId === snap.id ? (
                      <>
                        <Button
                          label="Confirm Restore"
                          size="sm"
                          variant="destructive"
                          isDisabled={isBusy}
                          onClick={() => void handleConfirmRestore(snap.id)}
                        />
                        <Button
                          label="Cancel"
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmRestoreId(null)}
                        />
                      </>
                    ) : (
                      <Button
                        label="Restore..."
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmRestoreId(snap.id)}
                      />
                    ))}
                </HStack>
              </VStack>
            </Card>
          ))}
        </VStack>
      )}

      {diff && (
        <Card padding={3}>
          <VStack gap={2}>
            <HStack justify="between" align="center">
              <Text size="sm" weight="semibold">
                Diff: {diff.fromLabel} → {diff.toLabel}
              </Text>
              <Button label="Close" size="sm" variant="ghost" onClick={() => setDiff(null)} />
            </HStack>
            <HStack gap={2}>
              <Badge label={`+${diff.summary.added} added`} variant="success" />
              <Badge label={`~${diff.summary.modified} modified`} variant="warning" />
              <Badge label={`-${diff.summary.removed} removed`} variant="error" />
            </HStack>
            <CodeBlock code={diff.ddlPreview} language="sql" />
          </VStack>
        </Card>
      )}
    </VStack>
  );
}
