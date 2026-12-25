import { describe, expect, it } from "vitest";
import { MAX_SD_ARCHIVE_BYTES, SD_ARCHIVE_FORMAT } from "@speckit-studio/client/browser";
import {
  buildArchiveInventorySummary,
  detectUploadFormat,
  formatArchiveBytes,
  validateClientArchiveFile,
} from "../sd-archive-import-dialog";

describe("sd-archive-ui helpers", () => {
  it("should format archive file sizes legibly", () => {
    expect(formatArchiveBytes(0)).toBe("0 B");
    expect(formatArchiveBytes(512)).toBe("512 B");
    expect(formatArchiveBytes(2048)).toBe("2.0 KB");
    expect(formatArchiveBytes(3 * 1024 * 1024)).toBe("3.00 MB");
  });

  it("should reject empty and oversized files before upload", () => {
    expect(validateClientArchiveFile({ name: "empty.sdproj.json", size: 0 })).toContain("empty");
    expect(validateClientArchiveFile({ name: "huge.sdproj.json", size: MAX_SD_ARCHIVE_BYTES + 1 })).toContain("20 MB");
    expect(validateClientArchiveFile({ name: "valid.sdproj.json", size: 120_000 })).toBeNull();
  });

  it("should auto-detect portable archives, legacy JSON, Mermaid, and Architecture DSL", () => {
    expect(detectUploadFormat("payments.sdproj.json", "{}")).toBe("archive");
    expect(detectUploadFormat("legacy.json", "{}")).toBe("archive");
    expect(detectUploadFormat("diagram.mmd", "flowchart LR\nA-->B")).toBe("mermaid");
    expect(detectUploadFormat("model.sdsl", "system payments")).toBe("sdsl");
    expect(
      detectUploadFormat("unknown.txt", JSON.stringify({ format: SD_ARCHIVE_FORMAT, archiveVersion: 1 })),
    ).toBe("archive");
    expect(detectUploadFormat("pasted.txt", "C4Context\nPerson(u, \"User\")")).toBe("mermaid");
  });

  it("should summarize all archive inventory categories cleanly", () => {
    const summary = buildArchiveInventorySummary({
      boundedContexts: 2,
      trustBoundaries: 1,
      elements: 15,
      relationships: 22,
      deploymentNodes: 4,
      deploymentPlacements: 8,
      runtimeFlows: 2,
      runtimeFlowSteps: 9,
      views: 3,
      viewNodes: 20,
      viewFrames: 4,
      viewNotes: 2,
      nfrs: 5,
      capacityEstimates: 2,
      adrs: 3,
      diagnosticWaivers: 1,
      snapshots: 4,
      proposals: 2,
    });
    expect(summary).toHaveLength(8);
    expect(summary.find((s) => s.label === "Views & Layouts")?.value).toBe("3 (20 nodes · 4 frames · 2 notes)");
    expect(summary.find((s) => s.label === "Version Snapshots")?.value).toBe("4");
  });
});
