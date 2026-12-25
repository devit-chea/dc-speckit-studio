import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { File, type SelectedLineRange } from "@pierre/diffs/react";
import type { BrowserIdeClient, ReadOnlyFileDocument } from "@speckit-studio/client/browser";
import { Bot, ChevronDown, ChevronUp, Copy, Link2, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { IdeLineSelection } from "../../routes";
import { formatLineReference, sliceLinesExcerpt } from "./ide-helpers";
import {
  BinaryFileState,
  EmptyFileState,
  MinifiedLineBanner,
  OversizedFileState,
  SafeImagePreview,
  SecretFileRevealGate,
} from "./ide-special-states";

interface IdeSourceRendererProps {
  client: BrowserIdeClient;
  projectId: string;
  fileDoc: ReadOnlyFileDocument;
  colorMode: "light" | "dark";
  selectedLines: IdeLineSelection | null;
  findOpenTrigger: number;
  onSelectLines: (range: IdeLineSelection | null) => void;
  onRevealSecret: (path: string) => void;
  onForceLoad: (path: string) => void;
  onAskAgent: (payload: {
    path: string;
    startLine: number;
    endLine: number;
    side: "source";
    excerpt: string;
    isSecret: boolean;
  }) => void;
}

export function IdeSourceRenderer({
  client,
  projectId,
  fileDoc,
  colorMode,
  selectedLines,
  findOpenTrigger,
  onSelectLines,
  onRevealSecret,
  onForceLoad,
  onAskAgent,
}: IdeSourceRendererProps) {
  const [isFindOpen, setIsFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [findIdx, setFindIdx] = useState(0);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (findOpenTrigger > 0) setIsFindOpen(true);
  }, [findOpenTrigger]);

  const matchedLineNumbers = useMemo(() => {
    if (!findQuery.trim() || !fileDoc.content) return [];
    const needle = findQuery.toLowerCase();
    const lines = fileDoc.content.split("\n");
    const out: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.toLowerCase().includes(needle)) out.push(i + 1);
    }
    return out;
  }, [findQuery, fileDoc.content]);

  useEffect(() => {
    setFindIdx(0);
    if (matchedLineNumbers.length > 0 && findQuery.trim()) {
      onSelectLines({ startLine: matchedLineNumbers[0]!, endLine: matchedLineNumbers[0]! });
    }
  }, [findQuery, matchedLineNumbers.length]);

  const jumpFindMatch = useCallback(
    (delta: 1 | -1) => {
      if (matchedLineNumbers.length === 0) return;
      const next = (findIdx + delta + matchedLineNumbers.length) % matchedLineNumbers.length;
      setFindIdx(next);
      const line = matchedLineNumbers[next]!;
      onSelectLines({ startLine: line, endLine: line });
    },
    [matchedLineNumbers, findIdx, onSelectLines],
  );

  const flashCopied = (label: string) => {
    setCopiedNotice(label);
    setTimeout(() => setCopiedNotice(null), 1500);
  };

  if (fileDoc.isMasked) {
    return (
      <SecretFileRevealGate
        path={fileDoc.path}
        sizeBytes={fileDoc.sizeBytes}
        onReveal={() => onRevealSecret(fileDoc.path)}
      />
    );
  }

  if (fileDoc.kind === "empty") {
    return <EmptyFileState path={fileDoc.path} />;
  }

  if (fileDoc.kind === "image" && fileDoc.imageMeta) {
    return (
      <SafeImagePreview
        client={client}
        projectId={projectId}
        path={fileDoc.path}
        mimeType={fileDoc.imageMeta.mimeType}
        sizeBytes={fileDoc.sizeBytes}
        refName={fileDoc.ref ?? undefined}
        revealSecret={fileDoc.isSecret}
      />
    );
  }

  if (fileDoc.isTruncated) {
    return (
      <OversizedFileState
        path={fileDoc.path}
        sizeBytes={fileDoc.sizeBytes}
        onForceLoad={() => onForceLoad(fileDoc.path)}
      />
    );
  }

  if (fileDoc.kind === "binary" || fileDoc.content === null) {
    return <BinaryFileState path={fileDoc.path} sizeBytes={fileDoc.sizeBytes} />;
  }

  const pierreFile = useMemo(
    () => ({
      name: fileDoc.path,
      contents: fileDoc.content ?? "",
      cacheKey: `ide-file:${projectId}:${fileDoc.ref ?? "wd"}:${fileDoc.path}:${fileDoc.sizeBytes}`,
    }),
    [projectId, fileDoc.ref, fileDoc.path, fileDoc.content, fileDoc.sizeBytes],
  );

  const pierreSelected: SelectedLineRange | null = selectedLines
    ? { start: selectedLines.startLine, end: selectedLines.endLine }
    : null;

  const fileOptions = useMemo(
    () => ({
      theme: { dark: "pierre-dark", light: "pierre-light" } as const,
      themeType: colorMode,
      disableFileHeader: true,
      enableLineSelection: true,
      overflow: (fileDoc.hasLongLines ? "wrap" : "scroll") as "wrap" | "scroll",
      onLineSelected: (range: SelectedLineRange | null) => {
        if (!range) {
          onSelectLines(null);
          return;
        }
        onSelectLines({
          startLine: Math.min(range.start, range.end),
          endLine: Math.max(range.start, range.end),
        });
      },
    }),
    [colorMode, fileDoc.hasLongLines, onSelectLines],
  );

  return (
    <VStack height="100%" style={{ minHeight: 0 }}>
      {fileDoc.hasLongLines && <MinifiedLineBanner />}

      {isFindOpen && (
        <HStack
          paddingInline={3}
          paddingBlock={1.5}
          gap={2}
          align="center"
          style={{ borderBottom: "1px solid var(--ax-border-subtle, #3333)" }}
        >
          <Icon icon={Search} size="xsm" />
          <div style={{ width: 260 }}>
            <TextInput
              label="Find in file"
              placeholder="Find in file…"
              value={findQuery}
              onChange={setFindQuery}
            />
          </div>
          <Text type="supporting" color="secondary">
            {findQuery.trim()
              ? matchedLineNumbers.length > 0
                ? `${findIdx + 1} / ${matchedLineNumbers.length} lines`
                : "0 matches"
              : ""}
          </Text>
          <IconButton
            label="Previous match"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ChevronUp} size="xsm" />}
            isDisabled={matchedLineNumbers.length === 0}
            onClick={() => jumpFindMatch(-1)}
          />
          <IconButton
            label="Next match"
            size="sm"
            variant="ghost"
            icon={<Icon icon={ChevronDown} size="xsm" />}
            isDisabled={matchedLineNumbers.length === 0}
            onClick={() => jumpFindMatch(1)}
          />
          <IconButton
            label="Close find"
            size="sm"
            variant="ghost"
            icon={<Icon icon={X} size="xsm" />}
            onClick={() => {
              setIsFindOpen(false);
              setFindQuery("");
            }}
          />
        </HStack>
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
            Selected <code>{formatLineReference(fileDoc.path, selectedLines.startLine, selectedLines.endLine)}</code>
            {copiedNotice ? ` · ${copiedNotice}` : ""}
          </Text>
          <HStack gap={1.5}>
            <Button
              label="Copy reference"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Link2} size="xsm" />}
              onClick={() => {
                const ref = formatLineReference(fileDoc.path, selectedLines.startLine, selectedLines.endLine);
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
                const excerpt = sliceLinesExcerpt(fileDoc.content, selectedLines.startLine, selectedLines.endLine);
                void navigator.clipboard?.writeText(excerpt);
                flashCopied("Snippet copied");
              }}
            />
            <Button
              label={fileDoc.isSecret ? "Ask Agent (blocked for secret)" : "Ask Agent"}
              size="sm"
              variant="primary"
              icon={<Icon icon={Bot} size="xsm" />}
              isDisabled={fileDoc.isSecret}
              onClick={() => {
                const excerpt = sliceLinesExcerpt(fileDoc.content, selectedLines.startLine, selectedLines.endLine);
                onAskAgent({
                  path: fileDoc.path,
                  startLine: selectedLines.startLine,
                  endLine: selectedLines.endLine,
                  side: "source",
                  excerpt,
                  isSecret: fileDoc.isSecret,
                });
              }}
            />
          </HStack>
        </HStack>
      )}

      <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
        <File file={pierreFile} options={fileOptions} selectedLines={pierreSelected} />
      </div>
    </VStack>
  );
}
