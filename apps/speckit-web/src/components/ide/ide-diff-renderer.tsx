import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { MultiFileDiff, PatchDiff, type SelectedLineRange } from "@pierre/diffs/react";
import type { BrowserIdeClient, FileDiffDocument } from "@speckit-studio/client/browser";
import { Bot, Copy, FileDiff as FileDiffIcon, Link2 } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { IdeLineSelection } from "../../routes";
import { formatLineReference, sliceLinesExcerpt } from "./ide-helpers";
import {
  BinaryFileState,
  OversizedFileState,
  SafeImageDiffPreview,
  SecretFileRevealGate,
} from "./ide-special-states";
import type { DiffLayoutMode } from "./use-ide-workspace";

interface IdeDiffRendererProps {
  client: BrowserIdeClient;
  projectId: string;
  diffDoc: FileDiffDocument;
  diffLayout: DiffLayoutMode;
  colorMode: "light" | "dark";
  selectedLines: IdeLineSelection | null;
  onSelectLines: (range: IdeLineSelection | null) => void;
  onRevealSecret: (path: string) => void;
  onForceLoad: (path: string) => void;
  onAskAgent: (payload: {
    path: string;
    startLine: number;
    endLine: number;
    side: "old" | "new";
    excerpt: string;
    isSecret: boolean;
  }) => void;
}

export function IdeDiffRenderer({
  client,
  projectId,
  diffDoc,
  diffLayout,
  colorMode,
  selectedLines,
  onSelectLines,
  onRevealSecret,
  onForceLoad,
  onAskAgent,
}: IdeDiffRendererProps) {
  const [selectedSide, setSelectedSide] = useState<"old" | "new">("new");
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  const loadDiffFiles = useCallback(async () => {
    const oldTargetPath = diffDoc.oldPath ?? diffDoc.path;
    const [oldRes, newRes] = await Promise.all([
      diffDoc.oldRef && diffDoc.status !== "added" && diffDoc.status !== "untracked"
        ? client
            .getFile(projectId, {
              path: oldTargetPath,
              ref: diffDoc.oldRef,
              revealSecret: diffDoc.isSecret,
              force: true,
            })
            .catch(() => null)
        : Promise.resolve(null),
      diffDoc.status !== "deleted"
        ? client
            .getFile(projectId, {
              path: diffDoc.path,
              ...(diffDoc.newRef ? { ref: diffDoc.newRef } : {}),
              revealSecret: diffDoc.isSecret,
              force: true,
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    return {
      oldFile: {
        name: oldTargetPath,
        contents: oldRes?.content ?? "",
      },
      newFile: {
        name: diffDoc.path,
        contents: newRes?.content ?? "",
      },
    };
  }, [client, projectId, diffDoc]);

  const diffOptions = useMemo(
    () => ({
      theme: { dark: "pierre-dark", light: "pierre-light" } as const,
      themeType: colorMode,
      diffStyle: diffLayout,
      diffIndicators: "bars" as const,
      disableFileHeader: true,
      enableLineSelection: true,
      loadDiffFiles,
      onLineSelected: (range: SelectedLineRange | null) => {
        if (!range) {
          onSelectLines(null);
          return;
        }
        setSelectedSide(range.side === "deletions" ? "old" : "new");
        onSelectLines({
          startLine: Math.min(range.start, range.end),
          endLine: Math.max(range.start, range.end),
        });
      },
    }),
    [colorMode, diffLayout, loadDiffFiles, onSelectLines],
  );

  if (diffDoc.isMasked) {
    return <SecretFileRevealGate path={diffDoc.path} onReveal={() => onRevealSecret(diffDoc.path)} />;
  }

  if (diffDoc.isImage && diffDoc.imageComparison) {
    return (
      <SafeImageDiffPreview
        client={client}
        projectId={projectId}
        path={diffDoc.path}
        oldPath={diffDoc.oldPath}
        oldRef={diffDoc.oldRef}
        newRef={diffDoc.newRef}
        comparison={diffDoc.imageComparison}
        revealSecret={diffDoc.isSecret}
      />
    );
  }

  if (diffDoc.isBinary) {
    return <BinaryFileState path={diffDoc.path} />;
  }

  if (diffDoc.isTruncated) {
    return (
      <OversizedFileState
        path={diffDoc.path}
        sizeBytes={1_500_000}
        onForceLoad={() => onForceLoad(diffDoc.path)}
      />
    );
  }

  if (diffDoc.isModeOnly) {
    return (
      <VStack height="100%" align="center" justify="center" padding={6}>
        <EmptyState
          icon={<Icon icon={FileDiffIcon} size="lg" />}
          title="File mode changed"
          description={`${diffDoc.path}: mode ${diffDoc.oldMode ?? "?"} → ${diffDoc.newMode ?? "?"} (no content changes).`}
        />
      </VStack>
    );
  }

  const hasInlinePair = diffDoc.oldContent !== null && diffDoc.newContent !== null;
  const hasPatch = Boolean(diffDoc.patch && diffDoc.patch.trim().length > 0);

  if (!hasInlinePair && !hasPatch) {
    return (
      <VStack height="100%" align="center" justify="center" padding={6}>
        <EmptyState
          icon={<Icon icon={FileDiffIcon} size="lg" />}
          title={diffDoc.status === "renamed" ? "Pure file rename" : "No diff changes"}
          description={
            diffDoc.oldPath
              ? `Renamed ${diffDoc.oldPath} → ${diffDoc.path} with no content edits.`
              : `No differences found for ${diffDoc.path} in this scope.`
          }
        />
      </VStack>
    );
  }

  const pierreSelected: SelectedLineRange | null = selectedLines
    ? {
        start: selectedLines.startLine,
        end: selectedLines.endLine,
        side: selectedSide === "old" ? "deletions" : "additions",
      }
    : null;

  const extractSelectedExcerpt = (): string => {
    if (!selectedLines) return "";
    const targetText = selectedSide === "old" ? diffDoc.oldContent : diffDoc.newContent;
    if (targetText) {
      return sliceLinesExcerpt(targetText, selectedLines.startLine, selectedLines.endLine);
    }
    return diffDoc.patch ? sliceLinesExcerpt(diffDoc.patch, 1, 60) : "";
  };

  const flashCopied = (label: string) => {
    setCopiedNotice(label);
    setTimeout(() => setCopiedNotice(null), 1500);
  };

  return (
    <VStack height="100%" style={{ minHeight: 0 }}>
      {diffDoc.hasConflicts && (
        <Banner
          status="warning"
          title="Unresolved merge conflict markers detected in this file. Viewing in read-only inspection mode."
        />
      )}

      {selectedLines && (
        <HStack
          paddingInline={3}
          paddingBlock={1.5}
          gap={2}
          align="center"
          justify="between"
          style={{
            borderBottom: "1px solid var(--ax-border-subtle, #3333)",
            background: "var(--ax-bg-subtle, rgba(120,120,120,0.08))",
          }}
        >
          <Text type="supporting">
            Selected <code>{formatLineReference(diffDoc.path, selectedLines.startLine, selectedLines.endLine)}</code>{" "}
            ({selectedSide === "old" ? "base" : "updated"})
            {copiedNotice ? ` · ${copiedNotice}` : ""}
          </Text>
          <HStack gap={1.5}>
            <Button
              label="Copy reference"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Link2} size="xsm" />}
              onClick={() => {
                const ref = formatLineReference(diffDoc.path, selectedLines.startLine, selectedLines.endLine);
                void navigator.clipboard?.writeText(ref);
                flashCopied("Reference copied");
              }}
            />
            <Button
              label="Copy snippet"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Copy} size="xsm" />}
              onClick={() => {
                void navigator.clipboard?.writeText(extractSelectedExcerpt());
                flashCopied("Snippet copied");
              }}
            />
            <Button
              label={diffDoc.isSecret ? "Ask Agent (blocked for secret)" : "Ask Agent"}
              size="sm"
              variant="primary"
              icon={<Icon icon={Bot} size="xsm" />}
              isDisabled={diffDoc.isSecret}
              onClick={() => {
                onAskAgent({
                  path: diffDoc.path,
                  startLine: selectedLines.startLine,
                  endLine: selectedLines.endLine,
                  side: selectedSide,
                  excerpt: extractSelectedExcerpt(),
                  isSecret: diffDoc.isSecret,
                });
              }}
            />
          </HStack>
        </HStack>
      )}

      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        {hasInlinePair ? (
          <MultiFileDiff
            oldFile={{
              name: diffDoc.oldPath ?? diffDoc.path,
              contents: diffDoc.oldContent ?? "",
              cacheKey: `ide-old:${projectId}:${diffDoc.oldRef ?? "empty"}:${diffDoc.oldPath ?? diffDoc.path}:${(diffDoc.oldContent ?? "").length}`,
            }}
            newFile={{
              name: diffDoc.path,
              contents: diffDoc.newContent ?? "",
              cacheKey: `ide-new:${projectId}:${diffDoc.newRef ?? "wd"}:${diffDoc.path}:${(diffDoc.newContent ?? "").length}`,
            }}
            options={diffOptions}
            selectedLines={pierreSelected}
          />
        ) : (
          <PatchDiff patch={diffDoc.patch ?? ""} options={diffOptions} selectedLines={pierreSelected} />
        )}
      </div>
    </VStack>
  );
}
