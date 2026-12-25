import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { useEffect, useRef, useState } from "react";
import { formatError } from "../../api";

interface CreateGroupDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSpecKitRestClient | null;
  onCreated: (groupId: string) => void;
}

const INTEGRATION_KEY_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const COMMON_INTEGRATIONS = [
  { key: "claude", label: "Claude Code" },
  { key: "agy", label: "Antigravity (agy)" },
  { key: "opencode", label: "opencode" },
  { key: "codex", label: "Codex CLI" },
  { key: "gemini", label: "Gemini CLI" },
  { key: "copilot", label: "GitHub Copilot" },
  { key: "cursor-agent", label: "Cursor" },
] as const;

function suggestGroupId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .replace(/-+$/, "")
    .slice(0, 100);
}

function parseCustomIntegrations(raw: string): { keys: string[]; invalid: string | null } {
  const keys: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.trim().toLowerCase();
    if (!cleaned) continue;
    if (!INTEGRATION_KEY_RE.test(cleaned)) {
      return { keys: [], invalid: cleaned };
    }
    keys.push(cleaned);
  }
  return { keys, invalid: null };
}

/**
 * Create a Studio-managed Project Group folder, with an optional toggle to run
 * Spec Kit's standard `specify init` workflow (and install one or more integrations)
 * inside the new group root.
 */
export function CreateGroupDialog({ isOpen, onOpenChange, client, onCreated }: CreateGroupDialogProps) {
  const [name, setName] = useState("");
  const [customId, setCustomId] = useState("");
  const [description, setDescription] = useState("");
  const [shouldInitSpecify, setShouldInitSpecify] = useState(false);
  const [selectedIntegrations, setSelectedIntegrations] = useState<string[]>([]);
  const [customIntegrations, setCustomIntegrations] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdIdPendingInit, setCreatedIdPendingInit] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (error) {
      errorRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [error]);

  const suggestedId = suggestGroupId(name);
  const parsedCustom = parseCustomIntegrations(customIntegrations);
  const allIntegrations = [...new Set([...selectedIntegrations, ...parsedCustom.keys])];
  const hasInvalidCustom = shouldInitSpecify && parsedCustom.invalid !== null;

  const toggleIntegration = (key: string) => {
    setSelectedIntegrations((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const resetAndClose = () => {
    setName("");
    setCustomId("");
    setDescription("");
    setShouldInitSpecify(false);
    setSelectedIntegrations([]);
    setCustomIntegrations("");
    setError(null);
    setCreatedIdPendingInit(null);
    onOpenChange(false);
  };

  const initPayload = () => (allIntegrations.length > 0 ? { integrations: allIntegrations } : {});

  const runInitForGroup = async (groupId: string) => {
    if (!client || hasInvalidCustom) return;
    setError(null);
    setIsBusy(true);
    try {
      await client.initGroupSpecify(groupId, initPayload());
      resetAndClose();
      onCreated(groupId);
    } catch (e) {
      setCreatedIdPendingInit(groupId);
      setError(`Group "${groupId}" was created, but .specify initialization failed: ${formatError(e)}`);
    } finally {
      setIsBusy(false);
    }
  };

  const submit = async () => {
    if (!client || !name.trim() || hasInvalidCustom) return;
    if (createdIdPendingInit) {
      await runInitForGroup(createdIdPendingInit);
      return;
    }
    setError(null);
    setIsBusy(true);
    try {
      const created = await client.createGroup({
        name: name.trim(),
        ...(customId.trim() ? { id: customId.trim() } : suggestedId ? { id: suggestedId } : {}),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      const groupId = created.group.id;
      if (shouldInitSpecify) {
        try {
          await client.initGroupSpecify(groupId, initPayload());
        } catch (initErr) {
          setCreatedIdPendingInit(groupId);
          setError(`Group "${groupId}" was created, but .specify initialization failed: ${formatError(initErr)}`);
          setIsBusy(false);
          return;
        }
      }
      resetAndClose();
      onCreated(groupId);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => (next ? onOpenChange(true) : resetAndClose())}
      width={540}
      padding={5}
      purpose="form"
    >
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="New project group"
            subtitle="Creates a managed group workspace folder where you can link multiple repositories via symlinks."
            onOpenChange={(next) => !next && resetAndClose()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && (
                <Banner
                  ref={errorRef}
                  status="error"
                  title={createdIdPendingInit ? "Initialization failed" : "Cannot create group"}
                  description={error}
                />
              )}
              <TextInput
                label="Group name"
                value={name}
                onChange={setName}
                placeholder="Commerce Platform"
                isRequired
                isDisabled={Boolean(createdIdPendingInit)}
                onEnter={() => void submit()}
              />
              <TextInput
                label="Group ID"
                value={customId}
                onChange={setCustomId}
                placeholder={suggestedId || "commerce-platform"}
                isOptional
                isDisabled={Boolean(createdIdPendingInit)}
                onEnter={() => void submit()}
              />
              <TextInput
                label="Description"
                value={description}
                onChange={setDescription}
                placeholder="Frontend, API service, and shared UI library"
                isOptional
                isDisabled={Boolean(createdIdPendingInit)}
                onEnter={() => void submit()}
              />
              <VStack gap={2}>
                <Switch
                  label="Initialize .specify in group root"
                  value={shouldInitSpecify}
                  onChange={setShouldInitSpecify}
                  isDisabled={Boolean(createdIdPendingInit)}
                />
                <Text type="supporting" color="secondary">
                  Optional: enables group-level constitution, feature specs, and Spaces. You can also initialize
                  this later from the group page.
                </Text>
              </VStack>
              {shouldInitSpecify && (
                <VStack gap={3}>
                  <VStack gap={2}>
                    <Text weight="medium">Spec Kit integrations (optional)</Text>
                    <Text type="supporting" color="secondary">
                      Select one or more coding agent integrations to install into this group root (leave unselected for
                      Spec Kit&apos;s default).
                    </Text>
                    <HStack gap={2} wrap="wrap">
                      {COMMON_INTEGRATIONS.map((item) => {
                        const isSelected = selectedIntegrations.includes(item.key);
                        return (
                          <Button
                            key={item.key}
                            label={item.label}
                            size="sm"
                            variant={isSelected ? "primary" : "secondary"}
                            onClick={() => toggleIntegration(item.key)}
                          />
                        );
                      })}
                    </HStack>
                  </VStack>
                  <TextInput
                    label="Other integration keys"
                    value={customIntegrations}
                    onChange={setCustomIntegrations}
                    placeholder="Comma-separated keys (e.g. windsurf, cline)"
                    isOptional
                    status={
                      hasInvalidCustom
                        ? {
                            type: "error",
                            message: `Invalid integration "${parsedCustom.invalid}". Use lowercase letters, digits, and hyphens separated by commas.`,
                          }
                        : undefined
                    }
                    onEnter={() => void submit()}
                  />
                </VStack>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              {createdIdPendingInit ? (
                <>
                  <Button
                    label="Open group without .specify"
                    variant="secondary"
                    onClick={() => {
                      const id = createdIdPendingInit;
                      resetAndClose();
                      onCreated(id);
                    }}
                  />
                  <Button
                    label="Retry initialization"
                    variant="primary"
                    isLoading={isBusy}
                    isDisabled={hasInvalidCustom}
                    onClick={() => void submit()}
                  />
                </>
              ) : (
                <>
                  <Button label="Cancel" variant="ghost" onClick={resetAndClose} />
                  <Button
                    label="Create group"
                    variant="primary"
                    isLoading={isBusy}
                    isDisabled={!name.trim() || !client || hasInvalidCustom}
                    onClick={() => void submit()}
                  />
                </>
              )}
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
