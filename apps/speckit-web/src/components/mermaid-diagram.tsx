import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Center } from "@astryxdesign/core/Center";
import { CodeBlock } from "@astryxdesign/core/CodeBlock";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { IconButton } from "@astryxdesign/core/IconButton";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Toolbar } from "@astryxdesign/core/Toolbar";
import { VStack } from "@astryxdesign/core/VStack";
import { Check, Code as CodeIcon, Copy, Eye, Maximize2, Workflow } from "lucide-react";
import { useEffect, useState } from "react";
import { renderMermaidSvg, useDocumentColorScheme } from "../utils/mermaid-render";
import { MermaidCanvasDialog } from "./mermaid-canvas-dialog";

const COPIED_RESET_MS = 1500;
const DIAGRAM_MAX_HEIGHT = 480;
const STREAMING_DEBOUNCE_MS = 250;

interface MermaidDiagramProps {
  code: string;
  isStreaming?: boolean;
}

export function MermaidDiagram({ code, isStreaming = false }: MermaidDiagramProps) {
  const scheme = useDocumentColorScheme();
  const [view, setView] = useState<"diagram" | "code">("diagram");
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(true);
  const [isCopied, setIsCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);

  const trimmed = code.trim();

  useEffect(() => {
    if (!trimmed) {
      setSvg(null);
      setError(null);
      setIsRendering(false);
      return;
    }
    let isCancelled = false;
    setIsRendering(true);

    const run = () => {
      renderMermaidSvg(trimmed, scheme)
        .then((rendered) => {
          if (isCancelled) return;
          setSvg(rendered);
          setError(null);
          setIsRendering(false);
        })
        .catch((err) => {
          if (isCancelled) return;
          // While streaming, incomplete Mermaid syntax is expected; keep source/last valid SVG cleanly.
          if (!isStreaming) {
            setError(err instanceof Error ? err.message : String(err));
          }
          setIsRendering(false);
        });
    };

    const delay = isStreaming ? STREAMING_DEBOUNCE_MS : 0;
    const timer = window.setTimeout(run, delay);
    return () => {
      isCancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, scheme, isStreaming]);

  const copySource = () => {
    void navigator.clipboard?.writeText(trimmed).then(() => {
      setIsCopied(true);
      window.setTimeout(() => setIsCopied(false), COPIED_RESET_MS);
    });
  };

  const showDiagram = view === "diagram" && Boolean(svg) && !error;

  return (
    <>
      <Card padding={0} className="sk-markdown-block">
        <Toolbar
          label="Mermaid diagram"
          size="sm"
          dividers={["bottom"]}
          startContent={
            <HStack gap={1.5} align="center">
              <Icon icon={Workflow} size="xsm" color="secondary" />
              <Text type="supporting" color="secondary">
                mermaid
              </Text>
            </HStack>
          }
          endContent={
            <HStack gap={1.5} align="center">
              <SegmentedControl
                label="Mermaid view mode"
                size="sm"
                value={view}
                onChange={(v) => setView(v as "diagram" | "code")}
              >
                <SegmentedControlItem value="diagram" label="Diagram" icon={<Icon icon={Eye} size="xsm" />} />
                <SegmentedControlItem value="code" label="Code" icon={<Icon icon={CodeIcon} size="xsm" />} />
              </SegmentedControl>
              {svg && !error && (
                <IconButton
                  label="Expand diagram"
                  tooltip="Expand"
                  size="sm"
                  variant="ghost"
                  icon={<Icon icon={Maximize2} size="xsm" />}
                  onClick={() => setIsExpanded(true)}
                />
              )}
              <IconButton
                label={isCopied ? "Copied Mermaid source" : "Copy Mermaid source"}
                tooltip={isCopied ? "Copied" : "Copy source"}
                size="sm"
                variant="ghost"
                icon={<Icon icon={isCopied ? Check : Copy} size="xsm" />}
                onClick={copySource}
              />
            </HStack>
          }
        />

        {view === "code" ? (
          <CodeBlock code={trimmed} language="plaintext" size="sm" width="100%" maxHeight={DIAGRAM_MAX_HEIGHT} />
        ) : showDiagram ? (
          <figure className="sk-mermaid-canvas" aria-label="Mermaid diagram preview" dangerouslySetInnerHTML={{ __html: svg! }} />
        ) : error ? (
          <VStack gap={3} padding={3}>
            <Banner status="warning" title="Could not render Mermaid diagram" description={error} />
            <CodeBlock code={trimmed} language="plaintext" size="sm" width="100%" maxHeight={DIAGRAM_MAX_HEIGHT} />
          </VStack>
        ) : isRendering || isStreaming ? (
          <Center padding={6}>
            <Spinner size="md" label={isStreaming ? "Streaming diagram…" : "Rendering diagram…"} />
          </Center>
        ) : (
          <CodeBlock code={trimmed} language="plaintext" size="sm" width="100%" maxHeight={DIAGRAM_MAX_HEIGHT} />
        )}
      </Card>

      {isExpanded && svg && (
        <MermaidCanvasDialog isOpen={isExpanded} onOpenChange={setIsExpanded} svg={svg} />
      )}
    </>
  );
}
