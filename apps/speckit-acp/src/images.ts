import crypto from "node:crypto";
import type { AllowedImageMimeType } from "./protocol.js";

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export const MAX_IMAGES_PER_PROMPT = 5;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_NAME_CHARS = 120;
export const PROMPT_BODY_LIMIT_BYTES = 32 * 1024 * 1024;
export const MAX_SESSION_IMAGE_BYTES = 40 * 1024 * 1024;

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export type ImageValidationReason =
  | "unsupported_mime"
  | "invalid_base64"
  | "magic_mismatch"
  | "too_large"
  | "too_many"
  | "total_too_large"
  | "invalid_name";

export interface ValidatedPromptImage {
  id: string;
  mimeType: AllowedImageMimeType;
  data: string;
  byteSize: number;
  name?: string;
}

export type ImageValidationResult =
  | { ok: true; images: ValidatedPromptImage[]; totalBytes: number }
  | {
      ok: false;
      code: "invalid_input" | "invalid_image";
      message: string;
      details?: { index?: number; reason: ImageValidationReason };
    };

export function isAllowedImageMimeType(value: unknown): value is AllowedImageMimeType {
  return typeof value === "string" && ALLOWED_MIME_SET.has(value);
}

/** Verify leading magic-byte signature matches the declared raster image MIME type. */
export function matchesImageMagicBytes(bytes: Uint8Array, mimeType: AllowedImageMimeType): boolean {
  switch (mimeType) {
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/jpeg":
      return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif":
      return (
        bytes.length >= 6 &&
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38 &&
        (bytes[4] === 0x37 || bytes[4] === 0x39) &&
        bytes[5] === 0x61
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
  }
}

function estimateDecodedBase64Bytes(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  return (data.length / 4) * 3 - padding;
}

function invalidImage(
  message: string,
  reason: ImageValidationReason,
  index?: number,
): Extract<ImageValidationResult, { ok: false }> {
  return {
    ok: false,
    code: "invalid_image",
    message,
    details: index === undefined ? { reason } : { index, reason },
  };
}

/**
 * Authoritatively validate prompt image inputs at the gateway boundary:
 * MIME allowlist, name constraints, strict base64 syntax, per-image & combined byte bounds,
 * and magic-byte signature verification.
 */
export function validatePromptImages(rawImages: unknown): ImageValidationResult {
  if (rawImages === undefined) return { ok: true, images: [], totalBytes: 0 };
  if (!Array.isArray(rawImages)) {
    return { ok: false, code: "invalid_input", message: "images must be an array" };
  }
  if (rawImages.length > MAX_IMAGES_PER_PROMPT) {
    return invalidImage(`At most ${MAX_IMAGES_PER_PROMPT} images can be attached per message`, "too_many");
  }

  const images: ValidatedPromptImage[] = [];
  let totalBytes = 0;

  for (let index = 0; index < rawImages.length; index += 1) {
    const entry = rawImages[index];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return invalidImage("Each image attachment must be an object", "invalid_base64", index);
    }
    const raw = entry as { mimeType?: unknown; data?: unknown; name?: unknown };

    if (!isAllowedImageMimeType(raw.mimeType)) {
      return invalidImage(
        "Unsupported image format. Supported formats: PNG, JPEG, GIF, or WebP.",
        "unsupported_mime",
        index,
      );
    }

    let name: string | undefined;
    if (raw.name !== undefined) {
      if (typeof raw.name !== "string" || CONTROL_CHARS.test(raw.name)) {
        return invalidImage(
          `Image name must be a single line of at most ${MAX_IMAGE_NAME_CHARS} characters`,
          "invalid_name",
          index,
        );
      }
      const trimmed = raw.name.trim();
      if (trimmed.length > MAX_IMAGE_NAME_CHARS) {
        return invalidImage(
          `Image name must be at most ${MAX_IMAGE_NAME_CHARS} characters`,
          "invalid_name",
          index,
        );
      }
      if (trimmed.length > 0) name = trimmed;
    }

    if (
      typeof raw.data !== "string" ||
      raw.data.length === 0 ||
      raw.data.length % 4 !== 0 ||
      !BASE64_PATTERN.test(raw.data)
    ) {
      return invalidImage("Image data must be a non-empty base64 string", "invalid_base64", index);
    }

    const estimatedBytes = estimateDecodedBase64Bytes(raw.data);
    if (estimatedBytes <= 0) {
      return invalidImage("Image data must not be empty", "invalid_base64", index);
    }
    if (estimatedBytes > MAX_IMAGE_BYTES) {
      return invalidImage("Image exceeds the 10 MB per-image limit", "too_large", index);
    }
    if (totalBytes + estimatedBytes > MAX_TOTAL_IMAGE_BYTES) {
      return invalidImage("Combined images exceed the 20 MB per-message limit", "total_too_large", index);
    }

    const decoded = Buffer.from(raw.data, "base64");
    if (decoded.byteLength !== estimatedBytes) {
      return invalidImage("Image data is not valid base64", "invalid_base64", index);
    }
    if (!matchesImageMagicBytes(decoded, raw.mimeType)) {
      return invalidImage("Image file contents do not match the declared image format", "magic_mismatch", index);
    }

    totalBytes += decoded.byteLength;
    images.push({
      id: crypto.randomUUID(),
      mimeType: raw.mimeType,
      data: raw.data,
      byteSize: decoded.byteLength,
      ...(name ? { name } : {}),
    });
  }

  return { ok: true, images, totalBytes };
}
