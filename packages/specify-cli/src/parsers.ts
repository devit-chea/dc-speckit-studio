/**
 * Best-effort structured parsers for `specify` CLI commands that do not support `--json`.
 *
 * The raw `stdout` is always preserved (`format: "text"`); when a parser recognizes the
 * output, structured records are attached to `envelope.parsed`.
 */

const BOX_ROW_RE = /^[│|]\s*(.+?)\s*[│|]$/;
const BOX_BORDER_RE = /^[╭╰├┌└─━┼┬┴╮╯┤┐┘+=\-\s]+$/;

/** Parse a Rich Unicode box table (`│ col1 │ col2 │`) into an array of row objects. */
export function parseRichTable(stdout: string): Record<string, string>[] | undefined {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim());
  const rows: string[][] = [];
  for (const line of lines) {
    if (!line || BOX_BORDER_RE.test(line)) continue;
    const m = BOX_ROW_RE.exec(line);
    if (!m) continue;
    const cells = m[1]!.split(/[│|]/).map((c) => c.trim());
    if (cells.length >= 2) rows.push(cells);
  }
  if (rows.length < 2) return undefined;
  const headers = rows[0]!.map((h) =>
    h
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, ""),
  );
  if (headers.some((h) => !h)) return undefined;

  const out: Record<string, string>[] = [];
  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i]!;
    if (cells.length !== headers.length) continue;
    // Rich wraps long cells across rows where the first column is empty: merge into previous row.
    if (cells[0] === "" && out.length > 0) {
      const prev = out[out.length - 1]!;
      for (let c = 0; c < headers.length; c++) {
        const val = cells[c]!;
        if (val) prev[headers[c]!] = prev[headers[c]!] ? `${prev[headers[c]!]} ${val}` : val;
      }
      continue;
    }
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) obj[headers[c]!] = cells[c]!;
    out.push(obj);
  }
  return out.length > 0 ? out : undefined;
}

/** Parse bullet/indented key-value blocks used by `catalog list`, `workflow list`, and search outputs. */
export function parseKeyValueBlocks(stdout: string): Record<string, string>[] | undefined {
  const blocks = stdout
    .split(/\r?\n\s*\r?\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const items: Record<string, string>[] = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const obj: Record<string, string> = {};
    let kvCount = 0;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const kv = /^([A-Za-z][A-Za-z0-9 _-]{1,30}):\s+(.+)$/.exec(line);
      if (kv) {
        const key = kv[1]!.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        obj[key] = kv[2]!.trim();
        kvCount++;
      } else if (!obj["title"] && /^[✓✗•*-]?\s*\S/.test(line)) {
        obj["title"] = line.replace(/^[✓✗•*-]\s*/, "");
      }
    }
    if (kvCount >= 1) items.push(obj);
  }
  return items.length > 0 ? items : undefined;
}

const PARSABLE_TEXT_COMMANDS = new Set([
  "workflow list",
  "workflow search",
  "workflow step list",
  "workflow step search",
  "workflow catalog list",
  "workflow step catalog list",
  "integration list",
  "integration search",
  "integration catalog list",
  "extension search",
  "extension catalog list",
  "preset search",
  "preset catalog list",
  "bundle catalog list",
]);

/** Attempt to parse structured data from a text-only CLI command's stdout. */
export function parseTextOutput(command: string, stdout: string): unknown {
  if (!PARSABLE_TEXT_COMMANDS.has(command) || !stdout.trim()) return undefined;
  const table = parseRichTable(stdout);
  if (table) return { kind: "table", items: table };
  const blocks = parseKeyValueBlocks(stdout);
  if (blocks) return { kind: "blocks", items: blocks };
  if (/no\s+.+?\s+(found|installed|configured)/i.test(stdout)) return { kind: "empty", items: [] };
  return undefined;
}
