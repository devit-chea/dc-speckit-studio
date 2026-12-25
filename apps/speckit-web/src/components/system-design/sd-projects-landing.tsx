import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { MetadataList, MetadataListItem } from "@astryxdesign/core/MetadataList";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { ProgressBar } from "@astryxdesign/core/ProgressBar";
import { Section } from "@astryxdesign/core/Section";
import { Selector } from "@astryxdesign/core/Selector";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import {
  SYSTEM_PROFILES,
  type SdProjectSummary,
  type SystemProfile,
} from "@speckit-studio/client/browser";
import {
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Boxes,
  Clock,
  Code2,
  Copy,
  Download,
  Layers,
  MessageSquare,
  Network,
  Plus,
  Scale,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Workflow,
} from "lucide-react";
import { type ComponentType, type MouseEvent, type SVGProps, useEffect, useMemo, useState } from "react";
import { buildSystemDesignHash, type SdViewMode } from "../../routes";
import { PageFrame } from "../shell/page-frame";

export type SdLandingSortKey = "updated" | "elements" | "adrs" | "flows" | "revision" | "name";
export type SdLandingFocusFilter = "all" | "flows" | "governed" | "ai";

const SORT_OPTIONS: Array<{ value: SdLandingSortKey; label: string }> = [
  { value: "updated", label: "Recently updated" },
  { value: "elements", label: "Largest topology" },
  { value: "adrs", label: "Most ADRs" },
  { value: "flows", label: "Most runtime flows" },
  { value: "revision", label: "Highest revision" },
  { value: "name", label: "Name (A–Z)" },
];

const PROFILE_LABELS = new Map<SystemProfile, string>(SYSTEM_PROFILES.map((p) => [p.id, p.label]));

export interface SdWorkspaceTotals {
  projectCount: number;
  elementCount: number;
  relationshipCount: number;
  viewCount: number;
  flowCount: number;
  adrCount: number;
  nfrCount: number;
  capacityCount: number;
  conversationCount: number;
}

export interface SdArchitectureReadiness {
  hasTopology: boolean;
  hasFlows: boolean;
  hasGovernance: boolean;
  hasAiCoDesign: boolean;
  completedPillars: number;
  totalPillars: number;
}

export function getSystemProfileLabel(profile: SystemProfile): string {
  return PROFILE_LABELS.get(profile) ?? profile.replaceAll("_", " ");
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

export function computeSdWorkspaceTotals(projects: readonly SdProjectSummary[]): SdWorkspaceTotals {
  let elementCount = 0;
  let relationshipCount = 0;
  let viewCount = 0;
  let flowCount = 0;
  let adrCount = 0;
  let nfrCount = 0;
  let capacityCount = 0;
  let conversationCount = 0;

  for (const project of projects) {
    elementCount += project.counts.elements;
    relationshipCount += project.counts.relationships;
    viewCount += project.counts.views;
    flowCount += project.counts.flows;
    adrCount += project.counts.adrs;
    nfrCount += project.counts.nfrs;
    capacityCount += project.counts.capacityEstimates;
    conversationCount += project.counts.conversations;
  }

  return {
    projectCount: projects.length,
    elementCount,
    relationshipCount,
    viewCount,
    flowCount,
    adrCount,
    nfrCount,
    capacityCount,
    conversationCount,
  };
}

export function computeArchitectureReadiness(project: SdProjectSummary): SdArchitectureReadiness {
  const hasTopology = project.counts.elements > 0 && project.counts.views > 0;
  const hasFlows = project.counts.flows > 0;
  const hasGovernance =
    project.counts.adrs > 0 || project.counts.nfrs > 0 || project.counts.capacityEstimates > 0;
  const hasAiCoDesign = project.counts.conversations > 0;

  const completedPillars =
    Number(hasTopology) + Number(hasFlows) + Number(hasGovernance) + Number(hasAiCoDesign);

  return {
    hasTopology,
    hasFlows,
    hasGovernance,
    hasAiCoDesign,
    completedPillars,
    totalPillars: 4,
  };
}

export function formatSdRelativeTime(isoString: string | null | undefined, nowMs: number = Date.now()): string {
  if (!isoString) return "Recently";
  const ts = Date.parse(isoString);
  if (Number.isNaN(ts)) return "Recently";
  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour}h ago`;
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function matchesSdFocusFilter(project: SdProjectSummary, focus: SdLandingFocusFilter): boolean {
  switch (focus) {
    case "flows":
      return project.counts.flows > 0;
    case "governed":
      return project.counts.adrs > 0 || project.counts.nfrs > 0 || project.counts.capacityEstimates > 0;
    case "ai":
      return project.counts.conversations > 0;
    case "all":
    default:
      return true;
  }
}

export function filterAndSortSdProjects(
  projects: readonly SdProjectSummary[],
  opts: {
    query: string;
    focus: SdLandingFocusFilter;
    profile: SystemProfile | "all";
    sortBy: SdLandingSortKey;
  },
): SdProjectSummary[] {
  const normalized = opts.query.trim().toLowerCase();

  const filtered = projects.filter((project) => {
    if (!matchesSdFocusFilter(project, opts.focus)) return false;
    if (opts.profile !== "all" && !(project.profiles ?? []).includes(opts.profile)) return false;
    if (!normalized) return true;

    const profileText = (project.profiles ?? [])
      .map((p) => getSystemProfileLabel(p).toLowerCase())
      .join(" ");

    return (
      project.name.toLowerCase().includes(normalized) ||
      project.description.toLowerCase().includes(normalized) ||
      profileText.includes(normalized)
    );
  });

  filtered.sort((a, b) => {
    switch (opts.sortBy) {
      case "elements":
        return b.counts.elements - a.counts.elements || a.name.localeCompare(b.name);
      case "adrs":
        return b.counts.adrs - a.counts.adrs || a.name.localeCompare(b.name);
      case "flows":
        return b.counts.flows - a.counts.flows || a.name.localeCompare(b.name);
      case "revision":
        return b.revision - a.revision || a.name.localeCompare(b.name);
      case "name":
        return a.name.localeCompare(b.name);
      case "updated":
      default: {
        const tsA = Date.parse(a.updatedAt || a.createdAt || "") || 0;
        const tsB = Date.parse(b.updatedAt || b.createdAt || "") || 0;
        return tsB - tsA || a.name.localeCompare(b.name);
      }
    }
  });

  return filtered;
}

function shouldInterceptNavigation(event: MouseEvent): boolean {
  return !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0;
}

interface InlineMetricProps {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  iconColor?: "tertiary" | "blue" | "teal";
  text: string;
}

function InlineMetric({ icon, iconColor = "tertiary", text }: InlineMetricProps) {
  return (
    <HStack gap={1} align="center">
      <Icon icon={icon} size="xsm" color={iconColor} />
      <Text type="supporting" size="xsm" hasTabularNumbers>
        {text}
      </Text>
    </HStack>
  );
}

interface WorkspaceJumpSurface {
  view: SdViewMode;
  label: string;
  description: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  meta: string;
}

function buildWorkspaceSurfaces(project: SdProjectSummary): WorkspaceJumpSurface[] {
  const { counts } = project;
  const governanceParts = [`${counts.adrs} ${pluralize(counts.adrs, "ADR")}`];
  if (counts.nfrs > 0) governanceParts.push(`${counts.nfrs} ${pluralize(counts.nfrs, "NFR")}`);

  return [
    {
      view: "canvas",
      label: "C4 Architecture Canvas",
      description: "Topology & deployment views",
      icon: Network,
      meta: `${counts.views} ${pluralize(counts.views, "view")}`,
    },
    {
      view: "flows",
      label: "Runtime Flows",
      description: "Request paths & playback",
      icon: Workflow,
      meta: `${counts.flows} ${pluralize(counts.flows, "flow")}`,
    },
    {
      view: "governance",
      label: "Governance & ADRs",
      description: "Decisions, NFRs & sizing",
      icon: Scale,
      meta: governanceParts.join(" · "),
    },
    {
      view: "catalog",
      label: "Element Catalog",
      description: "Systems, containers & links",
      icon: Boxes,
      meta: `${counts.elements} ${pluralize(counts.elements, "element")}`,
    },
    {
      view: "code",
      label: "SDSL Code IDE",
      description: "Architecture-as-code editor",
      icon: Code2,
      meta: "SDSL",
    },
    {
      view: "agent",
      label: "AI Architect Co-Design",
      description: "Reviews, proposals & chats",
      icon: Sparkles,
      meta: `${counts.conversations} ${pluralize(counts.conversations, "chat")}`,
    },
  ];
}

export interface SdProjectsLandingProps {
  projects: readonly SdProjectSummary[];
  isReadonly: boolean;
  duplicatingProjectId: string | null;
  exportingProjectId?: string | null;
  actionError: string | null;
  defaultSelectedProjectId?: string | null;
  onDismissError: () => void;
  onOpenProject: (projectId: string, view?: SdViewMode) => void;
  onCreateProject: () => void;
  onImportProject?: () => void;
  onExportProject?: (project: SdProjectSummary) => void;
  onEditProjectSettings: (project: SdProjectSummary) => void;
  onDuplicateProject: (project: SdProjectSummary) => void;
  onDeleteProject: (project: SdProjectSummary) => void;
}

export function SdProjectsLanding({
  projects,
  isReadonly,
  duplicatingProjectId,
  exportingProjectId = null,
  actionError,
  defaultSelectedProjectId,
  onDismissError,
  onOpenProject,
  onCreateProject,
  onImportProject,
  onExportProject,
  onEditProjectSettings,
  onDuplicateProject,
  onDeleteProject,
}: SdProjectsLandingProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [focusFilter, setFocusFilter] = useState<SdLandingFocusFilter>("all");
  const [profileFilter, setProfileFilter] = useState<SystemProfile | "all">("all");
  const [sortBy, setSortBy] = useState<SdLandingSortKey>("updated");
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(defaultSelectedProjectId ?? null);

  const focusCounts = useMemo(
    () => ({
      all: projects.length,
      flows: projects.filter((p) => matchesSdFocusFilter(p, "flows")).length,
      governed: projects.filter((p) => matchesSdFocusFilter(p, "governed")).length,
      ai: projects.filter((p) => matchesSdFocusFilter(p, "ai")).length,
    }),
    [projects],
  );

  const availableProfileOptions = useMemo(() => {
    const present = new Set<SystemProfile>();
    for (const project of projects) {
      for (const profile of project.profiles ?? []) {
        present.add(profile);
      }
    }
    if (present.size === 0) return [];
    return [
      { value: "all", label: "All profiles" },
      ...SYSTEM_PROFILES.filter((p) => present.has(p.id)).map((p) => ({
        value: p.id,
        label: p.label,
      })),
    ];
  }, [projects]);

  const visibleProjects = useMemo(
    () =>
      filterAndSortSdProjects(projects, {
        query: searchQuery,
        focus: focusFilter,
        profile: profileFilter,
        sortBy,
      }),
    [projects, searchQuery, focusFilter, profileFilter, sortBy],
  );

  const visibleTotals = useMemo(() => computeSdWorkspaceTotals(visibleProjects), [visibleProjects]);

  const selectedProject = useMemo(() => {
    if (visibleProjects.length === 0) return null;
    if (selectedProjectId) {
      const exact = visibleProjects.find((p) => p.id === selectedProjectId);
      if (exact) return exact;
    }
    return visibleProjects[0] ?? null;
  }, [visibleProjects, selectedProjectId]);

  useEffect(() => {
    if (selectedProject && selectedProject.id !== selectedProjectId) {
      setSelectedProjectId(selectedProject.id);
    }
  }, [selectedProject, selectedProjectId]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || focusFilter !== "all" || profileFilter !== "all";

  const handleResetFilters = () => {
    setSearchQuery("");
    setFocusFilter("all");
    setProfileFilter("all");
  };

  const handleNavigateSurface = (projectId: string, view?: SdViewMode) => (event: MouseEvent) => {
    event.stopPropagation();
    if (shouldInterceptNavigation(event)) {
      event.preventDefault();
      onOpenProject(projectId, view);
    }
  };

  const buildMenuItems = (project: SdProjectSummary): DropdownMenuOption[] => {
    const isDuplicating = duplicatingProjectId === project.id;
    const isExporting = exportingProjectId === project.id;
    const items: DropdownMenuOption[] = [
      {
        label: "Open Architecture Canvas",
        icon: <Icon icon={Network} size="sm" />,
        onClick: () => onOpenProject(project.id, "canvas"),
      },
      {
        label: "Open Runtime Flows",
        icon: <Icon icon={Workflow} size="sm" />,
        onClick: () => onOpenProject(project.id, "flows"),
      },
      {
        label: "Open Governance & ADRs",
        icon: <Icon icon={Scale} size="sm" />,
        onClick: () => onOpenProject(project.id, "governance"),
      },
      {
        label: "Open AI Co-Design",
        icon: <Icon icon={Sparkles} size="sm" />,
        onClick: () => onOpenProject(project.id, "agent"),
      },
    ];
    if (onExportProject) {
      items.push(
        { type: "divider" },
        {
          label: isExporting ? "Exporting archive…" : "Export project archive",
          icon: <Icon icon={Download} size="sm" />,
          isDisabled: isExporting,
          onClick: () => onExportProject(project),
        },
      );
    }
    if (!isReadonly) {
      items.push(
        { type: "divider" },
        {
          label: "Settings & profiles",
          icon: <Icon icon={SlidersHorizontal} size="sm" />,
          onClick: () => onEditProjectSettings(project),
        },
        {
          label: isDuplicating ? "Duplicating…" : "Duplicate project",
          icon: <Icon icon={Copy} size="sm" />,
          isDisabled: isDuplicating,
          onClick: () => onDuplicateProject(project),
        },
        { type: "divider" },
        {
          label: "Delete project",
          icon: <Icon icon={Trash2} size="sm" />,
          variant: "destructive",
          onClick: () => onDeleteProject(project),
        },
      );
    }
    return items;
  };

  const renderInspector = () => {
    if (!selectedProject) {
      return (
        <EmptyState
          isCompact
          icon={<Icon icon={Network} size="md" color="tertiary" />}
          title="No architecture selected"
          description="Clear your search or filter tabs to inspect a system architecture brief."
          actions={
            hasActiveFilters ? (
              <Button label="Reset filters" size="sm" variant="secondary" onClick={handleResetFilters} />
            ) : undefined
          }
        />
      );
    }

    const readiness = computeArchitectureReadiness(selectedProject);
    const surfaces = buildWorkspaceSurfaces(selectedProject);
    const descriptionText = selectedProject.description.trim();
    const isDuplicating = duplicatingProjectId === selectedProject.id;
    const isExporting = exportingProjectId === selectedProject.id;
    const profiles = selectedProject.profiles ?? [];

    return (
      <VStack gap={4} width="100%">
        <VStack gap={2} width="100%">
          <HStack gap={2} align="center" wrap="wrap">
            <Icon icon={Network} size="sm" color="accent" />
            <Text type="supporting" size="xsm" weight="semibold">
              ARCHITECTURE BRIEF
            </Text>
            <Token label={`rev ${selectedProject.revision}`} size="sm" color="default" />
          </HStack>

          <Heading level={2} weight="semibold">
            {selectedProject.name}
          </Heading>

          <Text
            type="supporting"
            size="sm"
            color={descriptionText ? "secondary" : "disabled"}
          >
            {descriptionText || "No architecture summary provided yet."}
          </Text>

          {profiles.length > 0 && (
            <HStack gap={1.5} wrap="wrap">
              {profiles.map((profile) => (
                <Token
                  key={profile}
                  label={getSystemProfileLabel(profile)}
                  size="sm"
                  color="teal"
                />
              ))}
            </HStack>
          )}

          <Button
            label={isDuplicating ? "Duplicating…" : "Open Architecture Studio"}
            variant="primary"
            width="100%"
            isLoading={isDuplicating}
            endContent={<Icon icon={ArrowUpRight} size="sm" />}
            href={buildSystemDesignHash(selectedProject.id)}
            onClick={handleNavigateSurface(selectedProject.id)}
          />
        </VStack>

        <Divider />

        <VStack gap={2} width="100%">
          <ProgressBar
            label="Architecture coverage"
            value={readiness.completedPillars}
            max={readiness.totalPillars}
            hasValueLabel
            formatValueLabel={(value, max) => `${value}/${max} pillars`}
            variant={readiness.completedPillars === readiness.totalPillars ? "success" : "accent"}
          />
          <HStack gap={1.5} wrap="wrap">
            <Token
              label="Topology"
              size="sm"
              color={readiness.hasTopology ? "green" : "default"}
            />
            <Token
              label="Flows"
              size="sm"
              color={readiness.hasFlows ? "green" : "default"}
            />
            <Token
              label="Governance"
              size="sm"
              color={readiness.hasGovernance ? "green" : "default"}
            />
            <Token
              label="AI Agent"
              size="sm"
              color={readiness.hasAiCoDesign ? "blue" : "default"}
            />
          </HStack>
        </VStack>

        <Divider />

        <VStack gap={2} width="100%">
          <Heading level={3} weight="semibold">
            Jump to Surface
          </Heading>
          <List density="compact" hasDividers edge="flush">
            {surfaces.map((surface) => (
              <ListItem
                key={surface.view}
                label={surface.label}
                description={surface.description}
                startContent={<Icon icon={surface.icon} size="sm" color="secondary" />}
                endContent={
                  <Text type="supporting" size="xsm" hasTabularNumbers>
                    {surface.meta}
                  </Text>
                }
                href={buildSystemDesignHash(selectedProject.id, { view: surface.view })}
                onClick={handleNavigateSurface(selectedProject.id, surface.view)}
              />
            ))}
          </List>
        </VStack>

        <Divider />

        <MetadataList title="Specification Inventory" columns={2} label={{ position: "top" }}>
          <MetadataListItem label="Elements">
            <Text size="sm" weight="medium" hasTabularNumbers>
              {selectedProject.counts.elements.toLocaleString()}
            </Text>
          </MetadataListItem>
          <MetadataListItem label="Relationships">
            <Text size="sm" hasTabularNumbers>
              {selectedProject.counts.relationships.toLocaleString()}
            </Text>
          </MetadataListItem>
          <MetadataListItem label="NFR Targets">
            <Text size="sm" hasTabularNumbers>
              {selectedProject.counts.nfrs.toLocaleString()}
            </Text>
          </MetadataListItem>
          <MetadataListItem label="Capacity Models">
            <Text size="sm" hasTabularNumbers>
              {selectedProject.counts.capacityEstimates.toLocaleString()}
            </Text>
          </MetadataListItem>
          <MetadataListItem label="ADRs">
            <Text size="sm" hasTabularNumbers>
              {selectedProject.counts.adrs.toLocaleString()}
            </Text>
          </MetadataListItem>
          <MetadataListItem label="Last Updated">
            <Text size="sm" color="secondary">
              {formatSdRelativeTime(selectedProject.updatedAt)}
            </Text>
          </MetadataListItem>
        </MetadataList>

        {(onExportProject || !isReadonly) && (
          <>
            <Divider />
            <HStack gap={2} wrap="wrap">
              {onExportProject && (
                <Button
                  label={isExporting ? "Exporting…" : "Export"}
                  size="sm"
                  variant="secondary"
                  isLoading={isExporting}
                  icon={<Icon icon={Download} size="sm" />}
                  onClick={() => onExportProject(selectedProject)}
                />
              )}
              {!isReadonly && (
                <>
                  <Button
                    label="Settings"
                    size="sm"
                    variant="secondary"
                    icon={<Icon icon={SlidersHorizontal} size="sm" />}
                    onClick={() => onEditProjectSettings(selectedProject)}
                  />
                  <Button
                    label={isDuplicating ? "Duplicating…" : "Duplicate"}
                    size="sm"
                    variant="secondary"
                    isLoading={isDuplicating}
                    icon={<Icon icon={Copy} size="sm" />}
                    onClick={() => onDuplicateProject(selectedProject)}
                  />
                  <Button
                    label="Delete"
                    size="sm"
                    variant="ghost"
                    icon={<Icon icon={Trash2} size="sm" />}
                    onClick={() => onDeleteProject(selectedProject)}
                  />
                </>
              )}
            </HStack>
          </>
        )}
      </VStack>
    );
  };

  return (
    <PageFrame
      title="System Design Studio"
      description="Isolated C4 architecture, runtime flows, deployment topology, NFRs, capacity sizing, ADRs, and agentic co-design."
      titleAccessory={
        projects.length > 0 ? <Badge label={String(projects.length)} variant="neutral" /> : undefined
      }
      actions={
        <HStack gap={2} align="center">
          {onImportProject && (
            <Button
              label="Import Project"
              variant="secondary"
              icon={<Icon icon={Upload} size="sm" />}
              isDisabled={isReadonly}
              onClick={onImportProject}
            />
          )}
          <Button
            label="New System Design Project"
            variant="primary"
            icon={<Icon icon={Plus} size="sm" />}
            isDisabled={isReadonly}
            onClick={onCreateProject}
          />
        </HStack>
      }
      inspector={projects.length > 0 ? renderInspector() : undefined}
      inspectorLabel="Architecture Brief"
      inspectorAutoSaveId="sd-landing-brief"
      inspectorAutoOpenKey={selectedProject?.id ?? null}
      notices={
        actionError ? (
          <Banner
            status="error"
            title="Could not complete project action"
            description={actionError}
            onDismiss={onDismissError}
          />
        ) : undefined
      }
    >
      {projects.length === 0 ? (
        <Section variant="muted" padding={8}>
          <EmptyState
            icon={<Icon icon={Network} size="lg" color="secondary" />}
            title="No System Design projects yet"
            description="Create an isolated System Design project to model C4 architecture, runtime flows, deployment topology, ADRs, and co-design with AI agents."
            actions={
              <HStack gap={2} align="center" wrap="wrap">
                <Button
                  label="New System Design Project"
                  variant="primary"
                  icon={<Icon icon={Plus} size="sm" />}
                  isDisabled={isReadonly}
                  onClick={onCreateProject}
                />
                {onImportProject && (
                  <Button
                    label="Import Project"
                    variant="secondary"
                    icon={<Icon icon={Upload} size="sm" />}
                    isDisabled={isReadonly}
                    onClick={onImportProject}
                  />
                )}
              </HStack>
            }
          />
        </Section>
      ) : (
        <VStack gap={4} width="100%">
          <TabList
            value={focusFilter}
            onChange={(value) => setFocusFilter(value as SdLandingFocusFilter)}
            size="sm"
            hasDivider
          >
            <Tab
              value="all"
              label="All Systems"
              endContent={<Badge label={String(focusCounts.all)} variant="neutral" />}
            />
            <Tab
              value="flows"
              label="Runtime Flows"
              endContent={<Badge label={String(focusCounts.flows)} variant="neutral" />}
            />
            <Tab
              value="governed"
              label="Governed"
              endContent={<Badge label={String(focusCounts.governed)} variant="neutral" />}
            />
            <Tab
              value="ai"
              label="AI Co-Design"
              endContent={<Badge label={String(focusCounts.ai)} variant="info" />}
            />
          </TabList>

          <HStack justify="between" align="center" gap={3} wrap="wrap" width="100%">
            <HStack gap={2} align="center" wrap="wrap">
              <TextInput
                type="search"
                label="Filter system design projects"
                isLabelHidden
                placeholder="Filter systems…"
                value={searchQuery}
                onChange={setSearchQuery}
                startIcon="search"
                hasClear
                size="sm"
                width={260}
              />
              {availableProfileOptions.length > 0 && (
                <Selector
                  label="Filter by system profile"
                  isLabelHidden
                  size="sm"
                  variant="secondary"
                  options={availableProfileOptions}
                  value={profileFilter}
                  onChange={(value) => {
                    if (value) setProfileFilter(value as SystemProfile | "all");
                  }}
                />
              )}
              {hasActiveFilters && (
                <Button
                  label="Reset"
                  size="sm"
                  variant="ghost"
                  onClick={handleResetFilters}
                />
              )}
            </HStack>

            <Selector
              label="Sort system design projects"
              isLabelHidden
              size="sm"
              variant="secondary"
              startIcon={<Icon icon={ArrowUpDown} size="xsm" />}
              options={SORT_OPTIONS}
              value={sortBy}
              onChange={(value) => {
                if (value) setSortBy(value as SdLandingSortKey);
              }}
            />
          </HStack>

          <HStack justify="between" align="center" gap={2} wrap="wrap" width="100%">
            <Text type="supporting" size="xsm" hasTabularNumbers>
              {hasActiveFilters
                ? `Showing ${visibleTotals.projectCount} of ${projects.length} ${pluralize(projects.length, "system")}`
                : `${visibleTotals.projectCount} ${pluralize(visibleTotals.projectCount, "system")} in studio`}
              {visibleTotals.projectCount > 0
                ? ` · ${visibleTotals.elementCount.toLocaleString()} ${pluralize(visibleTotals.elementCount, "element")} · ${visibleTotals.viewCount.toLocaleString()} ${pluralize(visibleTotals.viewCount, "view")} · ${visibleTotals.flowCount.toLocaleString()} ${pluralize(visibleTotals.flowCount, "flow")} · ${visibleTotals.adrCount.toLocaleString()} ${pluralize(visibleTotals.adrCount, "ADR")}`
                : ""}
            </Text>
            <Text type="supporting" size="xsm">
              Select a system to inspect its architecture brief
            </Text>
          </HStack>

          {visibleProjects.length === 0 ? (
            <Section variant="muted" padding={6}>
              <EmptyState
                title="No matching architecture systems"
                description={
                  searchQuery.trim()
                    ? `No System Design projects match "${searchQuery.trim()}".`
                    : "No System Design projects match the current filter."
                }
                actions={
                  <Button
                    label="Reset filters"
                    size="sm"
                    variant="secondary"
                    onClick={handleResetFilters}
                  />
                }
              />
            </Section>
          ) : (
            <List density="spacious" hasDividers edge="outset">
              {visibleProjects.map((project) => {
                const isSelected = selectedProject?.id === project.id;
                const isDuplicating = duplicatingProjectId === project.id;
                const descriptionText = project.description.trim();
                const profiles = project.profiles ?? [];

                return (
                  <ListItem
                    key={project.id}
                    itemKey={project.id}
                    align="start"
                    isSelected={isSelected}
                    onClick={() => setSelectedProjectId(project.id)}
                    startContent={
                      <Icon
                        icon={Network}
                        size="md"
                        color={isSelected ? "accent" : "secondary"}
                      />
                    }
                    label={
                      <HStack gap={2} align="center" wrap="wrap">
                        <Text weight="semibold" size="base" maxLines={1}>
                          {project.name}
                        </Text>
                        <Token label={`rev ${project.revision}`} size="sm" color="default" />
                        {profiles.slice(0, 2).map((profile) => (
                          <Token
                            key={profile}
                            label={getSystemProfileLabel(profile)}
                            size="sm"
                            color="teal"
                          />
                        ))}
                        {profiles.length > 2 && (
                          <Token label={`+${profiles.length - 2}`} size="sm" color="default" />
                        )}
                      </HStack>
                    }
                    description={
                      <VStack gap={1.5}>
                        {descriptionText && (
                          <Text type="supporting" size="sm" color="secondary" maxLines={1}>
                            {descriptionText}
                          </Text>
                        )}
                        <HStack gap={3} align="center" wrap="wrap">
                          <InlineMetric
                            icon={Boxes}
                            text={`${project.counts.elements.toLocaleString()} ${pluralize(project.counts.elements, "element")}`}
                          />
                          <InlineMetric
                            icon={Layers}
                            text={`${project.counts.views.toLocaleString()} ${pluralize(project.counts.views, "view")}`}
                          />
                          <InlineMetric
                            icon={Workflow}
                            text={`${project.counts.flows.toLocaleString()} ${pluralize(project.counts.flows, "flow")}`}
                          />
                          <InlineMetric
                            icon={Scale}
                            text={`${project.counts.adrs.toLocaleString()} ${pluralize(project.counts.adrs, "ADR")}`}
                          />
                          {project.counts.conversations > 0 && (
                            <InlineMetric
                              icon={MessageSquare}
                              iconColor="blue"
                              text={`${project.counts.conversations.toLocaleString()} ${pluralize(project.counts.conversations, "chat")}`}
                            />
                          )}
                          <InlineMetric
                            icon={Clock}
                            text={formatSdRelativeTime(project.updatedAt)}
                          />
                        </HStack>
                      </VStack>
                    }
                    endContent={
                      <HStack gap={1} align="center">
                        <Button
                          label={isDuplicating ? "Duplicating…" : "Open"}
                          size="sm"
                          variant="secondary"
                          isLoading={isDuplicating}
                          endContent={<Icon icon={ArrowRight} size="xsm" />}
                          href={buildSystemDesignHash(project.id)}
                          onClick={handleNavigateSurface(project.id)}
                        />
                        <MoreMenu
                          label={`Actions for ${project.name}`}
                          size="sm"
                          variant="ghost"
                          alignment="end"
                          isDisabled={isDuplicating}
                          items={buildMenuItems(project)}
                        />
                      </HStack>
                    }
                  />
                );
              })}
            </List>
          )}
        </VStack>
      )}
    </PageFrame>
  );
}
