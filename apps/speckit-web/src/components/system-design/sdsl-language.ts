import {
  type CodeLanguage,
  type CodeLanguageToken,
  createCodeLanguage,
} from "@astryxdesign/core/CodeBlock";

const DECLARATION_KEYWORDS = new Set([
  "workspace",
  "description",
  "profiles",
  "boundedcontext",
  "trustboundary",
  "element",
  "rel",
  "deploymentnode",
  "place",
  "on",
  "flow",
  "step",
  "nfr",
  "capacity",
  "adr",
  "waive",
]);

const ATTRIBUTE_KEYS = new Set([
  "owner",
  "color",
  "tier",
  "kind",
  "subtype",
  "criticality",
  "stereotype",
  "parent",
  "context",
  "boundary",
  "tech",
  "responsibility",
  "mode",
  "protocol",
  "auth",
  "encryption",
  "classification",
  "env",
  "replicas",
  "scaling",
  "type",
  "category",
  "target",
  "priority",
  "model",
  "status",
  "rationale",
  "adr",
]);

const CONSTANT_VALUES = new Set([
  "actor",
  "system",
  "container",
  "component",
  "external_system",
  "service",
  "database",
  "queue",
  "cache",
  "gateway",
  "web_app",
  "mobile_app",
  "sync",
  "async",
  "event",
  "batch",
  "stream",
  "sequential",
  "branch",
  "parallel",
  "public",
  "internal",
  "confidential",
  "restricted",
  "dmz",
  "client_device",
  "proposed",
  "accepted",
  "deprecated",
  "superseded",
  "must",
  "should",
  "could",
  "true",
  "false",
]);

const DECLARATION_HEADS = new Set([
  "boundedcontext",
  "trustboundary",
  "element",
  "rel",
  "deploymentnode",
  "flow",
  "nfr",
  "capacity",
]);

/** Tokenizes System Design Architecture DSL (.sdsl) into Astryx CodeBlock token spans. */
export function tokenizeSdsl(code: string): CodeLanguageToken[] {
  const tokens: CodeLanguageToken[] = [];
  const len = code.length;
  let i = 0;
  let expectDeclarationName = false;

  while (i < len) {
    const ch = code[i]!;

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

    // Quoted strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      while (i < len && code[i] !== quote) {
        if (code[i] === "\\" && i + 1 < len) i += 2;
        else i += 1;
      }
      if (i < len) i += 1;
      tokens.push({ type: "string", start, end: i });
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

    // Identifiers, keywords, attributes, and enum values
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
          c === "_" ||
          c === "-"
        ) {
          i += 1;
        } else {
          break;
        }
      }
      const word = code.slice(start, i);
      const lower = word.toLowerCase();
      const isFollowedByEquals = code[i] === "=";

      if (isFollowedByEquals && ATTRIBUTE_KEYS.has(lower)) {
        tokens.push({ type: "attribute", start, end: i });
      } else if (isFollowedByEquals) {
        tokens.push({ type: "property", start, end: i });
      } else if (expectDeclarationName) {
        tokens.push({ type: "function", start, end: i });
        expectDeclarationName = false;
      } else if (DECLARATION_KEYWORDS.has(lower)) {
        tokens.push({ type: "keyword", start, end: i });
        if (DECLARATION_HEADS.has(lower)) {
          expectDeclarationName = true;
        }
      } else if (CONSTANT_VALUES.has(lower)) {
        tokens.push({ type: "type", start, end: i });
      }
      continue;
    }

    // Relationship arrow: ->
    if (ch === "-" && code[i + 1] === ">") {
      tokens.push({ type: "operator", start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // Single-char operators
    if (ch === "=" || ch === ":") {
      tokens.push({ type: "operator", start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // Punctuation
    if (
      ch === "{" ||
      ch === "}" ||
      ch === "(" ||
      ch === ")" ||
      ch === "[" ||
      ch === "]" ||
      ch === ","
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

export const sdslLanguage: CodeLanguage = createCodeLanguage({
  name: "sdsl",
  identifiers: ["sdsl"],
  fileExtensions: ["sdsl"],
  tokenize: tokenizeSdsl,
});
