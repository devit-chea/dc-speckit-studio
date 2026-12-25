# speckit-rest

REST API for Spec Kit Studio built on **NestJS v12** (`@nestjs/platform-fastify`,
`@nestjs/config`, `@nestjs/authentication`, `@nestjs/throttler`, and native `StandardSchemaValidationPipe` + **Zod v4**) as
pure native ESM. It wraps the GitHub Spec Kit `specify` CLI and the daily Spec-Driven Development
(SDD) workflow in HTTP endpoints, so the web dashboard, `speckit-mcp`, and `speckit-acp` can all
work with Spec Kit projects through one API-key-protected API.

```text
apps/speckit-web ──┐
apps/speckit-mcp ──┼──HTTP + API key──► speckit-rest ──► specify CLI
apps/speckit-acp ──┘                       │            .specify/ scripts
                                           └──────────► project files (scoped to registered projects)
```

What it serves:

- **Every `specify` CLI command** as a typed route (`GET`/`POST`/`DELETE /v1/...`), powered by
  [`@speckit-studio/specify-cli`](../../packages/specify-cli/README.md) and tagged with a risk level (`read`, `write`, `danger`).
- **Daily SDD:** project status, constitution, features and their files, active feature, helper
  scripts, and phase runs (`/v1/projects/:id/sdd/*`).
- **Project Groups & Managed Agent Skill:** managed virtual workspaces with direct-child member symlinks, live link health, optional group `.specify` initialization, automatic provisioning of the `project-group-workspace` Agent Skill (`.agents/skills/project-group-workspace` and `.claude/skills/project-group-workspace` with `0700`/`0600` symlink-safe atomic writes and live `references/members.md`), pure-read drift detection, on-demand sync (`POST /v1/groups/:groupId/skill/sync`), and deletion preview separation of `managedEntries` vs. `ownedEntries` (`/v1/groups/*`).
- **Workspaces & config:** bug and idea-assessment workspaces, hooks and extension configs.
- **Verify:** auto-detected safe `test` / `build` / `lint` / `typecheck` targets (`/v1/projects/:id/verify/*`).
- **Jobs:** long-running commands run as background jobs with Server-Sent Events (SSE) logs (`/v1/jobs`).
- **API docs:** an OpenAPI spec and an offline Scalar reference at `/docs/`.

Projects are never discovered or created implicitly: you add an existing Spec Kit repository by full
path with `POST /v1/projects/register` (it must have `.specify/` at its root), or scan opt-in
`SPECKIT_REST_ROOTS` directories.

## Prerequisites

- Node ≥ 20.19 (≥ 22 recommended) and pnpm (run commands from the repo root).
- The Spec Kit `specify` CLI on `PATH` (or set `SPECIFY_BIN`). The server checks
  `specify version --json` at startup and requires ≥ 1.0.0 unless `SPECKIT_REST_SKIP_VERSION_CHECK=1`.

## Running

```bash
pnpm install
pnpm --filter speckit-rest build
pnpm start:rest                     # node apps/speckit-rest/dist/main.js (http://127.0.0.1:8765)
pnpm dev:rest                       # tsx apps/speckit-rest/src/main.ts (from source, no build)
```

On first start (when `SPECKIT_REST_API_KEY` and `SPECKIT_REST_API_KEYS` are not set) the server
creates an API key at `~/.local/state/speckit-rest/api-key` (mode `0600`). Send it as a Bearer
credential on every `/v1/*` request:

```bash
API_KEY=$(cat ~/.local/state/speckit-rest/api-key)
curl -H "Authorization: Bearer $API_KEY" http://127.0.0.1:8765/v1/projects
```

Open `http://127.0.0.1:8765/docs/` for the interactive API reference.

## Configuration

Configuration is managed by `@nestjs/config` (loading `.env.local`, `.env`, and process environment
variables) and validated at startup with Zod (`envSchema`).

| Variable                          | Default                              | Purpose                                                    |
| --------------------------------- | ------------------------------------ | ---------------------------------------------------------- |
| `SPECKIT_REST_HOST`               | `127.0.0.1`                          | Bind address (`0.0.0.0` or `::` for cloud/container deployments) |
| `SPECKIT_REST_PORT`               | `8765`                               | Port (`0` picks a free one)                                |
| `SPECKIT_REST_ROOTS`              | none                                 | Path-delimited directories to scan for `.specify` projects |
| `SPECKIT_REST_READONLY`           | off                                  | Disable every mutating route (`403 read_only_mode`)        |
| `SPECKIT_REST_API_KEY`            | none                                 | Single API key (`name: "default"`)                         |
| `SPECKIT_REST_API_KEYS`           | none                                 | Comma-separated API keys (`key` or `name:key` entries)     |
| `SPECKIT_REST_API_KEY_FILE`       | `<state>/api-key`                    | Fallback API key file (auto-created mode `0600`)           |
| `SPECKIT_REST_STATE_DIR`          | `$XDG_STATE_HOME/speckit-rest`       | Registered projects, groups, jobs, and SDD sessions        |
| `SPECKIT_REST_GROUPS_DIR`         | `<state>/groups`                     | Managed directory for Project Group folders                |
| `SPECIFY_BIN`                     | `specify`                            | `specify` executable                                       |
| `SPECKIT_REST_MIN_VERSION`        | `1.0.0`                              | Minimum `specify` version                                  |
| `SPECKIT_REST_SKIP_VERSION_CHECK` | off                                  | Don't run `specify version --json` at startup              |
| `SPECKIT_REST_ALLOW_TRUST`        | off                                  | Allow `--trust-*` options (runs unvetted remote code)      |
| `SPECKIT_REST_TELEMETRY_LOG`      | none                                 | Append JSONL telemetry events here                         |
| `SPECKIT_REST_RATE_LIMIT`         | `0` (off)                            | Max requests per minute per API key (`@nestjs/throttler`)  |
| `SPECKIT_REST_ALLOWED_ORIGINS`    | none                                 | Comma-separated browser origins allowed by CORS            |
| `SPECKIT_REST_TIMEOUT_MS`         | `120000`                             | Timeout for synchronous CLI calls                          |
| `SPECKIT_REST_JOB_TIMEOUT_MS`     | `1800000`                            | Timeout for background jobs                                |
| `SPECKIT_REST_MAX_OUTPUT`         | `4194304`                            | Max captured output per command (bytes)                    |
| `SPECKIT_REST_MAX_JOBS`           | `200`                                | Jobs kept in history                                       |
| `LOG_LEVEL`                       | `info`                               | Fastify log level (the `Authorization` header is redacted) |

See [`docs/configuration.md`](../../docs/configuration.md) for API key provisioning and
[`docs/security.md`](../../docs/security.md) for the security model.

## Tests

```bash
pnpm --filter speckit-rest test        # vitest; uses test/fixtures/fake-specify.mjs, no real CLI needed
pnpm --filter speckit-rest typecheck
```

CLI drift detection (`test/drift.test.ts`) and the `cli-tree.json` snapshot live in
[`packages/specify-cli`](../../packages/specify-cli/README.md). To compare against your locally
installed `specify` CLI, run `pnpm test:live` from the repo root with `SPECIFY_PYTHON` set. After
upgrading Spec Kit, regenerate the tree with `pnpm dump-cli`.

## Layout (Standard NestJS v12 + Fastify 5, Native ESM)

| Path                         | What it holds                                                    |
| ---------------------------- | ---------------------------------------------------------------- |
| `src/main.ts`                | Minimal NestJS entry point (`createApp`, shutdown hooks, `listen`, `getUrl`) |
| `src/bootstrap.ts`           | Shared `createFastifyAdapter()`, `createApp()`, and `buildApp()` returning `NestFastifyApplication` |
| `src/app.module.ts`          | Root `AppModule.forRoot()` with `ConfigModule`, middleware & feature modules |
| `src/common/`                | Zod env config, `ApiValidationPipe`, `HttpResponse`, error filter, mutex & startup hooks |
| `src/modules/telemetry/`     | Adapter-agnostic request telemetry (`AsyncLocalStorage`, `@TelemetryMeta`, JSONL writer) |
| `src/modules/auth/`          | Official `@nestjs/authentication` provider (`ApiKeyAuthProvider`), ordered guards (`ApiKeyRateLimitGuard`, `ReadOnlyGuard`), `@Mutating()`, `OriginPerimeterMiddleware`, `RequestSecurityService`, `@Public()` & `@CurrentUser()` |
| `src/modules/meta/`          | `/healthz`, `/v1/server`, `/v1/commands`, OpenAPI & offline `/docs` |
| `src/modules/projects/`      | Project registry and per-project settings + Zod DTOs             |
| `src/modules/groups/`        | Managed Project Groups, member symlinks, `project-group-workspace` Agent Skill provisioning/sync (`POST /v1/groups/:groupId/skill/sync`), health & `.specify` init |
| `src/modules/commands/`      | Mounts 93 CLI routes from `@speckit-studio/specify-cli` + executor|
| `src/modules/jobs/`          | Persistent background jobs and real-time SSE streams             |
| `src/modules/sdd/`           | Daily SDD status, files, helper scripts, phase runs & sessions   |
| `src/modules/workspaces/`    | Bug and assessment workspaces, hooks and extension configs       |
| `src/modules/verify/`        | Safe host & fail-closed Docker Sandbox verification targets      |
| `src/modules/folders/`       | Folder browsing and native OS folder picker                      |
| `src/modules/mcp/`           | NestJS adapter around `@speckit-studio/specify-cli` MCP bridge   |

## More

- [API reference](../../docs/api-reference.md) · [Daily SDD](../../docs/daily-sdd.md) ·
  [Workspaces & Verification](../../docs/workspaces-verify.md)

## License

[MIT](../../LICENSE)
