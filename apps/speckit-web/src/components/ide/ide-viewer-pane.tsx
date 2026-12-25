import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type {
  BrowserIdeClient,
  FileDiffDocument,
  FileTreeChangeEntry,
  ReadOnlyFileDocument,
} from "@speckit-studio/client/browser";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  FileCode2,
  FolderOpen,
  Search,
  X,
} from "lucide-react";
import { Fragment, useState } from "react";
import type { IdeLineSelection, IdeViewMode } from "../../routes";
import { IdeDiffRenderer } from "./ide-diff-renderer";
import { IdeSourceRenderer } from "./ide-source-renderer";
import type { DiffLayoutMode, IdeTab } from "./use-ide-workspace";

interface IdeViewerPaneProps {
  client: BrowserIdeClient;
  projectId: string;
  tabs: readonly IdeTab[];
  activeFile: string | null;
  activeMode: IdeViewMode;
  diffLayout: DiffLayoutMode;
  colorMode: "light" | "dark";
  isGitRepo: boolean;
  activeChangeEntry: FileTreeChangeEntry | null;
  changedFileCount: number;
  isViewed: boolean;
  fileDoc: ReadOnlyFileDocument | null;
  diffDoc: FileDiffDocument | null;
  isLoading: boolean;
  contentError: string | null;
  selectedLines: IdeLineSelection | null;
  findOpenTrigger: number;
  onSelectTab: (path: string) => void;
  onCloseTab: (path: string) => void;
  onToggleMode: (mode: IdeViewMode) => void;
  onToggleViewed: (path: string) => void;
  onStepChangedFile: (dir: 1 | -1, onlyUnviewed?: boolean) => void;
  onRevealBreadcrumbFolder: (folderPath: string) => void;
  onSelectLines: (range: IdeLineSelection | null) => void;
  onRevealSecret: (path: string) => void;
  onForceLoad: (path: string) => void;
  onOpenQuickOpen: () => void;
  onTriggerFind: () => void;
  onAskAgent: (payload: {
    path: string;
    startLine: number;
    endLine: number;
    side: "old" | "new" | "source";
    excerpt: string;
    isSecret: boolean;
  }) => void;
}

export function IdeViewerPane(props: IdeViewerPaneProps) {
  const {
    tabs,
    activeFile,
    activeMode,
    activeChangeEntry,
    isGitRepo,
    changedFileCount,
    isViewed,
    fileDoc,
    diffDoc,
    isLoading,
    contentError,
  } = props;
  const [copiedPath, setCopiedPath] = useState(false);

  const segments = activeFile ? activeFile.split("/") : [];
  const canViewDiff = Boolean(isGitRepo && activeChangeEntry);

  const copyActivePath = () => {
    if (!activeFile) return;
    void navigator.clipboard?.writeText(activeFile);
    setCopiedPath(true);
    setTimeout(() => setCopiedPath(false), 1200);
  };

  return (
    <VStack height="100%" style={{ minHeight: 0, minWidth: 0 }}>
      {/* Multi-file tab bar */}
      {tabs.length > 0 && (
        <HStack
          paddingInline={2}
          paddingBlock={1}
          gap={1}
          align="center"
          style={{
            borderBottom: "1px solid var(--ax-border-subtle, #3333)",
            overflowX: "auto",
            flexShrink: 0,
          }}
        >
          {tabs.map((tab) => {
            const isActive = tab.path === activeFile;
            const fileName = tab.path.split("/").pop() ?? tab.path;
            return (
              <HStack
                key={tab.path}
                gap={1}
                align="center"
                style={{
                  padding: "4px 8px",
                  borderRadius: 6,
                  flexShrink: 0,
                  background: isActive ? "var(--ax-bg-subtle, rgba(120,120,120,0.18))" : "transparent",
                  border: isActive
                    ? "1px solid var(--ax-border-default, rgba(120,120,120,0.35))"
                    : "1px solid transparent",
                }}
              >
                <button
                  type="button"
                  onClick={() => props.onSelectTab(tab.path)}
                  title={tab.path}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: isActive ? 600 : 400,
                    padding: 0,
                  }}
                >
                  {fileName}
                  {tab.mode === "diff" ? " (diff)" : ""}
                </button>
                <IconButton
                  label={`Close ${fileName}`}
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={X} size="xsm" />}
                  onClick={() => props.onCloseTab(tab.path)}
                />
              </HStack>
            );
          })}
        </HStack>
      )}

      {/* Breadcrumbs & file action bar */}
      {activeFile && (
        <HStack
          paddingInline={3}
          paddingBlock={1.5}
          gap={2}
          align="center"
          justify="between"
          style={{
            borderBottom: "1px solid var(--ax-border-subtle, #3333)",
            flexShrink: 0,
            flexWrap: "wrap",
          }}
        >
          <HStack gap={1} align="center" style={{ minWidth: 0, flexWrap: "wrap" }}>
            <Icon icon={FolderOpen} size="xsm" />
            {segments.map((seg, idx) => {
              const isLast = idx === segments.length - 1;
              const prefix = segments.slice(0, idx + 1).join("/");
              return (
                <Fragment key={prefix}>
                  {idx > 0 && (
                    <Text type="supporting" color="secondary">
                      /
                    </Text>
                  )}
                  {isLast ? (
                    <Text type="supporting" style={{ fontWeight: 600 }}>
                      {seg}
                    </Text>
                  ) : (
                    <button
                      type="button"
                      onClick={() => props.onRevealBreadcrumbFolder(prefix)}
                      style={{
                        border: "none",
                        background: "transparent",
                        color: "inherit",
                        opacity: 0.8,
                        cursor: "pointer",
                        fontSize: 12,
                        padding: "1px 3px",
                        borderRadius: 4,
                      }}
                    >
                      {seg}
                    </button>
                  )}
                </Fragment>
              );
            })}
            {activeChangeEntry && (
              <Badge
                label={
                  activeChangeEntry.oldPath
                    ? `${activeChangeEntry.status} ← ${activeChangeEntry.oldPath}`
                    : activeChangeEntry.status
                }
                variant={activeChangeEntry.status === "deleted" ? "warning" : "neutral"}
              />
            )}
            <IconButton
              label={copiedPath ? "Copied path" : "Copy file path"}
              tooltip={copiedPath ? "Copied!" : "Copy relative path"}
              size="sm"
              variant="ghost"
              icon={<Icon icon={Copy} size="xsm" />}
              onClick={copyActivePath}
            />
          </HStack>

          <HStack gap={1.5} align="center">
            {activeMode === "source" && (
              <IconButton
                label="Find in file"
                tooltip="Find in file (⌘F)"
                size="sm"
                variant="ghost"
                icon={<Icon icon={Search} size="xsm" />}
                onClick={props.onTriggerFind}
              />
            )}
            {canViewDiff && (
              <SegmentedControl
                size="sm"
                label="File view mode"
                value={activeMode}
                onChange={(val) => props.onToggleMode(val as IdeViewMode)}
              >
                <SegmentedControlItem value="source" label="Full file" />
                <SegmentedControlItem value="diff" label="Diff" />
              </SegmentedControl>
            )}
            {activeChangeEntry && (
              <Button
                label={isViewed ? "Viewed" : "Mark viewed"}
                size="sm"
                variant={isViewed ? "primary" : "secondary"}
                icon={<Icon icon={isViewed ? CheckCircle2 : Circle} size="xsm" />}
                onClick={() => props.onToggleViewed(activeFile)}
              />
            )}
            {changedFileCount > 1 && (
              <HStack gap={0.5}>
                <IconButton
                  label="Previous changed file"
                  tooltip="Previous changed file (Alt+↑)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={ChevronLeft} size="xsm" />}
                  onClick={() => props.onStepChangedFile(-1)}
                />
                <IconButton
                  label="Next changed file"
                  tooltip="Next changed file (Alt+↓)"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={ChevronRight} size="xsm" />}
                  onClick={() => props.onStepChangedFile(1)}
                />
              </HStack>
            )}
          </HStack>
        </HStack>
      )}

      {/* Main viewer surface */}
      <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
        {!activeFile ? (
          <VStack height="100%" align="center" justify="center" padding={6} gap={3}>
            <EmptyState
              icon={<Icon icon={FileCode2} size="lg" />}
              title="Read-Only Online IDE"
              description="Select any file from Explorer, search across the repository, or switch to Changes to review syntax-highlighted diffs."
            />
            <HStack gap={2}>
              <Button label="Quick Open (⌘P)" variant="secondary" onClick={props.onOpenQuickOpen} />
              {changedFileCount > 0 && (
                <Button
                  label={`Review Changes (${changedFileCount})`}
                  variant="primary"
                  onClick={() => props.onStepChangedFile(1)}
                />
              )}
            </HStack>
          </VStack>
        ) : isLoading ? (
          <VStack height="100%" align="center" justify="center">
            <Spinner size="md" aria-label={`Loading ${activeFile}`} />
          </VStack>
        ) : contentError ? (
          <VStack padding={6} gap={3} align="start">
            <Banner status="error" title={contentError} />
            <Button label="Close tab" variant="secondary" onClick={() => props.onCloseTab(activeFile)} />
          </VStack>
        ) : activeMode === "diff" && diffDoc ? (
          <IdeDiffRenderer
            client={props.client}
            projectId={props.projectId}
            diffDoc={diffDoc}
            diffLayout={props.diffLayout}
            colorMode={props.colorMode}
            selectedLines={props.selectedLines}
            onSelectLines={props.onSelectLines}
            onRevealSecret={props.onRevealSecret}
            onForceLoad={props.onForceLoad}
            onAskAgent={props.onAskAgent}
          />
        ) : fileDoc ? (
          <IdeSourceRenderer
            client={props.client}
            projectId={props.projectId}
            fileDoc={fileDoc}
            colorMode={props.colorMode}
            selectedLines={props.selectedLines}
            findOpenTrigger={props.findOpenTrigger}
            onSelectLines={props.onSelectLines}
            onRevealSecret={props.onRevealSecret}
            onForceLoad={props.onForceLoad}
            onAskAgent={props.onAskAgent}
          />
        ) : null}
      </div>
    </VStack>
  );
}
