import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import type { DropdownMenuOption } from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Grid } from "@astryxdesign/core/Grid";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Link } from "@astryxdesign/core/Link";
import { MoreMenu } from "@astryxdesign/core/MoreMenu";
import { Section } from "@astryxdesign/core/Section";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Selector } from "@astryxdesign/core/Selector";
import { StackItem } from "@astryxdesign/core/Stack";
import { Table, type TableColumn, pixel } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Token } from "@astryxdesign/core/Token";
import { VStack } from "@astryxdesign/core/VStack";
import type { ErdProjectSummary } from "@speckit-studio/client/browser";
import {
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Clock,
  Copy,
  Database,
  Download,
  GitFork,
  Layers,
  LayoutGrid,
  List,
  MessageSquare,
  Pencil,
  Plus,
  Table2,
  Trash2,
  Upload,
} from "lucide-react";
import { type ComponentType, type MouseEvent, type SVGProps, useMemo, useState } from "react";
import { buildErdHash } from "../../routes";
import { PageFrame } from "../shell/page-frame";

export type ErdLandingSortKey = "updated" | "tables" | "name" | "revision";
export type ErdLandingViewMode = "grid" | "table";

const VIEW_MODE_STORAGE_KEY = "speckit.erd.landingViewMode";

const SORT_OPTIONS: Array<{ value: ErdLandingSortKey; label: string }> = [
  { value: "updated", label: "Recently updated" },
  { value: "tables", label: "Most tables" },
  { value: "name", label: "Name (A–Z)" },
  { value: "revision", label: "Highest revision" },
];

interface ErdProjectTableRow extends Record<string, unknown> {
  id: string;
  project: ErdProjectSummary;
}

export interface ErdWorkspaceTotals {
  projectCount: number;
  tableCount: number;
  relationshipCount: number;
  diagramCount: number;
}

export function computeErdWorkspaceTotals(projects: readonly ErdProjectSummary[]): ErdWorkspaceTotals {
  let tableCount = 0;
  let relationshipCount = 0;
  let diagramCount = 0;
  for (const project of projects) {
    tableCount += project.tableCount;
    relationshipCount += project.relationshipCount;
    diagramCount += project.diagramCount;
  }
  return {
    projectCount: projects.length,
    tableCount,
    relationshipCount,
    diagramCount,
  };
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

export function formatErdRelativeTime(isoString: string | null | undefined, nowMs: number = Date.now()): string {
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

export function filterAndSortErdProjects(
  projects: readonly ErdProjectSummary[],
  query: string,
  sortBy: ErdLandingSortKey,
): ErdProjectSummary[] {
  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? projects.filter(
        (p) =>
          p.name.toLowerCase().includes(normalized) ||
          p.description.toLowerCase().includes(normalized),
      )
    : [...projects];

  filtered.sort((a, b) => {
    switch (sortBy) {
      case "tables":
        return b.tableCount - a.tableCount || a.name.localeCompare(b.name);
      case "name":
        return a.name.localeCompare(b.name);
      case "revision":
        return b.revision - a.revision || a.name.localeCompare(b.name);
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

function readStoredViewMode(): ErdLandingViewMode {
  try {
    const raw = window.localStorage.getItem(VIEW_MODE_STORAGE_KEY);
    if (raw === "grid" || raw === "table") return raw;
  } catch {
    // Ignore storage unavailability in SSR or restricted environments.
  }
  return "grid";
}

function writeStoredViewMode(mode: ErdLandingViewMode): void {
  try {
    window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage unavailability.
  }
}

function shouldInterceptNavigation(event: MouseEvent): boolean {
  return !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && event.button === 0;
}

interface SummaryStatTileProps {
  label: string;
  value: number;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  iconColor: "accent" | "blue" | "teal" | "purple";
}

function SummaryStatTile({ label, value, icon, iconColor }: SummaryStatTileProps) {
  return (
    <Card variant="muted" padding={3}>
      <VStack gap={1}>
        <HStack justify="between" align="center" gap={2}>
          <Text type="supporting" size="sm">
            {label}
          </Text>
          <Icon icon={icon} size="sm" color={iconColor} />
        </HStack>
        <Text size="xl" weight="semibold" hasTabularNumbers>
          {value.toLocaleString()}
        </Text>
      </VStack>
    </Card>
  );
}

interface CardMetricProps {
  value: number;
  label: string;
}

function CardMetric({ value, label }: CardMetricProps) {
  return (
    <VStack gap={0.5}>
      <Text size="base" weight="semibold" hasTabularNumbers>
        {value.toLocaleString()}
      </Text>
      <Text type="supporting" size="xsm">
        {label}
      </Text>
    </VStack>
  );
}

export interface ErdProjectsLandingProps {
  projects: readonly ErdProjectSummary[];
  isReadonly: boolean;
  duplicatingProjectId: string | null;
  exportingProjectId?: string | null;
  actionError: string | null;
  defaultViewMode?: ErdLandingViewMode;
  onDismissError: () => void;
  onSelectProject: (projectId: string) => void;
  onCreateProject: () => void;
  onImportProject?: () => void;
  onExportProject?: (project: ErdProjectSummary) => void;
  onRenameProject: (project: ErdProjectSummary) => void;
  onDuplicateProject: (project: ErdProjectSummary) => void;
  onDeleteProject: (project: ErdProjectSummary) => void;
}

export function ErdProjectsLanding({
  projects,
  isReadonly,
  duplicatingProjectId,
  exportingProjectId = null,
  actionError,
  defaultViewMode,
  onDismissError,
  onSelectProject,
  onCreateProject,
  onImportProject,
  onExportProject,
  onRenameProject,
  onDuplicateProject,
  onDeleteProject,
}: ErdProjectsLandingProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<ErdLandingSortKey>("updated");
  const [viewMode, setViewMode] = useState<ErdLandingViewMode>(
    () => defaultViewMode ?? readStoredViewMode(),
  );

  const totals = useMemo(() => computeErdWorkspaceTotals(projects), [projects]);
  const visibleProjects = useMemo(
    () => filterAndSortErdProjects(projects, searchQuery, sortBy),
    [projects, searchQuery, sortBy],
  );
  const isFiltered = searchQuery.trim().length > 0;

  const handleChangeViewMode = (next: string) => {
    const mode: ErdLandingViewMode = next === "table" ? "table" : "grid";
    setViewMode(mode);
    writeStoredViewMode(mode);
  };

  const buildMenuItems = (project: ErdProjectSummary): DropdownMenuOption[] => {
    const isDuplicating = duplicatingProjectId === project.id;
    const isExporting = exportingProjectId === project.id;
    const items: DropdownMenuOption[] = [
      {
        label: "Open workspace",
        icon: <Icon icon={ArrowUpRight} size="sm" />,
        onClick: () => onSelectProject(project.id),
      },
    ];
    if (onExportProject) {
      items.push({
        label: isExporting ? "Exporting archive..." : "Export project archive",
        icon: <Icon icon={Download} size="sm" />,
        isDisabled: isExporting,
        onClick: () => onExportProject(project),
      });
    }
    if (!isReadonly) {
      items.push(
        {
          label: "Rename & details",
          icon: <Icon icon={Pencil} size="sm" />,
          onClick: () => onRenameProject(project),
        },
        {
          label: isDuplicating ? "Duplicating..." : "Duplicate",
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

  const handleProjectLinkClick = (projectId: string) => (event: MouseEvent) => {
    if (shouldInterceptNavigation(event)) {
      event.preventDefault();
      onSelectProject(projectId);
    }
  };

  const tableRows = useMemo<ErdProjectTableRow[]>(
    () => visibleProjects.map((project) => ({ id: project.id, project })),
    [visibleProjects],
  );

  const tableColumns: TableColumn<ErdProjectTableRow>[] = [
    {
      key: "name",
      header: "Schema Project",
      renderCell: ({ project }) => (
        <VStack gap={0.5}>
          <Link
            href={buildErdHash(project.id)}
            onClick={handleProjectLinkClick(project.id)}
            color="primary"
            weight="semibold"
            maxLines={1}
          >
            {project.name}
          </Link>
          {project.description.trim() && (
            <Text type="supporting" size="xsm" maxLines={1}>
              {project.description.trim()}
            </Text>
          )}
        </VStack>
      ),
    },
    {
      key: "tables",
      header: "Tables",
      align: "end",
      width: pixel(96),
      renderCell: ({ project }) => (
        <Text size="sm" weight="medium" hasTabularNumbers>
          {project.tableCount.toLocaleString()}
        </Text>
      ),
    },
    {
      key: "relations",
      header: "Relations",
      align: "end",
      width: pixel(108),
      renderCell: ({ project }) => (
        <Text size="sm" color="secondary" hasTabularNumbers>
          {project.relationshipCount.toLocaleString()}
        </Text>
      ),
    },
    {
      key: "views",
      header: "Views",
      align: "end",
      width: pixel(88),
      renderCell: ({ project }) => (
        <Text size="sm" color="secondary" hasTabularNumbers>
          {project.diagramCount.toLocaleString()}
        </Text>
      ),
    },
    {
      key: "domains",
      header: "Domains",
      align: "end",
      width: pixel(96),
      renderCell: ({ project }) => (
        <Text size="sm" color="secondary" hasTabularNumbers>
          {project.domainCount.toLocaleString()}
        </Text>
      ),
    },
    {
      key: "revision",
      header: "Revision",
      width: pixel(104),
      renderCell: ({ project }) => <Token label={`rev ${project.revision}`} size="sm" color="default" />,
    },
    {
      key: "updated",
      header: "Updated",
      width: pixel(132),
      renderCell: ({ project }) => (
        <Text type="supporting" size="sm">
          {formatErdRelativeTime(project.updatedAt)}
        </Text>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "end",
      width: pixel(136),
      renderCell: ({ project }) => (
        <HStack gap={1} justify="end" align="center">
          <Button
            label="Open"
            size="sm"
            variant="secondary"
            onClick={() => onSelectProject(project.id)}
          />
          <MoreMenu
            label={`Actions for ${project.name}`}
            size="sm"
            variant="ghost"
            alignment="end"
            isDisabled={duplicatingProjectId === project.id}
            items={buildMenuItems(project)}
          />
        </HStack>
      ),
    },
  ];

  return (
    <PageFrame
      title="ERD & Schema Designer"
      description="Standalone isolated database schema workspaces — design entities, relationships, and diagrams with AI assistance."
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
            label="New Schema Project"
            variant="primary"
            icon={<Icon icon={Plus} size="sm" />}
            isDisabled={isReadonly}
            onClick={onCreateProject}
          />
        </HStack>
      }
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
            title="No ERD Schema Projects yet"
            description="Create your first isolated Schema Project to design entities, relationships, Crow's Foot diagrams, and collaborate with an AI schema agent."
            actions={
              <HStack gap={2} align="center" justify="center">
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
                  label="New Schema Project"
                  variant="primary"
                  icon={<Icon icon={Plus} size="sm" />}
                  isDisabled={isReadonly}
                  onClick={onCreateProject}
                />
              </HStack>
            }
          />
        </Section>
      ) : (
        <VStack gap={5}>
          <Grid columns={{ minWidth: 150, max: 4 }} gap={3}>
            <SummaryStatTile
              label={pluralize(totals.projectCount, "Schema Project")}
              value={totals.projectCount}
              icon={Database}
              iconColor="accent"
            />
            <SummaryStatTile
              label={pluralize(totals.tableCount, "Table")}
              value={totals.tableCount}
              icon={Table2}
              iconColor="blue"
            />
            <SummaryStatTile
              label={pluralize(totals.relationshipCount, "Relation")}
              value={totals.relationshipCount}
              icon={GitFork}
              iconColor="teal"
            />
            <SummaryStatTile
              label={pluralize(totals.diagramCount, "Diagram View")}
              value={totals.diagramCount}
              icon={LayoutGrid}
              iconColor="purple"
            />
          </Grid>

          <HStack justify="between" align="center" gap={3} wrap="wrap">
            <HStack gap={3} align="center" wrap="wrap">
              <TextInput
                type="search"
                label="Search schema projects"
                isLabelHidden
                placeholder="Search projects..."
                value={searchQuery}
                onChange={setSearchQuery}
                startIcon="search"
                hasClear
                size="sm"
                width={280}
              />
              {isFiltered && (
                <Text type="supporting" size="sm" hasTabularNumbers>
                  {`${visibleProjects.length} of ${projects.length} shown`}
                </Text>
              )}
            </HStack>

            <HStack gap={2} align="center" wrap="wrap">
              <Selector
                label="Sort schema projects"
                isLabelHidden
                size="sm"
                variant="secondary"
                startIcon={<Icon icon={ArrowUpDown} size="xsm" />}
                options={SORT_OPTIONS}
                value={sortBy}
                onChange={(val) => {
                  if (val) setSortBy(val as ErdLandingSortKey);
                }}
              />
              <SegmentedControl
                label="Project list layout"
                size="sm"
                value={viewMode}
                onChange={handleChangeViewMode}
              >
                <SegmentedControlItem
                  value="grid"
                  label="Grid view"
                  isLabelHidden
                  icon={<Icon icon={LayoutGrid} size="sm" />}
                />
                <SegmentedControlItem
                  value="table"
                  label="Table view"
                  isLabelHidden
                  icon={<Icon icon={List} size="sm" />}
                />
              </SegmentedControl>
            </HStack>
          </HStack>

          {visibleProjects.length === 0 ? (
            <Section variant="muted" padding={6}>
              <EmptyState
                title="No matching schema projects"
                description={`No schema projects match "${searchQuery.trim()}".`}
                actions={
                  <Button
                    label="Clear search"
                    size="sm"
                    variant="secondary"
                    onClick={() => setSearchQuery("")}
                  />
                }
              />
            </Section>
          ) : viewMode === "table" ? (
            <Table
              data={tableRows}
              columns={tableColumns}
              idKey="id"
              density="balanced"
              hasHover
            />
          ) : (
            <Grid columns={{ minWidth: 320, max: 3 }} gap={4} align="stretch">
              {visibleProjects.map((project) => {
                const isDuplicating = duplicatingProjectId === project.id;
                const descriptionText = project.description.trim();
                const chatCount = project.conversationCount ?? 0;

                return (
                  <Card key={project.id} padding={4} height="100%">
                    <VStack gap={4} height="100%" justify="between">
                      <VStack gap={3}>
                        <HStack justify="between" align="start" gap={2}>
                          <StackItem size="fill">
                            <VStack gap={1}>
                              <HStack gap={2} align="center">
                                <Icon icon={Database} size="sm" color="secondary" />
                                <StackItem size="fill">
                                  <Link
                                    href={buildErdHash(project.id)}
                                    onClick={handleProjectLinkClick(project.id)}
                                    color="primary"
                                    weight="semibold"
                                    size="base"
                                    maxLines={1}
                                  >
                                    {project.name}
                                  </Link>
                                </StackItem>
                              </HStack>
                              <Text
                                type="supporting"
                                size="sm"
                                color={descriptionText ? "secondary" : "disabled"}
                                maxLines={2}
                              >
                                {descriptionText || "No description"}
                              </Text>
                            </VStack>
                          </StackItem>

                          <HStack gap={1} align="center">
                            <Token label={`rev ${project.revision}`} size="sm" color="default" />
                            <MoreMenu
                              label={`Actions for ${project.name}`}
                              size="sm"
                              variant="ghost"
                              alignment="end"
                              isDisabled={isDuplicating}
                              items={buildMenuItems(project)}
                            />
                          </HStack>
                        </HStack>

                        <Grid columns={3} gap={2}>
                          <CardMetric
                            value={project.tableCount}
                            label={pluralize(project.tableCount, "table")}
                          />
                          <CardMetric
                            value={project.relationshipCount}
                            label={pluralize(project.relationshipCount, "relation")}
                          />
                          <CardMetric
                            value={project.diagramCount}
                            label={pluralize(project.diagramCount, "view")}
                          />
                        </Grid>
                      </VStack>

                      <VStack gap={3}>
                        <Divider />
                        <HStack justify="between" align="center" gap={2}>
                          <HStack gap={2} align="center" wrap="wrap">
                            <HStack gap={1} align="center">
                              <Icon icon={Clock} size="xsm" color="tertiary" />
                              <Text type="supporting" size="xsm">
                                {formatErdRelativeTime(project.updatedAt)}
                              </Text>
                            </HStack>
                            {project.domainCount > 0 && (
                              <HStack gap={1} align="center">
                                <Icon icon={Layers} size="xsm" color="tertiary" />
                                <Text type="supporting" size="xsm" hasTabularNumbers>
                                  {`${project.domainCount} ${pluralize(project.domainCount, "domain")}`}
                                </Text>
                              </HStack>
                            )}
                            {chatCount > 0 && (
                              <HStack gap={1} align="center">
                                <Icon icon={MessageSquare} size="xsm" color="tertiary" />
                                <Text type="supporting" size="xsm" hasTabularNumbers>
                                  {chatCount}
                                </Text>
                              </HStack>
                            )}
                          </HStack>

                          <Button
                            label={isDuplicating ? "Duplicating..." : "Open"}
                            size="sm"
                            variant="secondary"
                            isLoading={isDuplicating}
                            endContent={<Icon icon={ArrowRight} size="xsm" />}
                            onClick={() => onSelectProject(project.id)}
                          />
                        </HStack>
                      </VStack>
                    </VStack>
                  </Card>
                );
              })}
            </Grid>
          )}
        </VStack>
      )}
    </PageFrame>
  );
}
