# Implementation Plan: Domain-Scoped ERD Code View

**Branch**: `024-erd-code-domain-scope` | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/024-erd-code-domain-scope/spec.md`

## Summary

Align ERD **Code** view with **Diagram (Canvas)** view so that Code view defaults to and live-updates with the active domain or sub-diagram selected in the workspace header-top selector across all supported export formats (SQL DDL, DBML, JSON, Markdown, Draw.io XML). On the backend (`apps/speckit-erd`), introduce a deterministic, self-contained schema projection helper (`projectSchemaDocument`) applied uniformly to `GET /v1/erd/projects/:projectId/export` for both `diagramId` and `domainId` scopes (filtering tables, intra-scope relationships, referenced custom enums, domains, and namespaces; fixing empty-diagram fallback in Draw.io export; and generating sanitized scoped filenames). On the frontend (`apps/speckit-web`), default `ErdCodeView` to the active header-top diagram scope, synchronize client-side instant preview, Symbol Outline, Find-in-file, Copy, and Download with the scoped projection, guard rapid header-top switches against stale async responses, restrict partial-scope Code Edit mode to non-destructive merge semantics, and prompt before discarding unsaved edits on header-top domain switching.

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM via `tsconfig.base.json`), Node.js `>= 20` (`>= 22` for `apps/speckit-erd` SQLite)

**Primary Dependencies**: NestJS + Fastify 5 + Drizzle SQLite (`apps/speckit-erd`); React 19 + Vite 6 + Astryx (`@astryxdesign/core`) + `@speckit-studio/client` (`apps/speckit-web`)

**Storage**: Existing `apps/speckit-erd` SQLite via Drizzle (read-only for this feature; zero schema or migration changes)

**Testing**: Vitest 5 (`apps/speckit-erd/test/`, `apps/speckit-web/src/components/erd/__tests__/`) with deterministic in-memory SQLite and React SSR/DOM unit tests

**Target Platform**: Local & cloud Studio web application (modern desktop browsers) + Node.js HTTP backend service

**Project Type**: pnpm monorepo web application (dedicated ERD backend service + React SPA frontend + typed client SDK)

**Performance Goals**: Header-top domain switch re-renders scoped Code view, Symbol Outline, and scope indicator in `< 1s` for projects up to 1,000 tables (instant zero-flash client projection + single bounded export fetch)

**Constraints**: Pure offline design-first ERD workspace; zero new third-party dependencies; zero database migrations; strict API-key auth and sanitized export filenames; full WCAG AA accessibility via Astryx components/tokens

**Scale/Scope**: Projects up to 1,000+ tables and dozens of domains/sub-diagrams; touches `apps/speckit-erd` export projection + OpenAPI docs and `apps/speckit-web` ERD Code view / workspace hook / page confirmation guard

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified after Phase 1 design.*

| Principle | Pre-Design Gate | Post-Design Re-Check |
|---|---|---|
| **I. Spec-First & Contract-Driven Development** | PASS — Spec validated (`16/16` checklist passed). Existing `GET /v1/erd/projects/:projectId/export` contract evolves additively. | PASS — Contract documented in [contracts/erd-export-contract.md](./contracts/erd-export-contract.md); OpenAPI doc in `apps/speckit-erd/src/modules/meta/openapi.ts` will be updated to reflect `GET` + `format`/`domainId`/`diagramId` query params; error envelopes remain structured (`{ ok: false, error: { code, message } }`). |
| **II. Defense-in-Depth & Secure API-Key Boundaries** | PASS — No auth/CSRF/sandbox boundary changes; no subprocesses or filesystem path inputs added. | PASS — Existing API-key auth and format validation retained; scope slugs in generated filenames are strictly sanitized to `[a-z0-9-]` (max 48 chars) to prevent path/header injection. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | PASS — Deterministic Vitest suites planned for both backend export projection and frontend Code view before implementation. | PASS — Red-green-refactor unit/integration tests cover single-domain, multi-domain, custom, empty, `all`-mode, cross-domain FK omission, enum reference filtering, stale-switch guards, safe `merge`-only subset edit, and unsaved-edit switch confirmation. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | PASS — No DB migrations or destructive persistence operations introduced. | PASS — Strengthens human-gating: blocks destructive full-schema `replace` from partial domain snippets and prompts before discarding unsaved code edits when switching header-top domains. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | PASS — Small focused projection helpers without premature shared packages; Astryx UI components & design tokens only. | PASS — Backend projection isolated in ~70-line `schema-projection.ts`; client preview/scope helpers in `erd-code-utils.ts`; Astryx `Badge`, `Selector`, `EmptyState`, `Button`, `Dialog` used with semantic labels and keyboard support. No new dependencies. |
| **VI. Observability, Auditability & Bounded Execution** | PASS — Existing bounded Fastify request handling preserved; async UI fetches cancelled on unmount/switch. | PASS — Sequence guards in both `useErdWorkspace.loadDiagram` and `ErdCodeView` prevent stale in-flight responses from clobbering active state. |

**Gate Result**: ALL GATES PASS (0 unjustified violations).

## Project Structure

### Documentation (this feature)

```text
specs/024-erd-code-domain-scope/
├── plan.md                                 # This file (/speckit-plan output)
├── research.md                             # Phase 0 research & design decisions
├── data-model.md                           # Phase 1 derived projection & UI state model
├── quickstart.md                           # Phase 1 end-to-end validation guide
├── contracts/
│   └── erd-export-contract.md              # Phase 1 HTTP export & UI helper contracts
├── checklists/
│   └── requirements.md                     # Spec quality validation checklist
└── tasks.md                                # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-erd/
├── src/modules/
│   ├── erd/
│   │   ├── codecs/
│   │   │   ├── schema-projection.ts        # NEW: deterministic diagram/domain projection, enum ref matching, safe filename slug
│   │   │   ├── schema-exporter.ts          # EXISTING: consumes projected CanonicalSchemaDocument (SQL, DBML, Markdown)
│   │   │   └── drawio-exporter.ts          # UPDATE: preserve empty diagram (nodes.length === 0) instead of falling back to all tables
│   │   └── erd-schema.service.ts           # UPDATE: apply projectSchemaDocument for diagramId/domainId across all 5 formats + scoped filenames
│   └── meta/
│       └── openapi.ts                      # UPDATE: document GET /v1/erd/projects/{projectId}/export query params & response
└── test/
    └── erd-scoped-export.test.ts           # NEW: deterministic integration tests for all formats, domains, custom/empty diagrams, enums, FKs

apps/speckit-web/
└── src/components/erd/
    ├── erd-code-utils.ts                   # UPDATE: add projectSchemaForDiagram, sanitizeScopeSlug, formatScopedExportFilename, describeCodeScope
    ├── erd-code-view.tsx                   # UPDATE: default scope="diagram", header-top reset, stale-response guard, empty domain state, scoped outline/search/copy/download, merge-only subset edit, onDirtyChange
    ├── erd-page.tsx                        # UPDATE: track isCodeDirty, guard header-top/catalog diagram switching with confirmation Dialog
    ├── use-erd-workspace.ts                # UPDATE: add monotonic sequence guard to loadDiagram for rapid header-top switching
    └── __tests__/
        └── erd-code-view.test.tsx          # UPDATE: add unit & render tests covering domain scoping, empty domain, outline, filename, safe edit, and dirty switch guard
```

**Structure Decision**: Reuse the existing feature-colocated monorepo layout (`apps/speckit-erd` for authoritative schema export projection and `apps/speckit-web/src/components/erd` for ERD workspace UI). No changes to `packages/client` are required because `exportErdSchema` already accepts `{ format, domainId?, diagramId? }`. Writing the small ~70-line projection utility in both `apps/speckit-erd` and `apps/speckit-web` avoids introducing a premature workspace package while maintaining instant zero-flash client preview and authoritative server parity.

## Complexity Tracking

No Constitution Check violations exist; no complexity exemptions are required.
