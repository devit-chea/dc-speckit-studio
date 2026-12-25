export interface InjectedContextBlock {
  /** Short category title shown in the collapsed chip (e.g. "ERD Context"). */
  label: string;
  /** Compact metadata shown alongside the label (e.g. 'Diagram "Overview" (9 tables) · Rev 5'). */
  summary?: string;
  /** Full system-like context body forwarded to the agent harness. */
  content: string;
}

export interface ParsedUserMessage {
  contexts: InjectedContextBlock[];
  userText: string;
}

const CONTEXT_TAG_NAME = "studio-context";
const CLOSING_TAG_RE = /<\/studio-context>/gi;
const LEADING_CONTEXT_BLOCK_RE =
  /^\s*<studio-context(?:\s+([^>]*))?>\r?\n?([\s\S]*?)\r?\n?<\/studio-context>(?:[ \t]*\r?\n)*/i;
const ATTR_RE = /([a-zA-Z_][\w-]*)="([^"]*)"/g;

const LEGACY_ERD_HEADER_RE = /^\[ERD Context Scope:\s*([^\]|]+?)(?:\s*\|([^\]]*))?\]/;
const LEGACY_ERD_REVISION_RE = /\bRevision:\s*(\d+)\b/i;
const LEGACY_ERD_MARKERS = [
  "erd_propose_changes",
  "Before proposing schema edits",
  "Use MCP tools (erd_",
  "Never edit schema directly",
  "Cite tables as [[table:name]]",
] as const;

function escapeAttr(value: string): string {
  return value
    .replace(/\r?\n/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .trim();
}

function unescapeAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseAttributes(rawAttrs: string | undefined): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (!rawAttrs) return attrs;
  ATTR_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = ATTR_RE.exec(rawAttrs)) !== null) {
    attrs[match[1]!.toLowerCase()] = unescapeAttr(match[2]!);
  }
  return attrs;
}

function serializeContextBlock(block: InjectedContextBlock): string {
  const attrs: string[] = [`label="${escapeAttr(block.label || "Context")}"`];
  if (block.summary?.trim()) {
    attrs.push(`summary="${escapeAttr(block.summary)}"`);
  }
  const safeContent = block.content.trim().replace(CLOSING_TAG_RE, "<\\/studio-context>");
  return `<${CONTEXT_TAG_NAME} ${attrs.join(" ")}>\n${safeContent}\n</${CONTEXT_TAG_NAME}>`;
}

/**
 * Wraps one or more injected system-prompt-like context blocks ahead of a user's prompt.
 * Because ACP harnesses store and replay only plain prompt text, the explicit envelope lets
 * the chat UI reliably separate injected instructions from the user's message on live turns
 * and replayed sessions alike.
 */
export function wrapInjectedContext(
  context: InjectedContextBlock | readonly InjectedContextBlock[],
  userText: string,
): string {
  const list = (Array.isArray(context) ? context : [context]).filter((b) => b.content.trim().length > 0);
  if (list.length === 0) return userText;
  const serialized = list.map(serializeContextBlock).join("\n\n");
  return userText.length > 0 ? `${serialized}\n\n${userText}` : serialized;
}

function parseLegacyErdContext(rawText: string): ParsedUserMessage | null {
  const leading = rawText.replace(/^\s+/, "");
  if (!leading.startsWith("[ERD Context Scope:")) return null;

  const separatorMatch = /\r?\n\r?\n/.exec(leading);
  const preamble = separatorMatch ? leading.slice(0, separatorMatch.index) : leading;
  const remainder = separatorMatch ? leading.slice(separatorMatch.index + separatorMatch[0].length) : "";

  const headerMatch = LEGACY_ERD_HEADER_RE.exec(preamble);
  if (!headerMatch) return null;

  const hasKnownInstruction = LEGACY_ERD_MARKERS.some((marker) => preamble.includes(marker));
  if (!hasKnownInstruction) return null;

  const scope = headerMatch[1]!.trim();
  const restHeader = headerMatch[2] ?? "";
  const revMatch = LEGACY_ERD_REVISION_RE.exec(restHeader);
  const summary = revMatch ? `${scope} · Rev ${revMatch[1]}` : scope;

  return {
    contexts: [
      {
        label: "ERD Context",
        summary,
        content: preamble.trim(),
      },
    ],
    userText: remainder,
  };
}

const ORCHESTRATION_ENVELOPE_RE =
  /^\s*<speckit_orchestration_instructions>[\s\S]*?<\/speckit_orchestration_instructions>\s*<user_request>(?:\r?\n([\s\S]*)\r?\n|([\s\S]*))<\/user_request>\s*$/i;

/**
 * Extracts leading injected context blocks from a user message (both structured
 * `<studio-context>` envelopes, hidden `<speckit_orchestration_instructions>` wrappers,
 * and legacy `[ERD Context Scope: ...]` preambles), returning the remaining clean user text.
 */
export function parseInjectedContext(rawText: string): ParsedUserMessage {
  if (!rawText) return { contexts: [], userText: "" };

  const orchMatch = ORCHESTRATION_ENVELOPE_RE.exec(rawText);
  const unwrapped = orchMatch ? (orchMatch[1] ?? orchMatch[2] ?? "") : rawText;

  const contexts: InjectedContextBlock[] = [];
  let remaining = unwrapped;

  while (true) {
    const match = LEADING_CONTEXT_BLOCK_RE.exec(remaining);
    if (!match) break;
    const attrs = parseAttributes(match[1]);
    const content = match[2]!.replace(/<\\\/studio-context>/gi, "</studio-context>").trim();
    if (content.length > 0) {
      contexts.push({
        label: attrs.label?.trim() || "Context",
        ...(attrs.summary?.trim() ? { summary: attrs.summary.trim() } : {}),
        content,
      });
    }
    remaining = remaining.slice(match[0].length);
  }

  if (contexts.length > 0) {
    return { contexts, userText: remaining };
  }

  return parseLegacyErdContext(unwrapped) ?? { contexts: [], userText: unwrapped };
}
