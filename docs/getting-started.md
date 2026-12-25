# Getting Started

[← Docs Home](./README.md)

## Prerequisites

- **Node.js `>= 20.19`**
- **GitHub Spec Kit CLI (`specify` `>= 1.0.0`)** installed and on `PATH` (or configured via `SPECIFY_BIN`):
  ```bash
  uv tool install specify-cli --from git+https://github.com/github/spec-kit.git
  specify version --json
  ```
- **Coding-agent CLI** (such as `claude`, `copilot`, `opencode`, `agy`, etc.) if you plan to invoke agentic SDD commands (`/sdd/specify`, `/sdd/plan`, `/sdd/implement`, `/sdd/prompt`, etc.).

## Install & build

```bash
cd spec-kit-rest
pnpm install
pnpm build
```

## Start the server

Start `speckit-rest` (optionally set `SPECKIT_REST_ROOTS` or put it in `.env`):

```bash
SPECKIT_REST_ROOTS=~/projects node apps/speckit-rest/dist/main.js
```

On startup, the server:
1. Validates environment variables (and optional `.env` / `.env.local`) via `@nestjs/config` + Zod.
2. Runs `specify version --json` and verifies the CLI meets `SPECKIT_REST_MIN_VERSION` (default `1.0.0`).
3. Loads or creates a random 256-bit bearer token in `~/.local/state/speckit-rest/token` with permissions `0600` (never printed to stdout or logs).
4. Starts listening on `http://127.0.0.1:8765`.

```text
speckit-rest 0.2.0 listening on http://127.0.0.1:8765
  docs:     http://127.0.0.1:8765/docs
  specify:  1.4.6
  roots:    /home/you/projects
  token:    /home/you/.local/state/speckit-rest/token
  mode:     read-write
```

## Open Scalar API Reference & Client

Visit **`http://127.0.0.1:8765/docs/`** in your browser.

1. Read your bearer token in a terminal:
   ```bash
   cat ~/.local/state/speckit-rest/token
   ```
2. Open Scalar's **Authentication** section (`bearerAuth`) and paste the token (it persists in your browser via `persistAuth: true`).
3. Browse endpoints by tag (`sdd`, `bugs`, `assessments`, `config`, `verify`, `extension`, `workflow`, `mcp`, etc.) and click **Test Request** to execute live calls against your local projects.

Scalar loads its JavaScript bundle locally from `/docs/js/scalar.js` and the OpenAPI spec from `/docs/openapi.json` (also available as `/docs/openapi.yaml`), so it works completely offline.

## First requests with `curl`

```bash
export TOKEN="$(cat ~/.local/state/speckit-rest/token)"
export BASE="http://127.0.0.1:8765"

# 1. Health check (no auth required)
curl -s "$BASE/healthz"

# 2. Server info & caller token scope
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/server" | jq

# 3. List discovered projects under configured roots
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects" | jq

# 4. Initialize a new Spec Kit project (returns 202 + job ID)
curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects" \
  -d '{"name":"demo","integration":"claude","offline":true}' | jq

# 5. Check project SDD status
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects/demo/sdd/status" | jq

# 6. Run /speckit.specify with live SSE streaming
JOB_ID=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/sdd/specify" \
  -d '{"args":"Build a task tracker with tags","stream":true}' | jq -r '.job.id')

curl -N -H "Authorization: Bearer $TOKEN" "$BASE/v1/jobs/$JOB_ID/events"
```

## Next steps

- Configure persistence, scoped tokens, and rate limits in [Configuration](./configuration.md).
- Learn the full daily SDD workflow in [Daily SDD Operations](./daily-sdd.md).
