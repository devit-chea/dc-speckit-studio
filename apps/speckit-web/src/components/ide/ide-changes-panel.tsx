import { Badge } from "@astryxdesign/core/Badge";
import { HStack } from "@astryxdesign/core/HStack";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FileTree, useFileTree } from "@pierre/trees/react";
import type { FileTreeSnapshot } from "@speckit-studio/client/browser";
import { useEffect, useMemo, useRef } from "react";
import { buildPierreGitStatusEntries, buildPierreTreeHostStyle } from "./ide-helpers";

interface IdeChangesPanelProps {
  tree: FileTreeSnapshot | null;
  isGitRepo: boolean;
  isLoading: boolean;
  activeFile: string | null;
  flattenFolders: boolean;
  viewedSet: ReadonlySet<string>;
  colorMode: "light" | "dark";
  onOpenDiff: (path: string) => void;
}

function collectAncestorFolders(paths: readonly string[]): string[] {
  const folders = new Set<string>();
  for (const filePath of paths) {
    const parts = filePath.split("/");
    let prefix = "";
    for (let i = 0; i < parts.length - 1; i++) {
      prefix = `${prefix}${parts[i]}/`;
      folders.add(prefix);
    }
  }
  return Array.from(folders);
}

interface ChangesTreeViewProps {
  paths: readonly string[];
  changeByPath: ReadonlyMap<string, FileTreeSnapshot["changes"][number]>;
  gitStatus: ReturnType<typeof buildPierreGitStatusEntries>;
  activeFile: string | null;
  flattenFolders: boolean;
  viewedSet: ReadonlySet<string>;
  colorMode: "light" | "dark";
  onOpenDiff: (path: string) => void;
}

/**
 * Mounted only once changed paths are available and keyed on `flattenFolders`, because
 * `@pierre/trees`'s `useFileTree` instantiates `new FileTree(options)` once on mount.
 */
function ChangesTreeView({
  paths,
  changeByPath,
  gitStatus,
  activeFile,
  flattenFolders,
  viewedSet,
  colorMode,
  onOpenDiff,
}: ChangesTreeViewProps) {
  const fileSet = useMemo(() => new Set(paths), [paths]);
  const fileSetRef = useRef(fileSet);
  fileSetRef.current = fileSet;
  const changeByPathRef = useRef(changeByPath);
  changeByPathRef.current = changeByPath;
  const viewedSetRef = useRef(viewedSet);
  viewedSetRef.current = viewedSet;
  const gitStatusRef = useRef(gitStatus);
  gitStatusRef.current = gitStatus;
  const onOpenDiffRef = useRef(onOpenDiff);
  onOpenDiffRef.current = onOpenDiff;

  const { model } = useFileTree({
    paths,
    flattenEmptyDirectories: flattenFolders,
    search: true,
    fileTreeSearchMode: "hide-non-matches",
    gitStatus,
    initialExpansion: "open",
    onSelectionChange: (selected) => {
      const picked = selected[0];
      if (picked && fileSetRef.current.has(picked)) {
        onOpenDiffRef.current(picked);
      }
    },
    renderRowDecoration: ({ item }) => {
      if (item.kind !== "file") return null;
      const entry = changeByPathRef.current.get(item.path);
      const isViewed = viewedSetRef.current.has(item.path);
      const parts: Array<{ text: string; color?: string }> = [];
      if (entry && !entry.isBinary) {
        if (entry.additions && entry.additions > 0) {
          parts.push({ text: `+${entry.additions}`, color: "#22c55e" });
        }
        if (entry.deletions && entry.deletions > 0) {
          parts.push({ text: `-${entry.deletions}`, color: "#ef4444" });
        }
      } else if (entry?.isBinary) {
        parts.push({ text: "BIN" });
      }
      if (isViewed) {
        parts.push({ text: "✓", color: "#3b82f6" });
      }
      if (parts.length === 0) return null;
      return {
        text: parts.map((p) => p.text).join(" "),
        parts,
        title: isViewed ? "Marked viewed" : undefined,
      };
    },
  });

  const prevPathsRef = useRef(paths);
  useEffect(() => {
    if (prevPathsRef.current === paths) return;
    prevPathsRef.current = paths;
    model.resetPaths(paths, { initialExpandedPaths: collectAncestorFolders(paths) });
    model.setGitStatus(gitStatusRef.current);
  }, [model, paths]);

  useEffect(() => {
    model.setGitStatus(gitStatus);
  }, [model, gitStatus, viewedSet, changeByPath]);

  useEffect(() => {
    if (activeFile && fileSet.has(activeFile)) {
      try {
        model.scrollToPath(activeFile, { focus: false, offset: "nearest" });
      } catch {
        // ignore
      }
    }
  }, [model, activeFile, fileSet]);

  const treeStyle = useMemo(() => buildPierreTreeHostStyle(colorMode), [colorMode]);

  return <FileTree model={model} style={treeStyle} />;
}

export function IdeChangesPanel({
  tree,
  isGitRepo,
  isLoading,
  activeFile,
  flattenFolders,
  viewedSet,
  colorMode,
  onOpenDiff,
}: IdeChangesPanelProps) {
  const paths = tree?.paths ?? [];
  const changeByPath = useMemo(() => {
    const map = new Map<string, FileTreeSnapshot["changes"][number]>();
    for (const c of tree?.changes ?? []) map.set(c.path, c);
    return map;
  }, [tree?.changes]);
  const gitStatus = useMemo(() => buildPierreGitStatusEntries(tree?.changes ?? []), [tree?.changes]);
  const viewedCount = useMemo(() => paths.filter((p) => viewedSet.has(p)).length, [paths, viewedSet]);

  return (
    <VStack height="100%" style={{ minHeight: 0 }}>
      <HStack
        paddingInline={3}
        paddingBlock={2}
        align="center"
        justify="between"
        style={{ borderBottom: "1px solid var(--ax-border-subtle, #3333)" }}
      >
        <Text type="supporting" color="secondary">
          Changes ({paths.length})
        </Text>
        {paths.length > 0 && <Badge label={`${viewedCount}/${paths.length} viewed`} variant="neutral" />}
      </HStack>

      {!isGitRepo ? (
        <VStack padding={4} gap={2}>
          <Text type="supporting" color="secondary">
            Version control is not detected for this project. Switch to Explorer or Search to browse and read source files.
          </Text>
        </VStack>
      ) : isLoading && !tree ? (
        <VStack padding={4} align="center" justify="center" style={{ flex: 1 }}>
          <Spinner size="sm" aria-label="Loading changed files" />
        </VStack>
      ) : paths.length === 0 ? (
        <VStack padding={4} gap={1}>
          <Text type="supporting" color="secondary">
            No changed files in the selected comparison scope.
          </Text>
        </VStack>
      ) : (
        <div
          data-theme={colorMode}
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            padding: "4px 6px",
            colorScheme: colorMode,
          }}
        >
          <ChangesTreeView
            key={`changes:${flattenFolders ? "flat" : "nested"}`}
            paths={paths}
            changeByPath={changeByPath}
            gitStatus={gitStatus}
            activeFile={activeFile}
            flattenFolders={flattenFolders}
            viewedSet={viewedSet}
            colorMode={colorMode}
            onOpenDiff={onOpenDiff}
          />
        </div>
      )}
    </VStack>
  );
}
