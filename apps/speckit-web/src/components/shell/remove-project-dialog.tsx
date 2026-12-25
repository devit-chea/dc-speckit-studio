import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useState } from "react";
import { formatError } from "../../api";

interface RemoveProjectDialogProps {
  projectId: string;
  client: BrowserSpecKitRestClient;
  onClose: () => void;
  onRemoved: () => void;
}

/** Confirms unregistering a project. Mount it only while a removal is pending. */
export function RemoveProjectDialog({ projectId, client, onClose, onRemoved }: RemoveProjectDialogProps) {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    setError(null);
    setIsBusy(true);
    try {
      await client.unregisterProject(projectId);
      onClose();
      onRemoved();
    } catch (e) {
      setError(formatError(e));
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} padding={4}>
      <Layout
        header={<DialogHeader title="Remove this project?" onOpenChange={() => onClose()} />}
        content={
          <LayoutContent>
            <VStack gap={3}>
              {error && <Banner status="error" title="Cannot remove project" description={error} />}
              <Text>
                “{projectId}” will be removed from Spec Kit Studio. Files on disk are kept, and you can add the folder
                again later.
              </Text>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="secondary" onClick={onClose} />
              <Button label="Remove" variant="destructive" isLoading={isBusy} onClick={() => void remove()} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
