import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Divider } from "@astryxdesign/core/Divider";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Layout, LayoutContent, LayoutFooter } from "@astryxdesign/core/Layout";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  ArrowRight,
  FileCode2,
  FolderOpen,
  Play,
  Plus,
  Save,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  type AgentSkillConfig,
  renderSkillMarkdown,
  type SkillActivationMode,
  type SkillFormInput,
  skillPath,
  type SkillScope,
  validateSkillName,
} from "./mock-skills-config";

export type SkillDetailTab = "config" | "usage" | "spec";

interface CreateSkillDialogProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  projectId: string;
  defaultScope: SkillScope;
  isReadonly: boolean;
  onCreate: (input: SkillFormInput) => string | null;
}

/** Create a custom skill following the Agent Skills Standard (SKILL.md). */
export function CreateSkillDialog({
  isOpen,
  onOpenChange,
  projectId,
  defaultScope,
  isReadonly,
  onCreate,
}: CreateSkillDialogProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [scope, setScope] = useState<SkillScope>(defaultScope);
  const [activation, setActivation] = useState<SkillActivationMode>("auto");
  const [allowedToolsText, setAllowedToolsText] = useState("");
  const [compatibility, setCompatibility] = useState("");
  const [instructions, setInstructions] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setScope(defaultScope);
  }, [defaultScope]);

  const reset = () => {
    setName("");
    setDescription("");
    setScope(defaultScope);
    setActivation("auto");
    setAllowedToolsText("");
    setCompatibility("");
    setInstructions("");
    setIsEnabled(true);
    setError(null);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const nameValidation = name.trim() ? validateSkillName(name) : null;
  const previewPath = skillPath({ name: name.trim() || "<skill-name>", scope });

  const submit = () => {
    const err = onCreate({
      name,
      description,
      scope,
      activation,
      allowedToolsText,
      compatibility,
      instructions,
      isEnabled,
    });
    if (err) {
      setError(err);
      return;
    }
    reset();
    onOpenChange(false);
  };

  const canSubmit = !isReadonly && !validateSkillName(name) && description.trim().length > 0;

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={560} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <DialogHeader
            title="New Agent Skill"
            subtitle={`Scaffold a SKILL.md package for ${projectId} following the Agent Skills Standard (local preview).`}
            onOpenChange={handleOpenChange}
          />
        }
        content={
          <LayoutContent>
            <VStack gap={4}>
              {error && (
                <Banner status="error" title="Could not create skill" description={error} isDismissable onDismiss={() => setError(null)} />
              )}

              <TextInput
                label="Skill name"
                value={name}
                onChange={(v) => {
                  setName(v);
                  if (error) setError(null);
                }}
                placeholder="api-contract-review"
                description={`Directory path: ${previewPath}`}
                status={nameValidation ? { type: "error", message: nameValidation } : undefined}
                isRequired
              />

              <TextArea
                label="Description"
                value={description}
                onChange={(v) => {
                  setDescription(v);
                  if (error) setError(null);
                }}
                placeholder="Validate REST API contracts, status codes, and error shapes. Use when adding or modifying backend endpoints."
                description="Loaded at startup for progressive disclosure — describe both what the skill does and when to trigger it."
                isRequired
              />

              <HStack gap={3} wrap="wrap">
                <VStack gap={1.5}>
                  <Text type="label">Install scope</Text>
                  <SegmentedControl
                    label="Skill install scope"
                    size="sm"
                    value={scope}
                    onChange={(v) => setScope(v as SkillScope)}
                  >
                    <SegmentedControlItem value="project" label="Project (.agents)" />
                    <SegmentedControlItem value="user" label="User (~/.agents)" />
                  </SegmentedControl>
                </VStack>

                <VStack gap={1.5}>
                  <Text type="label">Activation</Text>
                  <SegmentedControl
                    label="Skill activation mode"
                    size="sm"
                    value={activation}
                    onChange={(v) => setActivation(v as SkillActivationMode)}
                  >
                    <SegmentedControlItem value="auto" label="Auto-trigger" />
                    <SegmentedControlItem value="manual" label="Manual (/name)" />
                  </SegmentedControl>
                </VStack>
              </HStack>

              <TextInput
                label="Allowed tools (allowed-tools)"
                value={allowedToolsText}
                onChange={setAllowedToolsText}
                placeholder="Read Grep Bash(pnpm test:*)"
                description="Optional space-separated pre-approved tools per Agent Skills Standard."
                isOptional
              />

              <TextInput
                label="Compatibility"
                value={compatibility}
                onChange={setCompatibility}
                placeholder="Requires Node 22+ and pnpm"
                isOptional
              />

              <TextArea
                label="SKILL.md instructions"
                value={instructions}
                onChange={setInstructions}
                placeholder={"## Steps\n1. Read the API contract and test files.\n2. Verify error payloads match the schema."}
                isOptional
              />

              <Switch label="Enable this skill for agent sessions" value={isEnabled} onChange={setIsEnabled} />
            </VStack>
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack gap={2} justify="end">
              <Button label="Cancel" variant="ghost" onClick={() => handleOpenChange(false)} />
              <Button
                label="Create skill"
                variant="primary"
                icon={<Icon icon={Plus} size="xsm" />}
                isDisabled={!canSubmit}
                onClick={submit}
              />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}

interface SkillDetailDialogProps {
  skill: AgentSkillConfig | null;
  initialTab?: SkillDetailTab;
  projectId: string;
  isReadonly: boolean;
  onClose: () => void;
  onUpdate: (skillId: string, input: SkillFormInput) => string | null;
  onRemove: (skillId: string) => void;
  onInvokeSkill: (skill: AgentSkillConfig, prompt?: string) => void;
}

/** Inspect/modify an installed Agent Skill's configuration, usage & invocation, and SKILL.md source. */
export function SkillDetailDialog({
  skill,
  initialTab = "config",
  projectId,
  isReadonly,
  onClose,
  onUpdate,
  onRemove,
  onInvokeSkill,
}: SkillDetailDialogProps) {
  const [activeTab, setActiveTab] = useState<SkillDetailTab>(initialTab);
  const [description, setDescription] = useState(skill?.description ?? "");
  const [scope, setScope] = useState<SkillScope>(skill?.scope ?? "project");
  const [activation, setActivation] = useState<SkillActivationMode>(skill?.activation ?? "auto");
  const [allowedToolsText, setAllowedToolsText] = useState((skill?.allowedTools ?? []).join(" "));
  const [compatibility, setCompatibility] = useState(skill?.compatibility ?? "");
  const [instructions, setInstructions] = useState(skill?.instructions ?? "");
  const [isEnabled, setIsEnabled] = useState(skill?.isEnabled ?? true);
  const [error, setError] = useState<string | null>(null);
  const [isSaved, setIsSaved] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, skill?.id]);

  useEffect(() => {
    if (!skill) return;
    setDescription(skill.description);
    setScope(skill.scope);
    setActivation(skill.activation);
    setAllowedToolsText(skill.allowedTools.join(" "));
    setCompatibility(skill.compatibility ?? "");
    setInstructions(skill.instructions);
    setIsEnabled(skill.isEnabled);
    setError(null);
    setIsSaved(false);
  }, [
    skill?.id,
    skill?.description,
    skill?.scope,
    skill?.activation,
    skill?.compatibility,
    skill?.instructions,
    skill?.isEnabled,
  ]);

  const canEditFields = Boolean(skill && !skill.isBuiltIn && !isReadonly);
  const canEditActivation = Boolean(skill && !isReadonly);

  const isDirty = Boolean(
    skill &&
      (isEnabled !== skill.isEnabled ||
        activation !== skill.activation ||
        (!skill.isBuiltIn &&
          (description !== skill.description ||
            scope !== skill.scope ||
            allowedToolsText !== skill.allowedTools.join(" ") ||
            compatibility !== (skill.compatibility ?? "") ||
            instructions !== skill.instructions))),
  );

  const handleOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setError(null);
      setIsSaved(false);
      onClose();
    }
  };

  const handleSave = () => {
    if (!skill) return;
    const err = onUpdate(skill.id, {
      name: skill.name,
      description,
      scope,
      activation,
      allowedToolsText,
      compatibility,
      instructions,
      isEnabled,
    });
    if (err) {
      setError(err);
      setIsSaved(false);
      return;
    }
    setError(null);
    setIsSaved(true);
  };

  return (
    <Dialog isOpen={skill !== null} onOpenChange={handleOpenChange} width={580} padding={5} purpose="form">
      <Layout
        defaultHasDividers
        header={
          <VStack gap={2}>
            <DialogHeader
              title={skill?.name ?? "Agent Skill"}
              subtitle={skill ? skillPath(skill) : `Skill for ${projectId}`}
              endContent={
                skill ? (
                  <Badge
                    label={skill.isEnabled ? (skill.activation === "auto" ? "Auto" : "Manual") : "Disabled"}
                    variant={skill.isEnabled ? "success" : "neutral"}
                  />
                ) : undefined
              }
              hasDivider={false}
              onOpenChange={handleOpenChange}
            />
            {skill && (
              <TabList
                value={activeTab}
                onChange={(v) => setActiveTab(v as SkillDetailTab)}
                size="sm"
                layout="fill"
              >
                <Tab value="config" label="Config" icon={<Icon icon={SlidersHorizontal} size="xsm" />} />
                <Tab
                  value="usage"
                  label="Usage"
                  icon={<Icon icon={Play} size="xsm" />}
                  endContent={
                    skill.usage.invocations > 0 ? (
                      <Badge label={String(skill.usage.invocations)} variant="neutral" />
                    ) : undefined
                  }
                />
                <Tab value="spec" label="SKILL.md" icon={<Icon icon={FileCode2} size="xsm" />} />
              </TabList>
            )}
          </VStack>
        }
        content={
          <LayoutContent>
            {skill && activeTab === "config" && (
              <VStack gap={4}>
                {error && (
                  <Banner status="error" title="Could not save skill" description={error} isDismissable onDismiss={() => setError(null)} />
                )}

                {isSaved && !isDirty && (
                  <Banner
                    status="success"
                    title="Skill configuration updated"
                    description={`Saved local preview config for ${projectId}.`}
                    isDismissable
                    onDismiss={() => setIsSaved(false)}
                  />
                )}

                <Switch
                  label="Enabled for this project"
                  description={`Expose ${skill.name} metadata to agent sessions in ${projectId}.`}
                  value={isEnabled}
                  isDisabled={isReadonly}
                  onChange={setIsEnabled}
                />

                <HStack gap={3} wrap="wrap">
                  <VStack gap={1.5}>
                    <Text type="label">Activation</Text>
                    <SegmentedControl
                      label="Skill activation mode"
                      size="sm"
                      isDisabled={!canEditActivation}
                      value={activation}
                      onChange={(v) => setActivation(v as SkillActivationMode)}
                    >
                      <SegmentedControlItem value="auto" label="Auto-trigger" />
                      <SegmentedControlItem value="manual" label="Manual (/name)" />
                    </SegmentedControl>
                  </VStack>

                  {!skill.isBuiltIn && (
                    <VStack gap={1.5}>
                      <Text type="label">Install scope</Text>
                      <SegmentedControl
                        label="Skill install scope"
                        size="sm"
                        isDisabled={!canEditFields}
                        value={scope}
                        onChange={(v) => setScope(v as SkillScope)}
                      >
                        <SegmentedControlItem value="project" label="Project (.agents)" />
                        <SegmentedControlItem value="user" label="User (~/.agents)" />
                      </SegmentedControl>
                    </VStack>
                  )}
                </HStack>

                <Divider />

                {skill.isBuiltIn ? (
                  <VStack gap={3}>
                    <MetadataList>
                      <MetadataListItem label="Path">
                        <Code color="secondary">{skillPath(skill)}</Code>
                      </MetadataListItem>
                      {skill.metadata.author && (
                        <MetadataListItem label="Publisher">
                          <Text size="sm">
                            {`${skill.metadata.author}${skill.metadata.version ? ` · v${skill.metadata.version}` : ""}`}
                          </Text>
                        </MetadataListItem>
                      )}
                      {skill.compatibility && (
                        <MetadataListItem label="Compatibility">
                          <Text size="sm">{skill.compatibility}</Text>
                        </MetadataListItem>
                      )}
                    </MetadataList>
                    <Text type="supporting" color="secondary">
                      Built-in Spec Kit skill content is read-only; you can still toggle enabled state and activation mode.
                    </Text>
                  </VStack>
                ) : (
                  <VStack gap={3}>
                    <TextArea
                      label="Description"
                      size="sm"
                      value={description}
                      isDisabled={!canEditFields}
                      isRequired
                      onChange={setDescription}
                    />
                    <TextInput
                      label="Allowed tools (allowed-tools)"
                      size="sm"
                      value={allowedToolsText}
                      isDisabled={!canEditFields}
                      isOptional
                      onChange={setAllowedToolsText}
                    />
                    <TextInput
                      label="Compatibility"
                      size="sm"
                      value={compatibility}
                      isDisabled={!canEditFields}
                      isOptional
                      onChange={setCompatibility}
                    />
                    <TextArea
                      label="SKILL.md instructions"
                      size="sm"
                      value={instructions}
                      isDisabled={!canEditFields}
                      onChange={setInstructions}
                    />
                  </VStack>
                )}

                {skill.resources.length > 0 && (
                  <VStack gap={2}>
                    <HStack gap={1.5} align="center">
                      <Icon icon={FolderOpen} size="xsm" color="secondary" />
                      <Text type="label" color="secondary">
                        {`Bundled resources (${skill.resources.length})`}
                      </Text>
                    </HStack>
                    <HStack gap={1.5} wrap="wrap">
                      {skill.resources.map((res) => (
                        <Token key={res.path} label={res.path} size="sm" />
                      ))}
                    </HStack>
                  </VStack>
                )}
              </VStack>
            )}

            {skill && activeTab === "usage" && (
              <VStack gap={4}>
                <Card variant="muted" padding={3}>
                  <VStack gap={2}>
                    <HStack justify="between" align="center" gap={2}>
                      <Text type="label">Direct invocation</Text>
                      <Code>{`/${skill.name}`}</Code>
                    </HStack>
                    <Text type="supporting" color="secondary">
                      {skill.activation === "auto"
                        ? "Agent auto-triggers this skill when a prompt matches its description, or you can invoke it explicitly with the slash command."
                        : "Manual mode: only loads when you explicitly invoke the slash command in chat."}
                    </Text>
                    <HStack justify="start">
                      <Button
                        label={`Use /${skill.name} in chat`}
                        size="sm"
                        variant="primary"
                        icon={<Icon icon={ArrowRight} size="xsm" />}
                        isDisabled={isReadonly || !skill.isEnabled}
                        onClick={() => {
                          onInvokeSkill(skill);
                          handleOpenChange(false);
                        }}
                      />
                    </HStack>
                  </VStack>
                </Card>

                <MetadataList>
                  <MetadataListItem label="Invocations">
                    <Text size="sm">{`${skill.usage.invocations} in ${projectId} (mock)`}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Last used">
                    <Text size="sm">{skill.usage.lastUsedLabel}</Text>
                  </MetadataListItem>
                  <MetadataListItem label="Discovery path">
                    <Code color="secondary">{skillPath(skill)}</Code>
                  </MetadataListItem>
                  {skill.allowedTools.length > 0 && (
                    <MetadataListItem label="Allowed tools">
                      <HStack gap={1} wrap="wrap">
                        {skill.allowedTools.map((tool) => (
                          <Token key={tool} label={tool} size="sm" />
                        ))}
                      </HStack>
                    </MetadataListItem>
                  )}
                </MetadataList>

                {skill.usage.examplePrompts.length > 0 && (
                  <VStack gap={2}>
                    <Text type="label" color="secondary">
                      Example prompts
                    </Text>
                    <List density="compact" edge="outset">
                      {skill.usage.examplePrompts.map((prompt) => (
                        <ListItem
                          key={prompt}
                          itemKey={prompt}
                          align="first-line"
                          startContent={<Icon icon={Sparkles} size="xsm" color="accent" />}
                          label={<Text type="supporting">{prompt}</Text>}
                          isDisabled={isReadonly || !skill.isEnabled}
                          onClick={() => {
                            onInvokeSkill(skill, prompt);
                            handleOpenChange(false);
                          }}
                        />
                      ))}
                    </List>
                  </VStack>
                )}
              </VStack>
            )}

            {skill && activeTab === "spec" && (
              <VStack gap={3}>
                <Text type="supporting" color="secondary">
                  Standard Agent Skills frontmatter and markdown instructions loaded on demand when activated.
                </Text>
                <CodeBlock
                  title={skillPath(skill)}
                  language="markdown"
                  size="sm"
                  width="100%"
                  isWrapped
                  hasCopyButton
                  code={renderSkillMarkdown(skill)}
                />
              </VStack>
            )}
          </LayoutContent>
        }
        footer={
          <LayoutFooter>
            <HStack justify="between" align="center" gap={2}>
              {skill && !skill.isBuiltIn ? (
                <Button
                  label="Remove"
                  variant="destructive"
                  size="sm"
                  icon={<Icon icon={Trash2} size="xsm" />}
                  isDisabled={isReadonly}
                  onClick={() => {
                    onRemove(skill.id);
                    handleOpenChange(false);
                  }}
                />
              ) : (
                <Text type="supporting" color="secondary">
                  Built-in skill
                </Text>
              )}

              <HStack gap={2}>
                {activeTab === "config" && isDirty ? (
                  <Button
                    label="Save changes"
                    variant="primary"
                    size="sm"
                    icon={<Icon icon={Save} size="xsm" />}
                    onClick={handleSave}
                  />
                ) : (
                  <Button label="Done" variant="primary" size="sm" onClick={() => handleOpenChange(false)} />
                )}
              </HStack>
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
