import { describe, expect, it } from "vitest";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_NAME_CHARS,
  MAX_IMAGES_PER_PROMPT,
  MAX_SESSION_IMAGE_BYTES,
  MAX_TOTAL_IMAGE_BYTES,
  PROMPT_BODY_LIMIT_BYTES,
  validatePromptImages,
} from "../src/images.js";
import { deriveTitle } from "../src/session.js";

// Minimal valid magic-byte payloads for each allowed raster format.
const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const GIF89A_BYTES = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00]);
const GIF87A_BYTES = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61, 0x01, 0x00, 0x01, 0x00]);
const WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function makeSizedPngBase64(byteLength: number): string {
  const buf = Buffer.alloc(byteLength);
  buf.set(PNG_BYTES, 0);
  return buf.toString("base64");
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

describe("gateway image validation (contract §D V1–V16)", () => {
  it("should export the canonical limits from data-model.md §1", () => {
    expect(ALLOWED_IMAGE_MIME_TYPES).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp"]);
    expect(MAX_IMAGES_PER_PROMPT).toBe(5);
    expect(MAX_IMAGE_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_TOTAL_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_IMAGE_NAME_CHARS).toBe(120);
    expect(PROMPT_BODY_LIMIT_BYTES).toBe(32 * 1024 * 1024);
    expect(MAX_SESSION_IMAGE_BYTES).toBe(40 * 1024 * 1024);
  });

  it("should return empty validated array when images is undefined or empty", () => {
    expect(validatePromptImages(undefined)).toEqual({ ok: true, images: [], totalBytes: 0 });
    expect(validatePromptImages([])).toEqual({ ok: true, images: [], totalBytes: 0 });
  });

  it("should reject non-array images with invalid_input", () => {
    const res = validatePromptImages("not-an-array");
    expect(res).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("V1: should accept a valid PNG image", () => {
    const data = toBase64(PNG_BYTES);
    const res = validatePromptImages([{ mimeType: "image/png", data, name: "  screen.png  " }]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.images).toHaveLength(1);
    expect(res.images[0]).toMatchObject({
      mimeType: "image/png",
      data,
      byteSize: PNG_BYTES.byteLength,
      name: "screen.png",
    });
    expect(res.images[0]!.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(res.totalBytes).toBe(PNG_BYTES.byteLength);
  });

  it("V2: should accept a valid JPEG image", () => {
    const res = validatePromptImages([{ mimeType: "image/jpeg", data: toBase64(JPEG_BYTES) }]);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.images[0]!.mimeType).toBe("image/jpeg");
  });

  it("V3: should accept valid GIF89a and GIF87a images", () => {
    const res = validatePromptImages([
      { mimeType: "image/gif", data: toBase64(GIF89A_BYTES) },
      { mimeType: "image/gif", data: toBase64(GIF87A_BYTES) },
    ]);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.images).toHaveLength(2);
  });

  it("V4: should accept a valid WebP image", () => {
    const res = validatePromptImages([{ mimeType: "image/webp", data: toBase64(WEBP_BYTES) }]);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.images[0]!.mimeType).toBe("image/webp");
  });

  it("V5: should reject SVG payloads with unsupported_mime", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString("base64");
    const res = validatePromptImages([{ mimeType: "image/svg+xml", data: svg }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "unsupported_mime" },
    });
  });

  it("V6: should reject PDF payloads with unsupported_mime", () => {
    const pdf = Buffer.from("%PDF-1.7\n").toString("base64");
    const res = validatePromptImages([{ mimeType: "application/pdf", data: pdf }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "unsupported_mime" },
    });
  });

  it("V7: should reject plain text bytes claiming image/png with magic_mismatch", () => {
    const txt = Buffer.from("hello world not a png").toString("base64");
    const res = validatePromptImages([{ mimeType: "image/png", data: txt }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "magic_mismatch" },
    });
  });

  it("V8: should reject JPEG bytes claiming image/png with magic_mismatch", () => {
    const res = validatePromptImages([{ mimeType: "image/png", data: toBase64(JPEG_BYTES) }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "magic_mismatch" },
    });
  });

  it("V9: should reject empty base64 string with invalid_base64", () => {
    const res = validatePromptImages([{ mimeType: "image/png", data: "" }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "invalid_base64" },
    });
  });

  it("V10: should reject data URI prefixes and non-base64 characters with invalid_base64", () => {
    const dataUri = `data:image/png;base64,${toBase64(PNG_BYTES)}`;
    expect(validatePromptImages([{ mimeType: "image/png", data: dataUri }])).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "invalid_base64" },
    });
    expect(validatePromptImages([{ mimeType: "image/png", data: "!!!not-base64!!!" }])).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "invalid_base64" },
    });
  });

  it("V11: should accept a single image of exactly 10 MiB", () => {
    const res = validatePromptImages([{ mimeType: "image/png", data: makeSizedPngBase64(MAX_IMAGE_BYTES) }]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.images[0]!.byteSize).toBe(MAX_IMAGE_BYTES);
      expect(res.totalBytes).toBe(MAX_IMAGE_BYTES);
    }
  });

  it("V12: should reject a single image of 10 MiB + 1 byte with too_large", () => {
    const res = validatePromptImages([{ mimeType: "image/png", data: makeSizedPngBase64(MAX_IMAGE_BYTES + 1) }]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "too_large" },
    });
  });

  it("V13: should accept 5 valid images totaling <= 20 MiB", () => {
    const fourMiB = makeSizedPngBase64(4 * 1024 * 1024);
    const res = validatePromptImages(Array.from({ length: 5 }, (_, i) => ({ mimeType: "image/png", data: fourMiB, name: `img-${i}.png` })));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.images).toHaveLength(5);
      expect(res.totalBytes).toBe(20 * 1024 * 1024);
    }
  });

  it("V14: should reject 6 valid images with too_many", () => {
    const tiny = toBase64(PNG_BYTES);
    const res = validatePromptImages(Array.from({ length: 6 }, () => ({ mimeType: "image/png", data: tiny })));
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { reason: "too_many" },
    });
  });

  it("V15: should reject 3 images of 7 MiB each (21 MiB total) with total_too_large", () => {
    const sevenMiB = makeSizedPngBase64(7 * 1024 * 1024);
    const res = validatePromptImages([
      { mimeType: "image/png", data: sevenMiB },
      { mimeType: "image/png", data: sevenMiB },
      { mimeType: "image/png", data: sevenMiB },
    ]);
    expect(res).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 2, reason: "total_too_large" },
    });
  });

  it("V16: should reject names with control characters or > 120 chars with invalid_name", () => {
    const tiny = toBase64(PNG_BYTES);
    expect(validatePromptImages([{ mimeType: "image/png", data: tiny, name: "a\nb.png" }])).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "invalid_name" },
    });
    expect(validatePromptImages([{ mimeType: "image/png", data: tiny, name: `${"x".repeat(121)}.png` }])).toMatchObject({
      ok: false,
      code: "invalid_image",
      details: { index: 0, reason: "invalid_name" },
    });
  });
});

describe("deriveTitle image-only fallbacks", () => {
  it("should preserve existing text title derivation when text is present", () => {
    expect(deriveTitle("Fix header layout", [{ name: "bug.png" }])).toBe("Fix header layout");
  });

  it("should use the image filename for a single named image-only prompt", () => {
    expect(deriveTitle("", [{ name: "broken-dialog.png" }])).toBe("broken-dialog.png");
    expect(deriveTitle("   ", [{ name: "broken-dialog.png" }])).toBe("broken-dialog.png");
  });

  it("should fall back to 'Image attachment' for a single unnamed image-only prompt", () => {
    expect(deriveTitle("", [{}])).toBe("Image attachment");
  });

  it("should format multiple named images as '<first name> (+N more)' truncated to 60 chars", () => {
    expect(deriveTitle("", [{ name: "shot-1.png" }, { name: "shot-2.png" }, { name: "shot-3.png" }])).toBe(
      "shot-1.png (+2 more)",
    );
    const longTitle = deriveTitle("", [{ name: `${"a".repeat(80)}.png` }, { name: "b.png" }]);
    expect(longTitle.length).toBeLessThanOrEqual(61);
    expect(longTitle.endsWith("…")).toBe(true);
  });

  it("should format multiple unnamed images as '<count> image attachments'", () => {
    expect(deriveTitle("", [{}, {}, {}])).toBe("3 image attachments");
  });
});
