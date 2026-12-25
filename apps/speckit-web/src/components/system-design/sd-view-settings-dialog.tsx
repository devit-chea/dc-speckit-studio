import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  ArchitectureViewDocument,
  BrowserSystemDesignClient,
  CanonicalSystemDesignDocument,
  ViewType,
} from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

export interface SdViewSettingsDialogProps {
  isOpen: boolean;
  mode: "create" | "edit";
  client: BrowserSystemDesignClient;
  model: CanonicalSystemDesignDocument;
  activeView: ArchitectureViewDocument | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (selectViewId?: string) => Promise<void>;
}

export function SdViewSettingsDialog({
  isOpen,
  mode,
  client,
  model,
  activeView,
  onOpenChange,
  onSaved,
}: SdViewSettingsDialogProps) {
  const [name, setName] = useState("");
  const [viewType, setViewType] = useState<ViewType>("container");
  const [scopeElementId, setScopeElementId] = useState<string>("");
  const [boundedContextId, setBoundedContextId] = useState<string>("");
  const [flowId, setFlowId] = useState<string>("");
  const [selectedElementIds, setSelectedElementIds] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setConfirmDelete(false);
    if (mode === "edit" && activeView) {
      setName(activeView.name);
      setViewType(activeView.viewType);
      setScopeElementId(activeView.scopeElementId ?? "");
      setBoundedContextId(activeView.boundedContextId ?? "");
      setFlowId(activeView.flowId ?? "");
      setSelectedElementIds(
        activeView.nodes.filter((n) => n.elementId).map((n) => n.elementId!),
      );
    } else {
      setName("");
      setViewType("container");
      setScopeElementId("");
      setBoundedContextId("");
      setFlowId("");
      setSelectedElementIds([]);
    }
  }, [isOpen, mode, activeView]);

  const toggleElement = (id: string) => {
    setSelectedElementIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async () => {
    if (!name.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      if (mode === "create") {
        const res = await client.createSystemDesignView(model.projectId, {
          name: name.trim(),
          viewType,
          scopeElementId: scopeElementId || null,
          boundedContextId: boundedContextId || null,
          flowId: flowId || null,
          ...(selectedElementIds.length > 0 ? { includeElementIds: selectedElementIds } : {}),
        });
        await onSaved(res.view.id);
      } else if (activeView) {
        const existingPos = new Map(
          activeView.nodes.filter((n) => n.elementId).map((n) => [n.elementId!, n]),
        );
        const nodes =
          selectedElementIds.length > 0
            ? selectedElementIds.map((elId, idx) => {
                const prev = existingPos.get(elId);
                return prev
                  ? prev
                  : {
                      targetKind: "element" as const,
                      elementId: elId,
                      deploymentNodeId: null,
                      x: (idx % 4) * 384 + 64,
                      y: Math.floor(idx / 4) * 320 + 64,
                      width: null,
                      height: null,
                      isCollapsed: false,
                    };
              })
            : activeView.nodes.filter((n) => n.targetKind === "deployment_node");
        await client.saveSystemDesignView(model.projectId, activeView.id, {
          name: name.trim(),
          scopeElementId: scopeElementId || null,
          boundedContextId: boundedContextId || null,
          flowId: flowId || null,
          nodes,
        });
        await onSaved(activeView.id);
      }
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDuplicate = async () => {
    if (!activeView) return;
    setIsBusy(true);
    setError(null);
    try {
      const dup = await client.duplicateSystemDesignView(
        model.projectId,
        activeView.id,
        `${activeView.name} (Copy)`,
      );
      await onSaved(dup.view.id);
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!activeView) return;
    setIsBusy(true);
    setError(null);
    try {
      await client.deleteSystemDesignView(model.projectId, activeView.id);
      const fallback = model.views.find((v) => v.id !== activeView.id)?.id;
      await onSaved(fallback);
      onOpenChange(false);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const scopeCandidates = model.elements.filter((e) => e.kind === "system" || e.kind === "container");

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={540} padding={5}>
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title={mode === "create" ? "New Architecture View" : `Manage View: ${activeView?.name ?? ""}`}
            onOpenChange={onOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={3} width="100%">
              {error && <Banner status="error" title="View action failed" description={error} />}
              <TextInput
                label="View Name"
                width="100%"
                value={name}
                onChange={setName}
                placeholder="e.g., Identity Server Components (L3)"
              />
              {mode === "create" && (
                <Selector
                  label="View Type"
                  size="sm"
                  options={[
                    { value: "context", label: "System Context (L1)" },
                    { value: "container", label: "Container (L2)" },
                    { value: "component", label: "Component (L3)" },
                    { value: "deployment", label: "Deployment Topology" },
                    { value: "flow", label: "Runtime Flow" },
                    { value: "custom", label: "Custom Scoped View" },
                  ]}
                  value={viewType}
                  onChange={(v) => typeof v === "string" && setViewType(v as ViewType)}
                />
              )}

              {(viewType === "container" || viewType === "component" || viewType === "custom") &&
                scopeCandidates.length > 0 && (
                  <Selector
                    label="Scope Element (optional)"
                    size="sm"
                    options={[
                      { value: "", label: "All matching elements (unscoped)" },
                      ...scopeCandidates.map((e) => ({
                        value: e.id,
                        label: `${e.name} (${e.kind})`,
                      })),
                    ]}
                    value={scopeElementId}
                    onChange={(v) => typeof v === "string" && setScopeElementId(v)}
                  />
                )}

              {model.boundedContexts.length > 0 && (
                <Selector
                  label="Bounded Context Scope (optional)"
                  size="sm"
                  options={[
                    { value: "", label: "All bounded contexts" },
                    ...model.boundedContexts.map((bc) => ({ value: bc.id, label: bc.name })),
                  ]}
                  value={boundedContextId}
                  onChange={(v) => typeof v === "string" && setBoundedContextId(v)}
                />
              )}

              {viewType === "flow" && model.runtimeFlows.length > 0 && (
                <Selector
                  label="Runtime Flow"
                  size="sm"
                  options={[
                    { value: "", label: "Select a runtime flow…" },
                    ...model.runtimeFlows.map((fl) => ({ value: fl.id, label: fl.name })),
                  ]}
                  value={flowId}
                  onChange={(v) => typeof v === "string" && setFlowId(v)}
                />
              )}

              {model.elements.length > 0 && (
                <VStack gap={1} width="100%">
                  <Text type="supporting" weight="semibold">
                    Explicit Elements Included ({selectedElementIds.length} selected; leave empty to use automatic view scope)
                  </Text>
                  <HStack gap={1} wrap="wrap" width="100%">
                    {model.elements.slice(0, 40).map((el) => {
                      const active = selectedElementIds.includes(el.id);
                      return (
                        <Button
                          key={el.id}
                          label={el.name}
                          size="sm"
                          variant={active ? "primary" : "ghost"}
                          onClick={() => toggleElement(el.id)}
                        />
                      );
                    })}
                  </HStack>
                </VStack>
              )}

              {mode === "edit" && activeView && model.views.length > 1 && confirmDelete && (
                <Banner
                  status="warning"
                  title={`Delete view "${activeView.name}"?`}
                  description="Deleting this view removes only the diagram projection; canonical elements and relationships remain intact."
                  endContent={
                    <Button
                      label="Confirm Delete View"
                      size="sm"
                      variant="destructive"
                      isDisabled={isBusy}
                      onClick={() => void handleDelete()}
                    />
                  }
                />
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="between" align="center" width="100%" wrap="wrap" gap={2}>
              <HStack gap={1.5}>
                {mode === "edit" && activeView && (
                  <>
                    <Button
                      label="Duplicate"
                      size="sm"
                      variant="secondary"
                      isDisabled={isBusy}
                      onClick={() => void handleDuplicate()}
                    />
                    {model.views.length > 1 && !confirmDelete && (
                      <Button
                        label="Delete View"
                        size="sm"
                        variant="ghost"
                        isDisabled={isBusy}
                        onClick={() => setConfirmDelete(true)}
                      />
                    )}
                  </>
                )}
              </HStack>
              <HStack gap={2}>
                <Button label="Cancel" variant="ghost" onClick={() => onOpenChange(false)} />
                <Button
                  label={isBusy ? "Saving…" : mode === "create" ? "Create View" : "Save View"}
                  variant="primary"
                  isDisabled={!name.trim() || isBusy}
                  onClick={() => void handleSubmit()}
                />
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
