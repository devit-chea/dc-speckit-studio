import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserSpecKitRestClient } from "@speckit-studio/client/browser";
import { FolderSearch } from "lucide-react";
import { useState } from "react";
import { formatError } from "../../api";
import { FolderBrowser } from "./folder-browser";
import { canAddProject, describePathCheck } from "./project-path-check";
import { useFolderListing, useProjectPathCheck } from "./use-add-project-folders";

interface AddProjectDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  client: BrowserSpecKitRestClient | null;
  onAdded: (id: string) => void;
}

/**
 * Add a project by browsing the server's folders, choosing one in the host's own folder dialog,
 * or typing a path. The server resolves and checks the path as it changes; Add waits for a pass.
 */
export function AddProjectDialog({ isOpen, onOpenChange, client, onAdded }: AddProjectDialogProps) {
  const [fullPath, setFullPath] = useState("");
  const [customId, setCustomId] = useState("");
  /** The folder shown in the browser; null opens the server's home folder. */
  const [browsePath, setBrowsePath] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const folders = useFolderListing(client, browsePath, isOpen);
  const pathCheck = useProjectPathCheck(client, fullPath, customId);
  const isReady = canAddProject(pathCheck.check);
  const nativePicker = folders.listing?.nativePicker ?? null;

  const close = () => {
    setFullPath("");
    setCustomId("");
    setBrowsePath(null);
    setError(null);
    onOpenChange(false);
  };

  const selectFolder = (folderPath: string) => {
    setBrowsePath(folderPath);
    setFullPath(folderPath);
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

  const register = async () => {
    if (!client || !isReady) return;
    setError(null);
    setIsAdding(true);
    try {
      const res = await client.registerProject(fullPath.trim(), customId.trim() || undefined);
      close();
      onAdded(res.project.id);
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsAdding(false);
    }
  };

  // Enter adds a folder that passed; otherwise it opens the typed folder in the browser.
  const submitPath = () => {
    if (isReady) void register();
    else if (fullPath.trim()) setBrowsePath(fullPath.trim());
  };

  const pathStatus = pathCheck.error ? { type: "error" as const, message: pathCheck.error } : describePathCheck(pathCheck.check);
  const suggestedId = pathCheck.check && pathCheck.check.status !== "invalid" ? pathCheck.check.id : null;

  return (
    <Dialog isOpen={isOpen} onOpenChange={(next) => (next ? onOpenChange(true) : close())} width={640} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="Add project"
            subtitle="Pick a folder that has a .specify directory at its root. Folders are on the machine running speckit-rest."
            onOpenChange={(next) => !next && close()}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && <Banner status="error" title="Cannot add project" description={error} />}
              <FolderBrowser {...folders} onNavigate={selectFolder} />
              <VStack gap={4}>
                <TextInput
                  label="Project path"
                  value={fullPath}
                  onChange={setFullPath}
                  placeholder="/Users/me/repos/my-speckit-project or ~/repos/…"
                  isRequired
                  status={pathStatus}
                  onEnter={submitPath}
                />
                <TextInput
                  label="Project ID"
                  value={customId}
                  onChange={setCustomId}
                  placeholder={suggestedId ?? "Defaults to the folder name"}
                  isOptional
                  onEnter={submitPath}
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
                  label="Add project"
                  variant="primary"
                  isLoading={isAdding}
                  isDisabled={!isReady || pathCheck.isChecking}
                  onClick={() => void register()}
                />
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
