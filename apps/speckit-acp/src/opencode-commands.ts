import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** Parsed leading slash command matching OpenCode ACP's `qE` parser (`/<name> [args]`). */
export interface ParsedSlashCommand {
  name: string;
  args: string;
}

export interface OpencodePromptRewriteContext {
  cwd: string;
  /** Command/skill names from the latest ACP `available_commands_update`, in wire order. */
  advertisedCommands: readonly string[];
  homeDir?: string;
  isSandboxed?: boolean;
}

export type OpencodePromptRewriteMode =
  | "unchanged"
  | "skill_alias"
  | "command_expanded"
  | "unrewritten_command";

export interface OpencodePromptRewriteResult {
  wireText: string;
  mode: OpencodePromptRewriteMode;
  commandName?: string;
  skillName?: string;
}

const COMPACT_COMMAND = "compact";
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const POSITIONAL_ARG_RE = /\$(\d+)/g;
const ARG_TOKEN_RE = /(?:\[Image\s+\d+\]|"[^"]*"|'[^']*'|[^\s"']+)/gi;
const SHELL_INTERPOLATION_RE = /!`[^`]+`/;
const UNSUPPORTED_FRONTMATTER_RE = /^(?:agent|model|subtask)\s*:/m;
const SAFE_COMMAND_NAME_RE = /^[a-zA-Z0-9._:/-]+$/;

/** Parse a leading `/command [args]` prompt using the same whitespace rule as OpenCode ACP. */
export function parseSlashCommand(text: string): ParsedSlashCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match?.[1]) return null;
  return { name: match[1], args: (match[2] ?? "").trim() };
}

function isSafeRelativeCommandPath(name: string): boolean {
  if (!name || !SAFE_COMMAND_NAME_RE.test(name)) return false;
  if (name.startsWith("/") || name.includes("..") || name.includes("\\") || name.includes(":")) return false;
  return true;
}

function resolveFileUnderRoot(rootDir: string, relativeFile: string): string | null {
  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, relativeFile);
  if (candidate !== resolvedRoot && !candidate.startsWith(resolvedRoot + path.sep)) return null;
  try {
    if (fs.statSync(candidate).isFile()) return candidate;
  } catch {
    return null;
  }
  return null;
}

/** Locate an OpenCode markdown command definition file for `name`, if one exists on disk. */
export function findOpencodeCommandFile(name: string, cwd: string, homeDir: string = os.homedir()): string | null {
  if (!isSafeRelativeCommandPath(name)) return null;
  const relFile = `${name}.md`;
  const roots = [
    path.join(cwd, ".opencode", "commands"),
    path.join(cwd, ".opencode", "command"),
    path.join(homeDir, ".config", "opencode", "commands"),
    path.join(homeDir, ".config", "opencode", "command"),
  ];
  for (const root of roots) {
    const hit = resolveFileUnderRoot(root, relFile);
    if (hit) return hit;
  }
  return null;
}

/** Check whether a skill directory (`SKILL.md`) exists locally for `skillName`. */
function hasLocalSkillFile(skillName: string, cwd: string, homeDir: string): boolean {
  if (!isSafeRelativeCommandPath(skillName)) return false;
  const relFile = path.join(skillName, "SKILL.md");
  const roots = [
    path.join(cwd, ".agents", "skills"),
    path.join(cwd, ".claude", "skills"),
    path.join(homeDir, ".agents", "skills"),
    path.join(homeDir, ".claude", "skills"),
  ];
  return roots.some((root) => resolveFileUnderRoot(root, relFile) !== null);
}

/**
 * Determine whether `name` is an OpenCode command (which triggers OpenCode ACP's early-return bug)
 * versus a skill (which goes through `session.prompt` and streams normally).
 *
 * OpenCode's `available_commands_update` lists `[...commands, "compact", ...skills]`.
 */
function classifyAdvertisedEntry(
  name: string,
  advertisedCommands: readonly string[],
): "command" | "skill" | "unknown" {
  const idx = advertisedCommands.indexOf(name);
  if (idx === -1) return "unknown";
  const compactIdx = advertisedCommands.indexOf(COMPACT_COMMAND);
  if (compactIdx === -1) return "unknown";
  if (idx < compactIdx) return "command";
  if (idx > compactIdx) return "skill";
  return "unknown";
}

function tokenizeArgs(args: string): string[] {
  return (args.match(ARG_TOKEN_RE) ?? []).map((token) => token.replace(/^["']|["']$/g, ""));
}

/**
 * Expand a plain OpenCode markdown command file (`$ARGUMENTS` / `$1..$N`) into a regular prompt.
 * Returns `null` when the template relies on server-only features (shell interpolation or
 * `agent`/`model`/`subtask` frontmatter) that cannot be faithfully expanded client-side.
 */
export function expandOpencodeCommandMarkdown(rawMarkdown: string, args: string): string | null {
  const fmMatch = FRONTMATTER_RE.exec(rawMarkdown);
  const frontmatter = fmMatch?.[1] ?? "";
  if (UNSUPPORTED_FRONTMATTER_RE.test(frontmatter)) return null;

  const body = fmMatch ? rawMarkdown.slice(fmMatch[0].length) : rawMarkdown;
  if (SHELL_INTERPOLATION_RE.test(body)) return null;

  const positionalMatches = body.match(POSITIONAL_ARG_RE) ?? [];
  const hasArgumentsToken = body.includes("$ARGUMENTS");
  const tokens = positionalMatches.length > 0 ? tokenizeArgs(args) : [];

  let maxPositional = 0;
  for (const m of positionalMatches) {
    const n = Number(m.slice(1));
    if (n > maxPositional) maxPositional = n;
  }

  let rendered = body;
  if (maxPositional > 0) {
    rendered = rendered.replace(POSITIONAL_ARG_RE, (_, numStr: string) => {
      const idx = Number(numStr);
      if (idx <= 0) return "";
      if (idx === maxPositional) return tokens.slice(idx - 1).join(" ");
      return tokens[idx - 1] ?? "";
    });
  }
  if (hasArgumentsToken) {
    rendered = rendered.replaceAll("$ARGUMENTS", () => args);
  }
  if (!hasArgumentsToken && maxPositional === 0 && args.length > 0) {
    rendered = `${rendered.trimEnd()}\n\n${args}`;
  }

  const trimmed = rendered.trim();
  if (!trimmed) return null;
  // Ensure the expanded prompt cannot be re-parsed as a slash command by OpenCode ACP.
  if (trimmed.startsWith("/")) {
    return `Follow these instructions:\n\n${trimmed}`;
  }
  return trimmed;
}

/**
 * Work around an upstream OpenCode ACP bug (v2.4.x–2.6.x) where `cli.acp.turn.run` calls
 * `session.command` and immediately returns `"succeeded"` without joining the SSE event fiber,
 * terminating `session/prompt` with `end_turn` and zero streamed updates while the server keeps
 * working in the background.
 *
 * Resolution order:
 *   1. If a dotted/underscored command (e.g. `/speckit.specify`) has a matching skill alias
 *      (`/speckit-specify`) that is not itself an OpenCode command, rewrite to the skill form so
 *      OpenCode runs `session.prompt` + `skills` and streams normally.
 *   2. Otherwise, if a local `.opencode/command(s)/<name>.md` file exists and uses plain
 *      template substitution, expand it into a regular prompt so OpenCode streams normally.
 *   3. Otherwise, report `unrewritten_command` when `name` is known to be an OpenCode command so
 *      the session can surface a clear notice if OpenCode returns empty `end_turn`.
 */
export function resolveOpencodePromptText(
  text: string,
  ctx: OpencodePromptRewriteContext,
): OpencodePromptRewriteResult {
  const parsed = parseSlashCommand(text);
  if (!parsed || parsed.name === COMPACT_COMMAND) {
    return { wireText: text, mode: "unchanged" };
  }

  const homeDir = ctx.homeDir ?? os.homedir();
  const classification = classifyAdvertisedEntry(parsed.name, ctx.advertisedCommands);
  const commandFile = ctx.isSandboxed ? null : findOpencodeCommandFile(parsed.name, ctx.cwd, homeDir);

  // Already a skill (not a command): OpenCode ACP streams skills normally.
  if (classification === "skill" && !commandFile) {
    return { wireText: text, mode: "unchanged" };
  }

  const isKnownCommand = classification === "command" || commandFile !== null;

  // 1. Prefer a matching hyphenated skill alias (e.g. `speckit.specify` -> `speckit-specify`).
  const skillCandidate = parsed.name.replace(/[._]+/g, "-");
  if (skillCandidate !== parsed.name) {
    const candidateClass = classifyAdvertisedEntry(skillCandidate, ctx.advertisedCommands);
    const candidateCommandFile = ctx.isSandboxed ? null : findOpencodeCommandFile(skillCandidate, ctx.cwd, homeDir);
    const hasAdvertisedSkill =
      candidateClass === "skill" ||
      (candidateClass === "unknown" &&
        ctx.advertisedCommands.includes(skillCandidate) &&
        candidateCommandFile === null);
    const hasDiskSkill = !ctx.isSandboxed && candidateCommandFile === null && hasLocalSkillFile(skillCandidate, ctx.cwd, homeDir);

    if ((hasAdvertisedSkill || hasDiskSkill) && candidateClass !== "command" && candidateCommandFile === null) {
      const wireText = parsed.args ? `/${skillCandidate} ${parsed.args}` : `/${skillCandidate}`;
      return { wireText, mode: "skill_alias", commandName: parsed.name, skillName: skillCandidate };
    }
  }

  // 2. Fallback: expand a local `.opencode/commands/<name>.md` file when no skill alias exists.
  if (commandFile) {
    try {
      const raw = fs.readFileSync(commandFile, "utf8");
      const expanded = expandOpencodeCommandMarkdown(raw, parsed.args);
      if (expanded) {
        return { wireText: expanded, mode: "command_expanded", commandName: parsed.name };
      }
    } catch {
      // Fall through to unrewritten_command handling.
    }
  }

  if (isKnownCommand) {
    return { wireText: text, mode: "unrewritten_command", commandName: parsed.name };
  }

  return { wireText: text, mode: "unchanged" };
}
