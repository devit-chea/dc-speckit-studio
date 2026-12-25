import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Switch } from "@astryxdesign/core/Switch";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import {
  BookOpen,
  CheckCircle2,
  CircleDashed,
  Database,
  Download,
  FlaskConical,
  Palette,
  Play,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Workflow,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  type AgentSkillConfig,
  createCustomSkill,
  createDefaultProjectSkillsConfig,
  filterSkillRegistry,
  findInstalledRegistrySkill,
  installRegistrySkill,
  type ProjectSkillsConfig,
  recordSkillUsage,
  removeSkill,
  SKILL_REGISTRY,
  type SkillCategory,
  type SkillScope,
  toggleSkill,
  updateSkill,
} from "./mock-skills-config";
import { CreateSkillDialog, SkillDetailDialog, type SkillDetailTab } from "./skill-dialogs";

type SkillsSubView = "installed" | "registry";

interface ProjectSkillsPanelProps {
  projectId: string;
  isReadonly: boolean;
  config: ProjectSkillsConfig;
  initialView?: SkillsSubView;
  onConfigChange: (next: ProjectSkillsConfig) => void;
  onUseCommand: (command: string) => void;
}

function categoryIcon(category: SkillCategory) {
  switch (category) {
    case "workflow":
      return Workflow;
    case "ui":
      return Palette;
    case "data":
      return Database;
    case "testing":
      return FlaskConical;
    case "security":
      return ShieldCheck;
  }
}

function describeInstalledSkill(skill: AgentSkillConfig): string {
  const parts: string[] = [skill.scope, skill.activation];
  if (skill.usage.invocations > 0) {
    parts.push(`${skill.usage.invocations} ${skill.usage.invocations === 1 ? "use" : "uses"}`);
  }
  if (skill.isBuiltIn) {
    parts.push("Built-in");
  }
  return parts.join(" · ");
}

/**
 * Per-project Agent Skills Standard tab: browse/install from the skill registry,
 * create custom SKILL.md packages, edit config, inspect usage, and invoke skills in chat.
 */
export function ProjectSkillsPanel({
  projectId,
  isReadonly,
  config,
  initialView = "installed",
  onConfigChange,
  onUseCommand,
}: ProjectSkillsPanelProps) {
  const [subView, setSubView] = useState<SkillsSubView>(initialView);
  const [registryQuery, setRegistryQuery] = useState("");
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [inspector, setInspector] = useState<{ skillId: string; tab: SkillDetailTab } | null>(null);

  const openInspector = (skillId: string, tab: SkillDetailTab) => setInspector({ skillId, tab });

  const enabledCount = config.skills.filter((s) => s.isEnabled).length;
  const totalInvocations = config.skills.reduce((sum, s) => sum + s.usage.invocations, 0);
  const inspectingSkill = inspector
    ? config.skills.find((s) => s.id === inspector.skillId) ?? null
    : null;

  const registryEntries = useMemo(
    () => filterSkillRegistry(SKILL_REGISTRY, registryQuery),
    [registryQuery],
  );

  const invokeInChat = (skill: AgentSkillConfig, prompt?: string) => {
    onConfigChange(recordSkillUsage(config, skill.id));
    onUseCommand(prompt ? `${prompt}` : `/${skill.name} `);
  };

  return (
    <VStack gap={5}>
      <Card variant="muted" padding={3}>
        <VStack gap={2}>
          <HStack justify="between" align="center" gap={2}>
            <HStack gap={2} align="center">
              <Icon icon={Sparkles} size="sm" color="accent" />
              <Text type="label" maxLines={1}>
                {projectId}
              </Text>
            </HStack>
            <Badge label="Agent Skills" variant="info" />
          </HStack>
          <VStack gap={0.5}>
            <Text type="supporting" color="secondary">
              {`${enabledCount} active skill${enabledCount === 1 ? "" : "s"} · ${totalInvocations} total uses`}
            </Text>
            <Text type="supporting" color="secondary">
              SKILL.md · progressive disclosure {config.isProgressiveDisclosureEnabled ? "on" : "off"}
            </Text>
          </VStack>
        </VStack>
      </Card>

      <VStack gap={3}>
        <HStack justify="between" align="center" gap={2}>
          <HStack gap={1.5} align="center">
            <Icon icon={BookOpen} size="xsm" color="secondary" />
            <Text type="label" color="secondary">
              Skill registry
            </Text>
          </HStack>
          <Button
            label="New skill"
            size="sm"
            variant="secondary"
            icon={<Icon icon={Plus} size="xsm" />}
            isDisabled={isReadonly}
            onClick={() => setIsCreateOpen(true)}
          />
        </HStack>

        <SegmentedControl
          label="Skill registry view"
          size="sm"
          layout="fill"
          value={subView}
          onChange={(v) => setSubView(v as SkillsSubView)}
        >
          <SegmentedControlItem value="installed" label={`Installed (${config.skills.length})`} />
          <SegmentedControlItem value="registry" label={`Registry (${SKILL_REGISTRY.length})`} />
        </SegmentedControl>

        {subView === "installed" ? (
          config.skills.length === 0 ? (
            <EmptyState
              isCompact
              headingLevel={3}
              icon={<Icon icon={Sparkles} size="md" color="secondary" />}
              title="No skills installed"
              description="Install a skill from the registry or scaffold a custom SKILL.md for this project."
              actions={
                <HStack gap={2}>
                  <Button
                    label="Browse registry"
                    size="sm"
                    variant="secondary"
                    onClick={() => setSubView("registry")}
                  />
                  <Button
                    label="New skill"
                    size="sm"
                    variant="primary"
                    isDisabled={isReadonly}
                    onClick={() => setIsCreateOpen(true)}
                  />
                </HStack>
              }
            />
          ) : (
            <List density="compact" edge="outset">
              {config.skills.map((skill) => (
                <ListItem
                  key={skill.id}
                  itemKey={skill.id}
                  label={skill.name}
                  description={describeInstalledSkill(skill)}
                  startContent={
                    <Icon
                      icon={skill.isEnabled ? Sparkles : CircleDashed}
                      size="sm"
                      color={skill.isEnabled ? "accent" : "tertiary"}
                      label={skill.isEnabled ? "Enabled" : "Disabled"}
                    />
                  }
                  endContent={
                    <HStack gap={1} align="center">
                      <IconButton
                        label={`View usage for ${skill.name}`}
                        tooltip="Usage & invoke"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Play} size="xsm" />}
                        onClick={() => openInspector(skill.id, "usage")}
                      />
                      <IconButton
                        label={`View or modify ${skill.name} config`}
                        tooltip="Config & SKILL.md"
                        size="sm"
                        variant="ghost"
                        icon={<Icon icon={Settings2} size="xsm" />}
                        onClick={() => openInspector(skill.id, "config")}
                      />
                      <Switch
                        size="sm"
                        label={`Enable ${skill.name}`}
                        isLabelHidden
                        value={skill.isEnabled}
                        isDisabled={isReadonly}
                        onChange={(checked) => onConfigChange(toggleSkill(config, skill.id, checked))}
                      />
                    </HStack>
                  }
                />
              ))}
            </List>
          )
        ) : (
          <VStack gap={3}>
            <TextInput
              label="Search skill registry"
              isLabelHidden
              type="search"
              size="sm"
              value={registryQuery}
              onChange={setRegistryQuery}
              placeholder="Search skills (frontend, postgres, audit…)"
              startIcon={<Icon icon={Search} size="xsm" />}
              hasClear
            />

            {registryEntries.length === 0 ? (
              <EmptyState
                isCompact
                headingLevel={3}
                icon={<Icon icon={Search} size="md" color="secondary" />}
                title="No matching skills"
                description={`No registry skill matches "${registryQuery}".`}
                actions={
                  <Button
                    label="Create custom skill"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={Plus} size="xsm" />}
                    isDisabled={isReadonly}
                    onClick={() => setIsCreateOpen(true)}
                  />
                }
              />
            ) : (
              <List density="compact" edge="outset">
                {registryEntries.map((entry) => {
                  const installedSkill = findInstalledRegistrySkill(config.skills, entry.id);
                  return (
                    <ListItem
                      key={entry.id}
                      itemKey={entry.id}
                      align="first-line"
                      label={entry.name}
                      description={
                        installedSkill
                          ? `Installed · ${installedSkill.scope} · ${installedSkill.activation} · ${installedSkill.usage.invocations} uses`
                          : `${entry.publisher} · ${entry.description}`
                      }
                      startContent={
                        installedSkill ? (
                          <Icon icon={CheckCircle2} size="sm" color="success" label="Installed" />
                        ) : (
                          <Icon icon={categoryIcon(entry.category)} size="sm" color="secondary" />
                        )
                      }
                      endContent={
                        installedSkill ? (
                          <HStack gap={1} align="center">
                            <IconButton
                              label={`View usage for ${installedSkill.name}`}
                              tooltip="Usage & invoke"
                              size="sm"
                              variant="ghost"
                              icon={<Icon icon={Play} size="xsm" />}
                              onClick={() => openInspector(installedSkill.id, "usage")}
                            />
                            <IconButton
                              label={`View or modify ${installedSkill.name} config`}
                              tooltip="Config & SKILL.md"
                              size="sm"
                              variant="secondary"
                              icon={<Icon icon={Settings2} size="xsm" />}
                              onClick={() => openInspector(installedSkill.id, "config")}
                            />
                          </HStack>
                        ) : (
                          <Button
                            label="Install"
                            size="sm"
                            variant="secondary"
                            icon={<Icon icon={Download} size="xsm" />}
                            isDisabled={isReadonly}
                            onClick={() => onConfigChange(installRegistrySkill(config, entry))}
                          />
                        )
                      }
                    />
                  );
                })}
              </List>
            )}
          </VStack>
        )}
      </VStack>

      <Divider />

      <Collapsible
        defaultIsOpen
        trigger={
          <HStack gap={1.5} align="center">
            <Icon icon={SlidersHorizontal} size="xsm" color="secondary" />
            <Text type="label" color="secondary">
              Discovery & standard
            </Text>
          </HStack>
        }
      >
        <VStack gap={3} paddingBlockStart={3}>
          <VStack gap={1.5}>
            <Text type="label">Default install scope</Text>
            <SegmentedControl
              label="Default skill install scope"
              size="sm"
              layout="fill"
              isDisabled={isReadonly}
              value={config.defaultScope}
              onChange={(v) => onConfigChange({ ...config, defaultScope: v as SkillScope })}
            >
              <SegmentedControlItem value="project" label="Project (.agents)" />
              <SegmentedControlItem value="user" label="User (~/.agents)" />
            </SegmentedControl>
          </VStack>

          <Switch
            size="sm"
            label="Progressive disclosure"
            description="Load name & description at start; read full SKILL.md only when activated."
            value={config.isProgressiveDisclosureEnabled}
            isDisabled={isReadonly}
            onChange={(isProgressiveDisclosureEnabled) =>
              onConfigChange({ ...config, isProgressiveDisclosureEnabled })
            }
          />

          <Switch
            size="sm"
            label="Allow bundled scripts"
            description="Allow skills with scripts/ directories to run under tool approval."
            value={config.allowSkillScripts}
            isDisabled={isReadonly}
            onChange={(allowSkillScripts) => onConfigChange({ ...config, allowSkillScripts })}
          />

          <MetadataList>
            <MetadataListItem label="Project">
              <Code color="secondary">.agents/skills/*/SKILL.md</Code>
            </MetadataListItem>
            <MetadataListItem label="User">
              <Code color="secondary">~/.agents/skills/*/SKILL.md</Code>
            </MetadataListItem>
          </MetadataList>
        </VStack>
      </Collapsible>

      {!isReadonly && (
        <HStack justify="end">
          <Button
            label="Reset mock defaults"
            size="sm"
            variant="ghost"
            icon={<Icon icon={RotateCcw} size="xsm" />}
            onClick={() => onConfigChange(createDefaultProjectSkillsConfig(projectId))}
          />
        </HStack>
      )}

      <CreateSkillDialog
        isOpen={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        projectId={projectId}
        defaultScope={config.defaultScope}
        isReadonly={isReadonly}
        onCreate={(input) => {
          const result = createCustomSkill(config, input);
          if (result.error) return result.error;
          onConfigChange(result.config);
          setSubView("installed");
          return null;
        }}
      />

      <SkillDetailDialog
        skill={inspectingSkill}
        initialTab={inspector?.tab ?? "config"}
        projectId={projectId}
        isReadonly={isReadonly}
        onClose={() => setInspector(null)}
        onUpdate={(skillId, input) => {
          const result = updateSkill(config, skillId, input);
          if (result.error) return result.error;
          onConfigChange(result.config);
          return null;
        }}
        onRemove={(skillId) => onConfigChange(removeSkill(config, skillId))}
        onInvokeSkill={invokeInChat}
      />
    </VStack>
  );
}
