import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { StackItem } from "@astryxdesign/core/Layout";
import { Section } from "@astryxdesign/core/Section";
import { StatusDot } from "@astryxdesign/core/StatusDot";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TreeList, type TreeListItemData } from "@astryxdesign/core/TreeList";
import { VStack } from "@astryxdesign/core/VStack";
import {
  FilePlus2,
  Folder,
  FolderPlus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useMemo, useState } from "react";
import { docKey, docShortTitle, type WorkspaceDoc } from "../../routes";
import type { FeatureSummary } from "../../utils/sdd-status";
import { docIcon, SPACES_PANE_HEADER_HEIGHT, type WorkspaceEntry } from "./spaces-docs";

interface DocumentNavigatorProps {
  activeKey: string;
  dirtyKeys?: ReadonlySet<string>;
  feature: FeatureSummary | null;
  bugs: WorkspaceEntry[];
  ideas: WorkspaceEntry[];
  isReadonly: boolean;
  onOpen: (doc: WorkspaceDoc) => void;
  onCreateFeature: () => void;
  onCreateFile: () => void;
  onRefresh: () => void;
}

const PROJECT_DOCS: WorkspaceDoc[] = [{ kind: "constitution" }, { kind: "hooks" }];

interface FolderBranch {
  name: string;
  path: string;
  folders: Map<string, FolderBranch>;
  files: Array<{ name: string; doc: WorkspaceDoc }>;
}

function createBranch(name: string, path: string): FolderBranch {
  return { name, path, folders: new Map(), files: [] };
}

function buildNestedFileTree(
  docs: Array<{ relPath: string; doc: WorkspaceDoc }>,
  prefixId: string,
  activeKey: string,
  dirtyKeys: ReadonlySet<string>,
  onOpen: (doc: WorkspaceDoc) => void,
): TreeListItemData[] {
  const root = createBranch("", prefixId);

  for (const entry of docs) {
    const parts = entry.relPath.split("/").filter(Boolean);
    if (parts.length === 0) continue;
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i]!;
      let child = cursor.folders.get(seg);
      if (!child) {
        child = createBranch(seg, `${cursor.path}/${seg}`);
        cursor.folders.set(seg, child);
      }
      cursor = child;
    }
    cursor.files.push({ name: parts[parts.length - 1]!, doc: entry.doc });
  }

  const toTreeNodes = (branch: FolderBranch): TreeListItemData[] => {
    const folderNodes: TreeListItemData[] = [...branch.folders.values()]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((sub) => {
        const children = toTreeNodes(sub);
        return {
          id: sub.path,
          label: (
            <Text size="sm" weight="medium" maxLines={1}>
              {sub.name}
            </Text>
          ),
          startContent: <Icon icon={Folder} size="xsm" color="secondary" />,
          endContent: (
            <Text type="supporting" size="xsm" color="secondary" hasTabularNumbers>
              {children.length}
            </Text>
          ),
          isExpanded: true,
          children,
        };
      });

    const fileNodes: TreeListItemData[] = [...branch.files]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, doc }) => {
        const key = docKey(doc);
        const isSelected = key === activeKey;
        const isDocDirty = dirtyKeys.has(key);
        return {
          id: key,
          isSelected,
          label: (
            <Text size="sm" weight={isSelected ? "semibold" : "normal"} maxLines={1}>
              {name}
            </Text>
          ),
          startContent: (
            <Icon
              icon={docIcon(doc)}
              size="xsm"
              color={isSelected ? "accent" : "secondary"}
            />
          ),
          endContent: isDocDirty ? (
            <StatusDot variant="warning" label="Unsaved changes" />
          ) : undefined,
          onClick: () => onOpen(doc),
        };
      });

    return [...folderNodes, ...fileNodes];
  };

  return toTreeNodes(root);
}

export function DocumentNavigator(props: DocumentNavigatorProps) {
  const { activeKey, feature, bugs, ideas, isReadonly, onOpen } = props;
  const dirtyKeys = props.dirtyKeys ?? EMPTY_SET;
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const query = isSearchOpen ? filter.trim().toLowerCase() : "";

  const handleToggleSearch = () => {
    setIsSearchOpen((open) => {
      if (open) setFilter("");
      return !open;
    });
  };

  const matches = (text: string) => !query || text.toLowerCase().includes(query);

  const treeItems = useMemo<TreeListItemData[]>(() => {
    const sections: TreeListItemData[] = [];

    // 1. Active Feature Explorer Tree
    const featureFiles = (feature?.files ?? [])
      .map((file) => ({
        relPath: file,
        doc: { kind: "feature", feature: feature!.id, file } as WorkspaceDoc,
      }))
      .filter((item) => matches(item.relPath));

    if (feature && (featureFiles.length > 0 || !query)) {
      const featureChildren = buildNestedFileTree(
        featureFiles,
        `grp_feature_${feature.id}`,
        activeKey,
        dirtyKeys,
        onOpen,
      );
      sections.push({
        id: `grp_feature_${feature.id}`,
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            {feature.id}
          </Text>
        ),
        startContent: <Icon icon={Folder} size="xsm" color="accent" />,
        endContent: <Badge label={featureFiles.length} variant="neutral" />,
        isExpanded: true,
        children: featureChildren,
      });
    }

    // 2. Project Root Documents
    const projectFiles = PROJECT_DOCS.map((doc) => ({
      relPath: docShortTitle(doc),
      doc,
    })).filter((item) => matches(item.relPath));

    if (projectFiles.length > 0) {
      sections.push({
        id: "grp_project",
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            Project
          </Text>
        ),
        startContent: <Icon icon={Folder} size="xsm" color="secondary" />,
        endContent: <Badge label={projectFiles.length} variant="neutral" />,
        isExpanded: true,
        children: buildNestedFileTree(
          projectFiles,
          "grp_project",
          activeKey,
          dirtyKeys,
          onOpen,
        ),
      });
    }

    // 3. Bugs
    const bugFiles = bugs
      .flatMap((entry) =>
        entry.files.map((file) => ({
          relPath: `${entry.slug}/${file}`,
          doc: { kind: "bug", slug: entry.slug, file } as WorkspaceDoc,
        })),
      )
      .filter((item) => matches(item.relPath));

    if (bugFiles.length > 0) {
      sections.push({
        id: "grp_bugs",
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            Bugs
          </Text>
        ),
        startContent: <Icon icon={Folder} size="xsm" color="secondary" />,
        endContent: <Badge label={bugs.length} variant="neutral" />,
        isExpanded: Boolean(query),
        children: buildNestedFileTree(
          bugFiles,
          "grp_bugs",
          activeKey,
          dirtyKeys,
          onOpen,
        ),
      });
    }

    // 4. Ideas / Assessments
    const ideaFiles = ideas
      .flatMap((entry) =>
        entry.files.map((file) => ({
          relPath: `${entry.slug}/${file}`,
          doc: { kind: "assessment", slug: entry.slug, file } as WorkspaceDoc,
        })),
      )
      .filter((item) => matches(item.relPath));

    if (ideaFiles.length > 0) {
      sections.push({
        id: "grp_ideas",
        label: (
          <Text size="sm" weight="semibold" maxLines={1}>
            Ideas
          </Text>
        ),
        startContent: <Icon icon={Folder} size="xsm" color="secondary" />,
        endContent: <Badge label={ideas.length} variant="neutral" />,
        isExpanded: Boolean(query),
        children: buildNestedFileTree(
          ideaFiles,
          "grp_ideas",
          activeKey,
          dirtyKeys,
          onOpen,
        ),
      });
    }

    return sections;
  }, [feature, bugs, ideas, query, activeKey, dirtyKeys, onOpen]);

  return (
    <VStack height="100%" width="100%" aria-label="Document explorer">
      <Section
        variant="transparent"
        height={SPACES_PANE_HEADER_HEIGHT}
        paddingInline={3}
        paddingBlock={0}
        dividers={["bottom"]}
      >
        <HStack justify="between" align="center" width="100%" height="100%" gap={1}>
          <Text type="label" color="secondary">
            Explorer
          </Text>
          <HStack gap={0.5} align="center">
            <IconButton
              label={isSearchOpen ? "Hide document filter" : "Filter documents"}
              tooltip={isSearchOpen ? "Hide filter" : "Filter documents"}
              size="sm"
              variant={isSearchOpen ? "secondary" : "ghost"}
              icon={<Icon icon={Search} size="xsm" />}
              onClick={handleToggleSearch}
            />
            {!isReadonly && (
              <>
                <IconButton
                  label="New feature"
                  tooltip="New feature"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={FolderPlus} size="xsm" />}
                  onClick={props.onCreateFeature}
                />
                <IconButton
                  label="New file in feature"
                  tooltip="New file in feature"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={FilePlus2} size="xsm" />}
                  isDisabled={!feature}
                  onClick={props.onCreateFile}
                />
              </>
            )}
            <IconButton
              label="Refresh documents"
              tooltip="Refresh"
              size="sm"
              variant="ghost"
              icon={<Icon icon={RefreshCw} size="xsm" />}
              onClick={props.onRefresh}
            />
          </HStack>
        </HStack>
      </Section>

      {isSearchOpen && (
        <Section
          variant="transparent"
          paddingInline={3}
          paddingBlock={2}
          dividers={["bottom"]}
        >
          <TextInput
            type="search"
            label="Filter documents"
            isLabelHidden
            size="sm"
            width="100%"
            value={filter}
            onChange={setFilter}
            placeholder="Filter documents"
            startIcon={<Icon icon={Search} size="xsm" />}
            hasClear
            hasAutoFocus
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setFilter("");
                setIsSearchOpen(false);
              }
            }}
          />
        </Section>
      )}

      <StackItem size="fill" isScrollable>
        <Section variant="transparent" paddingInline={2} paddingBlock={2}>
          {!feature && treeItems.length === 0 ? (
            <EmptyState
              isCompact
              title="No feature yet"
              description="Create a feature with the folder button above."
            />
          ) : treeItems.length === 0 ? (
            <EmptyState
              isCompact
              title="No matching files"
              description={`No documents match "${filter.trim()}".`}
              actions={
                <Button
                  label="Clear filter"
                  size="sm"
                  variant="secondary"
                  onClick={() => setFilter("")}
                />
              }
            />
          ) : (
            <TreeList items={treeItems} density="compact" variant="lineGuides" />
          )}
        </Section>
      </StackItem>
    </VStack>
  );
}

const EMPTY_SET: ReadonlySet<string> = new Set();
