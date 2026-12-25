import { Badge } from "@astryxdesign/core/Badge";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserIdeClient, FileTreeSnapshot } from "@speckit-studio/client/browser";
import { Files, GitCompareArrows, Search } from "lucide-react";
import type { RefObject } from "react";
import type { IdeSidebarMode } from "../../routes";
import { IdeChangesPanel } from "./ide-changes-panel";
import { IdeExplorerPanel, type IdeExplorerHandle } from "./ide-explorer-panel";
import { IdeSearchPanel } from "./ide-search-panel";

interface IdeSidebarProps {
  client: BrowserIdeClient;
  projectId: string;
  mode: IdeSidebarMode;
  explorerTree: FileTreeSnapshot | null;
  changesTree: FileTreeSnapshot | null;
  isGitRepo: boolean;
  isLoading: boolean;
  activeFile: string | null;
  flattenFolders: boolean;
  includeIgnored: boolean;
  viewedSet: ReadonlySet<string>;
  colorMode: "light" | "dark";
  searchFocusTrigger: number;
  explorerRef: RefObject<IdeExplorerHandle | null>;
  onChangeMode: (mode: IdeSidebarMode) => void;
  onToggleFlatten: (next: boolean) => void;
  onToggleIgnored: (next: boolean) => void;
  onOpenExplorerFile: (path: string) => void;
  onOpenChangesFile: (path: string) => void;
  onOpenSearchMatch: (path: string, line: number) => void;
}

export function IdeSidebar({
  client,
  projectId,
  mode,
  explorerTree,
  changesTree,
  isGitRepo,
  isLoading,
  activeFile,
  flattenFolders,
  includeIgnored,
  viewedSet,
  colorMode,
  searchFocusTrigger,
  explorerRef,
  onChangeMode,
  onToggleFlatten,
  onToggleIgnored,
  onOpenExplorerFile,
  onOpenChangesFile,
  onOpenSearchMatch,
}: IdeSidebarProps) {
  const changedCount = changesTree?.summary.changedFileCount ?? 0;

  return (
    <HStack height="100%" style={{ minHeight: 0 }}>
      {/* Narrow vertical activity bar */}
      <VStack
        paddingBlock={2}
        paddingInline={1}
        gap={1.5}
        align="center"
        style={{
          width: 44,
          flexShrink: 0,
          borderRight: "1px solid var(--ax-border-subtle, #3333)",
        }}
      >
        <IconButton
          label="Explorer"
          tooltip="Explorer (Full Project Tree)"
          size="md"
          variant={mode === "explorer" ? "primary" : "ghost"}
          icon={<Icon icon={Files} size="sm" />}
          onClick={() => onChangeMode("explorer")}
        />
        <IconButton
          label="Search"
          tooltip="Search Project (⌘⇧F)"
          size="md"
          variant={mode === "search" ? "primary" : "ghost"}
          icon={<Icon icon={Search} size="sm" />}
          onClick={() => onChangeMode("search")}
        />
        <VStack align="center" gap={0.5}>
          <IconButton
            label="Changes"
            tooltip="Source Control & Diffs"
            size="md"
            variant={mode === "changes" ? "primary" : "ghost"}
            icon={<Icon icon={GitCompareArrows} size="sm" />}
            onClick={() => onChangeMode("changes")}
          />
          {changedCount > 0 && <Badge label={String(changedCount)} variant="neutral" />}
        </VStack>
      </VStack>

      {/* Active sidebar mode panel */}
      <div style={{ flex: 1, minWidth: 0, height: "100%" }}>
        {mode === "explorer" && (
          <IdeExplorerPanel
            ref={explorerRef}
            tree={explorerTree}
            isLoading={isLoading}
            activeFile={activeFile}
            flattenFolders={flattenFolders}
            includeIgnored={includeIgnored}
            viewedSet={viewedSet}
            colorMode={colorMode}
            onToggleFlatten={onToggleFlatten}
            onToggleIgnored={onToggleIgnored}
            onOpenFile={onOpenExplorerFile}
          />
        )}
        {mode === "search" && (
          <IdeSearchPanel
            client={client}
            projectId={projectId}
            autoFocusTrigger={searchFocusTrigger}
            onSelectMatch={onOpenSearchMatch}
          />
        )}
        {mode === "changes" && (
          <IdeChangesPanel
            tree={changesTree}
            isGitRepo={isGitRepo}
            isLoading={isLoading}
            activeFile={activeFile}
            flattenFolders={flattenFolders}
            viewedSet={viewedSet}
            colorMode={colorMode}
            onOpenDiff={onOpenChangesFile}
          />
        )}
      </div>
    </HStack>
  );
}
