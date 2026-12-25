# Implementation Plan: ERD Relational Persistence & Multi-Conversation Agent Composer

**Branch**: `017-erd-persistence-agent-chat` | **Date**: 2026-12-06 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/017-erd-persistence-agent-chat/spec.md`

## Summary

Replace file-based JSON ERD persistence with a dedicated NestJS 12 + Fastify 5 service in `apps/speckit-erd` backed by Drizzle ORM + SQLite (`better-sqlite3`, WAL mode, reversible migrations), storing all ERD projects, normalized schema entities, sub-diagrams, snapshots, change proposals, and multi-conversation harness session bindings (`gateway_session_id` + `harness_session_id`). Upgrade the Studio Web ERD AI Agent workspace to reuse Studio's full `AgentComposer` and rich `ConversationView` (formatted Markdown, live tool activity, harness/model/mode picker, image attachments, stop button), expose multiple persisted conversations per ERD project in both the left Studio sidebar (`ErdProjectNavItem`) and the AI Agent tab, and wire an independent **ERD Server URL** (`http://127.0.0.1:8768` default + Vite `/v1/erd` proxy) across Web Settings, `@speckit-studio/client`, `apps/speckit-acp`, and `apps/speckit-mcp`.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 22` (native `better-sqlite3` runtime matching `apps/speckit-acp`)  
**Primary Dependencies**:
- `apps/speckit-erd`: `@nestjs/common` `^12.6.3`, `@nestjs/core` `^12.6.3`, `@nestjs/platform-fastify` `^12.6.3`, `@nestjs/config` `^12.1.1`, `@scalar/fastify-api-reference` `^1.85.0`, `fastify` `^5.12.8`, `reflect-metadata` `^0.2.2`, `rxjs` `^7.8.2`, `zod` `^4.6.7`, `better-sqlite3` `13.2.0`, `drizzle-orm` `0.45.4`, `drizzle-kit` `0.31.11` (all already pinned & verified in the monorepo — zero new unverified packages)
- `packages/client`: Browser-safe `BrowserErdClient` + Node `ErdClient`
- `apps/speckit-acp`: Additive `agentSessionId` on `SessionSummary`, optional `restoreAgentSessionId` on `POST /v1/acp/sessions`, direct `SPECKIT_ERD_URL` workspace resolver
- `apps/speckit-mcp`: Direct `SPECKIT_ERD_URL` routing for `erd_*` tools via `ErdClient`
- `apps/speckit-web`: React 19, Vite 6, `@astryxdesign/core`, existing `AgentComposer`, `ConversationView`, `ChatLayout`, `useAgentChat`

**Storage**: SQLite (`<SPECKIT_ERD_STATE_DIR>/erd.db`, WAL mode, `foreign_keys = ON`, `0700`/`0600` owner-only permissions) via Drizzle ORM with 15 normalized relational tables and paired `.sql` + `.down.sql` migrations; derived non-authoritative agent scratch projections under `<SPECKIT_ERD_STATE_DIR>/workspaces/<projectId>/`  
**Testing**: Vitest 5 (`:memory:` SQLite databases in `apps/speckit-erd`, deterministic unit/integration tests in `packages/client`, `apps/speckit-acp`, `apps/speckit-mcp`, `apps/speckit-rest`, and `apps/speckit-web`)  
**Target Platform**: Localhost macOS/Linux Node.js service (`127.0.0.1:8768` default, cloud-bindable via `SPECKIT_ERD_HOST`) + modern desktop browsers  
**Project Type**: pnpm monorepo service (`apps/speckit-erd`) + cross-app SDK/gateway/MCP/web integration  
**Performance Goals**: <500ms indexed SQL search & neighborhood lookup on 1,000+ table projects; <2s harness session reload/reopen when harness is online; zero N+1 sidebar hydration (single bulk `/v1/erd/conversations` request)  
**Constraints**: Loopback-default binding, fail-closed SHA-256 constant-time API-key auth, Origin/CSRF validation, optimistic revision concurrency (`409 version_conflict`), human-gated Change Proposals, no transcript hoarding in SQLite (harness remains transcript owner), no legacy JSON migration required  
**Scale/Scope**: Multiple isolated ERD projects per workspace, 1,000+ tables per project, 10+ concurrent persisted conversations per ERD project

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-checked after Phase 1 design.*

| Principle | Gate Status | Compliance Evidence |
| --- | --- | --- |
| **I. Spec-First & Contract-Driven** | PASS | Spec ([spec.md](spec.md)) finalized with 0 open clarifications; HTTP/OpenAPI, ACP additive, MCP, and UI contracts defined in [contracts/](contracts/) before implementation; structured `{ error: { code, message, details? } }` envelopes enforced via `ApiExceptionFilter`. |
| **II. Defense-in-Depth & API-Key Boundaries** | PASS | `apps/speckit-erd` binds `127.0.0.1:8768` by default (configurable host), enforces Origin/CSRF validation, validates all payloads with Zod + 2 MiB Fastify body limit, fails closed behind SHA-256 constant-time API-key auth, runs zero shell subprocesses, and confines derived scratch projections inside `<stateDir>/workspaces/<projectId>`. |
| **III. Test-First Verification** | PASS | Plan mandates red-green tests using `:memory:` SQLite in `apps/speckit-erd`, fake ACP harness in `apps/speckit-acp`, mocked fetch in `packages/client` & `apps/speckit-mcp`, and `renderToStaticMarkup` / hook unit tests in `apps/speckit-web`. |
| **IV. Reversible Persistence & Human-Gated Actions** | PASS | Every SQLite table has single-column `id` PK and `created_at`/`updated_at`; explicit Drizzle column projections (no `SELECT *`); parameterized queries only; append-only migrations with paired `.down.sql` + forward-version guard (`assertNotNewer`); `0700`/`0600` file permissions; explicit `confirm=true` gates for deleting projects, deleting started conversations, and destructive schema mutations. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS | Zero new third-party dependencies; reuses Studio's existing `AgentComposer`, `ConversationView`, `ChatLayout`, and Astryx tokens/components directly; retires legacy JSON ERD code in `apps/speckit-rest` cleanly to prevent duplication and split-brain state. |
| **VI. Observability, Auditability & Bounded Execution** | PASS | Structured Fastify logging with `req.headers.authorization` redacted; explicit timeouts on ACP→ERD workspace fetches (5s); bounded pagination limits on search and conversation lists; clean NestJS shutdown hooks closing SQLite handles cleanly. |
| **Security: No Transcript Hoarding** | PASS | `erd_conversations` stores only metadata + `gateway_session_id` + `harness_session_id`; conversation transcripts remain owned by the underlying ACP harness and streamed live/replayed on demand. |

*Post-Phase 1 Re-Check*: All 7 gates remain **PASS** with zero unjustified violations.

## Project Structure

### Documentation (this feature)

```text
specs/017-erd-persistence-agent-chat/
├── plan.md                                 # This file (/speckit-plan output)
├── research.md                             # Phase 0 architectural decisions (R1–R7)
├── data-model.md                           # Phase 1 Drizzle SQLite schema & transitions
├── quickstart.md                           # Phase 1 local setup & validation guide
├── checklists/
│   └── requirements.md                     # Spec quality checklist (16/16 passed)
└── contracts/
    ├── erd-service-api.md                  # REST, conversation, ACP additive & MCP contracts
    └── web-agent-composer-ui.md            # Settings, sidebar & AgentComposer UI contracts
```

### Source Code (repository root)

```text
apps/speckit-erd/                           # NEW dedicated NestJS + Drizzle + SQLite service (port 8768)
├── package.json
├── tsconfig.json
├── tsconfig.build.json
├── nest-cli.json
├── drizzle.config.ts
├── vitest.config.ts
├── drizzle/
│   ├── 0000_erd_initial.sql                # Append-only migration (15 tables + indexes)
│   ├── 0000_erd_initial.down.sql           # Paired rollback migration
│   └── meta/
├── src/
│   ├── main.ts                             # Standalone CLI/server entrypoint
│   ├── bootstrap.ts                        # createApp / buildApp (NestJS 12 + Fastify 5)
│   ├── app.module.ts
│   ├── index.ts
│   ├── common/
│   │   ├── config.ts                       # SPECKIT_ERD_* env config + shared API key fallback
│   │   ├── auth.guard.ts                   # SHA-256 constant-time Bearer API-key + Origin check
│   │   ├── errors.ts                       # Structured ApiError helpers
│   │   ├── api-exception.filter.ts         # { error: { code, message, details? } }
│   │   ├── zod-validation.pipe.ts
│   │   └── tokens.ts
│   ├── db/
│   │   ├── schema.ts                       # 15 Drizzle SQLite tables & indexes
│   │   ├── database.ts                     # openErdDatabase (WAL, FK=ON, 0700/0600, assertNotNewer)
│   │   └── database.module.ts              # Injectable Drizzle DB + shutdown hook
│   └── modules/
│       ├── meta/
│       │   ├── health.controller.ts        # GET /healthz, GET /v1/erd/info
│       │   └── openapi.ts                  # OpenAPI 3.1 spec + Scalar /docs
│       └── erd/
│           ├── erd.module.ts
│           ├── erd.types.ts
│           ├── erd.schemas.ts              # Zod DTOs (projects, schema ops, diagrams, conversations)
│           ├── erd-repository.service.ts   # Explicit-column Drizzle queries & transactions
│           ├── erd-project.service.ts
│           ├── erd-schema.service.ts
│           ├── erd-diagram.service.ts
│           ├── erd-proposal.service.ts
│           ├── erd-snapshot.service.ts
│           ├── erd-conversation.service.ts # Multi-conversation CRUD & harness session ID persistence
│           ├── erd-validator.service.ts
│           ├── erd-impact.service.ts
│           ├── erd-workspace-sync.service.ts
│           ├── codecs/                     # DBML, SQL, Markdown, JSON, .drawio offline codecs
│           ├── erd-projects.controller.ts
│           ├── erd-schema.controller.ts
│           ├── erd-lifecycle.controller.ts
│           └── erd-conversations.controller.ts
└── test/
    ├── database.test.ts                    # Migration up/down + forward-version guard + FK cascade
    ├── erd-projects.test.ts                # CRUD, duplicate, confirm-delete, auth fail-closed
    ├── erd-schema-and-concurrency.test.ts  # 1,000-table search, ops, 409 conflict, proposals, snapshots
    └── erd-conversations.test.ts           # Multi-conversation CRUD, harnessSessionId, strict isolation

apps/speckit-rest/                          # Cleanup: retire legacy JSON ERD module (Q2: B)
└── src/
    ├── app.module.ts                       # Remove ErdModule
    ├── modules/meta/openapi.ts             # Remove ERD paths (now served by speckit-erd /docs)
    ├── modules/projects/projects.controller.ts # Remove includeErd file lookup
    └── modules/erd/                        # DELETED

packages/client/                            # Dedicated typed BrowserErdClient & ErdClient
└── src/
    ├── erd-types.ts                        # Add ErdConversationSummary & request/response types
    ├── erd-client.ts                       # BrowserErdClient (standalone baseUrl + apiKey)
    ├── erd-node-client.ts                  # Node ErdClient (supports apiKeyFile)
    ├── browser.ts                          # Export BrowserErdClient & ERD types
    └── index.ts                            # Export ErdClient & ERD types

apps/speckit-acp/                           # Additive harnessSessionId & direct speckit-erd resolution
└── src/
    ├── config.ts                           # Add erdUrl (SPECKIT_ERD_URL, default 127.0.0.1:8768)
    ├── protocol.ts                         # Add agentSessionId?: string | null to SessionSummary
    ├── projects.ts                         # Fetch ERD workspaces directly from erdUrl
    ├── sessions.ts                         # Expose agentSessionId + support restoreAgentSessionId
    └── server.ts                           # Pass SPECKIT_ERD_URL to speckit-mcp & accept restoreAgentSessionId

apps/speckit-mcp/                           # Route erd_* MCP tools to apps/speckit-erd
└── src/
    ├── config.ts                           # Add erdUrl (SPECKIT_ERD_URL, default 127.0.0.1:8768)
    ├── cli.ts                              # Add --erd-url option & instantiate ErdClient
    ├── server.ts                           # Accept erdClient alongside rest client
    └── erd-tools.ts                        # Use ErdClient + optional conversationId on erd_propose_changes

apps/speckit-web/                           # Settings URL, Sidebar conversations & AgentComposer ERD chat
├── vite.config.ts                          # Add /v1/erd -> http://127.0.0.1:8768 proxy (before /v1)
└── src/
    ├── api.ts                              # loadSavedErdUrl / saveErdUrl / createErdClient
    ├── app.tsx                             # Manage erdUrl, erdClient, erdConversations state
    ├── routes.ts                           # Ensure #/erd/:id?inspector=agent&session=:convId routing
    ├── acp/
    │   ├── types.ts                        # Add agentSessionId?: string | null
    │   └── gateway-client.ts               # Accept restoreAgentSessionId on createSession
    └── components/
        ├── settings/
        │   ├── settings-dialog.tsx         # Pass erdUrl to ConnectionPanel
        │   └── connection-panel.tsx        # Add ERD Server URL input
        ├── shell/
        │   └── app-side-nav.tsx            # Render ErdProjectNavItem with nested conversations
        └── erd/
            ├── erd-project-nav-item.tsx    # NEW: Sidebar ERD project tree + conversation rows
            ├── use-erd-conversations.ts    # NEW: Persist/load conversations & harnessSessionId restore
            ├── erd-agent-panel.tsx         # REFACTOR: Reuse AgentComposer + ConversationView + ChatLayout
            ├── erd-page.tsx                # Use BrowserErdClient & thread activeConversationId
            ├── erd-top-bar.tsx             # Use BrowserErdClient
            ├── erd-dialogs.tsx             # Use BrowserErdClient
            ├── erd-snapshots-panel.tsx     # Use BrowserErdClient
            ├── use-erd-workspace.ts        # Use BrowserErdClient
            └── __tests__/
                ├── erd-agent-and-proposals.test.tsx
                └── erd-navigation.test.tsx

package.json                                # Add dev:erd, start:erd, include speckit-erd in dev & start
ecosystem.config.cjs                        # Add speckit-erd PM2 service entry
docs/                                       # Update configuration.md, api-reference.md, web-dashboard.md, security.md
```

**Structure Decision**: Create `apps/speckit-erd` as a peer NestJS service alongside `apps/speckit-rest`, `apps/speckit-acp`, and `apps/speckit-sandbox`, sharing the exact pnpm workspace conventions, NestJS 12 + Fastify 5 bootstrap, Drizzle + SQLite database engine, and flat API-key security boundary. Retire the superseded JSON ERD module from `apps/speckit-rest` cleanly so there is a single relational source of truth.

## Complexity Tracking

No Constitution violations requiring exceptions:
- Adding `apps/speckit-erd` is explicitly requested by the user and isolated by clear service boundary (`8768`), matching `apps/speckit-acp` (`8766`) and `apps/speckit-sandbox` (`8767`).
- No speculative shared DB packages are introduced; `apps/speckit-erd` owns its small self-contained NestJS bootstrap and Drizzle SQLite module (~100 lines each), adhering to Principle V.
