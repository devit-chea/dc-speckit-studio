import { Dialog, DialogHeader } from "@astryxdesign/core/Dialog";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { useEffect, useMemo, useState } from "react";
import { rankFuzzyPaths } from "./ide-helpers";

interface IdeQuickOpenDialogProps {
  isOpen: boolean;
  paths: readonly string[];
  onClose: () => void;
  onSelectFile: (path: string) => void;
}

export function IdeQuickOpenDialog({ isOpen, paths, onClose, onSelectFile }: IdeQuickOpenDialogProps) {
  const [query, setQuery] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setHighlightIdx(0);
    }
  }, [isOpen]);

  const matches = useMemo(() => rankFuzzyPaths(paths, query, 40), [paths, query]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [query]);

  if (!isOpen) return null;

  const handleOpenChange = (open: boolean) => {
    if (!open) onClose();
  };

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleOpenChange} width={540} padding={5}>
      <Layout
        defaultHasDividers
        header={<DialogHeader title="Quick Open File" onOpenChange={handleOpenChange} />}
        content={
          <LayoutContent>
            <VStack
              gap={3}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.min(i + 1, Math.max(0, matches.length - 1)));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setHighlightIdx((i) => Math.max(i - 1, 0));
                } else if (e.key === "Enter" && matches[highlightIdx]) {
                  e.preventDefault();
                  onSelectFile(matches[highlightIdx]!.path);
                  onClose();
                }
              }}
            >
              <TextInput
                label="File path"
                placeholder="Type a file name or path (fuzzy match)…"
                value={query}
                onChange={setQuery}
              />
              {matches.length === 0 ? (
                <Text type="supporting" color="secondary">
                  No matching files.
                </Text>
              ) : (
                <VStack gap={0.5}>
                  {matches.map((item, idx) => {
                    const isActive = idx === highlightIdx;
                    return (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => {
                          onSelectFile(item.path);
                          onClose();
                        }}
                        onMouseEnter={() => setHighlightIdx(idx)}
                        style={{
                          width: "100%",
                          textAlign: "left",
                          padding: "6px 10px",
                          borderRadius: 6,
                          border: "none",
                          cursor: "pointer",
                          fontFamily: "monospace",
                          fontSize: 12,
                          background: isActive ? "var(--ax-bg-subtle, rgba(120,120,120,0.16))" : "transparent",
                          color: "inherit",
                        }}
                      >
                        {item.path}
                      </button>
                    );
                  })}
                </VStack>
              )}
            </VStack>
          </LayoutContent>
        }
      />
    </Dialog>
  );
}
