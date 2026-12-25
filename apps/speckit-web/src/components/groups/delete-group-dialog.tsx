import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient, GroupDeletionPreview, GroupInfo } from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

interface DeleteGroupDialogProps {
  group: GroupInfo;
  client: BrowserSpecKitRestClient;
  /** Optional pre-loaded preview (used in deterministic UI tests). */
  initialPreview?: GroupDeletionPreview | null;
  onClose: () => void;
  onDeleted: (groupId: string) => void;
}

/**
 * Confirmation-gated Project Group deletion modal.
 * Loads owned entries vs. member symlinks and guarantees external repositories are untouched.
 */
export function DeleteGroupDialog({ group, client, initialPreview, onClose, onDeleted }: DeleteGroupDialogProps) {
  const [preview, setPreview] = useState<GroupDeletionPreview | null>(initialPreview ?? null);
  const [isLoading, setIsLoading] = useState(initialPreview === undefined);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPreview !== undefined) return;
    let cancelled = false;
    setIsLoading(true);
    client
      .getGroupDeletionPreview(group.id)
      .then((res) => {
        if (!cancelled) setPreview(res.preview);
      })
      .catch((e) => {
        if (!cancelled) setError(formatError(e));
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, group.id, initialPreview]);

  const confirmDelete = async () => {
    setError(null);
    setIsDeleting(true);
    try {
      await client.deleteGroup(group.id, { confirm: true });
      onClose();
      onDeleted(group.id);
    } catch (e) {
      setError(formatError(e));
      setIsDeleting(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} width={540} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title={`Delete group "${group.name}"?`} onOpenChange={() => onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Cannot delete group" description={error} />}
              <Banner
                status="info"
                title="External repositories are never deleted"
                description="Linked project folders on disk will NOT be deleted or modified. Only the symlinks inside this managed group folder are removed."
              />

              {isLoading ? (
                <Spinner size="sm" label="Inspecting group contents…" />
              ) : (
                preview && (
                  <VStack gap={3}>
                    {preview.ownedEntries.length > 0 ? (
                      <VStack gap={2}>
                        <Banner
                          status="warning"
                          title={
                            preview.hasSpecify
                              ? "Group-owned .specify files will be permanently deleted"
                              : "Group-owned files will be permanently deleted"
                          }
                          description={`The following entries inside ${preview.groupPath} will be deleted:`}
                        />
                        <HStack gap={2} wrap="wrap">
                          {preview.ownedEntries.map((entry) => (
                            <Badge
                              key={entry.name}
                              label={`${entry.name}${entry.kind === "directory" ? "/" : ""}`}
                              variant={entry.name === ".specify" ? "error" : "warning"}
                            />
                          ))}
                        </HStack>
                      </VStack>
                    ) : (
                      <Text color="secondary">
                        This group folder contains no group-owned files (<Code>{preview.groupPath}</Code>).
                      </Text>
                    )}

                    {(preview.managedEntries?.length ?? 0) > 0 && (
                      <Text type="supporting" color="secondary">
                        Studio-managed agent skill files inside this group folder (
                        {preview.managedEntries!.map((e) => e.name).join(", ")}) will be removed automatically.
                      </Text>
                    )}

                    {preview.linkedMembers.length > 0 && (
                      <VStack gap={1}>
                        <Text type="supporting" color="secondary">
                          Symlinks to unlink ({preview.linkedMembers.length} external targets kept intact):
                        </Text>
                        {preview.linkedMembers.map((m) => (
                          <Text key={m.alias} type="supporting">
                            <Code>{m.alias}</Code> → <Code>{m.path}</Code>
                          </Text>
                        ))}
                      </VStack>
                    )}
                  </VStack>
                )
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="secondary" onClick={onClose} />
              <Button
                label="Delete group"
                variant="destructive"
                isLoading={isDeleting}
                isDisabled={isLoading}
                onClick={() => void confirmDelete()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
