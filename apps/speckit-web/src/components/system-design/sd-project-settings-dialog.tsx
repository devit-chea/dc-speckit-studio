import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import {
  SYSTEM_PROFILES,
  type BrowserSystemDesignClient,
  type SystemProfile,
} from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

export interface EditableSdProjectTarget {
  projectId: string;
  name: string;
  description: string;
  profiles?: SystemProfile[];
}

export interface ProjectSettingsDialogProps {
  isOpen: boolean;
  client: BrowserSystemDesignClient;
  model: EditableSdProjectTarget | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => Promise<void> | void;
}

export function ProjectSettingsDialog({
  isOpen,
  client,
  model,
  onOpenChange,
  onSaved,
}: ProjectSettingsDialogProps) {
  const [name, setName] = useState(model?.name ?? "");
  const [description, setDescription] = useState(model?.description ?? "");
  const [profiles, setProfiles] = useState<SystemProfile[]>(model?.profiles ?? []);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (isOpen && model) {
      setName(model.name);
      setDescription(model.description);
      setProfiles(model.profiles ?? []);
      setError(null);
    }
  }, [isOpen, model]);

  const toggleProfile = (profile: SystemProfile) => {
    setProfiles((prev) =>
      prev.includes(profile) ? prev.filter((p) => p !== profile) : [...prev, profile],
    );
  };

  const handleSave = async () => {
    if (!model || !name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      await client.updateSystemDesignProject(model.projectId, {
        name: name.trim(),
        description: description.trim(),
        profiles,
      });
      await onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  if (!model) return null;

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={560} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Project Settings & System Profiles" onOpenChange={onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="Could not update project" description={error} />}
              <TextInput label="Project Name" width="100%" value={name} onChange={setName} />
              <TextArea label="Description" width="100%" value={description} onChange={setDescription} />
              <VStack gap={1.5} width="100%">
                <Text type="body" weight="semibold">
                  Composable System Profiles
                </Text>
                <Text type="supporting" color="secondary">
                  Select one or more domains to prioritize relevant subtypes, sizing templates, and agent prompts. All
                  cross-domain constructs remain freely usable.
                </Text>
                <HStack gap={1.5} wrap="wrap" width="100%">
                  {SYSTEM_PROFILES.map((p) => {
                    const active = profiles.includes(p.id);
                    return (
                      <Button
                        key={p.id}
                        label={p.label}
                        size="sm"
                        variant={active ? "primary" : "secondary"}
                        onClick={() => toggleProfile(p.id)}
                      />
                    );
                  })}
                </HStack>
              </VStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end" gap={2}>
              <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
              <Button
                label={isBusy ? "Saving…" : "Save Settings"}
                variant="primary"
                isDisabled={!name.trim() || isBusy}
                onClick={() => void handleSave()}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
