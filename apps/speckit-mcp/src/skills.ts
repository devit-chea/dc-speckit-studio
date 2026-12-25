import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";

/**
 * Agent Skills specification (https://agentskills.io/specification):
 * lowercase letters, digits, hyphens; 1-64 chars; cannot start/end with `-` or contain `--`.
 */
export const AGENT_SKILL_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
export const AGENT_SKILLS_SPEC_URL = "https://agentskills.io/specification";
export const SKILL_INDEX_URI = "skill://index.json";

export interface AgentSkillResourceFile {
  /** POSIX path relative to the skill directory (e.g. `references/operations-schema.md`). */
  relativePath: string;
  /** Full `skill://` resource URI. */
  uri: string;
  /** Inferred MIME type. */
  mimeType: string;
}

export interface LoadedAgentSkill {
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  /** Canonical URI for the skill's `SKILL.md` entrypoint. */
  uri: string;
  /** Absolute realpath to the skill directory on disk. */
  dirPath: string;
  /** All files inside the skill directory (including `SKILL.md` and `references/*`, `assets/*`, `scripts/*`). */
  files: AgentSkillResourceFile[];
}

interface ParsedFrontmatter {
  scalars: Record<string, string>;
  metadata?: Record<string, string>;
}

export function resolveDefaultSkillsDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "skills");
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parse YAML frontmatter from an Agent Skills `SKILL.md` file (top-level string fields + `metadata:` map).
 */
export function parseSkillFrontmatter(markdown: string): ParsedFrontmatter {
  const normalized = markdown.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    throw new Error("SKILL.md must begin with YAML frontmatter delimited by '---'");
  }
  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    throw new Error("SKILL.md YAML frontmatter is missing closing '---'");
  }
  const block = normalized.slice(4, endIdx);
  const scalars: Record<string, string> = {};
  let metadata: Record<string, string> | undefined;
  let inMetadata = false;

  for (const line of block.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (inMetadata && /^\s+/.test(line)) {
      const m = /^\s+([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
      if (m) {
        metadata ??= {};
        metadata[m[1]!] = unquoteYamlScalar(m[2]!);
      }
      continue;
    }

    inMetadata = false;
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!;
    const val = m[2]!.trim();
    if (key === "metadata" && val === "") {
      inMetadata = true;
      metadata ??= {};
    } else {
      scalars[key] = unquoteYamlScalar(val);
    }
  }

  return { scalars, ...(metadata ? { metadata } : {}) };
}

export function inferSkillFileMimeType(relPath: string): string {
  const ext = path.extname(relPath).toLowerCase();
  switch (ext) {
    case ".md":
    case ".markdown":
      return "text/markdown";
    case ".json":
      return "application/json";
    case ".yaml":
    case ".yml":
      return "text/yaml";
    case ".sql":
      return "application/sql";
    case ".js":
    case ".mjs":
      return "text/javascript";
    case ".ts":
      return "text/typescript";
    case ".py":
      return "text/x-python";
    case ".sh":
      return "text/x-shellscript";
    default:
      return "text/plain";
  }
}

function collectSkillFiles(skillDir: string, skillName: string): AgentSkillResourceFile[] {
  const files: AgentSkillResourceFile[] = [];

  const walk = (currentDir: string) => {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        const relativePath = path.relative(skillDir, fullPath).split(path.sep).join("/");
        files.push({
          relativePath,
          uri: `skill://${skillName}/${relativePath}`,
          mimeType: inferSkillFileMimeType(relativePath),
        });
      }
    }
  };

  walk(skillDir);
  return files;
}

/**
 * Discover and validate Agent Skills directories under `skillsDir` per https://agentskills.io/specification.
 */
export function loadAgentSkills(skillsDir: string = resolveDefaultSkillsDir()): LoadedAgentSkill[] {
  if (!fs.existsSync(skillsDir)) return [];

  const entries = fs.readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const skills: LoadedAgentSkill[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const skillDir = fs.realpathSync(path.join(skillsDir, entry.name));
    const skillMdPath = path.join(skillDir, "SKILL.md");
    if (!fs.existsSync(skillMdPath)) continue;

    const raw = fs.readFileSync(skillMdPath, "utf8");
    const { scalars, metadata } = parseSkillFrontmatter(raw);
    const name = scalars["name"];
    const description = scalars["description"];

    if (!name || !AGENT_SKILL_NAME_RE.test(name) || name.includes("--")) {
      throw new Error(`Invalid Agent Skill name "${name ?? ""}" in ${skillMdPath}`);
    }
    if (name !== entry.name) {
      throw new Error(`Agent Skill frontmatter name "${name}" must match directory name "${entry.name}"`);
    }
    if (!description || description.length > 1024) {
      throw new Error(`Agent Skill "${name}" requires a non-empty description (<= 1024 chars)`);
    }
    if (scalars["compatibility"] && scalars["compatibility"].length > 500) {
      throw new Error(`Agent Skill "${name}" compatibility exceeds 500 chars`);
    }

    const allowedToolsRaw = scalars["allowed-tools"];
    const allowedTools = allowedToolsRaw
      ? allowedToolsRaw
          .split(/\s+/)
          .map((t) => t.trim())
          .filter(Boolean)
      : undefined;

    skills.push({
      name,
      description,
      ...(scalars["license"] ? { license: scalars["license"] } : {}),
      ...(scalars["compatibility"] ? { compatibility: scalars["compatibility"] } : {}),
      ...(metadata && Object.keys(metadata).length > 0 ? { metadata } : {}),
      ...(allowedTools && allowedTools.length > 0 ? { allowedTools } : {}),
      uri: `skill://${name}/SKILL.md`,
      dirPath: skillDir,
      files: collectSkillFiles(skillDir, name),
    });
  }

  return skills;
}

/**
 * Safely resolve a relative file path inside a skill directory, rejecting path traversal or symlink escapes.
 */
function resolveSafeSkillFile(skill: LoadedAgentSkill, rawRelativePath: string): { fullPath: string; relativePath: string } {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRelativePath);
  } catch {
    throw new McpError(ErrorCode.InvalidParams, `Invalid skill file path encoding: ${rawRelativePath}`);
  }

  const normalized = decoded.replace(/^\/+/, "");
  if (!normalized || normalized.includes("\0")) {
    throw new McpError(ErrorCode.InvalidParams, `Invalid skill file path: ${rawRelativePath}`);
  }

  const candidate = path.resolve(skill.dirPath, normalized);
  const rel = path.relative(skill.dirPath, candidate);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new McpError(ErrorCode.InvalidParams, `Skill path escapes skill root: ${rawRelativePath}`);
  }
  if (!fs.existsSync(candidate)) {
    throw new McpError(ErrorCode.InvalidParams, `Skill resource not found: skill://${skill.name}/${normalized}`);
  }

  const real = fs.realpathSync(candidate);
  const realRel = path.relative(skill.dirPath, real);
  if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel) || !fs.statSync(real).isFile()) {
    throw new McpError(ErrorCode.InvalidParams, `Skill resource is not a valid file: skill://${skill.name}/${normalized}`);
  }

  return { fullPath: real, relativePath: realRel.split(path.sep).join("/") };
}

/**
 * Build concise MCP server `instructions` advertising bundled Agent Skills for progressive disclosure.
 */
export function buildSkillsServerInstructions(skills: LoadedAgentSkill[]): string | undefined {
  if (skills.length === 0) return undefined;
  const lines = [
    "This MCP server bundles Agent Skills (https://agentskills.io) as MCP resources for progressive disclosure.",
    `Read ${SKILL_INDEX_URI} to inspect available skills, or read a skill's SKILL.md and its references/* before invoking domain tools:`,
    ...skills.map((s) => `- ${s.uri} — ${s.description}`),
  ];
  return lines.join("\n");
}

/**
 * Register all discovered Agent Skills as standard MCP Resources under the `skill://` URI scheme:
 * - `skill://index.json`: discovery manifest with skill metadata and resource URIs
 * - `skill://<name>/SKILL.md`: each skill's primary instructions with its frontmatter description
 * - `skill://{skill}/{+path}`: template for progressive-disclosure supporting files (`references/*`, `assets/*`, `scripts/*`)
 */
export function registerSkillResources(server: McpServer, skills: LoadedAgentSkill[]): void {
  if (skills.length === 0) return;

  const skillByName = new Map(skills.map((s) => [s.name, s]));

  // 1. Discovery catalog (`skill://index.json`)
  server.registerResource(
    "skills-index",
    SKILL_INDEX_URI,
    {
      title: "Agent Skills Index",
      description:
        "Catalog of Agent Skills (https://agentskills.io) bundled by speckit-mcp with names, trigger descriptions, and skill:// resource URIs.",
      mimeType: "application/json",
    },
    async (uri) => {
      const payload = {
        spec: AGENT_SKILLS_SPEC_URL,
        skills: skills.map((s) => ({
          name: s.name,
          description: s.description,
          ...(s.license ? { license: s.license } : {}),
          ...(s.compatibility ? { compatibility: s.compatibility } : {}),
          ...(s.metadata ? { metadata: s.metadata } : {}),
          ...(s.allowedTools ? { allowedTools: s.allowedTools } : {}),
          uri: s.uri,
          resources: s.files.map((f) => ({
            path: f.relativePath,
            uri: f.uri,
            mimeType: f.mimeType,
          })),
        })),
      };
      return {
        contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(payload, null, 2) }],
      };
    },
  );

  // 2. First-class static MCP resource per skill's SKILL.md (surfaces frontmatter description in resources/list)
  for (const skill of skills) {
    server.registerResource(
      `skill:${skill.name}`,
      skill.uri,
      {
        title: `Agent Skill: ${skill.name}`,
        description: skill.description,
        mimeType: "text/markdown",
      },
      async (uri) => {
        const text = fs.readFileSync(path.join(skill.dirPath, "SKILL.md"), "utf8");
        return {
          contents: [{ uri: uri.href, mimeType: "text/markdown", text }],
        };
      },
    );
  }

  // 3. Template for supporting files (`references/*`, `assets/*`, `scripts/*`) with discovery listing
  server.registerResource(
    "skill-files",
    new ResourceTemplate("skill://{skill}/{+path}", {
      list: async () => ({
        resources: skills.flatMap((s) =>
          s.files
            .filter((f) => f.relativePath !== "SKILL.md")
            .map((f) => ({
              uri: f.uri,
              name: `skill:${s.name}/${f.relativePath}`,
              title: `${s.name}: ${f.relativePath}`,
              description: `Supporting resource "${f.relativePath}" for Agent Skill "${s.name}"`,
              mimeType: f.mimeType,
            })),
        ),
      }),
    }),
    {
      title: "Agent Skill Supporting File",
      description:
        "Read supporting reference docs, templates, or scripts bundled with an Agent Skill (e.g. skill://erd-schema-designer/references/operations-schema.md).",
      mimeType: "text/markdown",
    },
    async (uri, vars) => {
      const skillName = String(vars["skill"] ?? "");
      const rawPath = String(vars["path"] ?? "");
      const skill = skillByName.get(skillName);
      if (!skill) {
        throw new McpError(ErrorCode.InvalidParams, `Unknown Agent Skill "${skillName}"`);
      }
      const { fullPath, relativePath } = resolveSafeSkillFile(skill, rawPath);
      const text = fs.readFileSync(fullPath, "utf8");
      return {
        contents: [{ uri: uri.href, mimeType: inferSkillFileMimeType(relativePath), text }],
      };
    },
  );
}
