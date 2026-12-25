import { describe, expect, it } from "vitest";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  applyDraftSendOutcome,
  clearStagedImagesList,
  formatByteSize,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_NAME_CHARS,
  MAX_IMAGES_PER_PROMPT,
  MAX_TOTAL_IMAGE_BYTES,
  removeStagedImage,
  sanitizeImageName,
  stageImageFiles,
  type StageImageOptions,
} from "../src/core/index.js";

const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);
const JPEG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const GIF89A_BYTES = Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00]);
const WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
]);

function makeFile(bytes: Uint8Array | string, name: string, type: string): File {
  const part = typeof bytes === "string" ? bytes : new Uint8Array(bytes);
  return new File([part], name, { type });
}

function makeSizedPngFile(byteLength: number, name = "sized.png"): File {
  const bytes = new Uint8Array(byteLength);
  bytes.set(PNG_BYTES, 0);
  return new File([bytes], name, { type: "image/png" });
}

function testOptions(): StageImageOptions {
  let nextUrl = 1;
  let nextId = 1;
  return {
    createPreviewUrl: () => `blob:test/${nextUrl++}`,
    createId: () => `img-${nextId++}`,
    verifyDecodable: async () => true,
  };
}

describe("image attachment validation (V1–V16)", () => {
  it("should export canonical validation bounds", () => {
    expect(ALLOWED_IMAGE_MIME_TYPES).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp"]);
    expect(MAX_IMAGES_PER_PROMPT).toBe(5);
    expect(MAX_IMAGE_BYTES).toBe(10 * 1024 * 1024);
    expect(MAX_TOTAL_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(MAX_IMAGE_NAME_CHARS).toBe(120);
  });

  it("V1–V4: should accept valid PNG, JPEG, GIF, and WebP files", async () => {
    const files = [
      makeFile(PNG_BYTES, "a.png", "image/png"),
      makeFile(JPEG_BYTES, "b.jpg", "image/jpeg"),
      makeFile(GIF89A_BYTES, "c.gif", "image/gif"),
      makeFile(WEBP_BYTES, "d.webp", "image/webp"),
    ];
    const result = await stageImageFiles(files, [], testOptions());
    expect(result.rejected).toEqual([]);
    expect(result.errorMessage).toBeNull();
    expect(result.staged).toHaveLength(4);
    expect(result.staged.map((s) => s.mimeType)).toEqual(["image/png", "image/jpeg", "image/gif", "image/webp"]);
    expect(result.staged[0]!.data).toBe(Buffer.from(PNG_BYTES).toString("base64"));
    expect(result.staged[0]!.previewUrl).toBe("blob:test/1");
  });

  it("V5–V6: should reject SVG and PDF files with unsupported_mime", async () => {
    const svg = makeFile('<svg xmlns="http://www.w3.org/2000/svg"></svg>', "vector.svg", "image/svg+xml");
    const pdf = makeFile("%PDF-1.7\n", "doc.pdf", "application/pdf");
    const result = await stageImageFiles([svg, pdf], [], testOptions());
    expect(result.staged).toEqual([]);
    expect(result.rejected.map((r) => r.reason)).toEqual(["unsupported_mime", "unsupported_mime"]);
    expect(result.errorMessage).toContain("PNG, JPEG, GIF, or WebP");
  });

  it("V7–V8: should reject plain text or JPEG bytes claiming image/png with magic_mismatch", async () => {
    const plain = makeFile("not really a png", "fake.png", "image/png");
    const mislabelled = makeFile(JPEG_BYTES, "photo.png", "image/png");
    const result = await stageImageFiles([plain, mislabelled], [], testOptions());
    expect(result.staged).toEqual([]);
    expect(result.rejected.map((r) => r.reason)).toEqual(["magic_mismatch", "magic_mismatch"]);
  });

  it("V9: should reject 0-byte image files with empty", async () => {
    const empty = makeFile(new Uint8Array(0), "empty.png", "image/png");
    const result = await stageImageFiles([empty], [], testOptions());
    expect(result.staged).toEqual([]);
    expect(result.rejected[0]?.reason).toBe("empty");
  });

  it("should reject corrupted images that fail decoding with decode_failed", async () => {
    const png = makeFile(PNG_BYTES, "corrupt.png", "image/png");
    const result = await stageImageFiles([png], [], { ...testOptions(), verifyDecodable: async () => false });
    expect(result.staged).toEqual([]);
    expect(result.rejected[0]?.reason).toBe("decode_failed");
  });

  it("V11–V12: should accept exactly 10 MiB and reject 10 MiB + 1 byte with too_large", async () => {
    const exact = makeSizedPngFile(MAX_IMAGE_BYTES, "exact.png");
    const ok = await stageImageFiles([exact], [], testOptions());
    expect(ok.staged).toHaveLength(1);
    expect(ok.staged[0]!.byteSize).toBe(MAX_IMAGE_BYTES);
    expect(ok.rejected).toEqual([]);

    const over = makeSizedPngFile(MAX_IMAGE_BYTES + 1, "over.png");
    const bad = await stageImageFiles([over], [], testOptions());
    expect(bad.staged).toEqual([]);
    expect(bad.rejected[0]?.reason).toBe("too_large");
  });

  it("V13–V14: should accept 5 images totaling <= 20 MiB and reject the 6th with too_many", async () => {
    const fourMiB = Array.from({ length: 5 }, (_, i) => makeSizedPngFile(4 * 1024 * 1024, `p${i}.png`));
    const ok = await stageImageFiles(fourMiB, [], testOptions());
    expect(ok.staged).toHaveLength(5);
    expect(ok.rejected).toEqual([]);

    const six = Array.from({ length: 6 }, (_, i) => makeFile(PNG_BYTES, `s${i}.png`, "image/png"));
    const capped = await stageImageFiles(six, [], testOptions());
    expect(capped.staged).toHaveLength(5);
    expect(capped.rejected).toHaveLength(1);
    expect(capped.rejected[0]?.reason).toBe("too_many");
  });

  it("V15: should reject 3 images of 7 MiB each (21 MiB total) on the 3rd image with total_too_large", async () => {
    const files = [
      makeSizedPngFile(7 * 1024 * 1024, "a.png"),
      makeSizedPngFile(7 * 1024 * 1024, "b.png"),
      makeSizedPngFile(7 * 1024 * 1024, "c.png"),
    ];
    const result = await stageImageFiles(files, [], testOptions());
    expect(result.staged).toHaveLength(2);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ name: "c.png", reason: "total_too_large" });
  });

  it("V16: should sanitize control characters and truncate names over 120 chars", async () => {
    expect(sanitizeImageName("a\nb\r\tc.png", "image/png", 1)).toBe("a b c.png");
    const overlong = sanitizeImageName(`${"x".repeat(150)}.png`, "image/png", 1);
    expect(overlong.length).toBeLessThanOrEqual(MAX_IMAGE_NAME_CHARS);
    expect(/[\u0000-\u001f\u007f]/.test(overlong)).toBe(false);
  });

  it("should stage valid images and report skipped files in a mixed batch", async () => {
    const valid = makeFile(PNG_BYTES, "good.png", "image/png");
    const pdf = makeFile("%PDF-1.7", "notes.pdf", "application/pdf");
    const badMagic = makeFile("text", "spoof.png", "image/png");
    const result = await stageImageFiles([pdf, valid, badMagic], [], testOptions());
    expect(result.staged).toHaveLength(1);
    expect(result.staged[0]!.name).toBe("good.png");
    expect(result.rejected).toHaveLength(2);
    expect(result.errorMessage).toContain("notes.pdf");
    expect(result.errorMessage).toContain("spoof.png");
  });

  it("should generate sequential pasted filenames when clipboard files have empty names", async () => {
    const first = makeFile(PNG_BYTES, "", "image/png");
    const second = makeFile(JPEG_BYTES, "   ", "image/jpeg");
    const result = await stageImageFiles([first, second], [], testOptions());
    expect(result.staged.map((s) => s.name)).toEqual(["pasted-image-1.png", "pasted-image-2.jpg"]);
  });

  it("should format byte sizes in human-readable units", () => {
    expect(formatByteSize(0)).toBe("0 B");
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(1536)).toBe("1.5 KB");
    expect(formatByteSize(2 * 1024 * 1024)).toBe("2.0 MB");
  });
});

describe("staged image removal, URL revocation, and draft preservation", () => {
  it("should remove only the targeted staged image and revoke only its preview URL", async () => {
    const { staged } = await stageImageFiles(
      [
        makeFile(PNG_BYTES, "first.png", "image/png"),
        makeFile(JPEG_BYTES, "second.jpg", "image/jpeg"),
        makeFile(GIF89A_BYTES, "third.gif", "image/gif"),
      ],
      [],
      testOptions(),
    );
    const revoked: string[] = [];
    const remaining = removeStagedImage(staged, staged[1]!.id, (url) => revoked.push(url));

    expect(remaining.map((img) => img.name)).toEqual(["first.png", "third.gif"]);
    expect(revoked).toEqual([staged[1]!.previewUrl]);
    expect(staged).toHaveLength(3);
  });

  it("should revoke all preview URLs when clearing staged images", async () => {
    const { staged } = await stageImageFiles(
      [makeFile(PNG_BYTES, "a.png", "image/png"), makeFile(JPEG_BYTES, "b.jpg", "image/jpeg")],
      [],
      testOptions(),
    );
    const revoked: string[] = [];
    const cleared = clearStagedImagesList(staged, (url) => revoked.push(url));
    expect(cleared).toEqual([]);
    expect(revoked).toEqual(staged.map((img) => img.previewUrl));
  });

  it("should preserve draft text and staged images without revoking URLs when submit fails", async () => {
    const { staged } = await stageImageFiles([makeFile(PNG_BYTES, "keep.png", "image/png")], [], testOptions());
    const revoked: string[] = [];
    const afterFail = applyDraftSendOutcome(
      { draft: "Check this bug", stagedImages: staged },
      { accepted: false },
      (url) => revoked.push(url),
    );
    expect(afterFail.draft).toBe("Check this bug");
    expect(afterFail.stagedImages).toEqual(staged);
    expect(revoked).toEqual([]);

    const afterSuccess = applyDraftSendOutcome(afterFail, { accepted: true }, (url) => revoked.push(url));
    expect(afterSuccess.draft).toBe("");
    expect(afterSuccess.stagedImages).toEqual([]);
    expect(revoked).toEqual([staged[0]!.previewUrl]);
  });
});
