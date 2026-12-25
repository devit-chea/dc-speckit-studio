import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  DEPLOYMENT_NODE_KIND_CATALOG,
  SCALING_MODE_CATALOG,
  type CanonicalSystemDesignDocument,
  type DeploymentNodeKind,
  type ScalingMode,
  type SystemDesignMutationOp,
} from "@speckit-studio/client/browser";
import { useEffect, useState } from "react";
import { formatError } from "../../api";

export interface ManageDeploymentDialogProps {
  isOpen: boolean;
  model: CanonicalSystemDesignDocument;
  initialElementId?: string | null;
  onOpenChange: (open: boolean) => void;
  onApplyOperations: (
    ops: SystemDesignMutationOp[],
    opts?: { label?: string; confirmDestructive?: boolean },
  ) => Promise<unknown>;
}

export function ManageDeploymentDialog({
  isOpen,
  model,
  initialElementId,
  onOpenChange,
  onApplyOperations,
}: ManageDeploymentDialogProps) {
  const [nodeName, setNodeName] = useState("");
  const [nodeKind, setNodeKind] = useState<DeploymentNodeKind>("on_prem_datacenter");
  const [environment, setEnvironment] = useState("production");
  const [parentNodeId, setParentNodeId] = useState<string>("");
  const [technology, setTechnology] = useState("");

  const [placeElementId, setPlaceElementId] = useState<string>(initialElementId ?? "");
  const [placeNodeId, setPlaceNodeId] = useState<string>("");
  const [replicas, setReplicas] = useState("2");
  const [scalingMode, setScalingMode] = useState<ScalingMode>("active_active");
  const [redundancyNote, setRedundancyNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPlaceElementId(initialElementId ?? model.elements.find((e) => e.kind === "container")?.id ?? "");
      setPlaceNodeId(model.deploymentNodes[0]?.id ?? "");
      setError(null);
    }
  }, [isOpen, initialElementId, model.elements, model.deploymentNodes]);

  const handleCreateNode = async () => {
    if (!nodeName.trim()) return;
    setIsBusy(true);
    setError(null);
    try {
      const key =
        nodeName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_+|_+$/g, "")
          .slice(0, 48) || `dn_${Date.now().toString(36)}`;
      await onApplyOperations(
        [
          {
            op: "create_deployment_node",
            key,
            name: nodeName.trim(),
            nodeKind,
            environment: environment.trim() || "production",
            parentNodeKeyOrId: parentNodeId || null,
            technology: technology.trim(),
          },
        ],
        { label: `Add deployment node ${nodeName.trim()}` },
      );
      setNodeName("");
      setTechnology("");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleUpsertPlacement = async () => {
    if (!placeElementId || !placeNodeId) return;
    setIsBusy(true);
    setError(null);
    try {
      await onApplyOperations(
        [
          {
            op: "upsert_deployment_placement",
            deploymentNodeKeyOrId: placeNodeId,
            elementKeyOrId: placeElementId,
            replicas: Math.max(0, Number(replicas) || 1),
            scalingMode,
            redundancyNote: redundancyNote.trim(),
          },
        ],
        { label: "Assign deployment placement" },
      );
      setRedundancyNote("");
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeletePlacement = async (dnId: string, elId: string) => {
    setIsBusy(true);
    setError(null);
    try {
      await onApplyOperations(
        [{ op: "delete_deployment_placement", deploymentNodeKeyOrId: dnId, elementKeyOrId: elId }],
        { label: "Remove deployment placement", confirmDestructive: true },
      );
    } catch (err) {
      setError(formatError(err));
    } finally {
      setIsBusy(false);
    }
  };

  const elName = (id: string) => model.elements.find((e) => e.id === id)?.name ?? id;
  const dnName = (id: string) => model.deploymentNodes.find((n) => n.id === id)?.name ?? id;

  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={620} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Deployment Nodes & Placements" onOpenChange={onOpenChange} />}
        content={
          <LayoutContent>
            <VStack gap={4} width="100%">
              {error && <Banner status="error" title="Deployment update failed" description={error} />}

              <VStack gap={2} width="100%">
                <Text type="body" weight="semibold">
                  Create Deployment Node
                </Text>
                <TextInput
                  label="Node Name"
                  size="sm"
                  width="100%"
                  value={nodeName}
                  onChange={setNodeName}
                  placeholder="e.g., Bank Private DC, Field iOS Device, AWS us-east-1 EKS"
                />
                <HStack gap={2} wrap="wrap" width="100%">
                  <Selector
                    label="Node Kind"
                    size="sm"
                    options={DEPLOYMENT_NODE_KIND_CATALOG.map((d) => ({
                      value: d.value,
                      label: `${d.label} (${d.category})`,
                    }))}
                    value={nodeKind}
                    onChange={(v) => typeof v === "string" && setNodeKind(v as DeploymentNodeKind)}
                  />
                  <TextInput
                    label="Environment"
                    size="sm"
                    value={environment}
                    onChange={setEnvironment}
                    placeholder="production"
                  />
                </HStack>
                <HStack gap={2} wrap="wrap" width="100%">
                  <Selector
                    label="Parent Node (optional)"
                    size="sm"
                    options={[
                      { value: "", label: "Top-level (no parent)" },
                      ...model.deploymentNodes.map((n) => ({
                        value: n.id,
                        label: `${n.name} (${n.nodeKind})`,
                      })),
                    ]}
                    value={parentNodeId}
                    onChange={(v) => typeof v === "string" && setParentNodeId(v)}
                  />
                  <TextInput
                    label="Technology / Spec"
                    size="sm"
                    value={technology}
                    onChange={setTechnology}
                    placeholder="e.g., RHEL 9 HA, iOS 18, AWS EKS"
                  />
                </HStack>
                <HStack justify="end" width="100%">
                  <Button
                    label="Add Deployment Node"
                    size="sm"
                    variant="primary"
                    isDisabled={!nodeName.trim() || isBusy}
                    onClick={() => void handleCreateNode()}
                  />
                </HStack>
              </VStack>

              <Divider />

              <VStack gap={2} width="100%">
                <Text type="body" weight="semibold">
                  Place Element on Deployment Node
                </Text>
                {model.deploymentNodes.length === 0 ? (
                  <Text type="supporting" color="secondary">
                    Create at least one deployment node above before placing architecture elements.
                  </Text>
                ) : (
                  <>
                    <HStack gap={2} wrap="wrap" width="100%">
                      <Selector
                        label="Element"
                        size="sm"
                        options={model.elements.map((e) => ({
                          value: e.id,
                          label: `${e.name} (${e.kind})`,
                        }))}
                        value={placeElementId}
                        onChange={(v) => typeof v === "string" && setPlaceElementId(v)}
                      />
                      <Selector
                        label="Target Deployment Node"
                        size="sm"
                        options={model.deploymentNodes.map((n) => ({
                          value: n.id,
                          label: `${n.name} [${n.environment}]`,
                        }))}
                        value={placeNodeId}
                        onChange={(v) => typeof v === "string" && setPlaceNodeId(v)}
                      />
                    </HStack>
                    <HStack gap={2} wrap="wrap" width="100%">
                      <Selector
                        label="Scaling / Distribution Mode"
                        size="sm"
                        options={SCALING_MODE_CATALOG.map((s) => ({
                          value: s.value,
                          label: s.label,
                        }))}
                        value={scalingMode}
                        onChange={(v) => typeof v === "string" && setScalingMode(v as ScalingMode)}
                      />
                      <TextInput label="Replicas" size="sm" value={replicas} onChange={setReplicas} />
                      <TextInput
                        label="Redundancy Note"
                        size="sm"
                        value={redundancyNote}
                        onChange={setRedundancyNote}
                        placeholder="e.g., Active-Passive across 2 halls"
                      />
                    </HStack>
                    <HStack justify="end" width="100%">
                      <Button
                        label="Assign Placement"
                        size="sm"
                        variant="secondary"
                        isDisabled={!placeElementId || !placeNodeId || isBusy}
                        onClick={() => void handleUpsertPlacement()}
                      />
                    </HStack>
                  </>
                )}
              </VStack>

              {model.deploymentPlacements.length > 0 && (
                <>
                  <Divider />
                  <VStack gap={1.5} width="100%">
                    <Text type="supporting" weight="semibold">
                      Active Placements ({model.deploymentPlacements.length})
                    </Text>
                    {model.deploymentPlacements.map((p) => (
                      <Card key={p.id} padding={2}>
                        <HStack justify="between" align="center" width="100%" gap={2}>
                          <HStack gap={1.5} align="center" wrap="wrap">
                            <Text type="supporting" weight="semibold">
                              {elName(p.elementId)}
                            </Text>
                            <Text type="supporting" color="secondary">
                              on {dnName(p.deploymentNodeId)}
                            </Text>
                            <Token label={`x${p.replicas} · ${p.scalingMode}`} size="sm" color="default" />
                          </HStack>
                          <Button
                            label="Remove"
                            size="sm"
                            variant="ghost"
                            isDisabled={isBusy}
                            onClick={() => void handleDeletePlacement(p.deploymentNodeId, p.elementId)}
                          />
                        </HStack>
                      </Card>
                    ))}
                  </VStack>
                </>
              )}
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="end">
              <Button label="Done" variant="primary" onClick={() => onOpenChange(false)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
