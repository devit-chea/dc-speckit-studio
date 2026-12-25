import { describe, expect, it } from "vitest";
import { parseKeyValueBlocks, parseRichTable, parseTextOutput } from "../src/index.js";

describe("output parsers", () => {
  it("parses Rich Unicode box tables and wrapped cells", () => {
    const table = [
      "╭──────────┬─────────╮",
      "│ Name     │ Status  │",
      "├──────────┼─────────┤",
      "│ claude   │ ready   │",
      "│          │ extra   │",
      "│ copilot  │ ready   │",
      "╰──────────┴─────────╯",
    ].join("\n");
    expect(parseRichTable(table)).toEqual([
      { name: "claude", status: "ready extra" },
      { name: "copilot", status: "ready" },
    ]);
    expect(parseTextOutput("integration list", table)).toEqual({
      kind: "table",
      items: [
        { name: "claude", status: "ready extra" },
        { name: "copilot", status: "ready" },
      ],
    });
  });

  it("parses key-value blocks and empty-state outputs", () => {
    const blocks =
      "• default\n  URL: https://example.com/cat.json\n  Priority: 1\n\n• community\n  URL: https://example.com/c.json\n";
    expect(parseKeyValueBlocks(blocks)).toEqual([
      { title: "default", url: "https://example.com/cat.json", priority: "1" },
      { title: "community", url: "https://example.com/c.json" },
    ]);
    expect(parseTextOutput("extension catalog list", blocks)).toMatchObject({ kind: "blocks" });
    expect(parseTextOutput("workflow list", "No workflows found.")).toEqual({ kind: "empty", items: [] });
    expect(parseTextOutput("version", "plain")).toBeUndefined();
  });
});
