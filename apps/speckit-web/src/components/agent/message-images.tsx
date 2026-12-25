import { HStack } from "@astryxdesign/core/HStack";
import { Icon } from "@astryxdesign/core/Icon";
import { Lightbox } from "@astryxdesign/core/Lightbox";
import { Text } from "@astryxdesign/core/Text";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { ImageOff } from "lucide-react";
import { useMemo, useState } from "react";
import { formatByteSize } from "@speckit-studio/agent-chat-ui";
import type { TranscriptImage } from "../../acp/transcript";

export interface MessageImagesProps {
  images: readonly TranscriptImage[];
}

function imageLabel(img: TranscriptImage): string {
  const name = img.name || "Attached image";
  return img.byteSize > 0 ? `${name} (${formatByteSize(img.byteSize)})` : name;
}

/**
 * Displays sent images on a user message bubble with a gallery Lightbox preview,
 * falling back to an accessible placeholder when an older image payload was evicted.
 */
export function MessageImages({ images }: MessageImagesProps) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  const { galleryMedia, galleryIndexById } = useMemo(() => {
    const media: { src: string; alt: string; caption: string }[] = [];
    const indexById = new Map<string, number>();
    for (const img of images) {
      if (img.evicted || !img.data) continue;
      indexById.set(img.id, media.length);
      media.push({
        src: `data:${img.mimeType};base64,${img.data}`,
        alt: img.name || "Attached image",
        caption: imageLabel(img),
      });
    }
    return { galleryMedia: media, galleryIndexById: indexById };
  }, [images]);

  if (images.length === 0) return null;

  return (
    <>
      <HStack gap={1.5} wrap="wrap" align="center">
        {images.map((img) => {
          const galleryIndex = galleryIndexById.get(img.id);
          if (galleryIndex === undefined || !img.data) {
            return (
              <HStack key={img.id} gap={1} align="center">
                <Icon icon={ImageOff} size="sm" color="secondary" label="Image preview unavailable" />
                <Text type="supporting" color="secondary">
                  {img.name ? `${img.name} — preview no longer in memory` : "Image preview no longer in memory"}
                </Text>
              </HStack>
            );
          }
          const label = imageLabel(img);
          return (
            <Thumbnail
              key={img.id}
              src={`data:${img.mimeType};base64,${img.data}`}
              alt={label}
              label={label}
              onClick={() => setPreviewIndex(galleryIndex)}
            />
          );
        })}
      </HStack>
      {previewIndex !== null && galleryMedia.length > 0 && (
        <Lightbox
          isOpen
          onOpenChange={(open) => {
            if (!open) setPreviewIndex(null);
          }}
          media={galleryMedia}
          index={previewIndex}
          onIndexChange={setPreviewIndex}
          hasZoom
        />
      )}
    </>
  );
}
