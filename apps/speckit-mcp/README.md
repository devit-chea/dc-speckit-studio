# speckit-mcp

Model Context Protocol (MCP) server for Spec Kit Studio. It gives any MCP host (Claude Code, Claude
Desktop, Cursor, VS Code, and others) **read and write** access to Spec Kit projects by calling
`speckit-rest` over HTTP. Spec Kit's built-in `specify mcp` is read-only by comparison.

```text
MCP host ──stdio──► speckit-mcp ──HTTP + bearer token──► speckit-rest ──► specify CLI + project files
```

`speckit-acp` also attaches this server to every agent session, so coding agents chatting in the
dashboard can read and update specs.

It exposes:

- **Resources:** Agent Skills (`skill://index.json`, `skill://project-group-workspace/SKILL.md`, `skill://erd-schema-designer/SKILL.md`, and `skill://{skill}/{+path}` per [agentskills.io](https://agentskills.io/home)), plus `speckit://projects` and per-project status, constitution, and feature files.
- **Tools:** projects, Project Groups (including `speckit_sync_group_skill` in read-write mode), SDD status and phase runs, feature files, multi-turn SDD sessions, bug and
  assessment workspaces, hooks and extension configs, verification, jobs, and generic access to
  every wrapped `specify` CLI route (`speckit_cli_list_commands`, `speckit_cli_call`).

Every tool carries MCP annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`). Write tools
are not registered at all in read-only mode. The full tool list is in
[`docs/mcp-server.md`](../../docs/mcp-server.md).

## Prerequisites

- Node ≥ 20 and pnpm (run commands from the repo root).
- A running [`speckit-rest`](../speckit-rest/README.md) (default `http://127.0.0.1:8765`) and its
  bearer token, which is read from `~/.local/state/speckit-rest/token` by default.

## Running

```bash
pnpm install
pnpm --filter @speckit-studio/client build   # speckit-mcp imports the client's dist/
pnpm --filter speckit-mcp build
pnpm start:mcp                              # speaks MCP over stdio
```

An MCP host normally starts it for you. For example, in `.mcp.json` or `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "speckit": {
      "command": "node",
      "args": ["/path/to/speckit-studio/apps/speckit-mcp/dist/cli.js", "--url", "http://127.0.0.1:8765"]
    }
  }
}
```

## Configuration

| Flag           | Variable                  | Default                             | Purpose                                     |
| -------------- | ------------------------- | ----------------------------------- | ------------------------------------------- |
| `--url`        | `SPECKIT_REST_URL`        | `http://127.0.0.1:8765`             | `speckit-rest` base URL                     |
| `--token-file` | `SPECKIT_REST_TOKEN_FILE` | `~/.local/state/speckit-rest/token` | Bearer token file                           |
| —              | `SPECKIT_REST_TOKEN`      | none                                | Use this token instead of the file          |
| `--readonly`   | `SPECKIT_MCP_READONLY`    | off                                 | Register read-only tools only               |

For defense in depth, combine `--readonly` with a `read`-scoped token from
`speckit-rest --tokens-file`.

## Tests

```bash
pnpm --filter speckit-mcp test        # starts an in-process speckit-rest with a fake specify CLI
pnpm --filter speckit-mcp typecheck
```

## Layout

| Path            | What it holds                                         |
| --------------- | ----------------------------------------------------- |
| `skills/`       | Bundled Agent Skills (`project-group-workspace`, `erd-schema-designer`) exposed as `skill://` MCP resources |
| `src/cli.ts`    | Entry point: flags, token loading, stdio transport    |
| `src/config.ts` | Environment and flag parsing                          |
| `src/erd-tools.ts` | Isolated ERD MCP tools (`erd_*`)                   |
| `src/server.ts` | Resource and tool registration                        |
| `src/skills.ts` | Agent Skills loader & `skill://` MCP resource registry |

## License

[MIT](../../LICENSE)
