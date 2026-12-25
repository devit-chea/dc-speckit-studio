# Implementation Plan: Dedicated ERD & Production Database Schema Designer

**Branch**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/016-erd-schema-designer/spec.md`

## Summary

Add a dedicated, standalone **ERD & Schema Designer** workspace to Spec Kit Studio—accessible from its own top-level sidebar menu (`#/erd`, `#/erd/:projectId`) with strict per-project isolation, database-engine-agnostic entity modeling, a draw.io-like interactive canvas built to scale cleanly to **1,000+ tables**, a structured **Detail View / Inspector**, offline text/diagram import & export (DBML, portable SQL DDL, Markdown, JSON backup, `.drawio` XML, SVG, PNG), and human-gated AI agent co-design backed by Studio's existing ACP gateway and MCP server.

**Technical Approach**:
- **Isolated Backend Domain (`apps/speckit-rest/src/modules/erd/`)**: File-backed standalone workspaces under `<stateDir>/erd-projects/<projectId>/` (`0700`/`0600` permissions, atomic temp-file-plus-rename writes, `KeyedMutex`, optimistic `revision` concurrency), splitting canonical `schema.json` from lightweight per-sub-diagram layout files (`diagrams/<diagramId>.json`), immutable snapshots, staged AI proposals, and a read-only `agent-workspace/` context mirror.
- **Zero-Dependency Codecs & Validation**: Focused TypeScript parsers/serializers for DBML, standard SQL DDL, Markdown docs, portable project JSON, and standard `.drawio` mxGraph XML (`shape=table`, Crow's Foot `ERone`/`ERmany`/`ERzeroToMany`/`ERzeroToOne`), plus deterministic schema quality validation and blast-radius analysis.
- **Additive Agent & MCP Integration (`apps/speckit-acp`, `apps/speckit-mcp`)**: Extend `WorkspaceKind` additively with `"erd"` (zero SQLite migration), confine agent `cwd` to `<projectId>/agent-workspace/`, add 1,000-table scoped MCP tools (`erd_get_summary`, `erd_search_schema`, `erd_get_table_neighborhood`, `erd_list_diagnostics`, `erd_propose_changes`), and support zero-MCP fenced ```` ```erd-proposal ```` chat fallback—always staging proposals as `pending` for human diff review and single-step undoable apply.
- **Draw.io-Like Canvas & Astryx Studio UI (`apps/speckit-web`)**: Interactive `@xyflow/react@13.0.3` canvas with `onlyRenderVisibleElements={true}` viewport virtualization, semantic zoom density levels (`auto | full | keys | header`), custom SVG Crow's Foot edges, `@dagrejs/dagre@3.1.4` + domain shelf auto-layout, 1-/2-hop Focus Mode, multi-sub-diagram management, virtualized 1,000-table Catalog Explorer, Detail View Inspector, and native `@astryxdesign/core` layout/controls.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM via `tsconfig.base.json`), Node.js `>= 20.19` (`>= 22` for `apps/speckit-acp`)

**Primary Dependencies**:
- Existing workspace stack: NestJS 12 + Fastify 5 + Zod 4 (`apps/speckit-rest`), Fastify 5 + Drizzle ORM + `better-sqlite3` + `@agentclientprotocol/sdk` (`apps/speckit-acp`), `@modelcontextprotocol/sdk` (`apps/speckit-mcp`), React 19 + Vite 6 + `@astryxdesign/core` + `@stylexjs/stylex` + `lucide-react` (`apps/speckit-web`)
- New npm-verified MIT dependencies (web only): `@xyflow/react@13.0.3` (interactive virtualized ERD canvas), `@dagrejs/dagre@3.1.4` (deterministic layered auto-layout)
- Zero new backend dependencies (parsers, validators, diff engine, and `.drawio` XML serializer are pure TypeScript)

**Storage**: Isolated per-project JSON files under `<stateDir>/erd-projects/` (`0700` directories, `0600` files, atomic temp+rename writes, per-project `KeyedMutex`, monotonic `revision` optimistic locking); existing `apps/speckit-acp` SQLite `agent_sessions` table stores session metadata (`workspace_kind = 'erd'`, zero schema migration needed)

**Testing**: Vitest 5 across all workspaces (`pnpm test`) with deterministic temp-dir fixtures, synthetic 1,000-table / 2,000-relationship benchmark fixture, and `fake-agent.mjs` (zero network, zero live databases)

**Target Platform**: Local-first & self-hosted web studio (`127.0.0.1` loopback by default; desktop/wide-viewport browsers)

**Project Type**: Full-stack TypeScript monorepo web application (`speckit-rest` API + `speckit-acp` gateway + `speckit-mcp` server + `@speckit-studio/client` SDK + `speckit-web` dashboard)

**Performance Goals**:
- 1,000-table / 2,000-relationship project load + Detail View open `< 2s` (SC-002)
- Global search across 1,000 tables/columns/indexes/relationships `< 500ms` (SC-003)
- 1-hop / 2-hop Focus Mode neighborhood isolation `< 1s` (SC-003)
- Smooth pan/zoom/edit in focused sub-diagrams (up to 100 tables) and domain overview mode via viewport virtualization + memoized semantic zoom

**Constraints**:
- Strictly offline design-first: zero live database connections, zero DB credentials, zero vendor dialect lock-in
- Standalone Studio workspace isolation: no Git folder or `.specify/` repo required; zero cross-project leakage
- All destructive actions and AI schema mutations require explicit human confirmation and support single-step undo
- 10 MB payload size cap on offline imports and batch mutations; read-only mode disables all mutating controls cleanly
- WCAG AA accessible UI using Astryx primitives and design tokens only (no status/cardinality conveyed by color alone)

**Scale/Scope**: Single-user / small-team local Studio; supports 1,000+ tables and 2,000+ relationships per Schema Project across multiple domains and sub-diagrams; ~30–40 cohesive source modules (~150–300 lines each) across 5 existing workspace packages

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate Requirement | Pre-Design Status | Post-Design Verification |
|-----------|-----------------|-------------------|--------------------------|
| **I. Spec-First & Contract-Driven** | Spec validated; OpenAPI, client SDK, MCP, and UI contracts defined before code; additive evolution; structured error envelopes | PASS | PASS — All contracts documented in `contracts/rest-api.md`, `contracts/mcp-and-agent.md`, `contracts/ui-routes-and-views.md`; 100% additive endpoints & `WorkspaceKind`. |
| **II. Defense-in-Depth & Secure API-Key Boundaries** | Loopback default, API-key auth, Origin/CSRF, Zod validation + size caps, strict path confinement, zero shell interpolation, no secrets, untrusted LLM output validated at boundary | PASS | PASS — All `/v1/erd/*` routes guarded by auth + `@Mutating()` + Zod + 10 MB cap; `projectId` regex-confined under `<stateDir>/erd-projects/`; no live DB creds; AI proposals validated server-side before staging & applying; agent `cwd` isolated to read-only `agent-workspace/`. |
| **III. Test-First Verification** | Red-green-refactor unit + integration tests, deterministic, no network/live daemons, no weakened tests | PASS | PASS — Deterministic Vitest suites planned for REST module, codecs, validator, ACP resolver, MCP tools, client SDK, and React canvas/inspector including a 1,000-table fixture and `fake-agent.mjs`. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | `0600`/`0700` owner-only files, atomic temp+rename writes, `id` + `createdAt`/`updatedAt`, explicit `confirm: true` for destructive ops | PASS | PASS — Every entity has `id`, `createdAt`, `updatedAt`; atomic writes + `KeyedMutex` + `revision` conflict checks; destructive deletes/restores/replace-imports/proposals enforce `confirm: true` and auto-save recovery snapshots (`pre_proposal`, `pre_import`, `pre_restore`); zero SQLite migration needed. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | Minimum code, feature-grouped ~300-line files, no premature packages, registry-verified deps, Astryx tokens + WCAG AA | PASS | PASS — Reuses existing 5 packages (no new apps/packages); only 2 MIT deps verified on npm (`@xyflow/react@13.0.3`, `@dagrejs/dagre@3.1.4`); rejected 36.9 MB `@dbml/core` and EPL/GPL `elkjs`; Astryx components + non-color Crow's Foot/PK/FK/severity indicators. |
| **VI. Observability, Auditability & Bounded Execution** | `@TelemetryMeta` structured audit logs on mutating ops, no sensitive content logged, explicit timeouts & bounded payloads | PASS | PASS — All mutating ERD endpoints emit `@TelemetryMeta({ action: "erd_*" })`; 10 MB payload caps; bounded search limits; 5s–15s timeouts on ACP/MCP → REST calls. |

**Gate Result**: **ALL 6 PRINCIPLES PASS** (zero unjustified violations).

## Project Structure

### Documentation (this feature)

```text
specs/016-erd-schema-designer/
├── plan.md                                 # This file (/speckit-plan output)
├── research.md                             # Phase 0 architecture & dependency research
├── data-model.md                           # Phase 1 canonical entities, validation & storage
├── quickstart.md                           # Phase 1 end-to-end validation & 1,000-table benchmark guide
├── contracts/
│   ├── rest-api.md                         # /v1/erd/* REST endpoints, error codes & client SDK
│   ├── mcp-and-agent.md                    # ACP WorkspaceKind="erd", agent-workspace & MCP tools
│   └── ui-routes-and-views.md              # Hash routes, sidebar, canvas density & WCAG AA rules
├── checklists/
│   └── requirements.md                     # Spec quality checklist (16/16 passed)
└── tasks.md                                # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/src/
├── app.module.ts                           # Register ErdModule
├── modules/
│   ├── meta/
│   │   └── openapi-paths.ts                # Add /v1/erd/* OpenAPI paths & component schemas
│   ├── projects/
│   │   └── projects.controller.ts          # Additive ?includeErd=true support for ACP resolver
│   └── erd/
│       ├── erd.module.ts                   # NestJS feature module
│       ├── erd.types.ts                    # Canonical domain types & SchemaMutationOp union
│       ├── erd.schemas.ts                  # Zod request/response & 10 MB payload schemas
│       ├── erd-fs.ts                       # 0700/0600 atomic JSON read/write & path confinement
│       ├── erd-project.service.ts          # Isolated project CRUD, duplicate, deletion preview
│       ├── erd-schema.service.ts           # Canonical schema read, search, neighborhood, batch apply
│       ├── erd-validator.service.ts        # Schema quality rules (11 diagnostics + Tarjan SCC)
│       ├── erd-impact.service.ts           # Blast-radius analysis & structural Snapshot diff engine
│       ├── erd-diagram.service.ts          # Sub-diagram CRUD, domain auto-slicing (>120 tables)
│       ├── erd-snapshot.service.ts         # Named snapshots, diff, confirmation-gated restore
│       ├── erd-proposal.service.ts         # AI ChangeProposal staging, validation, atomic apply/reject
│       ├── erd-workspace-sync.service.ts   # Syncs read-only agent-workspace/ (AGENTS.md + slices)
│       ├── erd-projects.controller.ts      # /v1/erd/projects/* routes
│       ├── erd-schema.controller.ts        # /v1/erd/projects/:id/schema, search, diagnostics, diagrams
│       ├── erd-lifecycle.controller.ts     # /v1/erd/projects/:id/snapshots, import, export, proposals
│       └── codecs/
│           ├── dbml-parser.ts              # Zero-dep DBML parser with non-fatal skipped warnings
│           ├── sql-ddl-parser.ts           # Zero-dep standard SQL DDL parser with warnings
│           ├── schema-exporter.ts          # Portable SQL DDL, DBML, Markdown & JSON serializers
│           └── drawio-exporter.ts          # Standard .drawio mxGraph XML serializer (Crow's Foot)
└── test/
    └── erd/                                # Deterministic unit, integration & 1,000-table tests

packages/client/src/
├── erd-types.ts                            # Shared public TypeScript DTOs for ERD API
├── erd.ts                                  # Typed ERD HTTP client methods
├── browser.ts                              # Re-export ERD client methods & types
└── index.ts                                # Re-export ERD client methods & types

apps/speckit-acp/src/
├── protocol.ts                             # Extend WorkspaceKind = "project" | "group" | "erd"
├── projects.ts                             # Resolve erd:<projectId> via ?includeErd=true
└── test/
    └── erd-workspace.test.ts               # Verify erd workspace resolution & cwd isolation

apps/speckit-mcp/src/
├── erd-tools.ts                            # erd_get_summary, erd_search_schema, erd_get_table_neighborhood,
│                                           # erd_list_diagnostics, erd_propose_changes
├── server.ts                               # Register ERD MCP tools
└── test/
    └── erd-tools.test.ts                   # Deterministic MCP tool contract tests

apps/speckit-web/src/
├── routes.ts                               # Add #/erd & #/erd/:projectId route parsing/builders
├── app.tsx                                 # Wire ErdPage, ERD projects state & sidebar callbacks
├── components/
│   ├── shell/
│   │   └── app-side-nav.tsx                # Dedicated top-level "ERD Designer" sidebar section
│   └── erd/
│       ├── erd-page.tsx                    # Top-level ERD landing + 3-zone Astryx Layout workspace
│       ├── erd-top-bar.tsx                 # Sub-diagram selector, Canvas/Catalog toggle, Search, Undo/Redo, Import/Export
│       ├── erd-catalog-rail.tsx            # Left rail: Sub-Diagrams, Domains, virtualized 1,000-table Entity Tree
│       ├── erd-catalog-table.tsx           # High-density filterable 1,000-table Catalog Grid view
│       ├── erd-canvas.tsx                  # @xyflow/react draw.io-like canvas (virtualized, snap-to-grid, MiniMap)
│       ├── erd-table-node.tsx              # Memoized custom table node with semantic zoom & inline edit
│       ├── erd-domain-node.tsx             # Collapsible color-token Domain container node
│       ├── erd-note-node.tsx               # Freeform sticky note annotation node
│       ├── erd-crow-foot-edge.tsx          # Custom SVG Crow's Foot cardinality + solid/dashed edge
│       ├── erd-layout.ts                   # @dagrejs/dagre intra-domain layout + 2D domain shelf packer
│       ├── erd-svg-export.ts               # Deterministic SVG & offscreen Canvas PNG diagram exporter
│       ├── erd-table-inspector.tsx         # Right panel: Detail View (columns, keys, indexes, constraints, rels, DDL/DBML)
│       ├── erd-agent-panel.tsx             # Right panel: Project-isolated ACP chat, starters, context scope & entity links
│       ├── erd-proposal-review.tsx         # Human-reviewable AI ChangeProposal diff card & selective apply
│       ├── erd-diagnostics-panel.tsx       # Validation errors/warnings with click-to-jump navigation
│       ├── erd-snapshots-panel.tsx         # Named snapshots, structural diff viewer & confirmed restore
│       ├── erd-dialogs.tsx                 # New/Rename/Delete project, Import preview, Export & Blast-Radius dialogs
│       ├── use-erd-workspace.ts            # Project state, revision conflict handling & 50-step Undo/Redo hook
│       └── __tests__/                      # Component, canvas density, undo/redo & proposal flow tests
```

**Structure Decision**: Feature-colocated vertical slices inside the 5 existing workspace packages (`apps/speckit-rest`, `packages/client`, `apps/speckit-acp`, `apps/speckit-mcp`, `apps/speckit-web`) with zero new services or premature shared packages. Every file targets ~150–300 lines with clear Presentation (`speckit-web`) → Gateway/Tools (`speckit-acp`, `speckit-mcp`) → Domain & Storage (`speckit-rest`) boundaries.

## Complexity Tracking

> No Constitution violations were detected. All design choices strictly satisfy Principles I–VI without exceptions.
