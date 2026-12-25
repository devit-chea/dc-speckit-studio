# Spec Kit REST Monorepo Documentation

**`spec-kit-rest`** (v0.2.0) is a **pnpm monorepo** containing:

- **`apps/speckit-rest`** — Localhost REST API server exposing all 93 `specify` CLI commands, daily SDD workflows, workspaces, verification, full-path `.specify` project registration, and Scalar API Reference (`/docs/`).
- **`apps/speckit-web`** — Full React 19 + Vite + TypeScript web dashboard built with the **Astryx Design System** covering all `speckit-rest` features.
- **`apps/speckit-mcp`** — Brand-new **read/write MCP server** built on `@modelcontextprotocol/sdk` and backed by `speckit-rest`.
- **`packages/client`** (`@speckit-studio/client` + `@speckit-studio/client/browser`) — Typed HTTP SDK and shared TypeScript types used by `apps/speckit-web`, `apps/speckit-mcp`, and custom tooling.

```mermaid
flowchart LR
  WEB[apps/speckit-web Astryx Dashboard] -->|"@speckit-studio/client/browser"| S[apps/speckit-rest]
  H[MCP Host: Claude / Cursor / Copilot] -->|MCP stdio| MCP[apps/speckit-mcp]
  C[HTTP Client / Scalar UI] -->|"127.0.0.1 + Bearer Token"| S
  MCP -->|"@speckit-studio/client"| S
  S -->|"Allowlisted argv, no shell"| CLI[specify CLI + Helper Scripts]
  S -->|"Scoped FS ops"| PROJ[Project Roots + Registered .specify Paths]
  S -.->|"Optional disk persistence"| STATE[(projects.json / jobs.json / sessions.json / telemetry.jsonl)]
```

## Documentation index

| Guide | What it covers |
|---|---|
| [Getting Started](./getting-started.md) | Prerequisites, install, launching the server, using Scalar `/docs/`, first requests |
| [Web Dashboard (`apps/speckit-web`)](./web-dashboard.md) | React + Vite + Astryx Design System dashboard, adding projects by full path, daily SDD, CLI explorer |
| [MCP Server (`apps/speckit-mcp`)](./mcp-server.md) | Read/write MCP tools & resources, MCP host config, read-only mode, and `@speckit-studio/client` SDK |
| [Configuration](./configuration.md) | CLI flags, environment variables, scoped tokens, persistence, telemetry logs, rate limiting |
| [Daily SDD Operations](./daily-sdd.md) | Running `/speckit.*` phases, custom commands, ad-hoc prompts, live SSE streaming, multi-turn sessions, features/files/templates |
| [Workspaces & Verification](./workspaces-verify.md) | Bug fixing workspace, idea assessment workspace, project/hooks/extension configs, safe `verify` runner |
| [API Reference](./api-reference.md) | Response envelope, status codes, full-path project registration, jobs/SSE, MCP HTTP bridge, and all 93 wrapped `specify` CLI routes |
| [Security Model](./security.md) | Threat model, loopback/Host/Origin enforcement, scoped tokens, path/symlink confinement, trust & confirm gates |
| [Development & Maintenance](./development.md) | Monorepo layout, pnpm commands, running tests, CLI drift checks, updating for new Spec Kit releases |

## Highlights

- **Complete `specify` CLI coverage:** All **93 leaf commands** exposed via a single declarative registry (`src/registry.ts`) with automated CLI drift tests (`test/drift.test.ts`), plus an HTTP JSON-RPC 2.0 bridge (`POST /v1/mcp`) for `specify mcp`.
- **Daily terminal SDD over HTTP:** Invoke all 9 core SDD phases (`/speckit.constitution` through `/speckit.converge`), any extension slash command, or ad-hoc coding-agent prompts — with optional live SSE streaming (`"stream": true`) and multi-turn sessions (`/sdd/sessions`).
- **Deterministic workspace APIs:** Inspect/edit `constitution.md`, `specs/<feature>/*`, `.specify/bugs/<slug>/*`, `.specify/assessments/<slug>/*`, hooks, and extension configs without invoking an LLM.
- **Safe verification:** Auto-detected test/build/lint verification (`POST /verify/:target`).
- **Built-in Scalar API Reference & Client:** Open `http://127.0.0.1:8765/docs/` for an offline-capable interactive OpenAPI 3.1 explorer and HTTP client.
- **Hardened for localhost:** Loopback-only bind by default, DNS-rebinding & CSRF guards, constant-time scoped bearer tokens (`read` / `write` / `admin`), zero shell interpolation, symlink-safe path confinement, per-project mutation mutexes, and confirmation gates on destructive actions.
