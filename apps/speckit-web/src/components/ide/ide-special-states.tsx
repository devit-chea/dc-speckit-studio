import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import type { BrowserIdeClient, ImageDiffComparison } from "@speckit-studio/client/browser";
import { AlertTriangle, Eye, FileCode2, FileWarning, Image as ImageIcon, RefreshCw, Settings, ShieldAlert, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { formatBytes } from "./ide-helpers";

export function IdeOfflineState({
  message,
  onRetry,
  onOpenSettings,
}: {
  message: string;
  onRetry: () => void;
  onOpenSettings?: () => void;
}) {
  return (
    <VStack height="100%" align="center" justify="center" padding={6}>
      <Card padding={6} style={{ maxWidth: 480, width: "100%" }}>
        <VStack gap={4} align="center">
          <Icon icon={Unplug} size="lg" />
          <Heading level={3}>IDE Server Unavailable</Heading>
          <Text type="body" color="secondary" style={{ textAlign: "center" }}>
            {message} Check that `speckit-ide` (default port 8770) is running, or configure its URL in Studio
            Connection Settings. Agent Chat and Spaces continue to work normally.
          </Text>
          <HStack gap={2}>
            <Button label="Retry" variant="primary" icon={<Icon icon={RefreshCw} size="sm" />} onClick={onRetry} />
            {onOpenSettings && (
              <Button
                label="Connection Settings"
                variant="secondary"
                icon={<Icon icon={Settings} size="sm" />}
                onClick={onOpenSettings}
              />
            )}
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}

export function SecretFileRevealGate({
  path,
  sizeBytes,
  onReveal,
}: {
  path: string;
  sizeBytes?: number;
  onReveal: () => void;
}) {
  return (
    <VStack height="100%" align="center" justify="center" padding={6}>
      <Card padding={6} style={{ maxWidth: 480, width: "100%" }}>
        <VStack gap={3} align="center">
          <Icon icon={ShieldAlert} size="lg" />
          <Heading level={3}>Sensitive File Protected</Heading>
          <Text type="body" color="secondary" style={{ textAlign: "center" }}>
            <code>{path}</code> matches a secret-file pattern ({sizeBytes !== undefined ? formatBytes(sizeBytes) : "local file"}).
            It is excluded from project search and Agent handoff by default.
          </Text>
          <Button
            label="Reveal file"
            variant="secondary"
            icon={<Icon icon={Eye} size="sm" />}
            onClick={onReveal}
          />
        </VStack>
      </Card>
    </VStack>
  );
}

export function OversizedFileState({
  path,
  sizeBytes,
  onForceLoad,
}: {
  path: string;
  sizeBytes: number;
  onForceLoad: () => void;
}) {
  return (
    <VStack height="100%" align="center" justify="center" padding={6}>
      <Card padding={6} style={{ maxWidth: 480, width: "100%" }}>
        <VStack gap={3} align="center">
          <Icon icon={FileWarning} size="lg" />
          <Heading level={3}>Large File Truncated</Heading>
          <Text type="body" color="secondary" style={{ textAlign: "center" }}>
            <code>{path}</code> ({formatBytes(sizeBytes)}) exceeds the default inline rendering limit to keep the
            browser responsive.
          </Text>
          <Button label="Load anyway (up to 5 MB)" variant="secondary" onClick={onForceLoad} />
        </VStack>
      </Card>
    </VStack>
  );
}

export function BinaryFileState({ path, sizeBytes }: { path: string; sizeBytes?: number }) {
  return (
    <VStack height="100%" align="center" justify="center" padding={6}>
      <EmptyState
        icon={<Icon icon={FileCode2} size="lg" />}
        title="Binary file"
        description={`${path}${sizeBytes !== undefined ? ` · ${formatBytes(sizeBytes)}` : ""} — binary contents are not rendered as text.`}
      />
    </VStack>
  );
}

export function EmptyFileState({ path }: { path: string }) {
  return (
    <VStack height="100%" align="center" justify="center" padding={6}>
      <EmptyState
        icon={<Icon icon={FileCode2} size="lg" />}
        title="Empty file"
        description={`${path} has 0 bytes.`}
      />
    </VStack>
  );
}

function useAuthenticatedImageUrl(
  client: BrowserIdeClient,
  projectId: string,
  path: string | null,
  ref?: string,
  revealSecret?: boolean,
): { url: string | null; isLoading: boolean; error: string | null } {
  const [url, setUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(Boolean(path));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!path) {
      setUrl(null);
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    let createdUrl: string | null = null;
    setIsLoading(true);
    setError(null);

    client
      .fetchRawImageBlob(projectId, { path, ref, revealSecret }, controller.signal)
      .then((blob) => {
        createdUrl = URL.createObjectURL(blob);
        setUrl(createdUrl);
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed to load image");
      })
      .finally(() => setIsLoading(false));

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [client, projectId, path, ref, revealSecret]);

  return { url, isLoading, error };
}

export function SafeImagePreview({
  client,
  projectId,
  path,
  mimeType,
  sizeBytes,
  refName,
  revealSecret,
}: {
  client: BrowserIdeClient;
  projectId: string;
  path: string;
  mimeType: string;
  sizeBytes: number;
  refName?: string;
  revealSecret?: boolean;
}) {
  const { url, isLoading, error } = useAuthenticatedImageUrl(client, projectId, path, refName, revealSecret);

  return (
    <VStack height="100%" align="center" justify="center" padding={6} gap={3}>
      <HStack gap={2} align="center">
        <Icon icon={ImageIcon} size="sm" />
        <Text type="supporting" color="secondary">
          {path} · {mimeType} · {formatBytes(sizeBytes)}
        </Text>
      </HStack>
      {isLoading ? (
        <Spinner size="md" aria-label="Loading image preview" />
      ) : error ? (
        <Banner status="error" title={error} />
      ) : url ? (
        <img
          src={url}
          alt={path}
          style={{
            maxWidth: "100%",
            maxHeight: "70vh",
            objectFit: "contain",
            borderRadius: 6,
            border: "1px solid var(--ax-border-subtle, #3333)",
          }}
        />
      ) : null}
    </VStack>
  );
}

export function SafeImageDiffPreview({
  client,
  projectId,
  path,
  oldPath,
  oldRef,
  newRef,
  comparison,
  revealSecret,
}: {
  client: BrowserIdeClient;
  projectId: string;
  path: string;
  oldPath: string | null;
  oldRef: string | null;
  newRef: string | null;
  comparison: ImageDiffComparison;
  revealSecret?: boolean;
}) {
  const oldImg = useAuthenticatedImageUrl(
    client,
    projectId,
    comparison.oldUrl ? (oldPath ?? path) : null,
    oldRef ?? undefined,
    revealSecret,
  );
  const newImg = useAuthenticatedImageUrl(
    client,
    projectId,
    comparison.newUrl ? path : null,
    newRef ?? undefined,
    revealSecret,
  );

  return (
    <HStack padding={6} gap={4} align="start" justify="center" style={{ flexWrap: "wrap" }}>
      {comparison.oldUrl && (
        <Card padding={4} style={{ minWidth: 240, maxWidth: "46%" }}>
          <VStack gap={2} align="center">
            <Text type="supporting" color="secondary">
              Before {comparison.oldSizeBytes !== null ? `(${formatBytes(comparison.oldSizeBytes)})` : ""}
            </Text>
            {oldImg.isLoading ? (
              <Spinner size="sm" aria-label="Loading previous image" />
            ) : oldImg.url ? (
              <img src={oldImg.url} alt={`Before ${path}`} style={{ maxWidth: "100%", maxHeight: "55vh", objectFit: "contain" }} />
            ) : null}
          </VStack>
        </Card>
      )}
      {comparison.newUrl && (
        <Card padding={4} style={{ minWidth: 240, maxWidth: "46%" }}>
          <VStack gap={2} align="center">
            <Text type="supporting" color="secondary">
              After {comparison.newSizeBytes !== null ? `(${formatBytes(comparison.newSizeBytes)})` : ""}
            </Text>
            {newImg.isLoading ? (
              <Spinner size="sm" aria-label="Loading updated image" />
            ) : newImg.url ? (
              <img src={newImg.url} alt={`After ${path}`} style={{ maxWidth: "100%", maxHeight: "55vh", objectFit: "contain" }} />
            ) : null}
          </VStack>
        </Card>
      )}
    </HStack>
  );
}

export function MinifiedLineBanner() {
  return (
    <Banner
      status="warning"
      title="This file contains very long lines (> 2,000 characters). Soft wrapping is enabled to keep scrolling responsive."
    />
  );
}

export function NonGitNoticeBanner() {
  return (
    <HStack paddingInline={3} paddingBlock={2} gap={2} align="center">
      <Icon icon={AlertTriangle} size="sm" />
      <Text type="supporting" color="secondary">
        Version control not detected for this flat project — Explorer, Search, and read-only Source viewer remain fully available.
      </Text>
    </HStack>
  );
}
