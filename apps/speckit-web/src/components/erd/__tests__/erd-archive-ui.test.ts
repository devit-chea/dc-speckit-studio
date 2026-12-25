import { ERD_ARCHIVE_FORMAT, MAX_ERD_ARCHIVE_BYTES } from "@speckit-studio/client/browser";
import { describe, expect, it } from "vitest";
import {
  buildErdArchiveInventorySummary,
  detectErdUploadFormat,
  formatErdArchiveBytes,
  validateClientErdArchiveFile,
} from "../erd-archive-import-dialog";

describe("ERD archive UI helpers", () => {
  it("should format byte counts into human-readable units", () => {
    expect(formatErdArchiveBytes(0)).toBe("0 B");
    expect(formatErdArchiveBytes(512)).toBe("512 B");
    expect(formatErdArchiveBytes(1536)).toBe("1.5 KB");
    expect(formatErdArchiveBytes(2 * 1024 * 1024)).toBe("2.00 MB");
  });

  it("should validate empty and oversized archive files client-side", () => {
    expect(validateClientErdArchiveFile({ name: "empty.erdproj.json", size: 0 })).toContain("empty");
    expect(
      validateClientErdArchiveFile({ name: "huge.erdproj.json", size: MAX_ERD_ARCHIVE_BYTES + 1 }),
    ).toContain("exceeds the maximum supported archive size");
    expect(validateClientErdArchiveFile({ name: "valid.erdproj.json", size: 4096 })).toBeNull();
  });

  it("should auto-detect portable ERD archives, legacy schema JSON, SQL DDL, and DBML", () => {
    expect(detectErdUploadFormat("commerce.erdproj.json", "{}")).toBe("archive");
    expect(
      detectErdUploadFormat("backup.json", JSON.stringify({ format: ERD_ARCHIVE_FORMAT, archiveVersion: 1 })),
    ).toBe("archive");
    expect(detectErdUploadFormat("legacy.schema.json", JSON.stringify({ tables: [] }))).toBe("legacy-json");
    expect(detectErdUploadFormat("schema.sql", "CREATE TABLE users (id uuid);")).toBe("sql");
    expect(detectErdUploadFormat("schema.txt", "CREATE TABLE orders (id int);")).toBe("sql");
    expect(detectErdUploadFormat("schema.dbml", "Table users { id uuid [pk] }")).toBe("dbml");
  });

  it("should build structured inventory summary rows", () => {
    const rows = buildErdArchiveInventorySummary({
      namespaces: 2,
      domains: 3,
      enums: 1,
      tables: 15,
      columns: 92,
      indexes: 8,
      constraints: 4,
      relationships: 18,
      diagrams: 3,
      diagramNodes: 25,
      domainFrames: 3,
      notes: 2,
      snapshots: 4,
      proposals: 2,
    });

    expect(rows).toEqual([
      { label: "Tables & Columns", value: "15 tables · 92 columns" },
      { label: "Relationships", value: "18" },
      { label: "Organization", value: "2 namespaces · 3 domains · 1 enums" },
      { label: "Indexes & Constraints", value: "8 indexes · 4 constraints" },
      { label: "Sub-Diagrams & Layouts", value: "3 (25 cards · 3 frames · 2 notes)" },
      { label: "History", value: "4 snapshots · 2 proposals" },
    ]);
  });
});
