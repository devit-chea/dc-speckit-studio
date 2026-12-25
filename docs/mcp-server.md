# Spec Kit MCP Server (`apps/speckit-mcp`)

[← Docs Home](./README.md)

**`speckit-mcp`** is a standalone **read/write Model Context Protocol (MCP) server** built on `@modelcontextprotocol/sdk` and backed by `speckit-rest` via the shared `@speckit-studio/client` SDK (`packages/client`).

Unlike Spec Kit's built-in `specify mcp` (which is strictly read-only and exposes 4 introspection tools), **`speckit-mcp`** gives any MCP host (Claude Desktop, Claude Code, Cursor, VS Code Copilot, Windsurf, etc.) full **read and write** access to Spec Kit projects, daily SDD phases, multi-turn sessions, bug/assessment workspaces, hooks/extension configs, project verification, and all 93 wrapped `specify` CLI routes.

```mermaid
flowchart LR
  H[MCP Host: Claude / Cursor / Copilot / etc.] -->|MCP stdio| MCP[apps/speckit-mcp]
  MCP -->|"@speckit-studio/client (HTTP + Bearer)"| REST[apps/speckit-rest]
  REST --> CLI[specify CLI + Verify + Files]
```

## Quick start

1. Start `speckit-rest` (from the monorepo root):
   ```bash
   pnpm install && pnpm build
   SPECKIT_REST_ROOTS=~/projects node apps/speckit-rest/dist/main.js
   ```
2. Run `speckit-mcp` (reads `~/.local/state/speckit-rest/token` automatically):
   ```bash
   node apps/speckit-mcp/dist/cli.js --url http://127.0.0.1:8765
   ```
3. Or configure it in your MCP host (for example `claude_desktop_config.json` or `.mcp.json`):
   ```json
   {
     "mcpServers": {
       "speckit": {
         "command": "node",
         "args": [
           "/path/to/spec-kit-rest/apps/speckit-mcp/dist/cli.js",
           "--url", "http://127.0.0.1:8765"
         ],
         "env": {
           "SPECKIT_REST_TOKEN_FILE": "/home/you/.local/state/speckit-rest/token"
         }
       }
     }
   }
   ```

## Configuration

| Flag | Environment variable | Default | Description |
|---|---|---|---|
| `--url <url>` | `SPECKIT_REST_URL` | `http://127.0.0.1:8765` | Base URL of `speckit-rest`. |
| `--token-file <path>` | `SPECKIT_REST_TOKEN_FILE` | `~/.local/state/speckit-rest/token` | Bearer token file. |
| *(env only)* | `SPECKIT_REST_TOKEN` | *(none)* | Pass token directly instead of reading `--token-file`. |
| `--readonly` | `SPECKIT_MCP_READONLY=1` | `false` | Omit all write/destructive MCP tools at registration time. |

> [!TIP]
> You can combine `--readonly` on `speckit-mcp` with a `read`-scoped token from `SPECKIT_REST_TOKENS_FILE` for defense in depth.

## MCP Resources

| URI / Template | Description |
|---|---|
| `skill://index.json` | Discovery catalog of bundled [Agent Skills](https://agentskills.io/home) with names, trigger descriptions, and resource URIs |
| `skill://erd-schema-designer/SKILL.md` | Agent Skill instructions for designing, validating, and evolving ERD schemas via `erd_*` tools |
| `skill://{skill}/{+path}` | Progressive-disclosure skill supporting files (e.g. `skill://erd-schema-designer/references/operations-schema.md`, `diagnostics-and-validation.md`, `examples.md`) |
| `speckit://projects` | List of discovered projects under configured roots |
| `speckit://projects/{projectId}/status` | Project SDD dashboard (constitution, active feature, features & task counts) |
| `speckit://projects/{projectId}/constitution` | Contents of `.specify/memory/constitution.md` |
| `speckit://projects/{projectId}/features/{feature}/files/{filePath}` | Contents of any file under `specs/{feature}/` |

## MCP Tools

All tools set standard MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`). Write tools marked **(write)** are not registered when `--readonly` / `SPECKIT_MCP_READONLY=1` is enabled.

### System, projects & jobs
- `speckit_server_info` — server version, `specify` CLI version, roots, caller token scope
- `speckit_list_projects` — list registered `.specify` projects
- `speckit_register_project` **(write)** — register an existing project by full absolute directory path (strictly requires `.specify/` directly at the root of the provided path)
- `speckit_unregister_project` **(write)** — remove a registered project without deleting files on disk
- `speckit_list_groups`, `speckit_get_group` — inspect managed Project Groups and live member link health
- `speckit_create_group` **(write)**, `speckit_delete_group` **(write)** — create or safely delete a Project Group (never deletes linked external folders)
- `speckit_link_group_member` **(write)**, `speckit_unlink_group_member` **(write)** — add or remove member folder symlinks in a group
- `speckit_init_group_specify` **(write)** — initialize optional `.specify/` inside a group root
- `speckit_list_jobs`, `speckit_get_job`, `speckit_wait_job`, `speckit_cancel_job` **(write)**

### Daily SDD
- `speckit_sdd_status`, `speckit_constitution_read`, `speckit_constitution_write` **(write)**
- `speckit_features_list`, `speckit_feature_get`, `speckit_feature_create` **(write)**, `speckit_active_feature_set` **(write)**
- `speckit_feature_file_read`, `speckit_feature_file_write` **(write)**
- `speckit_feature_setup_plan` **(write)**, `speckit_feature_setup_tasks` **(write)**, `speckit_feature_prerequisites`, `speckit_template_resolve`
- `speckit_sdd_run` **(write)** — run any core SDD phase (`constitution`, `specify`, `clarify`, `plan`, `checklist`, `tasks`, `analyze`, `implement`, `converge`) or extension command (`speckit.bug.assess`, etc.)
- `speckit_sdd_prompt` **(write)** — send an ad-hoc prompt to the project's coding agent
- `speckit_session_create` **(write)**, `speckit_session_reply` **(write)**, `speckit_session_get` — multi-turn sessions for `/speckit.clarify`

### Bugs, idea assessments & configs
- `speckit_bugs_list`, `speckit_bug_file_read`, `speckit_bug_file_write` **(write)**, `speckit_bug_run` **(write)**
- `speckit_assessments_list`, `speckit_assessment_file_read`, `speckit_assessment_file_write` **(write)**, `speckit_assessment_run` **(write)**
- `speckit_config_project`, `speckit_hooks_read`, `speckit_hooks_write` **(write)**, `speckit_extension_config_read`, `speckit_extension_config_write` **(write)**

### Verification
- `speckit_verify_targets`, `speckit_verify_run` **(write)**

### All 93 wrapped `specify` CLI routes
- `speckit_cli_list_commands` — list all 93 CLI routes with methods, paths, and risk levels
- `speckit_cli_call` — call any `/v1/*` route directly (restricted to `GET` in `--readonly` mode; supports `wait: true` for async jobs)

### ERD & Schema Designer tools (project-isolated)
- `erd_get_summary` — compact summary of domains, namespaces, sub-diagrams, table/relationship counts, and diagnostic counts
- `erd_search_schema` — search 1,000+ tables, columns, relationships, indexes, enums, domains, and notes
- `erd_get_table_neighborhood` — full table structure plus 1-hop or 2-hop connected neighbor tables
- `erd_list_diagnostics` — active schema validation errors and warnings
- `erd_propose_changes` — stage a validated `pending` Change Proposal diff for human review (omitted in `--readonly` mode; never mutates canonical schema directly)

## Shared SDK (`packages/client`)

`@speckit-studio/client` can also be imported directly by TypeScript/Node apps:

```ts
import { SpecKitRestClient } from "@speckit-studio/client";

const client = new SpecKitRestClient({ baseUrl: "http://127.0.0.1:8765" });
const { projects } = await client.listProjects();
const accepted = await client.runSddPhase("demo", "plan", { args: "Use Postgres" });
if ("job" in accepted) {
  const finished = await client.waitForJob(accepted.job.id);
  console.log(finished.status, finished.result);
}
```
