import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Tooltip } from "@astryxdesign/core/Tooltip";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserSpecKitRestClient,
  GroupInfo,
  GroupMemberInfo,
  GroupSkillInfo,
  ProjectInfo,
} from "@speckit-studio/client/browser";
import {
  Copy,
  ExternalLink,
  FolderPlus,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  Unlink,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { formatError } from "../../api";
import { healthLabel } from "./group-nav-item";
import { LinkMemberDialog } from "./link-member-dialog";

export interface GroupCanvasContext {
  group: GroupInfo;
  availableProjects: ProjectInfo[];
  onRefreshGroup: () => void;
  onOpenMemberProject: (projectId: string) => void;
  onDeleteRequest: () => void;
}

interface GroupMembersCanvasTabProps extends GroupCanvasContext {
  client: BrowserSpecKitRestClient;
  isReadonly: boolean;
}

function statusDotVariant(health: GroupMemberInfo["health"]): "success" | "warning" | "error" {
  if (health === "healthy") return "success";
  if (health === "missing_link" || health === "drifted_link") return "warning";
  return "error";
}

function badgeVariant(health: GroupMemberInfo["health"]): "success" | "warning" | "error" {
  if (health === "healthy") return "success";
  if (health === "missing_link" || health === "drifted_link") return "warning";
  return "error";
}

function compactSkillPresentation(skill: GroupSkillInfo): {
  variant: "success" | "warning" | "error";
  badgeLabel: string;
  buttonLabel: string;
  buttonVariant: "primary" | "secondary";
} {
  if (skill.status === "synced") {
    return { variant: "success", badgeLabel: "Agent skill synced", buttonLabel: "Refresh skill", buttonVariant: "secondary" };
  }
  if (skill.status === "missing") {
    return { variant: "warning", badgeLabel: "Skill missing", buttonLabel: "Sync skill", buttonVariant: "primary" };
  }
  if (skill.status === "outdated") {
    return { variant: "warning", badgeLabel: "Skill outdated", buttonLabel: "Sync skill", buttonVariant: "primary" };
  }
  return { variant: "error", badgeLabel: "Skill error", buttonLabel: "Retry sync", buttonVariant: "primary" };
}

/**
 * Compact right-panel Members tab shown inside SpecCanvas whenever a Project Group is active.
 * Keeps member linking, link health recovery, `.specify` init, rename, and delete right beside the chat.
 */
export function GroupMembersCanvasTab({
  group,
  client,
  availableProjects,
  isReadonly,
  onRefreshGroup,
  onOpenMemberProject,
  onDeleteRequest,
}: GroupMembersCanvasTabProps) {
  const [isLinkOpen, setIsLinkOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<GroupMemberInfo | null>(null);
  const [isRenameOpen, setIsRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState(group.name);
  const [descValue, setDescValue] = useState(group.description ?? "");
  const [isRenaming, setIsRenaming] = useState(false);
  const [isInitializing, setIsInitializing] = useState(false);
  const [isSyncingSkill, setIsSyncingSkill] = useState(false);
  const [busyAlias, setBusyAlias] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const linkedPaths = new Set(group.members.map((m) => m.path));

  const copyPath = async (p: string) => {
    try {
      await navigator.clipboard.writeText(p);
      setNotice("Copied group path");
    } catch {
      setNotice(p);
    }
  };

  const handleInitSpecify = async () => {
    setError(null);
    setNotice(null);
    setIsInitializing(true);
    try {
      await client.initGroupSpecify(group.id);
      setNotice("Initialized .specify in group root");
      onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsInitializing(false);
    }
  };

  const handleSyncSkill = async () => {
    setError(null);
    setNotice(null);
    setIsSyncingSkill(true);
    try {
      await client.syncGroupSkill(group.id);
      setNotice("Synchronized group agent skill");
      onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsSyncingSkill(false);
    }
  };

  const handleRepair = async (alias: string) => {
    setError(null);
    setNotice(null);
    setBusyAlias(alias);
    try {
      await client.repairGroupMember(group.id, alias);
      setNotice(`Repaired symlink "${alias}"`);
      onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setBusyAlias(null);
    }
  };

  const handleUnlink = async (alias: string) => {
    setError(null);
    setNotice(null);
    setBusyAlias(alias);
    try {
      await client.unlinkGroupMember(group.id, alias);
      setNotice(`Unlinked "${alias}"`);
      onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setBusyAlias(null);
    }
  };

  const handleRename = async () => {
    if (!renameValue.trim()) return;
    setError(null);
    setIsRenaming(true);
    try {
      await client.updateGroup(group.id, {
        name: renameValue.trim(),
        description: descValue.trim() ? descValue.trim() : null,
      });
      setIsRenameOpen(false);
      onRefreshGroup();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsRenaming(false);
    }
  };

  return (
    <>
      <VStack gap={4}>
        {error && <Banner status="error" title="Group action failed" description={error} />}
        {notice && <Banner status="info" title={notice} />}

        <Card variant="muted" padding={3}>
          <VStack gap={2}>
            <HStack justify="between" align="center" gap={2}>
              <Text weight="semibold" maxLines={1}>
                {group.name}
              </Text>
              <HStack gap={1} align="center">
                <IconButton
                  label="Copy group root path"
                  tooltip={group.path}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Copy} size="xsm" />}
                  onClick={() => void copyPath(group.path)}
                />
                {!isReadonly && (
                  <>
                    <IconButton
                      label="Rename group"
                      tooltip="Rename group"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={Pencil} size="xsm" />}
                      onClick={() => {
                        setRenameValue(group.name);
                        setDescValue(group.description ?? "");
                        setIsRenameOpen(true);
                      }}
                    />
                    <IconButton
                      label="Delete group"
                      tooltip="Delete group"
                      size="sm"
                      variant="ghost"
                      icon={<Icon icon={Trash2} size="xsm" />}
                      onClick={onDeleteRequest}
                    />
                  </>
                )}
              </HStack>
            </HStack>
            {group.description && (
              <Text type="supporting" color="secondary">
                {group.description}
              </Text>
            )}
            <HStack gap={2} align="center" wrap="wrap">
              <Badge
                label={group.initialized ? ".specify active" : "No .specify"}
                variant={group.initialized ? "success" : "neutral"}
              />
              {!group.initialized && !isReadonly && (
                <Button
                  label="Initialize .specify"
                  size="sm"
                  variant="secondary"
                  icon={<Icon icon={Sparkles} size="xsm" />}
                  isLoading={isInitializing}
                  onClick={() => void handleInitSpecify()}
                />
              )}
            </HStack>
            {group.skill && (() => {
              const ui = compactSkillPresentation(group.skill);
              return (
                <VStack gap={1.5}>
                  <HStack justify="between" align="center" gap={2} wrap="wrap">
                    <HStack gap={1.5} align="center">
                      <StatusDot variant={ui.variant} label={ui.badgeLabel} />
                      <Badge label={ui.badgeLabel} variant={ui.variant} />
                    </HStack>
                    <Button
                      label={ui.buttonLabel}
                      size="sm"
                      variant={ui.buttonVariant}
                      icon={<Icon icon={RefreshCw} size="xsm" />}
                      isLoading={isSyncingSkill}
                      isDisabled={isReadonly}
                      onClick={() => void handleSyncSkill()}
                    />
                  </HStack>
                  {group.skill.message && (
                    <Text type="supporting" color="secondary">
                      {group.skill.message}
                    </Text>
                  )}
                </VStack>
              );
            })()}
          </VStack>
        </Card>

        <HStack justify="between" align="center" gap={2}>
          <Text weight="semibold">Linked folders ({group.members.length})</Text>
          {!isReadonly && (
            <Button
              label="Link folder"
              size="sm"
              variant="primary"
              icon={<Icon icon={FolderPlus} size="xsm" />}
              onClick={() => {
                setEditingMember(null);
                setIsLinkOpen(true);
              }}
            />
          )}
        </HStack>

        {group.members.length === 0 ? (
          <EmptyState
            isCompact
            title="No linked folders yet"
            description="Link local folders (with or without .specify) so agents can edit them together."
          />
        ) : (
          <VStack gap={2}>
            {group.members.map((member) => {
              const isUnhealthy = member.health !== "healthy";
              const canRepair = member.health === "missing_link" || member.health === "drifted_link";
              const isMemberBusy = busyAlias === member.alias;
              return (
                <Card key={member.alias} padding={3}>
                  <VStack gap={2}>
                    <HStack justify="between" align="center" gap={2}>
                      <HStack gap={1.5} align="center" wrap="wrap">
                        <StatusDot variant={statusDotVariant(member.health)} label={healthLabel(member.health)} />
                        <Text weight="semibold" maxLines={1}>
                          {member.alias}
                        </Text>
                      </HStack>
                      <HStack gap={1} align="center">
                        {isUnhealthy ? (
                          <Badge label={healthLabel(member.health)} variant={badgeVariant(member.health)} />
                        ) : (
                          <Badge
                            label={member.hasSpecify ? "spec" : "folder"}
                            variant={member.hasSpecify ? "success" : "neutral"}
                          />
                        )}
                      </HStack>
                    </HStack>

                    <Tooltip content={member.path}>
                      <Text type="supporting" color="secondary" maxLines={1}>
                        {member.path}
                      </Text>
                    </Tooltip>

                    {isUnhealthy && member.healthMessage && (
                      <Text type="supporting" color="secondary">
                        {member.healthMessage}
                      </Text>
                    )}

                    <HStack gap={1.5} align="center" wrap="wrap">
                      {member.projectId && !isUnhealthy && (
                        <Button
                          label="Open"
                          size="sm"
                          variant="secondary"
                          icon={<Icon icon={ExternalLink} size="xsm" />}
                          onClick={() => onOpenMemberProject(member.projectId!)}
                        />
                      )}
                      {canRepair && !isReadonly && (
                        <Button
                          label="Repair"
                          size="sm"
                          variant="primary"
                          icon={<Icon icon={Wrench} size="xsm" />}
                          isLoading={isMemberBusy}
                          onClick={() => void handleRepair(member.alias)}
                        />
                      )}
                      {!isReadonly && (
                        <>
                          <Button
                            label={member.health === "broken_target" ? "Relink" : "Edit"}
                            size="sm"
                            variant="ghost"
                            icon={<Icon icon={Pencil} size="xsm" />}
                            isDisabled={isMemberBusy}
                            onClick={() => {
                              setEditingMember(member);
                              setIsLinkOpen(true);
                            }}
                          />
                          <Button
                            label="Unlink"
                            size="sm"
                            variant="ghost"
                            icon={<Icon icon={Unlink} size="xsm" />}
                            isLoading={isMemberBusy}
                            onClick={() => void handleUnlink(member.alias)}
                          />
                        </>
                      )}
                    </HStack>
                  </VStack>
                </Card>
              );
            })}
          </VStack>
        )}
      </VStack>

      <LinkMemberDialog
        isOpen={isLinkOpen}
        onOpenChange={(open) => {
          setIsLinkOpen(open);
          if (!open) setEditingMember(null);
        }}
        client={client}
        groupId={group.id}
        availableProjects={availableProjects}
        linkedPaths={linkedPaths}
        editingMember={editingMember}
        onSaved={onRefreshGroup}
      />

      <Dialog isOpen={isRenameOpen} onOpenChange={setIsRenameOpen} width={480} padding={5} purpose="form">
        <Layout
          defaultHasDividers
          header={<DialogHeader title={`Rename "${group.name}"`} onOpenChange={setIsRenameOpen} />}
          content={
            <LayoutContent>
              <VStack gap={4}>
                <TextInput
                  label="Group name"
                  value={renameValue}
                  onChange={setRenameValue}
                  isRequired
                  onEnter={() => void handleRename()}
                />
                <TextInput
                  label="Description"
                  value={descValue}
                  onChange={setDescValue}
                  isOptional
                  onEnter={() => void handleRename()}
                />
              </VStack>
            </LayoutContent>
          }
          footer={
            <LayoutFooter>
              <HStack gap={2} justify="end">
                <Button label="Cancel" variant="ghost" onClick={() => setIsRenameOpen(false)} />
                <Button
                  label="Save"
                  variant="primary"
                  isLoading={isRenaming}
                  isDisabled={!renameValue.trim()}
                  onClick={() => void handleRename()}
                />
              </HStack>
            </LayoutFooter>
          }
        />
      </Dialog>
    </>
  );
}
