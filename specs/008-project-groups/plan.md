# Implementation Plan: Project Groups (Virtual Monorepo Workspaces)

**Branch**: `008-project-groups` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-project-groups/spec.md`

## Summary

Project Groups introduce Studio-managed virtual monorepo workspaces backed by real directories inside Spec Kit Studio's local state directory (`<groupsDir>/<groupId>`, defaulting to `<stateDir>/groups/<groupId>` alongside `projects.json` and `groups.json`, and co-locatable with `sessions.db`). Each group root holds Studio-managed subdirectory symlinks to any local project folders (both already-registered Spec Kit projects and plain directories without `.specify/`), allowing host-mode coding agents to read, edit, and coordinate work across multiple repositories from a single working directory without moving or copying files.

Both levels support `.specify` independently: a group root starts without `.specify` and can be initialized on demand (or via an optional creation toggle) using Spec Kit's standard `specify init --here --force --non-interactive --ignore-agent-tools` workflow, unlocking full SDD/Focus Workspace views scoped to the group root while keeping each member project's own `.specify` workspace separate. In the sidebar, grouped projects appear under their group(s) and are hidden from the top-level ungrouped Projects list. Docker Sandbox execution is unsupported for groups in v1 and fails closed at every layer (UI, REST settings, and ACP gateway).

## Technical Context

**Language/Version**: TypeScript 5.9 (strict ESM, `tsconfig.base.json`), Node.js `>= 20` (`>= 22` for `apps/speckit-acp`)

**Primary Dependencies**: Fastify 5 (`apps/speckit-rest`, `apps/speckit-acp`), Drizzle ORM + `better-sqlite3` (`apps/speckit-acp`), `@modelcontextprotocol/sdk` (`apps/speckit-mcp`), React 19 + Vite 6 + `@astryxdesign/core` (`apps/speckit-web`), zero-dependency browser/Node REST client (`packages/client`)

**Storage**:
- `apps/speckit-rest`: Atomic `0600` JSON store `<stateDir>/groups.json` + owner-only `0700` managed group workspace folders `<groupsDir>/<groupId>` (default `<stateDir>/groups/<groupId>`).
- `apps/speckit-acp`: Additive Drizzle migration `0004_group_sessions.sql` (+ `.down.sql`) adding `workspace_kind` (`"project" | "group"`) to `agent_sessions` in `<stateDir>/sessions.db`.

**Testing**: Vitest 5 across all workspace packages using in-memory SQLite, temporary filesystem directories, and local fixtures (`apps/speckit-rest/test/fixtures/fake-specify.mjs`, `apps/speckit-acp/test/fixtures/fake-agent.mjs`), plus `apps/speckit-rest/test/drift.test.ts`

**Target Platform**: Localhost macOS & Linux developer workstations (primary); explicit error handling (`422 symlink_not_permitted`) on platforms with restricted symlink permissions

**Project Type**: pnpm monorepo (REST API service, ACP agent gateway, MCP server, typed SDK, React web dashboard)

**Performance Goals**: Group listing & live member link health check (`lstat`/`stat`/`access`) `< 50ms` for up to 50 members; group creation & member linking `< 100ms`; group `.specify` initialization bounded by `config.timeoutMs` (default 120s)

**Constraints**: Loopback-only binding, strict symlink allowlist confinement (no arbitrary symlinks, no ancestor/nested-group cycles), fail-closed sandbox rejection (`422 sandbox_unsupported_for_group`), explicit confirmation on group deletion (`confirm: true`), zero destructive operations on external linked targets, WCAG AA accessible Astryx UI

**Scale/Scope**: Local developer studio managing up to ~50 groups and up to 100 linked members per group across 5 workspace packages (`speckit-rest`, `speckit-acp`, `speckit-mcp`, `packages/client`, `speckit-web`)

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-evaluated after Phase 1 design.*

| Principle | Gate Requirement | Pre-Design Status | Post-Design Verification |
| --- | --- | --- | --- |
| **I. Spec-First & Contract-Driven Development** | Complete spec, explicit REST/OpenAPI/ACP/UI contracts, additive evolution, structured error envelopes (`{ error: { code, message, details? } }`). | PASS — `spec.md` ratified (16/16 checklist passed, 0 open clarifications). | PASS — Explicit contracts in `contracts/groups-rest-api.md`, `contracts/groups-acp-and-ui.md`, `data-model.md`; OpenAPI (`apps/speckit-rest/src/openapi.ts`) and `@speckit-studio/client` updates planned before code; `GET /v1/projects` and `SessionSummary` evolve additively. |
| **II. Localhost Defense-in-Depth & Least Privilege (NON-NEGOTIABLE)** | Loopback bind, validated inputs, `shell: false` discrete `argv`, confined paths/symlinks, fail-closed sandbox, no secret leakage. | PASS (with deliberate allowlisted symlink design note — see Complexity Tracking). | PASS — Strict alias regex + reserved denylist, cycle/ancestor/nested-group rejection, `.specify/` & `specs/` remain strict non-symlink (`assertNoSymlinkPath`), `specify init` invoked via `runProcess` (`shell: false`, discrete `argv`, scrubbed env, no trust flags), `session` tokens denied `/v1/groups*` by default, sandbox requests on groups fail closed with `422 sandbox_unsupported_for_group` at UI + REST + ACP. |
| **III. Test-First Verification (NON-NEGOTIABLE)** | Deterministic red-green-refactor unit & integration tests using in-memory DBs and local fixtures (`fake-specify.mjs`, `fake-agent.mjs`), plus `drift.test.ts`. | PASS — Plan requires test-first coverage for all scenarios. | PASS — Deterministic verification matrices `T1–T11`, `A1–A4`, `W1–W5` defined in contracts using `fake-specify.mjs`, `fake-agent.mjs`, temp dirs, and in-memory SQLite; `init` stays in `EXCLUDED_COMMANDS` keeping `drift.test.ts` green. |
| **IV. Reversible Persistence & Human-Gated Irreversible Actions** | Parameterized Drizzle queries with explicit columns, reversible `.down.sql`, `0600`/`0700` atomic state writes, explicit `confirm: true` on destructive actions. | PASS — Group deletion requires confirmation and never deletes external targets. | PASS — `groups.json` written atomically (`0600`), `<groupsDir>/<id>` mode `0700`, `0004_group_sessions.sql` paired with `0004_group_sessions.down.sql`, `DELETE /v1/groups/:id` requires `confirm: true` with pre-delete preview (`GET .../deletion-preview`), symlinks unlinked individually before `fs.rm`, real non-symlink entries never recursively deleted on unlink. |
| **V. Cohesive, Minimal Architecture & Accessible UI** | Small feature-oriented modules (~300 lines), clear UI → Domain → Data layers, no premature shared packages, 100% Astryx components/tokens, WCAG AA accessibility. | PASS — No new packages or dependencies required. | PASS — Zero new third-party dependencies; `speckit-rest` owns group Data/IO, `speckit-acp` resolves groups via `RestProjectResolver`, `speckit-web` reuses Astryx primitives + existing `FolderBrowser`/`SpecsEditorPanel`/`ProjectFocusPage`/`AgentChatPage`, health states always pair semantic indicator + text. |
| **VI. Observability, Auditability & Bounded Execution** | Structured JSONL audit logging for security-relevant ops without secrets, explicit timeouts & output caps, cleanup on error/cancel. | PASS — Audit metadata extension planned. | PASS — `RequestAuditMeta` extended with `group` and `action` for all group lifecycle/member/init routes; `specify init` enforces `config.timeoutMs`, `config.maxOutputBytes`, and per-group `KeyedMutex`. |

**Gate Decision**: **PASS** (no unjustified violations; see Complexity Tracking for the explicit allowlisted symlink boundary design).

## Project Structure

### Documentation (this feature)

```text
specs/008-project-groups/
├── spec.md                              # Feature specification (validated)
├── plan.md                              # This file (/speckit-plan output)
├── research.md                          # Phase 0 architectural decisions (R1–R6)
├── data-model.md                        # Phase 1 storage, entities, health states & migration 0004
├── quickstart.md                        # Phase 1 end-to-end validation guide
├── checklists/
│   └── requirements.md                  # Spec quality checklist (16/16 passed)
├── contracts/
│   ├── groups-rest-api.md               # REST API, Client SDK, MCP tools & T1–T11 matrix
│   └── groups-acp-and-ui.md             # ACP gateway, Web routes/UI & A1–A4, W1–W5 matrices
└── tasks.md                             # Phase 2 output (/speckit-tasks — not created here)
```

### Source Code (repository root)

```text
apps/speckit-rest/
├── src/
│   ├── groups.ts                        # NEW: GroupRegistry, symlink validation/cycles, health checks, safe unlink/delete
│   ├── groups-routes.ts                 # NEW: /v1/groups* Fastify routes + audit metadata
│   ├── groups-init.ts                   # NEW: Bounded `specify init` runner for group roots (shell: false)
│   ├── config.ts                        # MODIFY: Add optional `groupsDir` (`SPECKIT_REST_GROUPS_DIR`)
│   ├── cli.ts                           # MODIFY: Add `--groups-dir` flag, default `<stateDir>/groups`
│   ├── projects.ts                      # MODIFY: Attach GroupRegistry for ID collision checks, `groupIds`, `.specify` group & member resolution, `isInsideRoots`
│   ├── project-settings.ts              # MODIFY: Reject enabling sandbox settings for groups (`422 sandbox_unsupported_for_group`)
│   ├── audit.ts                         # MODIFY: Extend `RequestAuditMeta` with optional `group` & `action`
│   ├── server.ts                        # MODIFY: Instantiate GroupRegistry & register `/v1/groups*` routes
│   └── openapi.ts                       # MODIFY: Add `/v1/groups*` OpenAPI paths & component schemas
└── test/
    ├── groups.test.ts                   # NEW: Unit + HTTP integration tests (T1–T10)
    └── fixtures/
        └── fake-specify.mjs             # MODIFY: Support deterministic `init` test mode (success/fail/timeout)

apps/speckit-acp/
├── drizzle/
│   ├── 0004_group_sessions.sql          # NEW: Add `workspace_kind` column to `agent_sessions`
│   ├── 0004_group_sessions.down.sql     # NEW: Reversible rollback script
│   └── meta/                            # MODIFY: Drizzle migration journal & snapshot
├── src/
│   ├── projects.ts                      # MODIFY: `RestProjectResolver` fetches `/v1/projects` + `/v1/groups`, adds `kind: "project" | "group"`
│   ├── protocol.ts                      # MODIFY: Add `WorkspaceKind` and `workspaceKind` on `SessionSummary`
│   ├── registry/
│   │   ├── schema.ts                    # MODIFY: Add `workspaceKind` column on `agentSessions`
│   │   └── session-registry.ts          # MODIFY: Persist/select `workspaceKind` explicitly
│   ├── sessions.ts                      # MODIFY: Propagate `workspaceKind` on create/summary/reopen
│   └── server.ts                        # MODIFY: Fail closed with `422 sandbox_unsupported_for_group` when `kind === "group"` & `sandbox` set
└── test/
    └── group-sessions.test.ts           # NEW: Deterministic gateway & migration tests (A1–A4)

packages/client/
└── src/
    ├── types.ts                         # MODIFY: Add `GroupInfo`, `GroupMemberInfo`, `GroupMemberHealth`, `GroupDeletionPreview`, additive `ProjectInfo.groupIds`
    └── browser.ts                       # MODIFY: Add typed group CRUD, member link/update/repair/unlink, preview & init methods

apps/speckit-mcp/
├── src/
│   └── server.ts                        # MODIFY: Add `speckit_*_group*` read & write MCP tools (write tools omitted in readonly)
└── test/
    └── groups-mcp.test.ts               # NEW: MCP group tools unit tests (normal + readonly)

apps/speckit-web/
├── src/
│   ├── routes.ts                        # MODIFY: Add `#/groups/:groupId*` & `#/groups/:groupId/focus` routes
│   ├── routes.test.ts                   # MODIFY: Add group route parsing/building tests (W1)
│   ├── app.tsx                          # MODIFY: Load groups alongside projects, wire group routes, command palette & focus workspace
│   ├── acp/
│   │   ├── types.ts                     # MODIFY: Add `workspaceKind` on `SessionSummary`
│   │   └── sandbox-options.ts           # MODIFY: Add `isGroup` fail-closed disabled state + reason (W2)
│   └── components/
│       ├── groups/                      # NEW: Cohesive feature directory for Project Groups UI
│       │   ├── group-page.tsx           # Group detail page (Agent / Members / optional SDD sections)
│       │   ├── group-members-panel.tsx  # Member list, health badges, repair/relink/unlink, group `.specify` init CTA
│       │   ├── create-group-dialog.tsx  # Create group modal + optional `.specify` init toggle
│       │   ├── link-member-dialog.tsx   # Link folder/project modal reusing FolderBrowser + alias validation
│       │   ├── delete-group-dialog.tsx  # Deletion preview + explicit confirm modal
│       │   └── group-nav-item.tsx       # Collapsible sidebar group item + nested sessions & members
│       └── shell/
│           └── app-side-nav.tsx         # MODIFY: Add Groups section & hide grouped projects from ungrouped Projects list (W3)
└── test/ (or co-located *.test.tsx)
    ├── sandbox-options.test.ts          # MODIFY/NEW: Group sandbox disabled state (W2)
    └── groups-ui.test.tsx               # NEW: Sidebar visibility, health badges, init CTA & delete dialog (W3–W5)

docs/
├── configuration.md                     # MODIFY: Document `--groups-dir` / `SPECKIT_REST_GROUPS_DIR`
├── security.md                          # MODIFY: Document allowlisted group-member symlink boundary & fail-closed group sandbox
└── api-reference.md                     # MODIFY: Document `/v1/groups*` endpoints
```

**Structure Decision**: Extend the existing pnpm monorepo cleanly across its 5 established packages without adding new workspace packages or third-party dependencies. New code is isolated in feature-focused modules (~150–300 lines each): `groups.ts` / `groups-routes.ts` / `groups-init.ts` in `apps/speckit-rest`, and `components/groups/` in `apps/speckit-web`.

## Complexity Tracking

| Consideration | Why Needed | Simpler Alternative Rejected Because |
| --- | --- | --- |
| **Allowlisted direct child symlinks inside managed group root** (Constitution Principle II boundary refinement) | The feature's core requirement is a virtual monorepo workspace where a host agent operating in `<groupRoot>` can read and edit multiple real repositories in place via subdirectory symlinks without copying files or breaking git state. | Copying or syncing repositories into `<groupRoot>` would corrupt git workflows, duplicate disk storage, and violate user expectations. Security is preserved by strictly allowlisting only Studio-managed direct child symlinks to validated non-cyclic member targets, keeping `.specify/` and `specs/` strictly non-symlink (`assertNoSymlinkPath`), rejecting unregistered symlinks in `speckit-rest` APIs, and failing closed on sandbox mode in v1. |
| **Group-member `.specify` resolution via `ProjectRegistry` (`source: "group-member"`)** | Allows users to link an unregistered local repository that owns `.specify/` directly into a group and open its independent Spec Kit workspace without leaking it into the standalone ungrouped Projects list. | Duplicating all ~30 SDD/workspace/Focus routes under `/v1/groups/:groupId/members/:alias/...` would double surface area and diverge from single-project SDD behavior; auto-registering into `projects.json` would violate FR-004 when unlinked. |
