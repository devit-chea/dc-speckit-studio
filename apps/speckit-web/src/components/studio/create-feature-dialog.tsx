import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Switch } from "@astryxdesign/core/Switch";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useState } from "react";
import { formatError } from "../../api";

interface CreateFeatureDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSpecKitRestClient;
  projectId: string;
  isReadonly: boolean;
  onCreated: (result: unknown, isDryRun: boolean) => void;
  onError: (message: string) => void;
}

export function CreateFeatureDialog({
  isOpen,
  onOpenChange,
  client,
  projectId,
  isReadonly,
  onCreated,
  onError,
}: CreateFeatureDialogProps) {
  const [description, setDescription] = useState("");
  const [shortName, setShortName] = useState("");
  const [isDryRun, setIsDryRun] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const create = async () => {
    if (!description.trim()) return;
    setIsBusy(true);
    try {
      const res = await client.createFeature(projectId, {
        description: description.trim(),
        ...(shortName.trim() ? { short_name: shortName.trim() } : {}),
        dry_run: isDryRun,
      });
      setDescription("");
      setShortName("");
      onOpenChange(false);
      onCreated(res, isDryRun);
    } catch (e) {
      onError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={480} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="New feature"
            subtitle="Creates specs/<number>-<short-name>/ and makes it the active feature."
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              <TextInput
                label="What are you building?"
                value={description}
                onChange={setDescription}
                placeholder="Add OAuth2 login with PKCE"
                isRequired
                onEnter={() => void create()}
              />
              <TextInput
                label="Short name"
                value={shortName}
                onChange={setShortName}
                placeholder="oauth-login"
                isOptional
              />
              <Switch label="Dry run: show paths without creating files" value={isDryRun} onChange={setIsDryRun} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
              <Button
                label={isDryRun ? "Preview" : "Create feature"}
                variant="primary"
                isLoading={isBusy}
                isDisabled={!description.trim() || (!isDryRun && isReadonly)}
                onClick={() => void create()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
