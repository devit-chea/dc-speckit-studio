export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
] as const;

export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export const ALLOWED_IMAGE_ACCEPT = ALLOWED_IMAGE_MIME_TYPES.join(",");
export const MAX_IMAGES_PER_PROMPT = 5;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_NAME_CHARS = 120;

const ALLOWED_MIME_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);
const CONTROL_CHARS_GLOBAL = /[\u0000-\u001f\u007f]+/g;

export interface StagedImage {
  id: string;
  name: string;
  mimeType: AllowedImageMimeType;
  byteSize: number;
  data: string;
  previewUrl: string;
}

export type ImageRejectReason =
  | "unsupported_mime"
  | "empty"
  | "magic_mismatch"
  | "decode_failed"
  | "too_large"
  | "too_many"
  | "total_too_large";

export interface RejectedImage {
  name: string;
  reason: ImageRejectReason;
  message: string;
}

export interface StageImagesResult {
  staged: StagedImage[];
  rejected: RejectedImage[];
  errorMessage: string | null;
}

export interface StageImageOptions {
  createPreviewUrl?: (file: Blob) => string;
  createId?: () => string;
  verifyDecodable?: (file: Blob) => Promise<boolean>;
}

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

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x4000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function extensionForMime(mimeType: AllowedImageMimeType): string {
  switch (mimeType) {
    case "image/png":
      return "png";
    case "image/jpeg":
      return "jpg";
    case "image/gif":
      return "gif";
    case "image/webp":
      return "webp";
  }
}

function inferMimeFromFilename(filename: string): AllowedImageMimeType | null {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  return null;
}

export function sanitizeImageName(
  rawName: string | undefined,
  mimeType: AllowedImageMimeType,
  fallbackIndex: number,
): string {
  const cleaned = (rawName ?? "").replace(CONTROL_CHARS_GLOBAL, " ").replace(/\s+/g, " ").trim();
  const base = cleaned.length > 0 ? cleaned : `pasted-image-${fallbackIndex}.${extensionForMime(mimeType)}`;
  return base.length <= MAX_IMAGE_NAME_CHARS ? base : base.slice(0, MAX_IMAGE_NAME_CHARS).trimEnd();
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

async function defaultVerifyDecodable(file: Blob): Promise<boolean> {
  if (typeof createImageBitmap !== "function") return true;
  try {
    const bitmap = await createImageBitmap(file);
    bitmap.close();
    return true;
  } catch {
    return false;
  }
}

function nextPasteStartIndex(existing: readonly StagedImage[]): number {
  let maxIndex = 0;
  for (const item of existing) {
    const match = /^pasted-image-(\d+)\./.exec(item.name);
    if (match) maxIndex = Math.max(maxIndex, Number(match[1]));
  }
  return maxIndex + 1;
}

function buildRejectionSummary(rejected: readonly RejectedImage[]): string | null {
  if (rejected.length === 0) return null;
  if (rejected.length === 1) {
    const only = rejected[0]!;
    return `${only.name}: ${only.message}`;
  }
  return rejected.map((r) => `${r.name} (${r.message})`).join("; ");
}

/**
 * Validate and stage incoming image files (from file chooser, paste, or drop).
 * Valid images in a mixed batch are staged while invalid files are returned in `rejected`.
 */
export async function stageImageFiles(
  files: readonly File[],
  existing: readonly StagedImage[],
  options: StageImageOptions = {},
): Promise<StageImagesResult> {
  const createPreviewUrl = options.createPreviewUrl ?? ((file: Blob) => URL.createObjectURL(file));
  const createId = options.createId ?? (() => crypto.randomUUID());
  const verifyDecodable = options.verifyDecodable ?? defaultVerifyDecodable;

  const staged: StagedImage[] = [];
  const rejected: RejectedImage[] = [];
  let currentCount = existing.length;
  let currentTotalBytes = existing.reduce((sum, img) => sum + img.byteSize, 0);
  let pasteIndex = nextPasteStartIndex(existing);

  for (const file of files) {
    const rawName = file.name.replace(CONTROL_CHARS_GLOBAL, " ").replace(/\s+/g, " ").trim();
    const fallbackLabel = rawName || "Image";

    const mimeType = isAllowedImageMimeType(file.type)
      ? file.type
      : file.type === ""
        ? inferMimeFromFilename(file.name)
        : null;

    if (!mimeType) {
      rejected.push({
        name: fallbackLabel,
        reason: "unsupported_mime",
        message: "Unsupported file type. Supported formats: PNG, JPEG, GIF, or WebP.",
      });
      continue;
    }

    const displayName = rawName
      ? sanitizeImageName(rawName, mimeType, pasteIndex)
      : sanitizeImageName("", mimeType, pasteIndex++);

    if (file.size === 0) {
      rejected.push({ name: displayName, reason: "empty", message: "Image file is empty." });
      continue;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      rejected.push({
        name: displayName,
        reason: "too_large",
        message: "Exceeds the 10 MB per-image limit.",
      });
      continue;
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0) {
      rejected.push({ name: displayName, reason: "empty", message: "Image file is empty." });
      continue;
    }

    if (!matchesImageMagicBytes(bytes, mimeType)) {
      rejected.push({
        name: displayName,
        reason: "magic_mismatch",
        message: "File contents do not match a valid PNG, JPEG, GIF, or WebP image.",
      });
      continue;
    }

    const isDecodable = await verifyDecodable(file);
    if (!isDecodable) {
      rejected.push({
        name: displayName,
        reason: "decode_failed",
        message: "Image file is corrupted or unreadable.",
      });
      continue;
    }

    if (currentCount >= MAX_IMAGES_PER_PROMPT) {
      rejected.push({
        name: displayName,
        reason: "too_many",
        message: `At most ${MAX_IMAGES_PER_PROMPT} images can be attached per message.`,
      });
      continue;
    }

    if (currentTotalBytes + bytes.byteLength > MAX_TOTAL_IMAGE_BYTES) {
      rejected.push({
        name: displayName,
        reason: "total_too_large",
        message: "Exceeds the 20 MB combined image limit per message.",
      });
      continue;
    }

    currentCount += 1;
    currentTotalBytes += bytes.byteLength;
    staged.push({
      id: createId(),
      name: displayName,
      mimeType,
      byteSize: bytes.byteLength,
      data: bytesToBase64(bytes),
      previewUrl: createPreviewUrl(file),
    });
  }

  return {
    staged,
    rejected,
    errorMessage: buildRejectionSummary(rejected),
  };
}

const defaultRevokeUrl = (url: string) => URL.revokeObjectURL(url);

/** Remove one staged image by id, immediately revoking its preview URL without mutating the input array. */
export function removeStagedImage(
  images: readonly StagedImage[],
  id: string,
  revokeUrl: (url: string) => void = defaultRevokeUrl,
): StagedImage[] {
  const target = images.find((img) => img.id === id);
  if (!target) return [...images];
  revokeUrl(target.previewUrl);
  return images.filter((img) => img.id !== id);
}

/** Revoke every preview URL in `images` and return an empty list. */
export function clearStagedImagesList(
  images: readonly StagedImage[],
  revokeUrl: (url: string) => void = defaultRevokeUrl,
): StagedImage[] {
  for (const img of images) revokeUrl(img.previewUrl);
  return [];
}

/**
 * Apply the outcome of a prompt submission to the composer draft:
 * accepted sends clear text + staged images (revoking preview URLs);
 * failed sends keep both intact so the user can adjust or retry.
 */
export function applyDraftSendOutcome(
  state: { draft: string; stagedImages: readonly StagedImage[] },
  outcome: { accepted: boolean },
  revokeUrl: (url: string) => void = defaultRevokeUrl,
): { draft: string; stagedImages: StagedImage[] } {
  if (!outcome.accepted) {
    return { draft: state.draft, stagedImages: [...state.stagedImages] };
  }
  return {
    draft: "",
    stagedImages: clearStagedImagesList(state.stagedImages, revokeUrl),
  };
}
