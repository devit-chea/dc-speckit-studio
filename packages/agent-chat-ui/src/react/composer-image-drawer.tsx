import { ChatComposerDrawer } from "@astryxdesign/core/Chat";
import { HStack } from "@astryxdesign/core/HStack";
import { Lightbox } from "@astryxdesign/core/Lightbox";
import { Thumbnail } from "@astryxdesign/core/Thumbnail";
import { useEffect, useMemo, useState } from "react";
import { formatByteSize, type StagedImage } from "../core/index.js";

export interface ComposerImageDrawerProps {
  images: readonly StagedImage[];
  isDisabled?: boolean;
  onRemove: (id: string) => void;
}

/**
 * Renders staged composer image attachments inside the ChatComposer drawer slot,
 * with always-visible accessible remove buttons and pre-send Lightbox inspection.
 */
export function ComposerImageDrawer({ images, isDisabled = false, onRemove }: ComposerImageDrawerProps) {
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  useEffect(() => {
    if (previewIndex === null) return;
    if (images.length === 0) setPreviewIndex(null);
    else if (previewIndex >= images.length) setPreviewIndex(images.length - 1);
  }, [images.length, previewIndex]);

  const lightboxMedia = useMemo(
    () =>
      images.map((img) => ({
        src: img.previewUrl,
        alt: img.name,
        caption: `${img.name} (${formatByteSize(img.byteSize)})`,
      })),
    [images],
  );

  if (images.length === 0) return null;

  return (
    <ChatComposerDrawer label="Image attachments">
      <HStack gap={1.5} wrap="wrap" align="center">
        {images.map((img, index) => {
          const description = `${img.name} (${formatByteSize(img.byteSize)})`;
          return (
            <Thumbnail
              key={img.id}
              src={img.previewUrl}
              alt={description}
              label={description}
              showRemoveOn="always"
              isDisabled={isDisabled}
              onClick={isDisabled ? undefined : () => setPreviewIndex(index)}
              onRemove={
                isDisabled
                  ? undefined
                  : (event) => {
                      event.stopPropagation();
                      onRemove(img.id);
                    }
              }
            />
          );
        })}
      </HStack>
      {previewIndex !== null && (
        <Lightbox
          isOpen
          onOpenChange={(open) => {
            if (!open) setPreviewIndex(null);
          }}
          media={lightboxMedia}
          index={previewIndex}
          onIndexChange={setPreviewIndex}
          hasZoom
        />
      )}
    </ChatComposerDrawer>
  );
}
