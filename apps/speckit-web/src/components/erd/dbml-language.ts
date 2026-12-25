import {
  type CodeLanguage,
  type CodeLanguageToken,
  createCodeLanguage,
} from "@astryxdesign/core/CodeBlock";

const BLOCK_KEYWORDS = new Set([
  "project",
  "table",
  "tablepartial",
  "tablegroup",
  "enum",
  "ref",
  "note",
  "indexes",
  "checks",
  "as",
]);

const ATTRIBUTE_KEYWORDS = new Set([
  "pk",
  "primary",
  "key",
  "not",
  "null",
  "unique",
  "increment",
  "default",
  "note",
  "ref",
  "delete",
  "update",
  "name",
  "type",
  "headercolor",
  "color",
]);

const CONSTANT_KEYWORDS = new Set([
  "cascade",
  "restrict",
  "no",
  "action",
  "set",
  "true",
  "false",
]);

const DATA_TYPES = new Set([
  "uuid",
  "varchar",
  "nvarchar",
  "char",
  "nchar",
  "text",
  "int",
  "int2",
  "int4",
  "int8",
  "integer",
  "bigint",
  "smallint",
  "tinyint",
  "serial",
  "bigserial",
  "smallserial",
  "decimal",
  "numeric",
  "float",
  "float4",
  "float8",
  "double",
  "real",
  "boolean",
  "bool",
  "date",
  "time",
  "timetz",
  "timestamp",
  "timestamptz",
  "datetime",
  "interval",
  "json",
  "jsonb",
  "binary",
  "varbinary",
  "bytea",
  "blob",
  "inet",
  "cidr",
  "macaddr",
  "xml",
  "money",
  "vector",
]);

const DECLARATION_HEADS = new Set([
  "project",
  "table",
  "tablepartial",
  "tablegroup",
  "enum",
  "ref",
]);

/** Tokenizes DBML source into Astryx CodeBlock token spans. */
export function tokenizeDbml(code: string): CodeLanguageToken[] {
  const tokens: CodeLanguageToken[] = [];
  const len = code.length;
  let i = 0;
  let bracketDepth = 0;
  let expectDeclarationName = false;

  while (i < len) {
    const ch = code[i]!;

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
      if (ch === "\n") expectDeclarationName = false;
      i += 1;
      continue;
    }

    // Single-line comment: // ...
    if (ch === "/" && code[i + 1] === "/") {
      const start = i;
      i += 2;
      while (i < len && code[i] !== "\n") i += 1;
      tokens.push({ type: "comment", start, end: i });
      continue;
    }

    // Multi-line comment: /* ... */
    if (ch === "/" && code[i + 1] === "*") {
      const start = i;
      i += 2;
      while (i < len && !(code[i] === "*" && code[i + 1] === "/")) i += 1;
      i = Math.min(len, i + 2);
      tokens.push({ type: "comment", start, end: i });
      continue;
    }

    // Triple-quoted string: ''' ... '''
    if (ch === "'" && code[i + 1] === "'" && code[i + 2] === "'") {
      const start = i;
      i += 3;
      while (
        i < len &&
        !(code[i] === "'" && code[i + 1] === "'" && code[i + 2] === "'")
      ) {
        if (code[i] === "\\" && i + 1 < len) i += 2;
        else i += 1;
      }
      i = Math.min(len, i + 3);
      tokens.push({ type: "string", start, end: i });
      continue;
    }

    // Single-quoted string, double-quoted identifier, or backtick expression
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < len && code[i] !== quote) {
        if (code[i] === "\\" && i + 1 < len) i += 2;
        else i += 1;
      }
      if (i < len) i += 1;
      tokens.push({
        type: quote === '"' && expectDeclarationName ? "function" : "string",
        start,
        end: i,
      });
      if (quote === '"' && expectDeclarationName) expectDeclarationName = false;
      continue;
    }

    // Numbers
    if (ch >= "0" && ch <= "9") {
      const start = i;
      i += 1;
      while (
        i < len &&
        ((code[i]! >= "0" && code[i]! <= "9") || code[i] === ".")
      ) {
        i += 1;
      }
      tokens.push({ type: "number", start, end: i });
      continue;
    }

    // Identifiers / keywords / types
    if (
      (ch >= "a" && ch <= "z") ||
      (ch >= "A" && ch <= "Z") ||
      ch === "_"
    ) {
      const start = i;
      i += 1;
      while (i < len) {
        const c = code[i]!;
        if (
          (c >= "a" && c <= "z") ||
          (c >= "A" && c <= "Z") ||
          (c >= "0" && c <= "9") ||
          c === "_"
        ) {
          i += 1;
        } else {
          break;
        }
      }
      const word = code.slice(start, i);
      const lower = word.toLowerCase();

      if (expectDeclarationName) {
        tokens.push({ type: "function", start, end: i });
        // Keep expecting name if qualified like `auth.users`
        expectDeclarationName = code[i] === ".";
      } else if (bracketDepth > 0) {
        if (ATTRIBUTE_KEYWORDS.has(lower)) {
          tokens.push({ type: "attribute", start, end: i });
        } else if (CONSTANT_KEYWORDS.has(lower)) {
          tokens.push({ type: "constant", start, end: i });
        } else if (DATA_TYPES.has(lower)) {
          tokens.push({ type: "type", start, end: i });
        } else {
          tokens.push({ type: "property", start, end: i });
        }
      } else if (BLOCK_KEYWORDS.has(lower)) {
        tokens.push({ type: "keyword", start, end: i });
        if (DECLARATION_HEADS.has(lower)) {
          expectDeclarationName = true;
        }
      } else if (DATA_TYPES.has(lower)) {
        tokens.push({ type: "type", start, end: i });
      } else if (CONSTANT_KEYWORDS.has(lower)) {
        tokens.push({ type: "constant", start, end: i });
      }
      continue;
    }

    // Multi-char relationship operators: <>, ->, <-
    if (
      (ch === "<" && (code[i + 1] === ">" || code[i + 1] === "-")) ||
      (ch === "-" && code[i + 1] === ">")
    ) {
      tokens.push({ type: "operator", start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // Single-char operators
    if (ch === "<" || ch === ">" || ch === "-" || ch === ":" || ch === "=") {
      tokens.push({ type: "operator", start: i, end: i + 1 });
      if (ch === ":") expectDeclarationName = false;
      i += 1;
      continue;
    }

    // Brackets & punctuation
    if (ch === "[") {
      bracketDepth += 1;
      tokens.push({ type: "punctuation", start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
      tokens.push({ type: "punctuation", start: i, end: i + 1 });
      i += 1;
      continue;
    }
    if (
      ch === "{" ||
      ch === "}" ||
      ch === "(" ||
      ch === ")" ||
      ch === "," ||
      ch === "."
    ) {
      if (ch === "{") expectDeclarationName = false;
      tokens.push({ type: "punctuation", start: i, end: i + 1 });
      i += 1;
      continue;
    }

    i += 1;
  }

  return tokens;
}

export const dbmlLanguage: CodeLanguage = createCodeLanguage({
  name: "dbml",
  identifiers: ["dbml"],
  fileExtensions: ["dbml"],
  tokenize: tokenizeDbml,
});
