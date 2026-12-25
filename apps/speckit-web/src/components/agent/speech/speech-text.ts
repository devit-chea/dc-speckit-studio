export const SPEECH_MAX_REPLY_CHARS = 20_000;
export const SPEECH_MAX_DOCUMENT_CHARS = 100_000;
export const SPEECH_SEGMENT_MAX_CHARS = 450;

export type SpeechEligibility = "eligible" | "no_prose" | "too_long";

export interface SpeakableReplyPlan {
  rawMarkdown: string;
  speechText: string;
  fingerprint: string;
  eligibility: SpeechEligibility;
  charCount: number;
  segments: string[];
}

const HTML_ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const code = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    if (entity.startsWith("#")) {
      const code = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return HTML_ENTITY_MAP[entity] ?? match;
  });
}

function stripFencedCodeAndTables(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  let fenceChar: "`" | "~" | null = null;
  let fenceLength = 0;
  for (const line of lines) {
    const fence = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1] ?? "";
      const char = marker[0] as "`" | "~";
      if (fenceChar === null) {
        fenceChar = char;
        fenceLength = marker.length;
        continue;
      }
      if (char === fenceChar && marker.length >= fenceLength) {
        fenceChar = null;
        fenceLength = 0;
        continue;
      }
    }
    if (fenceChar !== null) continue;

    const trimmed = line.trim();
    if (trimmed.length === 0) {
      kept.push("");
      continue;
    }
    // Indented code blocks (unless the indented line is a nested list item).
    if (/^(?: {4}|\t)\S/.test(line) && !/^(?: {4}|\t)(?:[-*+]|\d+[.)])\s+/.test(line)) continue;
    // Markdown table rows and separator rows are omitted from speech.
    if (trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 1) continue;
    if (/^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/.test(trimmed)) continue;
    if (trimmed.includes("|") && /^\|?\s*:?-{3,}/.test(trimmed)) continue;
    kept.push(line);
  }
  return kept.join("\n");
}

function stripInlineMarkdown(input: string): string {
  let text = input;
  // Protect raw autolinks and HTML comments before tag stripping.
  text = text.replace(/<!--[\s\S]*?-->/g, " ");
  text = text.replace(/<(?:https?:\/\/|ftp:\/\/|mailto:)[^>]*>/gi, " ");
  text = text.replace(/<[^>]+>/g, " ");
  // Reference link definitions: [id]: https://...
  text = text.replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, " ");
  // Images and reference images.
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/!\[[^\]]*\]\[[^\]]*\]/g, " ");
  // Links -> label only (repeat for nested emphasis).
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  text = text.replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1");
  // Footnote references.
  text = text.replace(/\[\^[^\]]+\]/g, " ");
  // Horizontal rules (line-level).
  text = text.replace(/^\s*(?:[-*_]\s*){3,}$/gm, " ");
  // Headings, blockquotes, list markers, task-list checkboxes.
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, "");
  text = text.replace(/^\s{0,3}(?:>\s?)+/gm, "");
  text = text.replace(/^\s{0,3}(?:[-*+]|\d+[.)])\s+/gm, "");
  text = text.replace(/^\s*\[[ xX]\]\s+/gm, "");
  // Inline code -> plain words.
  text = text.replace(/`+([^`]*)`+/g, "$1");
  // Emphasis / strong / strikethrough delimiters.
  for (let pass = 0; pass < 3; pass += 1) {
    text = text.replace(/(\*\*|__|~~|\*|_)(?=\S)([\s\S]*?)(?<=\S)\1/g, "$2");
  }
  text = text.replace(/[*~]/g, "");
  // Escaped markdown punctuation.
  text = text.replace(/\\([\\`*{}[\]()#+\-.!_>~|])/g, "$1");
  // Raw bare URLs.
  text = text.replace(/\b(?:https?:\/\/|ftp:\/\/|mailto:)\S+/gi, " ");
  // Footnote/attachment-like markup leftovers.
  text = text.replace(/\[[^\]]*\]/g, (match) => match.slice(1, -1));
  // Decode entities and remove pictographic emoji/joiners.
  text = decodeHtmlEntities(text);
  text = text.replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, " ");
  return text;
}

/** Convert agent reply Markdown into the natural-language prose that should be spoken. */
export function extractSpeechText(rawReplyMarkdown: string): string {
  if (!rawReplyMarkdown) return "";
  const withoutBlocks = stripFencedCodeAndTables(rawReplyMarkdown);
  const plain = stripInlineMarkdown(withoutBlocks);
  const normalized = plain.replace(/\s+/g, " ").trim();
  if (!/[\p{L}\p{N}]/u.test(normalized)) return "";
  return normalized;
}

/** Deterministic short fingerprint of speech text used to invalidate active playback on content changes. */
export function fingerprintSpeechText(speechText: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < speechText.length; index += 1) {
    hash ^= speechText.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${speechText.length}:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function splitPreservingUnits(text: string, boundary: RegExp): string[] {
  return text
    .split(boundary)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function hardSplitToken(token: string, maxChars: number): string[] {
  if (token.length <= maxChars) return [token];
  const pieces: string[] = [];
  for (let start = 0; start < token.length; start += maxChars) {
    pieces.push(token.slice(start, start + maxChars));
  }
  return pieces;
}

function packUnits(units: string[], maxChars: number): string[] {
  const segments: string[] = [];
  let current = "";
  const pushCurrent = () => {
    if (current.trim().length > 0) segments.push(current.trim());
    current = "";
  };
  for (const unit of units) {
    const trimmedUnit = unit.trim();
    if (!trimmedUnit) continue;
    if (trimmedUnit.length > maxChars) {
      pushCurrent();
      const tokens = trimmedUnit.split(/\s+/).filter(Boolean);
      const longTokens = tokens.flatMap((token) => hardSplitToken(token, maxChars));
      if (longTokens.every((token) => token.length === 1) && tokens.length === 1) {
        for (const piece of longTokens) segments.push(piece);
        continue;
      }
      segments.push(...packTokens(longTokens, maxChars));
      continue;
    }
    if (!current) {
      current = trimmedUnit;
    } else if (current.length + 1 + trimmedUnit.length <= maxChars) {
      current = `${current} ${trimmedUnit}`;
    } else {
      pushCurrent();
      current = trimmedUnit;
    }
  }
  pushCurrent();
  return segments;
}

function packTokens(tokens: string[], maxChars: number): string[] {
  const segments: string[] = [];
  let current = "";
  for (const token of tokens) {
    if (!current) {
      current = token;
    } else if (current.length + 1 + token.length <= maxChars) {
      current = `${current} ${token}`;
    } else {
      segments.push(current);
      current = token;
    }
  }
  if (current) segments.push(current);
  return segments;
}

/** Split speech text into ordered sentence/word segments no longer than maxChars (unless a single hard-split token). */
export function splitSpeechText(speechText: string, maxChars: number = SPEECH_SEGMENT_MAX_CHARS): string[] {
  const text = speechText.replace(/\s+/g, " ").trim();
  if (!text) return [];
  const sentences = splitPreservingUnits(text, /(?<=[.!?…。！？])\s+/);
  const segments: string[] = [];
  let pending: string[] = [];
  const flush = () => {
    if (pending.length > 0) {
      segments.push(...packUnits(pending, maxChars));
      pending = [];
    }
  };
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      pending.push(sentence);
      continue;
    }
    flush();
    const clauses = splitPreservingUnits(sentence, /(?<=[,;:])\s+/);
    const clauseSegments = packUnits(clauses, maxChars);
    segments.push(...clauseSegments);
  }
  flush();
  return segments;
}

/** Build the speakable plan for a completed assistant reply or a Spaces document. */
export function buildSpeechPlan(
  rawReplyMarkdown: string,
  options: { maxChars?: number } = {},
): SpeakableReplyPlan {
  const rawMarkdown = rawReplyMarkdown ?? "";
  const maxChars = options.maxChars ?? SPEECH_MAX_REPLY_CHARS;
  const speechText = extractSpeechText(rawMarkdown);
  const charCount = speechText.length;
  const fingerprint = fingerprintSpeechText(speechText);
  if (charCount === 0) {
    return { rawMarkdown, speechText, fingerprint, eligibility: "no_prose", charCount, segments: [] };
  }
  if (charCount > maxChars) {
    return { rawMarkdown, speechText, fingerprint, eligibility: "too_long", charCount, segments: [] };
  }
  return {
    rawMarkdown,
    speechText,
    fingerprint,
    eligibility: "eligible",
    charCount,
    segments: splitSpeechText(speechText),
  };
}
