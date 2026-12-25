import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Lightbox } from "@astryxdesign/core/Lightbox";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { VStack } from "@astryxdesign/core/VStack";
import { Image as ImageIcon, ImageOff } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatByteSize } from "@speckit-studio/agent-chat-ui";
import type { ToolCallImageItem } from "../../acp/tool-call-presenter";
import { createIdeClient, loadSavedIdeUrl, loadSavedToken } from "../../api";

export interface ToolCallImagePreviewProps {
  images: readonly ToolCallImageItem[];
  projectId?: string;
}

interface ResolvedImageState {
  src: string | null;
  byteSize?: number;
  isLoading: boolean;
  error: string | null;
}

function mimeBadgeLabel(mimeType: string): string {
  const sub = mimeType.split("/")[1]?.toUpperCase() ?? "IMG";
  if (sub === "SVG+XML") return "SVG";
  if (sub === "X-ICON") return "ICO";
  if (sub === "JPEG") return "JPG";
  return sub;
}

function imageCaption(img: ToolCallImageItem, byteSize?: number): string {
  const size = byteSize ?? img.byteSize;
  return size && size > 0 ? `${img.name} · ${mimeBadgeLabel(img.mimeType)} · ${formatByteSize(size)}` : `${img.name} · ${mimeBadgeLabel(img.mimeType)}`;
}

/**
 * Lazily resolves a workspace image via the authenticated `speckit-ide` raw image endpoint when
 * a tool call read an image file without inlining base64 bytes. Only executes when mounted
 * (i.e. after the user expands the tool call's detail drawer).
 */
function useResolvedToolImage(img: ToolCallImageItem, projectId: string | undefined): ResolvedImageState {
  const canFetchWorkspace = Boolean(!img.dataUrl && img.workspacePath && projectId);
  const [fetched, setFetched] = useState<{ src: string | null; byteSize?: number; error: string | null }>({
    src: null,
    error: null,
  });
  const [isLoading, setIsLoading] = useState<boolean>(canFetchWorkspace);

  useEffect(() => {
    if (img.dataUrl || !img.workspacePath || !projectId) {
      setIsLoading(false);
      setFetched({ src: null, error: null });
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setIsLoading(true);
    setFetched({ src: null, error: null });

    const ideClient = createIdeClient(loadSavedIdeUrl(), loadSavedToken());
    ideClient
      .fetchRawImageBlob(projectId, { path: img.workspacePath }, controller.signal)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        setFetched({ src: objectUrl, byteSize: blob.size, error: null });
      })
      .catch((err) => {
        if (err instanceof Error && err.name === "AbortError") return;
        setFetched({ src: null, error: err instanceof Error ? err.message : "Unable to load image preview" });
      })
      .finally(() => setIsLoading(false));

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [img.dataUrl, img.workspacePath, projectId]);

  if (img.dataUrl) {
    return { src: img.dataUrl, byteSize: img.byteSize, isLoading: false, error: null };
  }
  return { src: fetched.src, byteSize: fetched.byteSize ?? img.byteSize, isLoading, error: fetched.error };
}

function SingleToolImageCard({ img, projectId }: { img: ToolCallImageItem; projectId?: string }) {
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const resolved = useResolvedToolImage(img, projectId);
  const caption = imageCaption(img, resolved.byteSize);

  if (resolved.isLoading) {
    return (
      <Card variant="muted" padding={3}>
        <HStack gap={2} align="center">
          <Spinner size="sm" aria-label={`Loading ${img.name}`} />
          <Text type="supporting" color="secondary" maxLines={1}>
            Loading preview for {img.name}…
          </Text>
        </HStack>
      </Card>
    );
  }

  if (!resolved.src) {
    return (
      <Card variant="muted" padding={3}>
        <HStack gap={2} align="center" justify="between" wrap="wrap">
          <HStack gap={1.5} align="center">
            <Icon icon={ImageOff} size="xsm" color="secondary" label="Image preview unavailable" />
            <Text type="supporting" color="primary" maxLines={1}>
              {img.name}
            </Text>
            <Badge label={mimeBadgeLabel(img.mimeType)} variant="neutral" />
          </HStack>
          <Text type="supporting" color="secondary">
            {resolved.error ? "Image no longer available on disk" : "Preview unavailable (outside workspace)"}
          </Text>
        </HStack>
      </Card>
    );
  }

  return (
    <>
      <Card variant="muted" padding={2} className="sk-tool-call-image-card">
        <VStack gap={2}>
          <button
            type="button"
            className="sk-tool-call-image-trigger"
            aria-label={`Inspect ${img.name} in full screen`}
            onClick={() => setIsLightboxOpen(true)}
          >
            <img src={resolved.src} alt={caption} className="sk-tool-call-image-img" />
          </button>
          <HStack gap={1.5} align="center" justify="between" wrap="wrap">
            <HStack gap={1.5} align="center">
              <Icon icon={ImageIcon} size="xsm" color="secondary" />
              <Text type="supporting" color="secondary" maxLines={1}>
                {img.name}
              </Text>
              <Badge label={mimeBadgeLabel(img.mimeType)} variant="neutral" />
              {resolved.byteSize && resolved.byteSize > 0 && (
                <Text type="supporting" color="secondary" hasTabularNumbers>
                  {formatByteSize(resolved.byteSize)}
                </Text>
              )}
            </HStack>
            <Text type="supporting" color="secondary">
              Click to zoom
            </Text>
          </HStack>
        </VStack>
      </Card>
      {isLightboxOpen && (
        <Lightbox
          isOpen
          onOpenChange={setIsLightboxOpen}
          media={{ src: resolved.src, alt: img.name, caption }}
          hasZoom
        />
      )}
    </>
  );
}

/**
 * Renders inline image previews (with Astryx `Lightbox` zoom) for tool calls that read or return images.
 * Supports single rich preview cards, multi-image thumbnail galleries, lazy authenticated workspace
 * loading when harnesses omit inline bytes, and a clean unavailable state when files cannot be loaded.
 */
export function ToolCallImagePreview({ images, projectId }: ToolCallImagePreviewProps) {
  const [galleryIndex, setGalleryIndex] = useState<number | null>(null);

  const inlineGallery = useMemo(
    () =>
      images
        .filter((img): img is ToolCallImageItem & { dataUrl: string } => Boolean(img.dataUrl))
        .map((img) => ({
          id: img.id,
          src: img.dataUrl,
          alt: img.name,
          caption: imageCaption(img),
        })),
    [images],
  );

  if (images.length === 0) return null;
  if (images.length === 1) {
    return <SingleToolImageCard img={images[0]!} projectId={projectId} />;
  }

  return (
    <>
      <VStack gap={2}>
        {inlineGallery.length > 0 && (
          <HStack gap={1.5} wrap="wrap" align="center">
            {inlineGallery.map((item, idx) => (
              <Thumbnail
                key={item.id}
                src={item.src}
                alt={item.alt}
                label={item.caption}
                onClick={() => setGalleryIndex(idx)}
              />
            ))}
          </HStack>
        )}
        {images
          .filter((img) => !img.dataUrl)
          .map((img) => (
            <SingleToolImageCard key={img.id} img={img} projectId={projectId} />
          ))}
      </VStack>
      {galleryIndex !== null && inlineGallery.length > 0 && (
        <Lightbox
          isOpen
          onOpenChange={(open) => {
            if (!open) setGalleryIndex(null);
          }}
          media={inlineGallery}
          index={galleryIndex}
          onIndexChange={setGalleryIndex}
          hasZoom
        />
      )}
    </>
  );
}
