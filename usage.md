# Spec Kit Studio — Usage Guide

**Spec Kit Studio** is a local workspace for [GitHub Spec Kit](https://github.com/github/spec-kit) that combines:

- **Web Dashboard (`apps/speckit-web`)** — Interactive Agent chat, Spaces Markdown workspace, Bugs & Assessments, Config & Hooks, and CLI Explorer.
- **REST API (`apps/speckit-rest`)** — Localhost HTTP API on `127.0.0.1:8765` wrapping the `specify` CLI, daily SDD workflows, safe verification, and offline Scalar API docs at `/docs/`.
- **ACP Agent Gateway (`apps/speckit-acp`)** — Localhost gateway on `127.0.0.1:8766` that connects the dashboard's **Agent** chat to local coding-agent harnesses (`opencode`, `agy`, `claude-agent-acp`) over the Agent Client Protocol (ACP).
- **MCP Server (`apps/speckit-mcp`)** — Read/write Model Context Protocol server over stdio for Claude Desktop, Claude Code, Cursor, VS Code Copilot, and ACP agent sessions.

---

## 1. Prerequisites

| Requirement | Notes |
|---|---|
| **Node.js** | `>= 20` (`>= 22` recommended when running `speckit-acp`) |
| **pnpm** | Workspace package manager (`pnpm@12.x`) |
| **Spec Kit CLI (`specify`)** | `>= 1.0.0` on `PATH` (or set `SPECIFY_BIN` / `--specify-bin`). Install via `uv tool install specify-cli --from git+https://github.com/github/spec-kit.git` |
| **ACP Coding Agent** *(optional)* | Required for interactive **Agent** chat. Install at least one harness on `PATH`: `opencode` (`opencode acp`), `agy` (`agy acp`), or Claude Code's adapter (`npm i -g @agentclientprotocol/claude-agent-acp`) |

---

## 2. Install & Start

Clone or open this workspace and install dependencies:

```bash
pnpm install
```

### Option A: Development mode (recommended for local work)

Starts the REST API (`8765`), ACP gateway (`8766`), and Vite web dashboard (`5173`) in one terminal:

```bash
pnpm dev
```

- Web dashboard: **http://127.0.0.1:5173**
- Scalar API docs: **http://127.0.0.1:8765/docs/**
- Press `Ctrl-C` to stop all services.
- Vite hot-reloads UI changes automatically. Restart `pnpm dev` after editing `speckit-rest` or `speckit-acp`.

### Option B: Production build

Builds all packages and serves the optimized web app via `vite preview` (`4173`) alongside the REST API (`8765`) and ACP gateway (`8766`):

```bash
pnpm start
```

- Web dashboard: **http://127.0.0.1:4173**

### Option C: Run individual services

```bash
pnpm build

pnpm start:rest   # REST API at http://127.0.0.1:8765
pnpm start:acp    # ACP gateway at http://127.0.0.1:8766
pnpm dev:web      # Web dashboard at http://127.0.0.1:5173
```

To auto-discover projects from one or more parent directories on startup, run `speckit-rest` with `--root`:

```bash
node apps/speckit-rest/dist/cli.js --root ~/projects --root ~/work
```

---

## 3. First-Time Setup in the Web Dashboard

1. **Get your bearer token** (auto-created on first `speckit-rest` start with mode `0600`):
   ```bash
   cat ~/.local/state/speckit-rest/token
   ```
2. **Open the dashboard** at `http://127.0.0.1:5173` (dev) or `http://127.0.0.1:4173` (prod).
3. **Sign in with your API key:**
   - First-time or signed-out visits open the dedicated **`#/login`** page automatically.
   - Paste your API key from `~/.local/state/speckit-rest/token` and click **Sign in** (or press `Enter`). Expand **Server endpoints** only if you need non-default remote service URLs instead of the built-in dev proxy (`/v1` → `127.0.0.1:8765`, `/v1/acp` → `127.0.0.1:8766`).
   - Once verified, the key is stored in browser-wide `localStorage` and synchronized across tabs until you click **Sign out** in the sidebar footer (or **Clear token** in **Settings → Connection**).
4. **Register a Spec Kit project:**
   - Click the **`+`** button next to **Projects** in the sidebar.
   - Enter the full absolute path to an existing repository that contains a `.specify/` directory at its root.
   - Removing a project from the sidebar only unregisters it — files on disk are never deleted.

> [!TIP]
> If a repository does not have `.specify/` yet, initialize it first in your terminal with `specify init` (or via `POST /v1/projects`).

---

## 4. Using the Web Dashboard

Select a registered project in the left sidebar to access all workspace views.

### Workflow Views

- **Agent** — Interactive coding-agent chat powered by `speckit-acp`:
  - Pick an installed harness (`opencode`, `agy`, `Claude Code`, or custom agents) and configure mode, model, or reasoning options in the composer footer.
  - Type **`/`** for Spec Kit and agent slash commands (e.g. `/speckit.specify`, `/speckit.plan`, `/speckit.tasks`, `/speckit.implement`).
  - Type **`@`** to mention project files (constitution, feature specs, bugs, assessments, hooks).
  - Toggle **Spec Kit tools** (via the sliders icon in the composer) to attach `speckit-mcp` so the agent can read and update specs directly.
  - Review and approve/decline agent tool permission requests and answer interactive agent questions inline.
  - Use the resizable **Spec canvas** panel on the right to switch specs, see the recommended next step, and track phase progress.
  - Sessions persist in a local SQLite registry (`~/.local/state/speckit-acp/sessions.db`) and appear nested under each project in the sidebar — you can reopen, rename, archive, or delete them.
- **Specs & Scripts** — Browse and edit `.specify/memory/constitution.md` and `specs/<feature>/*` artifacts (`spec.md`, `plan.md`, `tasks.md`, etc.), create features, switch the active feature, and run deterministic Spec Kit helper scripts (`create-new-feature`, `setup-plan`, `setup-tasks`, `check-prerequisites`, `resolve-template`).
- **Bugs & Assessments** — Manage Spec Kit's `.specify/bugs/<slug>/` (`assess`, `fix`, `test`) and `.specify/assessments/<slug>/` (`intake`, `research`, `define`, `shape`, `decide`) workspaces and files.

### Spaces

Press **`S`** (or open **Open in Spaces** from any project or initialized group menu in the sidebar) to open the distraction-free three-pane **Spaces** workspace:

- **Left rail:** Document navigator across features, constitution, bugs, assessments, and hooks.
- **Center canvas:** Markdown Studio with **Render**, **Split**, and **Edit** modes (including Mermaid diagram rendering).
- **Right rail:** Switch between the live Markdown **Outline** + task checklist and an inline **Agent** chat panel (unmodified open documents reload automatically when an agent turn finishes).
- Press **`⌘.`** / **`Ctrl+.`** to toggle **Zen mode** (hides both side panels).

### Repository Views & Utilities

- **Config & Hooks** — View project Spec Kit config and edit `.specify/extensions.yml` hooks and extension configuration files.
- **CLI Explorer** — Discover and invoke all 93 wrapped `specify` CLI routes directly from the browser.
- **Sidebar footer:** Open **API docs** (Scalar), toggle **Light/Dark** mode, or open **Settings** (theme, chat width, connection info, and shortcuts).

### Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Open Command Palette (search, jump to page/file, run an SDD phase) |
| `Enter` | Send a message in Agent chat |
| `Esc` | Stop the agent while it is working |
| `/` | Open Spec Kit & agent slash command menu in the composer |
| `@` | Mention project/spec files in the composer |
| `S` | Open Spaces for the active project |
| `⌘B` / `Ctrl+B` | Show or hide the Documents panel in Spaces |
| `⌘.` / `Ctrl+.` | Toggle Zen mode in Spaces |
| `⌘S` / `Ctrl+S` | Save the open document |

---

## 5. Using the REST API & Scalar Docs

Open **`http://127.0.0.1:8765/docs/`** for the built-in offline Scalar API reference and interactive client. Paste your bearer token into **Authentication (`bearerAuth`)** to test any endpoint.

### Common `curl` Examples

```bash
export TOKEN="$(cat ~/.local/state/speckit-rest/token)"
export BASE="http://127.0.0.1:8765"

# Health check (no auth required)
curl -s "$BASE/healthz"

# Register an existing Spec Kit project
curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/register" \
  -d '{"path":"/abs/path/to/my-speckit-repo"}' | jq

# List registered projects
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects" | jq

# Check project SDD status
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects/my-speckit-repo/sdd/status" | jq

# Run an SDD phase with live SSE streaming
JOB_ID=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/my-speckit-repo/sdd/plan" \
  -d '{"args":"Use Postgres + Drizzle","stream":true}' | jq -r '.job.id')

curl -N -H "Authorization: Bearer $TOKEN" "$BASE/v1/jobs/$JOB_ID/events"

# Run project verification (e.g. test, build, lint)
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects/my-speckit-repo/verify/targets" | jq
curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/my-speckit-repo/verify/test" -d '{"sync":true}' | jq
```

---

## 6. Connecting External AI Tools via MCP (`speckit-mcp`)

Ensure `speckit-rest` is running and `speckit-mcp` is built (`pnpm build`), then add `speckit` to your MCP host configuration (e.g. `.mcp.json`, Claude Desktop, Cursor, or VS Code):

```json
{
  "mcpServers": {
    "speckit": {
      "command": "node",
      "args": [
        "/abs/path/to/speckit-studio/apps/speckit-mcp/dist/cli.js",
        "--url", "http://127.0.0.1:8765"
      ],
      "env": {
        "SPECKIT_REST_TOKEN_FILE": "/Users/you/.local/state/speckit-rest/token"
      }
    }
  }
}
```

Pass `"--readonly"` in `args` (or `SPECKIT_MCP_READONLY=1`) to expose only read-only tools and resources.

---

## 7. Key Configuration & Security Notes

All services bind to loopback (`127.0.0.1`) only by default and reject non-loopback `Host` headers and unauthorized cross-origin browser requests.

- **Read-only mode:** Start `speckit-rest` with `--readonly` (`SPECKIT_REST_READONLY=1`) to block all mutations across REST, Web, MCP, and ACP.
- **Scoped tokens:** Pass `--tokens-file tokens.json` to issue `read`, `write`, or `admin` tokens.
- **Persistence & auditing:** `speckit-rest` supports `--state-dir`, `--audit-log`, and `--rate-limit`.
- **Custom ACP agents:** Pass `SPECKIT_ACP_AGENTS_FILE=/path/to/agents.json` (or `--agents`) to register additional ACP-compatible harnesses:
  ```json
  [{ "id": "goose", "label": "Goose", "description": "Goose in ACP mode", "command": "goose", "args": ["acp"] }]
  ```
- **Token hygiene:** Treat `write`/`admin` tokens as equivalent to local shell access within registered projects. Disable **Spec Kit tools** in Agent chat if you do not want the coding-agent harness to receive your bearer token via `speckit-mcp`.

---

## 8. Troubleshooting

| Issue | Fix |
|---|---|
| **Project registration rejected** | Ensure the path is absolute and contains a `.specify/` directory directly at its root. |
| **"Agent gateway isn't running"** | Start `speckit-acp` (`pnpm start:acp` or `pnpm dev`) and click **Retry**. |
| **Agent listed as unavailable** | Install the corresponding CLI (`opencode`, `agy`, or `npm i -g @agentclientprotocol/claude-agent-acp`) so it is on `PATH`. |
| **`specify` command not found** | Ensure `specify` (`>= 1.0.0`) is on `PATH`, or start `speckit-rest` with `--specify-bin /path/to/specify` (`SPECIFY_BIN`). |
| **Backend code edits not reflected** | `pnpm dev` only hot-reloads `apps/speckit-web`; restart `pnpm dev` after changing `speckit-rest` or `speckit-acp`. |

---

## Further Documentation

- [Documentation Index](./docs/README.md)
- [Getting Started](./docs/getting-started.md) · [Configuration](./docs/configuration.md) · [Security Model](./docs/security.md)
- [Daily SDD Operations](./docs/daily-sdd.md) · [Workspaces & Verification](./docs/workspaces-verify.md)
- [API Reference](./docs/api-reference.md) · [MCP Server](./docs/mcp-server.md) · [ACP Gateway](./apps/speckit-acp/README.md)
