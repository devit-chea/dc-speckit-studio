import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient, GroupMemberInfo, ProjectInfo } from "@speckit-studio/client/browser";
import { FolderSearch } from "lucide-react";
import { useEffect, useState } from "react";
import { formatError } from "../../api";
import { FolderBrowser } from "../shell/folder-browser";
import { useFolderListing } from "../shell/use-add-project-folders";

interface LinkMemberDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSpecKitRestClient | null;
  groupId: string;
  /** Registered projects available for 1-click linking. */
  availableProjects: ProjectInfo[];
  /** Existing member paths already linked into this group (filtered out from quick-pick). */
  linkedPaths: ReadonlySet<string>;
  /** When set, edits/relinks this existing member instead of adding a new one. */
  editingMember?: GroupMemberInfo | null;
  onSaved: () => void;
}

function basenameOf(rawPath: string): string {
  const cleaned = rawPath.replace(/[\\/]+$/, "");
  const parts = cleaned.split(/[\\/]/);
  return parts[parts.length - 1] ?? "";
}

/**
 * Link any local project folder (with or without `.specify`) into a Project Group as a symlink,
 * or relink/rename an existing member. Reuses Studio's FolderBrowser and native folder picker.
 */
export function LinkMemberDialog({
  isOpen,
  onOpenChange,
  client,
  groupId,
  availableProjects,
  linkedPaths,
  editingMember,
  onSaved,
}: LinkMemberDialogProps) {
  const isEditing = Boolean(editingMember);
  const [targetPath, setTargetPath] = useState("");
  const [alias, setAlias] = useState("");
  const [browsePath, setBrowsePath] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (editingMember) {
      setTargetPath(editingMember.path);
      setAlias(editingMember.alias);
      setBrowsePath(null);
      setError(null);
    } else {
      setTargetPath("");
      setAlias("");
      setBrowsePath(null);
      setError(null);
    }
  }, [isOpen, editingMember]);

  const folders = useFolderListing(client, browsePath, isOpen);
  const nativePicker = folders.listing?.nativePicker ?? null;

  const quickPickProjects = availableProjects.filter((p) => !linkedPaths.has(p.path));

  const close = () => {
    setError(null);
    onOpenChange(false);
  };

  const selectFolder = (folderPath: string) => {
    setBrowsePath(folderPath);
    setTargetPath(folderPath);
    if (!alias.trim() || alias === basenameOf(targetPath)) {
      setAlias(basenameOf(folderPath));
    }
  };

  const pickNatively = async () => {
    if (!client) return;
    setError(null);
    setIsPicking(true);
    try {
      const picked = await client.pickFolder(folders.listing?.path);
      if (picked.path) selectFolder(picked.path);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsPicking(false);
    }
  };

  const save = async () => {
    if (!client || !targetPath.trim()) return;
    setError(null);
    setIsSaving(true);
    try {
      if (editingMember) {
        await client.updateGroupMember(groupId, editingMember.alias, {
          ...(alias.trim() && alias.trim() !== editingMember.alias ? { alias: alias.trim() } : {}),
          ...(targetPath.trim() !== editingMember.path ? { path: targetPath.trim() } : {}),
        });
      } else {
        await client.linkGroupMember(groupId, {
          path: targetPath.trim(),
          ...(alias.trim() ? { alias: alias.trim() } : {}),
        });
      }
      close();
      onSaved();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsSaving(false);
    }
  };

  const hasChanges = editingMember
    ? targetPath.trim() !== editingMember.path || (Boolean(alias.trim()) && alias.trim() !== editingMember.alias)
    : Boolean(targetPath.trim());

  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      width={660}
      padding={5}
      purpose="form"
    >
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title={isEditing ? `Edit member "${editingMember?.alias}"` : "Link project folder"}
            subtitle="Choose any local folder (with or without .specify). Studio creates a symlink inside the group root without moving files."
            onOpenChange={(next) => !next && close()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Cannot link folder" description={error} />}

              {!isEditing && quickPickProjects.length > 0 && (
                <VStack gap={2}>
                  <Text type="supporting" color="secondary">
                    Quick-pick from existing Spec Kit projects
                  </Text>
                  <HStack gap={2} wrap="wrap">
                    {quickPickProjects.map((proj) => (
                      <Button
                        key={proj.id}
                        label={proj.id}
                        size="sm"
                        variant={targetPath === proj.path ? "primary" : "secondary"}
                        endContent={<Badge label=".specify" variant="success" />}
                        onClick={() => {
                          setTargetPath(proj.path);
                          setAlias(proj.id);
                        }}
                      />
                    ))}
                  </HStack>
                </VStack>
              )}

              <FolderBrowser {...folders} onNavigate={selectFolder} />

              <VStack gap={3}>
                <TextInput
                  label="Folder path"
                  value={targetPath}
                  onChange={setTargetPath}
                  placeholder="/Users/me/repos/service-or-library or ~/repos/…"
                  isRequired
                  onEnter={() => void save()}
                />
                <TextInput
                  label="Symlink alias inside group"
                  value={alias}
                  onChange={setAlias}
                  placeholder={basenameOf(targetPath) || "Defaults to folder name"}
                  isOptional
                  onEnter={() => void save()}
                />
              </VStack>
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="between" align="center">
              {nativePicker ? (
                <Button
                  label={`Choose in ${nativePicker.label}…`}
                  tooltip="Opens on the computer running speckit-rest"
                  variant="ghost"
                  icon={<Icon icon={FolderSearch} size="sm" />}
                  isLoading={isPicking}
                  onClick={() => void pickNatively()}
                />
              ) : (
                <HStack />
              )}
              <HStack gap={2}>
                <Button label="Cancel" variant="ghost" onClick={close} />
                <Button
                  label={isEditing ? "Save changes" : "Link folder"}
                  variant="primary"
                  isLoading={isSaving}
                  isDisabled={!hasChanges || !client}
                  onClick={() => void save()}
                />
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
