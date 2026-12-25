import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useEffect, useState } from "react";
import type { FeatureSummary } from "../../utils/sdd-status";

const DIALOG_WIDTH = 460;

interface NewFileDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  features: FeatureSummary[];
  defaultFeatureId: string;
  onCreate: (featureId: string, fileName: string) => void;
}

/** Opens a new, unsaved feature file in the editor; saving it creates the file. */
export function NewFileDialog({ isOpen, onOpenChange, features, defaultFeatureId, onCreate }: NewFileDialogProps) {
  const [featureId, setFeatureId] = useState(defaultFeatureId);
  const [fileName, setFileName] = useState("");

  useEffect(() => {
    if (!isOpen) return;
    setFeatureId(defaultFeatureId || features[0]?.id || "");
    setFileName("");
  }, [isOpen, defaultFeatureId, features]);

  const isValid = Boolean(featureId && fileName.trim());
  const create = () => {
    if (!isValid) return;
    onOpenChange(false);
    onCreate(featureId, fileName.trim());
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={DIALOG_WIDTH} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="New feature file"
            subtitle="Opens an empty file; it's written to disk when you save."
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              <Selector
                label="Feature"
                hasSearch
                searchPlaceholder="Search features…"
                emptySearchText="No matching features"
                options={features.map((f) => ({ value: f.id, label: f.id }))}
                value={featureId || undefined}
                onChange={(v) => setFeatureId(v ?? "")}
              />
              <TextInput
                label="File path"
                description="Relative to the feature folder."
                value={fileName}
                onChange={setFileName}
                placeholder="contracts/api.md"
                isRequired
                onEnter={create}
              />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
              <Button label="Open file" variant="primary" isDisabled={!isValid} onClick={create} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
