import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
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
import { PageFrame, PanelSection } from "../shell/page-frame";
import { healthLabel } from "./group-nav-item";
import { LinkMemberDialog } from "./link-member-dialog";

interface GroupMembersPanelProps {
  group: GroupInfo;
  client: BrowserSpecKitRestClient;
  availableProjects: ProjectInfo[];
  isReadonly: boolean;
  onRefresh: () => void;
  onOpenMemberProject: (projectId: string) => void;
  onOpenGroupSpecs: () => void;
  onDeleteRequest: () => void;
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

function skillPresentation(skill: GroupSkillInfo): {
  variant: "success" | "warning" | "error";
  badgeLabel: string;
  buttonLabel: string;
  buttonVariant: "primary" | "secondary";
  description: string;
} {
  if (skill.status === "synced") {
    return {
      variant: "success",
      badgeLabel: "Agent skill synced",
      buttonLabel: "Refresh skill",
      buttonVariant: "secondary",
      description:
        "Coding agents automatically learn that linked members are symlinks, how to browse and search safely, and how to inspect shell scripts before running commands.",
    };
  }
  if (skill.status === "missing") {
    return {
      variant: "warning",
      badgeLabel: "Skill missing",
      buttonLabel: "Sync skill",
      buttonVariant: "primary",
      description: skill.message ?? "Managed workspace skill files are missing. Sync to restore them.",
    };
  }
  if (skill.status === "outdated") {
    return {
      variant: "warning",
      badgeLabel: "Skill outdated",
      buttonLabel: "Sync skill",
      buttonVariant: "primary",
      description: skill.message ?? "Managed workspace skill files are out of date. Sync to refresh them.",
    };
  }
  return {
    variant: "error",
    badgeLabel: "Skill error",
    buttonLabel: "Retry sync",
    buttonVariant: "primary",
    description: skill.message ?? "Could not inspect or update managed workspace skill files.",
  };
}

export function GroupMembersPanel({
  group,
  client,
  availableProjects,
  isReadonly,
  onRefresh,
  onOpenMemberProject,
  onOpenGroupSpecs,
  onDeleteRequest,
}: GroupMembersPanelProps) {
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
      setNotice(`Copied ${p}`);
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
      setNotice(`Initialized .specify inside ${group.name}`);
      onRefresh();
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
      setNotice(`Synchronized agent skill for ${group.name}`);
      onRefresh();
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
      onRefresh();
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
      setNotice(`Unlinked "${alias}" (external folder untouched)`);
      onRefresh();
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
      onRefresh();
    } catch (e) {
      setError(formatError(e));
    } finally {
      setIsRenaming(false);
    }
  };

  return (
    <>
      <PageFrame
        title={group.name}
        description={
          group.description
            ? `${group.description} · Managed root: ${group.path}`
            : `Managed virtual monorepo root: ${group.path}`
        }
        titleAccessory={
          <HStack gap={2} align="center">
            <Badge
              label={group.initialized ? "Group .specify active" : "No group .specify"}
              variant={group.initialized ? "success" : "neutral"}
            />
            <Badge
              label={`${group.members.length} linked ${group.members.length === 1 ? "project" : "projects"}`}
              variant="neutral"
            />
          </HStack>
        }
        actions={
          <HStack gap={2} align="center" wrap="wrap">
            <Button
              label="Copy root path"
              variant="ghost"
              size="sm"
              icon={<Icon icon={Copy} size="sm" />}
              onClick={() => void copyPath(group.path)}
            />
            {!isReadonly && (
              <>
                <Button
                  label="Rename"
                  variant="secondary"
                  size="sm"
                  icon={<Icon icon={Pencil} size="sm" />}
                  onClick={() => {
                    setRenameValue(group.name);
                    setDescValue(group.description ?? "");
                    setIsRenameOpen(true);
                  }}
                />
                <Button
                  label="Link folder"
                  variant="primary"
                  size="sm"
                  icon={<Icon icon={FolderPlus} size="sm" />}
                  onClick={() => {
                    setEditingMember(null);
                    setIsLinkOpen(true);
                  }}
                />
                <Button
                  label="Delete group"
                  variant="destructive"
                  size="sm"
                  icon={<Icon icon={Trash2} size="sm" />}
                  onClick={onDeleteRequest}
                />
              </>
            )}
          </HStack>
        }
        notices={
          <>
            {error && <Banner status="error" title="Group action failed" description={error} />}
            {notice && <Banner status="info" title={notice} />}
          </>
        }
      >
        {group.skill && (() => {
          const ui = skillPresentation(group.skill);
          return (
            <PanelSection
              title="Workspace Agent Skill (project-group-workspace)"
              description="Auto-maintained symlink awareness, file browsing, and safe script execution instructions provisioned for coding agents."
            >
              <Card padding={4}>
                <HStack justify="between" align="center" gap={4} wrap="wrap">
                  <VStack gap={1}>
                    <HStack gap={2} align="center" wrap="wrap">
                      <StatusDot variant={ui.variant} label={ui.badgeLabel} />
                      <Badge label={ui.badgeLabel} variant={ui.variant} />
                      <Badge label={`v${group.skill.version}`} variant="neutral" />
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {ui.description}
                    </Text>
                  </VStack>
                  <Button
                    label={ui.buttonLabel}
                    variant={ui.buttonVariant}
                    size="sm"
                    icon={<Icon icon={RefreshCw} size="sm" />}
                    isLoading={isSyncingSkill}
                    isDisabled={isReadonly}
                    onClick={() => void handleSyncSkill()}
                  />
                </HStack>
              </Card>
            </PanelSection>
          );
        })()}

        <PanelSection
          title="Group-level Spec Kit (.specify)"
          description="Optional specification workspace owned directly by this group root, independent of member project specs."
        >
          <Card padding={4}>
            <HStack justify="between" align="center" gap={4} wrap="wrap">
              <VStack gap={1}>
                <HStack gap={2} align="center">
                  <StatusDot
                    variant={group.initialized ? "success" : "neutral"}
                    label={group.initialized ? "Initialized" : "Not initialized"}
                  />
                  <Text weight="semibold">
                    {group.initialized ? "Group .specify workspace is enabled" : "Group .specify is not initialized yet"}
                  </Text>
                </HStack>
                <Text type="supporting" color="secondary">
                  {group.initialized
                    ? "Use Spaces in this group to manage cross-project specifications."
                    : "Initialize .specify in this group root using Spec Kit's standard workflow whenever you want cross-project specifications."}
                </Text>
              </VStack>
              {group.initialized ? (
                <Button label="Open group specs" variant="secondary" onClick={onOpenGroupSpecs} />
              ) : (
                <Button
                  label="Initialize .specify"
                  variant="primary"
                  icon={<Icon icon={Sparkles} size="sm" />}
                  isLoading={isInitializing}
                  isDisabled={isReadonly}
                  onClick={() => void handleInitSpecify()}
                />
              )}
            </HStack>
          </Card>
        </PanelSection>

        <PanelSection
          title="Linked member projects"
          description="Each linked folder appears as a subdirectory symlink inside the group root so agents can inspect and edit all linked repositories together."
        >
          {group.members.length === 0 ? (
            <EmptyState
              title="No linked projects yet"
              description="Link any local project folder (with or without .specify) to mount it as a symlink inside this group workspace."
              actions={
                !isReadonly && (
                  <Button
                    label="Link folder"
                    variant="primary"
                    icon={<Icon icon={FolderPlus} size="sm" />}
                    onClick={() => {
                      setEditingMember(null);
                      setIsLinkOpen(true);
                    }}
                  />
                )
              }
            />
          ) : (
            <VStack gap={3}>
              {group.members.map((member) => {
                const isUnhealthy = member.health !== "healthy";
                const canRepair = member.health === "missing_link" || member.health === "drifted_link";
                const isMemberBusy = busyAlias === member.alias;
                return (
                  <Card key={member.alias} padding={4}>
                    <HStack justify="between" align="center" gap={4} wrap="wrap">
                      <VStack gap={1}>
                        <HStack gap={2} align="center" wrap="wrap">
                          <StatusDot variant={statusDotVariant(member.health)} label={healthLabel(member.health)} />
                          <Text weight="semibold">{member.alias}</Text>
                          <Badge label={healthLabel(member.health)} variant={badgeVariant(member.health)} />
                          <Badge
                            label={member.hasSpecify ? "Has .specify" : "Code folder (no .specify)"}
                            variant={member.hasSpecify ? "success" : "neutral"}
                          />
                        </HStack>
                        <Text type="supporting" color="secondary">
                          <Code>{member.path}</Code>
                        </Text>
                        {isUnhealthy && member.healthMessage && (
                          <Text type="supporting" color="secondary">
                            {member.healthMessage}
                          </Text>
                        )}
                      </VStack>

                      <HStack gap={2} align="center" wrap="wrap">
                        {member.projectId && !isUnhealthy && (
                          <Button
                            label="Open project specs"
                            variant="secondary"
                            size="sm"
                            icon={<Icon icon={ExternalLink} size="sm" />}
                            onClick={() => onOpenMemberProject(member.projectId!)}
                          />
                        )}
                        {canRepair && !isReadonly && (
                          <Button
                            label="Repair link"
                            variant="primary"
                            size="sm"
                            icon={<Icon icon={Wrench} size="sm" />}
                            isLoading={isMemberBusy}
                            onClick={() => void handleRepair(member.alias)}
                          />
                        )}
                        {!isReadonly && (
                          <>
                            <Button
                              label={member.health === "broken_target" ? "Relink" : "Edit"}
                              variant="secondary"
                              size="sm"
                              icon={<Icon icon={Pencil} size="sm" />}
                              isDisabled={isMemberBusy}
                              onClick={() => {
                                setEditingMember(member);
                                setIsLinkOpen(true);
                              }}
                            />
                            <Button
                              label="Unlink"
                              variant="ghost"
                              size="sm"
                              icon={<Icon icon={Unlink} size="sm" />}
                              isLoading={isMemberBusy}
                              onClick={() => void handleUnlink(member.alias)}
                            />
                          </>
                        )}
                      </HStack>
                    </HStack>
                  </Card>
                );
              })}
            </VStack>
          )}
        </PanelSection>
      </PageFrame>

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
        onSaved={onRefresh}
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
