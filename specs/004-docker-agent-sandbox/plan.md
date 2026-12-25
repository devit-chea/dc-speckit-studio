# Implementation Plan: Docker Agent Teams & Sandboxed Agent Sessions

**Branch**: `004-docker-agent-sandbox` (spec dir; git is still on `main`) | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/004-docker-agent-sandbox/spec.md`

## Summary

There are two independent capabilities. Each rides on existing machinery.

1. **SDD Team (US1, US4).**
   - Docker Agent already speaks ACP over stdio (`docker agent serve acp <yaml|oci-ref>`), so the team is **one more `AgentSpec`** with a bundled `teams/sdd-team.yaml`: a lead plus six members, named models and fallbacks.
   - New code is small:
     - an availability **probe** (`docker` on PATH isn't enough)
     - `--session-db` under Studio state
     - web attribution of the member currently working, derived from `transfer_task`
   - Sharing and pinning go through the existing agents file with OCI references.
2. **Sandboxes (US2, US3, US5).**
   - A new `SandboxConnector` runs `sbx create`, then `sbx exec -i`, and uses the child's stdio as the ACP stream. That keeps the same `AgentLink` contract.
   - Supporting pieces:
     - **project-scoped session tokens**, revocable and in memory, with a route allow-list in speckit-rest
     - a read-only mounted `speckit-mcp` bundle reached over `host.docker.internal`
     - **per-project sandbox settings** (default on/off, mode, deny list, sandbox jobs)
     - per-sandbox `--deny-network`
     - **clone-mode export** to a new git branch
     - an **orphan reaper**
     - a `SandboxExecutor` for verify and workflow jobs
   - Studio never falls back to unsandboxed execution, and never changes the user's global sbx policy.

Nine hands-on spikes (quickstart §0) gate the parts the docs don't confirm. **S1** (ACP through `sbx exec -i`) gates all of US2 and US3.

## Technical Context

| Item | Value |
|---|---|
| **Language/Version** | TypeScript 5.9. Node ≥ 22 (gateway), ≥ 20 (rest). React 19 + Vite 6 (web) |
| **Primary Dependencies** | Existing: Fastify 5, `@agentclientprotocol/sdk` 2.12.0, better-sqlite3 + drizzle-orm 0.45, `@astryxdesign/core`. External CLIs, **optional and detected, never installed by Studio**: `docker agent` ≥ v1.152 (or `docker-agent`), `sbx` ≥ v0.54, `git`. **No new npm dependencies** (`pnpm deploy` is built in) |
| **Storage** | Gateway SQLite: migration `0001_session_sandbox` (7 nullable columns plus an index, with a down script). REST `projects.json`: optional `settings` field. Session tokens are in memory only. Docker Agent session DB under `<stateDir>/docker-agent/` |
| **Testing** | Vitest 5. New fixture `fake-sbx.mjs` (via `SPECKIT_SBX_BIN`) composes with the existing `fake-agent.mjs` and `fake-specify.mjs`. Real Docker is covered only by manual quickstart §0, §2–§6 |
| **Target Platform** | Local loopback services. Sandboxes need macOS 14+ on Apple silicon, Windows 11, or Ubuntu 24.04+ with KVM (sbx requirement). The team works wherever Docker Agent runs |
| **Project Type** | pnpm monorepo: web + gateway + REST |
| **Performance Goals** | Sandbox ready ≤ 30 s more than unsandboxed (SC-005); the start deadline is 60 s. Probes ≤ 5 s, cached. Reaper every 10 min |
| **Constraints** | No unsandboxed fallback (FR-010). No changes to the global sbx policy (R10). Never pass the user's token into a sandbox (FR-013). Never log tokens or stderr containing env. Argv arrays only, never shell strings, for `sbx` and `git` |
| **Scale/Scope** | ≤ 8 live sessions (existing cap). ≤ 100 live session tokens. ≤ 50 deny entries per project |

## Constitution Check

*GATE: must pass before Phase 0 research, and is re-checked after Phase 1 design.*

`.specify/memory/constitution.md` is still the unfilled template, so the gates come from the user's global rules (`~/.claude/CLAUDE.md`, "SWE 2.0"), as in features 002 and 003.

| Gate | Status | Notes |
|---|---|---|
| Spec-first with acceptance criteria | ✅ | spec.md with Q1 and Q2 resolved |
| Tests ship with the change; failing test first; no weakened tests | ✅ | fake-sbx lets every gateway and REST path be tested deterministically. Existing tests stay unchanged (SC-007) |
| Validate all input, including agent and CLI output | ✅ | Settings and branch names validated server-side. `sbx … --json` output is parsed with shape checks (unknown shape means `unknown`, not a crash) |
| Least privilege for agents; no secrets in context | ✅ | Sandboxed agents get a project-scoped, 24 h, revocable token with a route allow-list. The user's token and model keys never enter the VM (sbx credential proxy) |
| No irreversible operations without human confirmation | ✅ | Deleting with unexported changes needs `discard=true`, which the UI confirms. Export never overwrites a branch. The migration is reviewed and run by a human (§11) |
| No silent error swallowing; structured errors | ✅ | Every sbx/git failure maps to a coded error with redacted `stderrTail`. The reaper logs each action |
| Migrations reversible | ✅ | `0001_session_sandbox.down.sql` |
| Files ~300 lines; group by feature | ⚠️ Watch | `session.ts` (563) and `sdd.ts` (1,144) are already large. New logic goes in new folders: gateway `src/sandbox/`, rest `src/sandbox/` and `src/session-tokens.ts`. `session.ts` gets only connector-options wiring (≤ 15 lines) |
| Minimal scope, no speculative abstraction | ✅ | Team overrides reuse the agents file. No team editor UI. Session tokens only for sandboxed sessions. No cloud sandboxes |
| Accessibility | ✅ | The toggle is an Astryx `Switch` with a label. The badge uses text ("Sandboxed · clone"), not color alone. The export dialog has a labelled field with inline errors |
| Dependency audit | ✅ | No new packages. External CLIs are checked by version |

**Post-design re-check**: passes. All API changes are additive (contracts/). One gap is flagged below: FR-024 for adding team references.

## Project Structure

### Documentation (this feature)

```text
specs/004-docker-agent-sandbox/
├── plan.md                 # This file
├── research.md             # Phase 0 (R1–R15)
├── data-model.md           # Phase 1
├── quickstart.md           # Phase 1 (§0 spikes S1–S9)
├── contracts/
│   ├── gateway-sandbox-api.md
│   └── rest-session-tokens-settings-api.md
├── checklists/requirements.md
└── tasks.md                # Phase 2 (/speckit-tasks)
```

### Source Code (repository root)

```text
apps/speckit-rest/src/
├── session-tokens.ts        # NEW: in-memory store (hash, TTL, projectId), issue/revoke routes
├── auth.ts                  # CHANGED: resolve session tokens; route allow-list guard (deny by default)
├── project-settings.ts      # NEW: validate + GET/PATCH /v1/projects/:projectId/settings
├── projects.ts              # CHANGED: optional `settings` on records (additive persistence)
├── sandbox/
│   ├── sbx-cli.ts           # NEW: typed execFile wrapper for sbx (create/exec/rm/ls/policy), SPECKIT_SBX_BIN
│   └── sandbox-executor.ts  # NEW: run a RunOptions inside a throwaway sandbox; timeout/cancel/cleanup
├── runner.ts / verify.ts / sdd.ts  # CHANGED: choose executor by project settings (small call-site changes)
├── jobs.ts / audit.ts       # CHANGED: `sandboxed` on job meta and audit entries
├── openapi.ts               # CHANGED: document the new routes
└── test/ fixtures/fake-sbx.mjs, session-tokens.test.ts, project-settings.test.ts, sandbox-executor.test.ts

apps/speckit-acp/
├── teams/sdd-team.yaml      # NEW: lead + 6 members, models, fallbacks, toolsets
├── sandbox-kit/             # NEW: sbx mixin kit (Node 22 + claude-agent-acp), per spike S4
├── src/agents.ts            # CHANGED: probe + sandbox fields, sdd-team default, canSandbox, cached probes
├── src/sandbox/
│   ├── sbx-cli.ts           # NEW: gateway copy of the typed sbx wrapper (no shared package; see Complexity)
│   ├── sandbox-connector.ts # NEW: AgentConnector: preflight → create → allow REST → exec -i → dispose
│   ├── runtime-status.ts    # NEW: GET /v1/acp/sandbox data (installed, signed in, global preset)
│   ├── branch-export.ts     # NEW: validate name, start, commit-in-clone, host fetch to new branch
│   └── reaper.ts            # NEW: startup + 10-min orphan cleanup
├── src/rest-tokens.ts       # NEW: issue/revoke session tokens via speckit-rest
├── src/session.ts           # CHANGED: connector receives { sandbox } options; sandbox_status events
├── src/sessions.ts          # CHANGED: sandboxed create/close/delete, export, sandbox MCP entry
├── src/server.ts            # CHANGED: sandbox body field, /sandbox, /export, delete ?discard
├── src/protocol.ts          # CHANGED: SessionSummary.sandbox, sandbox_status event
├── src/projects.ts          # CHANGED: resolver returns project settings
├── src/config.ts            # CHANGED: SPECKIT_SBX_BIN, SPECKIT_MCP_SANDBOX_DIR, reaper interval
├── src/registry/schema.ts + drizzle/0001_session_sandbox(.down).sql   # CHANGED/NEW
└── test/ fixtures/fake-sbx.mjs, sandbox-connector.test.ts, branch-export.test.ts, reaper.test.ts, agents.test.ts

apps/speckit-mcp/            # CHANGED: `deploy:sandbox` script → pnpm deploy --prod to a bundle dir

apps/speckit-web/src/
├── acp/types.ts, gateway-client.ts         # CHANGED: canSandbox, sandbox, getSandboxRuntime, exportBranch, delete discard
├── acp/transcript.ts (+test)               # CHANGED: memberName from transfer_task / _meta
├── api.ts                                  # CHANGED: get/patch project settings
├── components/agent/agent-composer.tsx     # CHANGED: "Run in sandbox" switch + mode selector
├── components/agent/sandbox-badge.tsx      # NEW: text badge used in session-list + nav items
├── components/agent/export-branch-dialog.tsx # NEW
├── components/agent/session-list.tsx, shell/project-session-nav-items.tsx # CHANGED: badge; delete confirm
└── components/sandbox-settings-panel.tsx   # NEW: per-project defaults, deny list, sandbox jobs

docs/                        # CHANGED: security.md (sandbox + session tokens), configuration.md (new env vars)
apps/speckit-acp/README.md   # CHANGED: Security model (credentials bullet), sandbox section
```

**Structure Decision**: keep the monorepo layout.

- Sandbox logic lives in a `sandbox/` folder in each backend app. Existing large files only get wiring.
- The `sbx` wrapper is duplicated in the gateway and REST rather than shared (see Complexity Tracking).

## Implementation Notes (order of work)

0. **Spikes S1–S9** (quickstart §0). Record the results in research.md. **If S1 fails, stop US2 and US3 and report.** US1 and the REST token work can proceed anyway.
1. **US1 SDD Team**, test-first: probe in `agents.ts`, `sdd-team.yaml`, `--session-db`, transcript `memberName`. This is shippable alone.
2. **REST foundation**, test-first: session tokens plus allow-list, project settings, OpenAPI.
3. **US2 sandboxed sessions**: fake-sbx, `SandboxConnector`, runtime status, migration (human-reviewed), mcp bundle, web toggle, badge and settings panel.
4. **US3 clone mode**: branch export, delete guard, reaper.
5. **US4**: docs and a quickstart example only (agents file plus OCI reference). No code beyond US1.
6. **US5 sandboxed jobs**: `SandboxExecutor`, scoped by spike S9.
7. **Docs**: security.md, configuration.md, gateway README (fix the "harness can see the caller's token" bullet for sandboxed sessions).

**Rollback plan**:

- Everything is opt-in and additive. With the sandbox off and no `sdd-team` selected, behavior is identical to today.
- Reverting the code leaves the 7 nullable columns, which older code ignores. The `down.sql` drops them if needed.
- `projects.json` `settings` is ignored by older code.
- Run `sbx rm` on any `speckit-*` sandboxes after a revert.

## Flagged for the user

1. **FR-024 gap.** Adding a shared team by registry reference (US4) is done through the **agents file**, not through the API or dashboard, in v1. A team-management UI would be its own feature. Accept, or should I add a small gateway endpoint plus UI?
2. **Network default (Q1) depends on your machine-wide sbx policy.** Studio won't change it.
   - With `sbx policy init allow-all`, the spec's default holds.
   - With `balanced`, sessions are stricter and show a warning.
3. **US1 AC5 (visible model fallback)** may not be possible: Docker Agent doesn't document a fallback event. If spike S3 finds none, AC5 becomes "falls back without failing the turn".
4. **US5 scope depends on spike S9.** If `specify` can't run inside a sandbox, sandbox jobs cover verify only, and workflow runs fail clearly.
5. **Session tokens enter the VM.** Hardening (an sbx host-side MCP, so the token stays on the host) is a follow-up (R8). So is moving unsandboxed sessions to session tokens.
6. **Your `sbx` login has expired** (`invalid_grant` on 2026-11-29). Run `sbx login` before the spikes.

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| `sbx` wrapper duplicated in gateway and REST (~80 lines each) | Both apps need it, and they share no runtime package today | A new shared workspace package for one small wrapper is a speculative abstraction. Revisit if a third consumer appears (§8.3, "write it twice") |
| New `session` token scope beside read/write/admin | The spec requires project-limited, revocable agent access (FR-013), and the existing scopes are risk levels, not resource limits | Reusing `write` would let a sandboxed agent touch every project and the host folder browser |
