import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserIdeClient, ProjectSearchResponse } from "@speckit-studio/client/browser";
import { CaseSensitive, Regex, Search, WholeWord } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

interface IdeSearchPanelProps {
  client: BrowserIdeClient;
  projectId: string;
  autoFocusTrigger?: number;
  onSelectMatch: (filePath: string, line: number) => void;
}

export function IdeSearchPanel({ client, projectId, autoFocusTrigger = 0, onSelectMatch }: IdeSearchPanelProps) {
  const [query, setQuery] = useState("");
  const [isRegex, setIsRegex] = useState(false);
  const [isCaseSensitive, setIsCaseSensitive] = useState(false);
  const [isWholeWord, setIsWholeWord] = useState(false);
  const [includeGlob, setIncludeGlob] = useState("");
  const [excludeGlob, setExcludeGlob] = useState("");
  const [result, setResult] = useState<ProjectSearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (autoFocusTrigger > 0) {
      formRef.current?.querySelector("input")?.focus();
    }
  }, [autoFocusTrigger]);

  const runSearch = useCallback(async () => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResult(null);
      setError(null);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsSearching(true);
    setError(null);

    try {
      const res = await client.search(
        projectId,
        {
          q: trimmed,
          isRegex,
          isCaseSensitive,
          isWholeWord,
          ...(includeGlob.trim() ? { includeGlob: includeGlob.trim() } : {}),
          ...(excludeGlob.trim() ? { excludeGlob: excludeGlob.trim() } : {}),
          maxMatches: 250,
        },
        controller.signal,
      );
      setResult(res);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSearching(false);
    }
  }, [client, projectId, query, isRegex, isCaseSensitive, isWholeWord, includeGlob, excludeGlob]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return (
    <VStack height="100%" style={{ minHeight: 0 }}>
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch();
        }}
        style={{ padding: 10, borderBottom: "1px solid var(--ax-border-subtle, #3333)" }}
      >
        <VStack gap={2}>
          <TextInput
            label="Search project"
            placeholder="Search across repository…"
            value={query}
            onChange={setQuery}
          />
          <HStack gap={1} align="center" justify="between">
            <HStack gap={1}>
              <IconButton
                label="Match case"
                tooltip="Match case"
                size="sm"
                variant={isCaseSensitive ? "primary" : "ghost"}
                icon={<Icon icon={CaseSensitive} size="xsm" />}
                onClick={() => setIsCaseSensitive((v) => !v)}
              />
              <IconButton
                label="Whole word"
                tooltip="Match whole word"
                size="sm"
                variant={isWholeWord ? "primary" : "ghost"}
                icon={<Icon icon={WholeWord} size="xsm" />}
                onClick={() => setIsWholeWord((v) => !v)}
              />
              <IconButton
                label="Regular expression"
                tooltip="Use regular expression"
                size="sm"
                variant={isRegex ? "primary" : "ghost"}
                icon={<Icon icon={Regex} size="xsm" />}
                onClick={() => setIsRegex((v) => !v)}
              />
            </HStack>
            <Button
              label="Search"
              size="sm"
              variant="secondary"
              icon={<Icon icon={Search} size="xsm" />}
              onClick={() => void runSearch()}
            />
          </HStack>
          <HStack gap={1}>
            <TextInput
              label="Include files"
              placeholder="Include (e.g. src/**)"
              value={includeGlob}
              onChange={setIncludeGlob}
            />
            <TextInput
              label="Exclude files"
              placeholder="Exclude (e.g. *.test.ts)"
              value={excludeGlob}
              onChange={setExcludeGlob}
            />
          </HStack>
        </VStack>
      </form>

      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 8 }}>
        {isSearching && (
          <VStack padding={4} align="center">
            <Spinner size="sm" aria-label="Searching project" />
          </VStack>
        )}
        {error && <Banner status="error" title={error} />}
        {result && !isSearching && (
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              {result.totalMatches} match{result.totalMatches === 1 ? "" : "es"} in {result.totalFiles} file
              {result.totalFiles === 1 ? "" : "s"} ({result.durationMs} ms)
              {result.isTruncated ? " · truncated" : ""}
            </Text>
            {result.files.length === 0 ? (
              <Text type="supporting" color="secondary">
                No matches found. Secret-pattern files and binary files are excluded automatically.
              </Text>
            ) : (
              result.files.map((group) => (
                <VStack key={group.path} gap={1} style={{ marginBottom: 6 }}>
                  <Text type="supporting" style={{ fontWeight: 600, wordBreak: "break-all" }}>
                    {group.path} ({group.matchCount})
                  </Text>
                  {group.matches.map((m, idx) => (
                    <button
                      key={`${group.path}:${m.line}:${m.column}:${idx}`}
                      type="button"
                      onClick={() => onSelectMatch(group.path, m.line)}
                      style={{
                        textAlign: "left",
                        background: "transparent",
                        border: "none",
                        padding: "3px 6px",
                        borderRadius: 4,
                        cursor: "pointer",
                        fontFamily: "monospace",
                        fontSize: 12,
                        color: "inherit",
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      <span style={{ opacity: 0.6, marginRight: 6 }}>L{m.line}</span>
                      <span>{m.lineText.trim()}</span>
                    </button>
                  ))}
                </VStack>
              ))
            )}
          </VStack>
        )}
      </div>
    </VStack>
  );
}
