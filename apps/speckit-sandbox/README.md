# speckit-sandbox

Localhost HTTP service and CLI for managing Docker Sandboxes (`sbx`) in Spec Kit Studio, built on [`@speckit-studio/sandbox-sdk`](../../packages/sandbox-sdk).

## Running

```bash
pnpm --filter @speckit-studio/sandbox-sdk build
pnpm dev:sandbox         # http://127.0.0.1:8767
```

## CLI Subcommands

- `speckit-sandbox [serve] [--port 8767] [--rest-url http://127.0.0.1:8765]` — Start the HTTP service
- `speckit-sandbox status [--json]` — Probe `sbx` installation, sign-in, and global policy preset
- `speckit-sandbox ls [--json]` — List sandboxes
- `speckit-sandbox inspect <name>` — Inspect a sandbox
- `speckit-sandbox stop <name>` — Stop a running sandbox
- `speckit-sandbox rm <name>` — Force-remove a sandbox
- `speckit-sandbox prune [--dry-run]` — Prune stopped sandboxes

## HTTP API (`http://127.0.0.1:8767`)

All `/v1/sandbox/*` routes require `Authorization: Bearer <speckit-rest token>` (verified against `speckit-rest`'s `GET /v1/server`).

| Method & Path | Scope | Description |
| --- | --- | --- |
| `GET /healthz` | public | Health check (loopback `Host` still required) |
| `GET /v1/sandbox/runtime?refresh=1` | `read` | Runtime availability, version, sign-in, global policy |
| `GET /v1/sandbox/sandboxes` | `read` | List sandboxes |
| `GET /v1/sandbox/sandboxes/:name` | `read` | Inspect one sandbox |
| `POST /v1/sandbox/sandboxes` | `write` | Create a sandbox |
| `POST /v1/sandbox/sandboxes/:name/stop` | `write` | Stop a sandbox |
| `DELETE /v1/sandbox/sandboxes/:name` | `write` | Remove a sandbox |
| `POST /v1/sandbox/sandboxes/prune` | `admin` | Prune stopped sandboxes |
| `POST /v1/sandbox/sandboxes/:name/exec` | `write` | Execute a command inside a sandbox |
| `GET/POST/DELETE /v1/sandbox/sandboxes/:name/ports` | `read`/`write` | List, publish, or unpublish ports |
| `GET /v1/sandbox/policy` | `read` | Global preset and network policy rules |
| `POST /v1/sandbox/policy/network` | `write` | Add allow/deny network rule |
| `DELETE /v1/sandbox/policy/network/:id` | `write` | Remove network rule by ID |
| `GET /v1/sandbox/secrets` | `read` | List secret metadata (never values) |
| `PUT/DELETE /v1/sandbox/secrets/:service` | `admin` | Set (via stdin) or remove a service secret |
| `GET/PATCH /v1/sandbox/settings/:key` | `read`/`admin` | Inspect or override `sbx` settings |

## Environment Variables

- `SPECKIT_SANDBOX_HOST` (default `127.0.0.1`, refuses non-loopback)
- `SPECKIT_SANDBOX_PORT` (default `8767`)
- `SPECKIT_REST_URL` (default `http://127.0.0.1:8765`)
- `SPECKIT_SANDBOX_ALLOWED_ORIGINS` (comma-separated browser origins)
- `SPECKIT_SBX_BIN` (default `sbx`)

## License

[MIT](../../LICENSE)
