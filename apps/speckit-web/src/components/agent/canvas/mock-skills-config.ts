export type SkillScope = "project" | "user";

export type SkillActivationMode = "auto" | "manual";

export type SkillCategory = "workflow" | "ui" | "data" | "testing" | "security";

export type SkillResourceKind = "script" | "reference" | "asset";

export interface SkillResource {
  path: string;
  kind: SkillResourceKind;
}

export interface SkillMetadata {
  author?: string;
  version?: string;
  source?: string;
}

export interface SkillUsage {
  invocations: number;
  lastUsedLabel: string;
  examplePrompts: string[];
}

/**
 * Per-project skill adhering to the Agent Skills Standard (agentskills.io):
 * stored under `.agents/skills/<name>/SKILL.md` or `~/.agents/skills/<name>/SKILL.md`.
 */
export interface AgentSkillConfig {
  id: string;
  name: string;
  description: string;
  license?: string;
  compatibility?: string;
  allowedTools: string[];
  metadata: SkillMetadata;
  instructions: string;
  resources: SkillResource[];
  scope: SkillScope;
  activation: SkillActivationMode;
  isEnabled: boolean;
  isBuiltIn?: boolean;
  catalogId?: string;
  usage: SkillUsage;
}

export interface SkillRegistryEntry {
  id: string;
  name: string;
  publisher: string;
  version: string;
  category: SkillCategory;
  description: string;
  license: string;
  compatibility?: string;
  allowedTools: string[];
  resources: SkillResource[];
  instructions: string;
  examplePrompts: string[];
}

export interface ProjectSkillsConfig {
  skills: AgentSkillConfig[];
  defaultScope: SkillScope;
  isProgressiveDisclosureEnabled: boolean;
  allowSkillScripts: boolean;
}

export interface SkillFormInput {
  name: string;
  description: string;
  scope: SkillScope;
  activation: SkillActivationMode;
  compatibility?: string;
  license?: string;
  allowedToolsText?: string;
  instructions: string;
  isEnabled: boolean;
}

const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_NAME_LENGTH = 64;
const STORAGE_PREFIX = "speckit-web:mock-skills-config:v1:";

export const SKILL_REGISTRY: readonly SkillRegistryEntry[] = [
  {
    id: "speckit-specify",
    name: "speckit-specify",
    publisher: "github-spec-kit",
    version: "1.4.4",
    category: "workflow",
    description: "Create or update a feature specification from a natural language feature description.",
    license: "MIT",
    compatibility: "Requires spec-kit project structure with .specify/ directory",
    allowedTools: ["Read", "Write", "Bash(.specify/scripts/*)"],
    resources: [{ path: "references/spec-template.md", kind: "reference" }],
    instructions: [
      "## Pre-Execution Checks",
      "- Verify `.specify/` exists and inspect `.specify/extensions.yml` hooks.",
      "- Draft user stories, acceptance criteria, and edge cases before planning.",
      "",
      "## Output",
      "- Write `specs/<number>-<short-name>/spec.md` and report open ambiguities.",
    ].join("\n"),
    examplePrompts: [
      "/speckit-specify Add per-project MCP registry endpoints",
      "/speckit-specify Support exporting conversation transcripts as markdown",
    ],
  },
  {
    id: "worktree-start",
    name: "worktree-start",
    publisher: "speckit-studio",
    version: "1.1.0",
    category: "workflow",
    description: "Start a task in an isolated git worktree with Worktrunk (wt) without touching the main checkout.",
    license: "MIT",
    compatibility: "Requires git and Worktrunk (wt) CLI on PATH",
    allowedTools: ["Bash(wt:*)", "Bash(git:*)"],
    resources: [{ path: "scripts/check-worktree.sh", kind: "script" }],
    instructions: [
      "## When to Use",
      "- Beginning a feature, bug fix, or parallel agent task that needs an isolated branch.",
      "",
      "## Procedure",
      "1. Run `wt switch --create <branch>` from the workspace root.",
      "2. Confirm clean working tree and report the new worktree path.",
    ].join("\n"),
    examplePrompts: [
      "/worktree-start feat/skill-registry-api",
      "Start an isolated worktree for refactoring the ACP session cache",
    ],
  },
  {
    id: "code-review-checklist",
    name: "code-review-checklist",
    publisher: "agentskills",
    version: "1.3.0",
    category: "security",
    description: "Run a structured diff review checking intent match, edge cases, input validation, and test integrity.",
    license: "Apache-2.0",
    allowedTools: ["Read", "Grep", "Bash(git diff:*)"],
    resources: [{ path: "references/review-rubric.md", kind: "reference" }],
    instructions: [
      "## Review Checklist",
      "1. Verify changes match the stated spec and stay within scope.",
      "2. Flag missing boundary validation, swallowed errors, or weakened assertions.",
      "3. Report concrete findings with file paths and line numbers.",
    ].join("\n"),
    examplePrompts: [
      "/code-review-checklist Review my uncommitted changes",
      "Audit the latest PR diff for error handling and test gaps",
    ],
  },
  {
    id: "frontend-design",
    name: "frontend-design",
    publisher: "anthropic",
    version: "2.0.1",
    category: "ui",
    description: "Craft cohesive, accessible web interfaces using design tokens, semantic HTML, and clear hierarchy.",
    license: "MIT",
    compatibility: "Works with React, Vue, Svelte, or plain HTML/CSS",
    allowedTools: ["Read", "Edit", "Write"],
    resources: [
      { path: "references/accessibility-wcag-aa.md", kind: "reference" },
      { path: "assets/layout-grids.md", kind: "asset" },
    ],
    instructions: [
      "## Design Discipline",
      "- Reuse existing design system primitives and semantic tokens.",
      "- Verify keyboard navigation, focus states, and WCAG AA contrast.",
      "- Keep component files small and separate data fetching from presentation.",
    ].join("\n"),
    examplePrompts: [
      "/frontend-design Redesign the right-hand workspace inspector",
      "Audit keyboard focus order and contrast on the settings dialog",
    ],
  },
  {
    id: "postgres-migrations",
    name: "postgres-migrations",
    publisher: "supabase",
    version: "1.6.0",
    category: "data",
    description: "Draft additive, zero-downtime, reversible PostgreSQL migrations with lock-safety checks.",
    license: "Apache-2.0",
    compatibility: "PostgreSQL 14+",
    allowedTools: ["Read", "Write", "Bash(psql:*)"],
    resources: [
      { path: "scripts/lint-migration.sql", kind: "script" },
      { path: "references/lock-safety.md", kind: "reference" },
    ],
    instructions: [
      "## Migration Rules",
      "- Always provide reversible up and down migration steps.",
      "- Use `CREATE INDEX CONCURRENTLY` and avoid full table rewrites in production.",
      "- Never execute migrations automatically; draft for human review.",
    ].join("\n"),
    examplePrompts: [
      "/postgres-migrations Add project_mcp_servers table with foreign key index",
      "Check this migration for table locks and rollback safety",
    ],
  },
  {
    id: "playwright-e2e",
    name: "playwright-e2e",
    publisher: "microsoft",
    version: "1.2.0",
    category: "testing",
    description: "Write deterministic Playwright end-to-end tests using role locators and trace-based flake triage.",
    license: "MIT",
    compatibility: "Requires @playwright/test in workspace",
    allowedTools: ["Read", "Write", "Bash(pnpm exec playwright:*)"],
    resources: [{ path: "scripts/run-trace.sh", kind: "script" }],
    instructions: [
      "## Testing Standards",
      "- Prefer `getByRole`, `getByLabel`, and `getByText` over brittle CSS selectors.",
      "- Avoid arbitrary sleeps; rely on web-first assertions.",
    ].join("\n"),
    examplePrompts: [
      "/playwright-e2e Add E2E coverage for switching Spec, Agent, and Skills tabs",
      "Triage flaky timeout in the login flow test",
    ],
  },
  {
    id: "security-audit",
    name: "security-audit",
    publisher: "owasp-skills",
    version: "1.0.4",
    category: "security",
    description: "Scan endpoints, auth checks, secret handling, and dependency hygiene against OWASP Top 10.",
    license: "Apache-2.0",
    allowedTools: ["Read", "Grep"],
    resources: [{ path: "references/owasp-checklist.md", kind: "reference" }],
    instructions: [
      "## Audit Focus",
      "- Verify authentication and authorization checks on every mutating route.",
      "- Confirm parameterized queries, output encoding, and zero committed secrets.",
    ].join("\n"),
    examplePrompts: [
      "/security-audit Review apps/speckit-rest routes for auth and input validation",
      "Check for hardcoded tokens or unsafe command interpolation",
    ],
  },
];

export function validateSkillName(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Skill name is required.";
  if (trimmed.length > MAX_SKILL_NAME_LENGTH) {
    return `Skill name must be at most ${MAX_SKILL_NAME_LENGTH} characters.`;
  }
  if (!SKILL_NAME_PATTERN.test(trimmed)) {
    return "Use lowercase letters, numbers, and single hyphens (e.g. api-contract-review).";
  }
  return null;
}

export function parseAllowedTools(input: string): string[] {
  const tokens = input
    .split(/[\n,]+|\s+(?![^()]*\))/)
    .map((part) => part.trim())
    .filter(Boolean);
  return Array.from(new Set(tokens));
}

export function skillPath(skill: Pick<AgentSkillConfig, "name" | "scope">): string {
  return skill.scope === "user"
    ? `~/.agents/skills/${skill.name}/SKILL.md`
    : `.agents/skills/${skill.name}/SKILL.md`;
}

export function renderSkillMarkdown(skill: AgentSkillConfig): string {
  const lines: string[] = [
    "---",
    `name: "${skill.name}"`,
    `description: "${skill.description.replace(/"/g, '\\"')}"`,
  ];
  if (skill.license) lines.push(`license: "${skill.license}"`);
  if (skill.compatibility) lines.push(`compatibility: "${skill.compatibility.replace(/"/g, '\\"')}"`);
  if (skill.allowedTools.length > 0) {
    lines.push(`allowed-tools: "${skill.allowedTools.join(" ")}"`);
  }
  const metaEntries = Object.entries(skill.metadata).filter(([, value]) => Boolean(value));
  if (metaEntries.length > 0) {
    lines.push("metadata:");
    for (const [key, value] of metaEntries) {
      lines.push(`  ${key}: "${String(value).replace(/"/g, '\\"')}"`);
    }
  }
  lines.push("---", "", skill.instructions.trim() || `# ${skill.name}`);
  return lines.join("\n");
}

function fromRegistryEntry(
  entry: SkillRegistryEntry,
  options: {
    scope: SkillScope;
    activation?: SkillActivationMode;
    isBuiltIn?: boolean;
    invocations?: number;
    lastUsedLabel?: string;
  },
): AgentSkillConfig {
  return {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    license: entry.license,
    compatibility: entry.compatibility,
    allowedTools: [...entry.allowedTools],
    metadata: {
      author: entry.publisher,
      version: entry.version,
      source: `agentskills://${entry.publisher}/${entry.name}`,
    },
    instructions: entry.instructions,
    resources: entry.resources.map((r) => ({ ...r })),
    scope: options.scope,
    activation: options.activation ?? "auto",
    isEnabled: true,
    isBuiltIn: options.isBuiltIn,
    catalogId: entry.id,
    usage: {
      invocations: options.invocations ?? 0,
      lastUsedLabel: options.lastUsedLabel ?? "Never",
      examplePrompts: [...entry.examplePrompts],
    },
  };
}

export function createDefaultProjectSkillsConfig(_projectId: string): ProjectSkillsConfig {
  const specify = SKILL_REGISTRY.find((s) => s.id === "speckit-specify")!;
  const worktree = SKILL_REGISTRY.find((s) => s.id === "worktree-start")!;
  const review = SKILL_REGISTRY.find((s) => s.id === "code-review-checklist")!;

  return {
    skills: [
      fromRegistryEntry(specify, {
        scope: "project",
        activation: "manual",
        isBuiltIn: true,
        invocations: 14,
        lastUsedLabel: "18m ago",
      }),
      fromRegistryEntry(worktree, {
        scope: "project",
        activation: "auto",
        invocations: 6,
        lastUsedLabel: "Yesterday",
      }),
      fromRegistryEntry(review, {
        scope: "user",
        activation: "auto",
        invocations: 9,
        lastUsedLabel: "2h ago",
      }),
    ],
    defaultScope: "project",
    isProgressiveDisclosureEnabled: true,
    allowSkillScripts: true,
  };
}

export function toggleSkill(
  config: ProjectSkillsConfig,
  skillId: string,
  isEnabled: boolean,
): ProjectSkillsConfig {
  return {
    ...config,
    skills: config.skills.map((skill) => (skill.id === skillId ? { ...skill, isEnabled } : skill)),
  };
}

export function createCustomSkill(
  config: ProjectSkillsConfig,
  input: SkillFormInput,
): { config: ProjectSkillsConfig; error?: string; created?: AgentSkillConfig } {
  const nameError = validateSkillName(input.name);
  if (nameError) return { config, error: nameError };

  const normalizedName = input.name.trim();
  if (!input.description.trim()) {
    return { config, error: "Description is required so agents know when to trigger this skill." };
  }
  if (config.skills.some((s) => s.id === normalizedName || s.name === normalizedName)) {
    return { config, error: `A skill named "${normalizedName}" is already installed.` };
  }

  const created: AgentSkillConfig = {
    id: normalizedName,
    name: normalizedName,
    description: input.description.trim(),
    license: input.license?.trim() || "MIT",
    compatibility: input.compatibility?.trim() || undefined,
    allowedTools: parseAllowedTools(input.allowedToolsText ?? ""),
    metadata: {
      author: "local",
      version: "0.1.0",
    },
    instructions:
      input.instructions.trim() ||
      `## Instructions\n- Follow project conventions when executing \`/${normalizedName}\`.`,
    resources: [],
    scope: input.scope,
    activation: input.activation,
    isEnabled: input.isEnabled,
    usage: {
      invocations: 0,
      lastUsedLabel: "Never",
      examplePrompts: [`/${normalizedName} `],
    },
  };

  return {
    config: {
      ...config,
      skills: [...config.skills, created],
    },
    created,
  };
}

export function installRegistrySkill(
  config: ProjectSkillsConfig,
  entry: SkillRegistryEntry,
  scope: SkillScope = config.defaultScope,
): ProjectSkillsConfig {
  if (config.skills.some((s) => s.catalogId === entry.id || s.id === entry.id)) {
    return config;
  }
  return {
    ...config,
    skills: [...config.skills, fromRegistryEntry(entry, { scope })],
  };
}

export function updateSkill(
  config: ProjectSkillsConfig,
  skillId: string,
  input: SkillFormInput,
): { config: ProjectSkillsConfig; error?: string } {
  const existing = config.skills.find((s) => s.id === skillId);
  if (!existing) return { config, error: "Skill not found." };

  if (existing.isBuiltIn) {
    return {
      config: {
        ...config,
        skills: config.skills.map((s) =>
          s.id === skillId ? { ...s, isEnabled: input.isEnabled, activation: input.activation } : s,
        ),
      },
    };
  }

  if (!input.description.trim()) {
    return { config, error: "Description is required so agents know when to trigger this skill." };
  }

  const updated: AgentSkillConfig = {
    ...existing,
    description: input.description.trim(),
    scope: input.scope,
    activation: input.activation,
    compatibility: input.compatibility?.trim() || undefined,
    license: input.license?.trim() || existing.license,
    allowedTools: parseAllowedTools(input.allowedToolsText ?? ""),
    instructions: input.instructions.trim() || existing.instructions,
    isEnabled: input.isEnabled,
  };

  return {
    config: {
      ...config,
      skills: config.skills.map((s) => (s.id === skillId ? updated : s)),
    },
  };
}

export function removeSkill(config: ProjectSkillsConfig, skillId: string): ProjectSkillsConfig {
  const target = config.skills.find((s) => s.id === skillId);
  if (!target || target.isBuiltIn) return config;
  return {
    ...config,
    skills: config.skills.filter((s) => s.id !== skillId),
  };
}

export function recordSkillUsage(config: ProjectSkillsConfig, skillId: string): ProjectSkillsConfig {
  return {
    ...config,
    skills: config.skills.map((skill) =>
      skill.id === skillId
        ? {
            ...skill,
            usage: {
              ...skill.usage,
              invocations: skill.usage.invocations + 1,
              lastUsedLabel: "Just now",
            },
          }
        : skill,
    ),
  };
}

export function filterSkillRegistry(
  registry: readonly SkillRegistryEntry[],
  query: string,
): SkillRegistryEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...registry];
  return registry.filter(
    (entry) =>
      entry.name.toLowerCase().includes(q) ||
      entry.description.toLowerCase().includes(q) ||
      entry.publisher.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q),
  );
}

export function findInstalledRegistrySkill(
  skills: readonly AgentSkillConfig[],
  entryId: string,
): AgentSkillConfig | null {
  return skills.find((s) => s.catalogId === entryId || s.id === entryId) ?? null;
}

export function loadMockProjectSkillsConfig(projectId: string): ProjectSkillsConfig {
  const fallback = createDefaultProjectSkillsConfig(projectId);
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProjectSkillsConfig>;
    if (!Array.isArray(parsed.skills)) return fallback;
    return {
      ...fallback,
      ...parsed,
      skills: parsed.skills,
    };
  } catch {
    return fallback;
  }
}

export function saveMockProjectSkillsConfig(projectId: string, config: ProjectSkillsConfig): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota or SSR/test restrictions.
  }
}
