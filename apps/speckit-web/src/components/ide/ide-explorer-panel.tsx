import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { FileTree, useFileTree } from "@pierre/trees/react";
import type { FileTreeSnapshot } from "@speckit-studio/client/browser";
import { Eye, EyeOff, FolderTree, Layers } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, type MutableRefObject } from "react";
import { buildPierreGitStatusEntries, buildPierreTreeHostStyle } from "./ide-helpers";

export interface IdeExplorerHandle {
  revealFolder: (folderPath: string) => void;
}

interface IdeExplorerPanelProps {
  tree: FileTreeSnapshot | null;
  isLoading: boolean;
  activeFile: string | null;
  flattenFolders: boolean;
  includeIgnored: boolean;
  viewedSet: ReadonlySet<string>;
  colorMode: "light" | "dark";
  onToggleFlatten: (next: boolean) => void;
  onToggleIgnored: (next: boolean) => void;
  onOpenFile: (path: string) => void;
}

interface ExplorerTreeViewProps {
  paths: readonly string[];
  secretSet: ReadonlySet<string>;
  gitStatus: ReturnType<typeof buildPierreGitStatusEntries>;
  activeFile: string | null;
  flattenFolders: boolean;
  viewedSet: ReadonlySet<string>;
  colorMode: "light" | "dark";
  onOpenFile: (path: string) => void;
  handleRef: MutableRefObject<IdeExplorerHandle | null>;
}

/**
 * Mounted only once paths are available and keyed on `flattenFolders`, because
 * `@pierre/trees`'s `useFileTree` instantiates `new FileTree(options)` once on mount.
 */
function ExplorerTreeView({
  paths,
  secretSet,
  gitStatus,
  activeFile,
  flattenFolders,
  viewedSet,
  colorMode,
  onOpenFile,
  handleRef,
}: ExplorerTreeViewProps) {
  const fileSet = useMemo(() => new Set(paths), [paths]);
  const fileSetRef = useRef(fileSet);
  fileSetRef.current = fileSet;
  const secretSetRef = useRef(secretSet);
  secretSetRef.current = secretSet;
  const viewedSetRef = useRef(viewedSet);
  viewedSetRef.current = viewedSet;
  const gitStatusRef = useRef(gitStatus);
  gitStatusRef.current = gitStatus;
  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;

  const { model } = useFileTree({
    paths,
    flattenEmptyDirectories: flattenFolders,
    search: true,
    fileTreeSearchMode: "hide-non-matches",
    gitStatus,
    initialExpansion: "closed",
    onSelectionChange: (selected) => {
      const picked = selected[0];
      if (picked && fileSetRef.current.has(picked)) {
        onOpenFileRef.current(picked);
      }
    },
    renderRowDecoration: ({ item }) => {
      if (item.kind !== "file") return null;
      const badges: string[] = [];
      if (secretSetRef.current.has(item.path)) badges.push("🔒");
      if (viewedSetRef.current.has(item.path)) badges.push("✓");
      if (badges.length === 0) return null;
      return {
        text: badges.join(" "),
        title: [
          secretSetRef.current.has(item.path) ? "Secret-pattern file (masked)" : "",
          viewedSetRef.current.has(item.path) ? "Marked viewed" : "",
        ]
          .filter(Boolean)
          .join(" · "),
      };
    },
  });

  const prevPathsRef = useRef(paths);
  useEffect(() => {
    if (prevPathsRef.current === paths) return;
    prevPathsRef.current = paths;
    const expanded = model.getExpandedPaths();
    model.resetPaths(paths, expanded.length > 0 ? { initialExpandedPaths: expanded } : undefined);
    model.setGitStatus(gitStatusRef.current);
  }, [model, paths]);

  useEffect(() => {
    model.setGitStatus(gitStatus);
  }, [model, gitStatus, viewedSet, secretSet]);

  useEffect(() => {
    if (activeFile && fileSet.has(activeFile)) {
      try {
        model.scrollToPath(activeFile, { focus: false, offset: "nearest" });
      } catch {
        // ignore if path not yet mounted
      }
    }
  }, [model, activeFile, fileSet]);

  useEffect(() => {
    handleRef.current = {
      revealFolder: (folderPath: string) => {
        const normalized = folderPath.endsWith("/") ? folderPath : `${folderPath}/`;
        const item = model.getItem(normalized) ?? model.getItem(folderPath);
        if (item && "expand" in item && typeof item.expand === "function") {
          item.expand();
        }
        try {
          model.scrollToPath(normalized, { focus: true, offset: "center" });
        } catch {
          // ignore
        }
      },
    };
    return () => {
      handleRef.current = null;
    };
  }, [handleRef, model]);

  const treeStyle = useMemo(() => buildPierreTreeHostStyle(colorMode), [colorMode]);

  return <FileTree model={model} style={treeStyle} />;
}

export const IdeExplorerPanel = forwardRef<IdeExplorerHandle, IdeExplorerPanelProps>(function IdeExplorerPanel(
  {
    tree,
    isLoading,
    activeFile,
    flattenFolders,
    includeIgnored,
    viewedSet,
    colorMode,
    onToggleFlatten,
    onToggleIgnored,
    onOpenFile,
  },
  ref,
) {
  const paths = tree?.paths ?? [];
  const secretSet = useMemo(() => new Set(tree?.secretPaths ?? []), [tree?.secretPaths]);
  const gitStatus = useMemo(() => buildPierreGitStatusEntries(tree?.changes ?? []), [tree?.changes]);
  const treeHandleRef = useRef<IdeExplorerHandle | null>(null);

  useImperativeHandle(
    ref,
    () => ({
      revealFolder: (folderPath: string) => {
        treeHandleRef.current?.revealFolder(folderPath);
      },
    }),
    [],
  );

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
          Explorer {tree ? `(${tree.totalFileCount.toLocaleString()})` : ""}
        </Text>
        <HStack gap={1}>
          <IconButton
            label={flattenFolders ? "Disable folder compacting" : "Enable folder compacting"}
            tooltip={flattenFolders ? "Compact folders: On" : "Compact folders: Off"}
            size="sm"
            variant={flattenFolders ? "secondary" : "ghost"}
            icon={<Icon icon={flattenFolders ? Layers : FolderTree} size="xsm" />}
            onClick={() => onToggleFlatten(!flattenFolders)}
          />
          <IconButton
            label={includeIgnored ? "Hide gitignored files" : "Show gitignored files"}
            tooltip={includeIgnored ? "Showing ignored files" : "Show ignored files"}
            size="sm"
            variant={includeIgnored ? "secondary" : "ghost"}
            icon={<Icon icon={includeIgnored ? Eye : EyeOff} size="xsm" />}
            onClick={() => onToggleIgnored(!includeIgnored)}
          />
        </HStack>
      </HStack>

      {isLoading && !tree ? (
        <VStack padding={4} align="center" justify="center" style={{ flex: 1 }}>
          <Spinner size="sm" aria-label="Loading project files" />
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
          {paths.length === 0 ? (
            <VStack padding={4} align="center">
              <Text type="supporting" color="secondary">
                No readable files found in this project.
              </Text>
            </VStack>
          ) : (
            <ExplorerTreeView
              key={`explorer:${flattenFolders ? "flat" : "nested"}`}
              paths={paths}
              secretSet={secretSet}
              gitStatus={gitStatus}
              activeFile={activeFile}
              flattenFolders={flattenFolders}
              viewedSet={viewedSet}
              colorMode={colorMode}
              onOpenFile={onOpenFile}
              handleRef={treeHandleRef}
            />
          )}
        </div>
      )}
    </VStack>
  );
});
