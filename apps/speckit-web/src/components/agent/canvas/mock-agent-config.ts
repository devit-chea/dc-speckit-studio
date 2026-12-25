export type McpTransport = "stdio" | "http" | "sse";

export type McpConnectionStatus = "connected" | "disabled" | "needs-auth" | "error";

export type McpCategory = "code" | "docs" | "data" | "browser" | "ops";

export type ToolApprovalMode = "ask" | "auto-read" | "auto-project";

export interface McpServerConfig {
  id: string;
  name: string;
  description: string;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  /** Environment variable names only — mock UI never stores or displays secret values. */
  envKeys: string[];
  isEnabled: boolean;
  isBuiltIn?: boolean;
  status: McpConnectionStatus;
  tools: string[];
  /** Individual tool names disabled for this project (omitted means all tools enabled). */
  disabledTools?: string[];
  catalogId?: string;
  latencyMs?: number;
}

export interface McpCatalogEntry {
  id: string;
  name: string;
  publisher: string;
  description: string;
  category: McpCategory;
  transport: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  requiredEnv?: string[];
  tools: string[];
}

export interface ProjectAgentSkill {
  id: string;
  name: string;
  description: string;
  isEnabled: boolean;
}

export interface ProjectAgentConfig {
  mcpServers: McpServerConfig[];
  customInstructions: string;
  toolApproval: ToolApprovalMode;
  hasSpeckitTools: boolean;
  skills: ProjectAgentSkill[];
}

export interface RegisterMcpInput {
  name: string;
  description: string;
  transport: McpTransport;
  command?: string;
  argsText?: string;
  url?: string;
  envKeysText?: string;
  isEnabled: boolean;
}

export type UpdateMcpInput = RegisterMcpInput;

const TOOL_DESCRIPTIONS: Readonly<Record<string, string>> = {
  speckit_sdd_status: "Read project SDD dashboard, constitution, and active feature progress",
  speckit_feature_get: "Inspect feature artifacts and parsed tasks.md checkboxes",
  speckit_feature_file_read: "Read spec.md, plan.md, tasks.md, or contract files",
  speckit_feature_file_write: "Create or update artifacts inside specs/<feature>/",
  speckit_verify_run: "Run project test, lint, build, or typecheck targets",
  speckit_sdd_run: "Invoke an SDD workflow phase or extension slash command",
  read_file: "Read file contents within the allowed workspace scope",
  list_directory: "List files and subdirectories in a workspace path",
  search_files: "Find files matching a glob or pattern",
  directory_tree: "Return a recursive tree view of a directory",
  list_issues: "List open and closed issues for the repository or team",
  create_pull_request: "Open a pull request from a branch with title and body",
  get_file_contents: "Fetch a file or directory listing from a GitHub repo",
  search_code: "Search code across repositories using GitHub query syntax",
  add_issue_comment: "Post a comment on an issue or pull request",
  "resolve-library-id": "Resolve a package or framework name to a Context7 library ID",
  "get-library-docs": "Fetch current library documentation and API examples",
  browser_navigate: "Navigate the headless browser to a target URL",
  browser_click: "Click an element on the active page",
  browser_snapshot: "Capture the accessibility tree snapshot of the page",
  browser_take_screenshot: "Take a PNG screenshot of the current viewport",
  query: "Run a read-only parameterized SQL query",
  list_tables: "List tables in the configured PostgreSQL schema",
  describe_table: "Inspect columns, types, and indexes for a table",
  get_issue: "Fetch issue details, status, and linked comments",
  create_issue: "Create a new tracked issue in Linear",
  update_issue_status: "Transition an issue to a different workflow state",
  get_issue_details: "Fetch stack trace and metadata for a Sentry issue",
  list_events: "List recent error events for an issue",
  search_issues: "Query unresolved Sentry issues by project or tag",
  fetch: "Fetch a web URL and return cleaned markdown content",
  ping: "Verify server responsiveness and protocol handshake",
  list_resources: "Enumerate resources exposed by this MCP server",
  run_action: "Invoke a custom action exposed by this MCP server",
};

export function describeMcpTool(toolName: string): string {
  return TOOL_DESCRIPTIONS[toolName] ?? "Tool exposed by this MCP server";
}

export function countEnabledTools(server: Pick<McpServerConfig, "tools" | "disabledTools">): number {
  const disabled = new Set(server.disabledTools ?? []);
  return server.tools.filter((tool) => !disabled.has(tool)).length;
}

export const MCP_CATALOG: readonly McpCatalogEntry[] = [
  {
    id: "github",
    name: "GitHub",
    publisher: "modelcontextprotocol",
    description: "Issues, PRs, code search, and branch workflows",
    category: "code",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-github"],
    requiredEnv: ["GITHUB_PERSONAL_ACCESS_TOKEN"],
    tools: ["list_issues", "create_pull_request", "get_file_contents", "search_code", "add_issue_comment"],
  },
  {
    id: "context7",
    name: "Context7 Docs",
    publisher: "upstash",
    description: "Up-to-date library documentation and code examples",
    category: "docs",
    transport: "http",
    url: "https://mcp.context7.com/mcp",
    tools: ["resolve-library-id", "get-library-docs"],
  },
  {
    id: "playwright",
    name: "Playwright",
    publisher: "microsoft",
    description: "Browser automation, screenshots, and UI verification",
    category: "browser",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest"],
    tools: ["browser_navigate", "browser_click", "browser_snapshot", "browser_take_screenshot"],
  },
  {
    id: "postgres",
    name: "PostgreSQL",
    publisher: "modelcontextprotocol",
    description: "Read-only schema inspection and parameterized queries",
    category: "data",
    transport: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-postgres"],
    requiredEnv: ["DATABASE_URL"],
    tools: ["query", "list_tables", "describe_table"],
  },
  {
    id: "linear",
    name: "Linear",
    publisher: "linear",
    description: "Sync specs with Linear issues, cycles, and teams",
    category: "ops",
    transport: "sse",
    url: "https://mcp.linear.app/sse",
    requiredEnv: ["LINEAR_API_KEY"],
    tools: ["list_issues", "get_issue", "create_issue", "update_issue_status"],
  },
  {
    id: "sentry",
    name: "Sentry",
    publisher: "sentry",
    description: "Inspect stack traces, releases, and production errors",
    category: "ops",
    transport: "http",
    url: "https://mcp.sentry.dev/mcp",
    requiredEnv: ["SENTRY_AUTH_TOKEN"],
    tools: ["get_issue_details", "list_events", "search_issues"],
  },
  {
    id: "fetch",
    name: "Web Fetch",
    publisher: "modelcontextprotocol",
    description: "Fetch URLs and convert web pages to markdown",
    category: "docs",
    transport: "stdio",
    command: "uvx",
    args: ["mcp-server-fetch"],
    tools: ["fetch"],
  },
];

export const TOOL_APPROVAL_OPTIONS: readonly { value: ToolApprovalMode; label: string; description: string }[] = [
  {
    value: "ask",
    label: "Ask before edits & shell",
    description: "Confirm file writes, commands, and external MCP calls",
  },
  {
    value: "auto-read",
    label: "Auto-approve read-only",
    description: "Allow reads and queries; ask before mutating actions",
  },
  {
    value: "auto-project",
    label: "Auto-approve project tools",
    description: "Trust configured project MCPs and workspace edits",
  },
];

const STORAGE_PREFIX = "speckit-web:mock-agent-config:v1:";

export function createDefaultProjectAgentConfig(projectId: string, hasSpeckitTools = true): ProjectAgentConfig {
  return {
    mcpServers: [
      {
        id: "speckit",
        name: "speckit",
        description: `Built-in SDD tools for ${projectId}`,
        transport: "http",
        url: "http://127.0.0.1:4173/mcp",
        envKeys: [],
        isEnabled: hasSpeckitTools,
        isBuiltIn: true,
        status: hasSpeckitTools ? "connected" : "disabled",
        tools: [
          "speckit_sdd_status",
          "speckit_feature_get",
          "speckit_feature_file_read",
          "speckit_feature_file_write",
          "speckit_verify_run",
          "speckit_sdd_run",
        ],
        latencyMs: 24,
      },
      {
        id: "filesystem",
        name: "filesystem",
        description: "Scoped workspace file read, search, and diff helpers",
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-filesystem", "."],
        envKeys: [],
        isEnabled: true,
        status: "connected",
        tools: ["read_file", "list_directory", "search_files", "directory_tree"],
        latencyMs: 42,
      },
      {
        id: "github",
        name: "GitHub",
        description: "Issues, PRs, code search, and branch workflows",
        transport: "stdio",
        command: "npx",
        args: ["-y", "@modelcontextprotocol/server-github"],
        envKeys: ["GITHUB_PERSONAL_ACCESS_TOKEN"],
        isEnabled: false,
        status: "needs-auth",
        tools: ["list_issues", "create_pull_request", "get_file_contents", "search_code", "add_issue_comment"],
        catalogId: "github",
      },
    ],
    customInstructions: "",
    toolApproval: "auto-read",
    hasSpeckitTools,
    skills: [
      {
        id: "spec-first",
        name: "Spec-first guardrails",
        description: "Cross-check constitution and spec before editing code",
        isEnabled: true,
      },
      {
        id: "verify-after-edit",
        name: "Auto-run verify targets",
        description: "Run project test and typecheck targets after changes",
        isEnabled: true,
      },
      {
        id: "concise-diffs",
        name: "Minimal scoped diffs",
        description: "Avoid unrelated refactors outside the active task",
        isEnabled: false,
      },
    ],
  };
}

export function slugifyServerId(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function parseEnvKeys(input: string): string[] {
  const keys = input
    .split(/\r?\n|,/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const eq = line.indexOf("=");
      return (eq === -1 ? line : line.slice(0, eq)).trim();
    })
    .filter(Boolean);
  return Array.from(new Set(keys));
}

export function parseArgsText(input: string): string[] {
  return input
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function toggleMcpServer(
  config: ProjectAgentConfig,
  serverId: string,
  isEnabled: boolean,
): ProjectAgentConfig {
  const mcpServers = config.mcpServers.map((server) => {
    if (server.id !== serverId) return server;
    const nextStatus: McpConnectionStatus = !isEnabled
      ? "disabled"
      : server.status === "needs-auth"
        ? "needs-auth"
        : "connected";
    return {
      ...server,
      isEnabled,
      status: nextStatus,
      latencyMs: isEnabled && nextStatus === "connected" ? (server.latencyMs ?? 68) : server.latencyMs,
    };
  });
  const isSpeckit = serverId === "speckit";
  return {
    ...config,
    mcpServers,
    hasSpeckitTools: isSpeckit ? isEnabled : config.hasSpeckitTools,
  };
}

export function toggleSpeckitTools(config: ProjectAgentConfig, isEnabled: boolean): ProjectAgentConfig {
  return toggleMcpServer({ ...config, hasSpeckitTools: isEnabled }, "speckit", isEnabled);
}

export function registerMcpServer(
  config: ProjectAgentConfig,
  input: RegisterMcpInput,
): { config: ProjectAgentConfig; error?: string; created?: McpServerConfig } {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    return { config, error: "Server name is required." };
  }
  const baseId = slugifyServerId(trimmedName);
  if (!baseId) {
    return { config, error: "Server name must contain at least one letter or number." };
  }
  if (config.mcpServers.some((s) => s.id === baseId || s.name.toLowerCase() === trimmedName.toLowerCase())) {
    return { config, error: `An MCP server named "${trimmedName}" is already registered.` };
  }

  if (input.transport === "stdio" && !input.command?.trim()) {
    return { config, error: "Command is required for stdio servers." };
  }
  if ((input.transport === "http" || input.transport === "sse") && !input.url?.trim()) {
    return { config, error: "Endpoint URL is required for HTTP/SSE servers." };
  }

  const envKeys = parseEnvKeys(input.envKeysText ?? "");
  const created: McpServerConfig = {
    id: baseId,
    name: trimmedName,
    description: input.description.trim() || `Custom ${input.transport.toUpperCase()} MCP server`,
    transport: input.transport,
    ...(input.transport === "stdio"
      ? { command: input.command!.trim(), args: parseArgsText(input.argsText ?? "") }
      : { url: input.url!.trim() }),
    envKeys,
    isEnabled: input.isEnabled,
    status: input.isEnabled ? "connected" : "disabled",
    tools: ["ping", "list_resources", "run_action"],
    latencyMs: input.isEnabled ? 84 : undefined,
  };

  return {
    config: {
      ...config,
      mcpServers: [...config.mcpServers, created],
    },
    created,
  };
}

export function installCatalogMcp(config: ProjectAgentConfig, entry: McpCatalogEntry): ProjectAgentConfig {
  if (config.mcpServers.some((s) => s.catalogId === entry.id || s.id === entry.id)) {
    return config;
  }
  const needsAuth = (entry.requiredEnv?.length ?? 0) > 0;
  const installed: McpServerConfig = {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    transport: entry.transport,
    command: entry.command,
    args: entry.args,
    url: entry.url,
    envKeys: entry.requiredEnv ? [...entry.requiredEnv] : [],
    isEnabled: !needsAuth,
    status: needsAuth ? "needs-auth" : "connected",
    tools: [...entry.tools],
    catalogId: entry.id,
    latencyMs: needsAuth ? undefined : 95,
  };
  return {
    ...config,
    mcpServers: [...config.mcpServers, installed],
  };
}

export function removeMcpServer(config: ProjectAgentConfig, serverId: string): ProjectAgentConfig {
  const target = config.mcpServers.find((s) => s.id === serverId);
  if (!target || target.isBuiltIn) return config;
  return {
    ...config,
    mcpServers: config.mcpServers.filter((s) => s.id !== serverId),
  };
}

export function updateMcpServer(
  config: ProjectAgentConfig,
  serverId: string,
  input: UpdateMcpInput,
): { config: ProjectAgentConfig; error?: string } {
  const existing = config.mcpServers.find((s) => s.id === serverId);
  if (!existing) return { config, error: "MCP server not found." };
  if (existing.isBuiltIn) {
    return { config: toggleMcpServer(config, serverId, input.isEnabled) };
  }

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    return { config, error: "Server name is required." };
  }
  const conflict = config.mcpServers.some(
    (s) => s.id !== serverId && s.name.toLowerCase() === trimmedName.toLowerCase(),
  );
  if (conflict) {
    return { config, error: `Another MCP server named "${trimmedName}" already exists.` };
  }
  if (input.transport === "stdio" && !input.command?.trim()) {
    return { config, error: "Command is required for stdio servers." };
  }
  if ((input.transport === "http" || input.transport === "sse") && !input.url?.trim()) {
    return { config, error: "Endpoint URL is required for HTTP/SSE servers." };
  }

  const envKeys = parseEnvKeys(input.envKeysText ?? "");
  const nextStatus: McpConnectionStatus = !input.isEnabled
    ? "disabled"
    : existing.status === "needs-auth" && envKeys.length > 0
      ? "needs-auth"
      : "connected";

  const updated: McpServerConfig = {
    ...existing,
    name: trimmedName,
    description: input.description.trim() || `Custom ${input.transport.toUpperCase()} MCP server`,
    transport: input.transport,
    command: input.transport === "stdio" ? input.command!.trim() : undefined,
    args: input.transport === "stdio" ? parseArgsText(input.argsText ?? "") : undefined,
    url: input.transport === "stdio" ? undefined : input.url!.trim(),
    envKeys,
    isEnabled: input.isEnabled,
    status: nextStatus,
  };

  return {
    config: {
      ...config,
      mcpServers: config.mcpServers.map((s) => (s.id === serverId ? updated : s)),
    },
  };
}

export function toggleMcpServerTool(
  config: ProjectAgentConfig,
  serverId: string,
  toolName: string,
  isEnabled: boolean,
): ProjectAgentConfig {
  return {
    ...config,
    mcpServers: config.mcpServers.map((server) => {
      if (server.id !== serverId) return server;
      const disabled = new Set(server.disabledTools ?? []);
      if (isEnabled) {
        disabled.delete(toolName);
      } else {
        disabled.add(toolName);
      }
      return {
        ...server,
        disabledTools: Array.from(disabled),
      };
    }),
  };
}

export function testMcpServerConnection(config: ProjectAgentConfig, serverId: string): ProjectAgentConfig {
  return {
    ...config,
    mcpServers: config.mcpServers.map((server) => {
      if (server.id !== serverId) return server;
      const hash = server.id.split("").reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
      const latencyMs = 35 + (hash % 140);
      return {
        ...server,
        isEnabled: true,
        status: "connected",
        latencyMs,
      };
    }),
  };
}

export function toggleProjectSkill(
  config: ProjectAgentConfig,
  skillId: string,
  isEnabled: boolean,
): ProjectAgentConfig {
  return {
    ...config,
    skills: config.skills.map((skill) => (skill.id === skillId ? { ...skill, isEnabled } : skill)),
  };
}

export function filterCatalog(catalog: readonly McpCatalogEntry[], query: string): McpCatalogEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...catalog];
  return catalog.filter(
    (entry) =>
      entry.name.toLowerCase().includes(q) ||
      entry.description.toLowerCase().includes(q) ||
      entry.publisher.toLowerCase().includes(q) ||
      entry.category.toLowerCase().includes(q) ||
      entry.transport.toLowerCase().includes(q),
  );
}

export function findInstalledCatalogServer(
  servers: readonly McpServerConfig[],
  entryId: string,
): McpServerConfig | null {
  return servers.find((s) => s.catalogId === entryId || s.id === entryId) ?? null;
}

export function isCatalogEntryInstalled(servers: readonly McpServerConfig[], entryId: string): boolean {
  return findInstalledCatalogServer(servers, entryId) !== null;
}

export function formatMcpEndpoint(server: Pick<McpServerConfig, "transport" | "command" | "args" | "url">): string {
  if (server.transport === "stdio") {
    return [server.command, ...(server.args ?? [])].filter(Boolean).join(" ");
  }
  return server.url ?? "";
}

export function loadMockProjectAgentConfig(projectId: string, hasSpeckitTools = true): ProjectAgentConfig {
  const fallback = createDefaultProjectAgentConfig(projectId, hasSpeckitTools);
  try {
    if (typeof window === "undefined" || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProjectAgentConfig>;
    if (!Array.isArray(parsed.mcpServers)) return fallback;
    return {
      ...fallback,
      ...parsed,
      mcpServers: parsed.mcpServers,
      skills: Array.isArray(parsed.skills) ? parsed.skills : fallback.skills,
    };
  } catch {
    return fallback;
  }
}

export function saveMockProjectAgentConfig(projectId: string, config: ProjectAgentConfig): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(`${STORAGE_PREFIX}${projectId}`, JSON.stringify(config));
  } catch {
    // Ignore storage quota or SSR/test restrictions.
  }
}
