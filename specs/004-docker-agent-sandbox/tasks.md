---

description: "Task list for feature 004: Docker Agent teams & sandboxed agent sessions"
---

# Tasks: Docker Agent Teams & Sandboxed Agent Sessions

**Input**: Design documents from `/specs/004-docker-agent-sandbox/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R15), data-model.md, contracts/gateway-sandbox-api.md, contracts/rest-session-tokens-settings-api.md, quickstart.md

**Tests**: Included. The plan's Constitution Check (the user's global SWE 2.0 rules) requires failing tests first. Within each story, write the tests, watch them fail, then implement. Existing tests must stay unchanged (SC-007).

**Organization**: Tasks are grouped by user story, so each story can be built and verified on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on incomplete tasks)
- **[Story]**: US1–US5 map to spec.md user stories 1–5
- Field constraints are cited as `data-model.md §N Entity.field` and are not restated
- "Gateway contract" = `contracts/gateway-sandbox-api.md`; "REST contract" = `contracts/rest-session-tokens-settings-api.md`

## Path Conventions

- Gateway: `apps/speckit-acp/src/`, tests in `apps/speckit-acp/test/`
- REST: `apps/speckit-rest/src/`, tests in `apps/speckit-rest/test/`
- Web: `apps/speckit-web/src/`, tests co-located as `*.test.ts`
- MCP: `apps/speckit-mcp/`

---

## Phase 1: Setup (spikes, run against the real tools)

**Purpose**: Settle the unknowns the design depends on (quickstart.md §0). Record each result in `specs/004-docker-agent-sandbox/research.md` under the research item named. Do the prerequisites first: `sbx login`, then `sbx policy init allow-all`. Delete every spike sandbox afterwards (`sbx rm --force`).

- [X] T001 Spike S1 (**gates US2 and US3**): create a sandbox, pipe one ACP `initialize` line into `sbx exec -i <name> claude-agent-acp`, and check that stdout is byte-clean, stderr is separate, and EOF and exit codes pass through. Record the result in research.md R6. If it fails, stop US2 and US3 and report to the user.
- [X] T002 [P] Spike S2: run the SDD Team prototype (copy of the planned `teams/sdd-team.yaml`) through `docker agent serve acp`. Check whether client-passed `mcpServers` reach sub-agents. Record in research.md R4, including which fallback was chosen.
- [X] T003 [P] Spike S3: capture `session/update` traffic during a `transfer_task` and during a model fallback. Record the transfer tool-call shape, any `_meta` agent name, and any fallback signal in research.md R5.
- [X] T004 [P] Spike S4: build `apps/speckit-acp/sandbox-kit/` as an sbx mixin kit that installs Node 22 and `@agentclientprotocol/claude-agent-acp`. Verify both inside `sbx create claude --kit ./apps/speckit-acp/sandbox-kit .`. Record in research.md R7, using the template fallback if `--kit` doesn't work.
- [X] T005 [P] Spike S5: from inside a sandbox, `curl http://host.docker.internal:8765/healthz` after running `sbx policy allow network --sandbox <n> localhost:8765`. Record in research.md R8.
- [X] T006 [P] Spike S6: record the `sbx policy ls --json` shape, and whether a per-sandbox allow widens `balanced`, in research.md R10.
- [X] T007 [P] Spike S7: clone-mode round trip. Commit inside the VM, then on the host run `git fetch sandbox-<n> HEAD:refs/heads/spike`. Record the clone path inside the VM in research.md R11.
- [X] T008 [P] Spike S8: record the `sbx ls --json` field names (name, status, workspace) in research.md R12.
- [X] T009 [P] Spike S9: run `sbx create shell .` then `sbx exec <n> sh -c 'node -v; pnpm -v; bash --version; specify --version'`. Record the US5 scope decision (verify only, or verify plus workflow) in research.md R13.

**Checkpoint**: research.md has no open SPIKE items. US1 may start now. US2 and US3 need T001 to pass.

---

## Phase 2: Foundational (blocking prerequisites for US2, US3 and US5)

**Purpose**: sbx wrappers, test fixtures, session tokens, project settings, gateway config and the registry migration. US1 does **not** depend on this phase.

### Fixtures and wrappers

- [X] T010 [P] Create `apps/speckit-acp/test/fixtures/fake-sbx.mjs`. It implements `version`, `create` (with `--name`, `--clone`, `--deny-network`, `--kit`, workspace args), `exec [-i] [-w] [-e]` (spawns the target locally, passing stdio through), `ls --json`, `stop`, `rm --force`, `policy ls --json` and `policy allow network --sandbox`. Every call is appended to a JSON log named by `FAKE_SBX_LOG`. Failure modes come from `FAKE_SBX_FAIL=create|exec|login|policy`. Use the field names from research.md R12 and R10 (T006, T008).
- [X] T011 [P] Copy the same fixture to `apps/speckit-rest/test/fixtures/fake-sbx.mjs`. In clone mode it creates a temporary clone and adds a `sandbox-<name>` remote to the host repo (research.md R11).
- [X] T012 [P] Write failing tests for the gateway sbx wrapper in `apps/speckit-acp/test/sbx-cli.test.ts`, run against fake-sbx. Cover: argv building (no shell); parsing `ls --json` and `policy ls --json` with shape checks, where an unknown shape returns `unknown` instead of throwing; mapping exit code 125 and stderr to coded errors; redacting `stderrTail` to ≤ 2,000 characters with env-looking `KEY=value` pairs masked.
- [X] T013 Implement `apps/speckit-acp/src/sandbox/sbx-cli.ts`: a typed `execFile` wrapper with timeouts, reading `SPECKIT_SBX_BIN`, so that T012 passes.
- [X] T014 [P] Write failing tests in `apps/speckit-rest/test/sbx-cli.test.ts` (the same cases as T012, for the REST copy).
- [X] T015 Implement `apps/speckit-rest/src/sandbox/sbx-cli.ts` so that T014 passes. It's a deliberate duplicate of T013 (plan, Complexity Tracking).

### Session tokens (REST contract §A)

- [X] T016 [P] Write failing tests in `apps/speckit-rest/test/session-tokens.test.ts`:
  - **Issue**: returns 201 with the secret shown once. Write scope is required, and a session token calling issue gets 403. An unknown project gets 404. More than 100 live tokens gets 429.
  - **Revoke**: returns 204 and is idempotent.
  - **Validation**: the token is rejected after it expires.
  - **Stored data**: the secret is never stored or logged. Only `data-model.md §3 SessionToken.tokenHash` is kept.
  - **Audit**: entries show `tokenName` = `SessionToken.label`.
- [X] T017 [P] Write failing tests in `apps/speckit-rest/test/session-token-routes.test.ts`, one table-driven case per row of the REST contract §A allow-list, plus denied cases:
  - routes that must return 403 with `details.reason = "session_token_route"`: `/v1/folders`, `/v1/folders/pick`, `/v1/mcp`, `/v1/projects/register`, `/v1/projects/validate`, a global CLI command, another project's routes, `DELETE …/registration`, `PATCH …/settings`
  - jobs filtering: `GET /v1/jobs` lists only the token's project
  - deny-by-default: a test registers a dummy route and asserts it's denied
- [X] T018 Implement `apps/speckit-rest/src/session-tokens.ts`: an in-memory store keyed by `data-model.md §3 SessionToken.tokenHash`. It enforces `SessionToken.id` format, `SessionToken.projectId` registered, `SessionToken.label` length, `SessionToken.scope`, and `SessionToken.createdAt`/`expiresAt` TTL. It also registers `POST /v1/session-tokens` and `DELETE /v1/session-tokens/:id`.
- [X] T019 Extend the guard in `apps/speckit-rest/src/auth.ts`: resolve session tokens after static tokens (constant-time hash compare) and enforce the route allow-list (deny by default), so that T016 and T017 pass. `GET /v1/server` reports `auth.scope = "session"` and `auth.projectId`.
- [X] T020 Filter `GET /v1/projects` and the job listing and lookup by the session token's project in `apps/speckit-rest/src/server.ts` and `apps/speckit-rest/src/jobs.ts`.

### Project settings (REST contract §B)

- [X] T021 [P] Write failing tests in `apps/speckit-rest/test/project-settings.test.ts`:
  - **GET**: returns defaults when nothing is stored.
  - **PATCH**: partial updates are persisted atomically. Unknown fields get 400 `invalid_input`. Validation covers `data-model.md §2 ProjectSandboxSettings.isDefaultEnabled`, `.defaultMode`, `.denyNetwork` (pattern, ≤ 50 entries, duplicates removed) and `.isJobsSandboxed`.
  - **Access**: a session token PATCH gets 403, and a read-scope PATCH gets 403.
  - **Compatibility**: an older `projects.json` without `settings` still loads.
- [X] T022 Add the optional `settings` field to project records in `apps/speckit-rest/src/projects.ts` (additive read and write via the existing temp-file + rename).
- [X] T023 Implement `apps/speckit-rest/src/project-settings.ts` with a validator and `GET`/`PATCH /v1/projects/:projectId/settings`, registered in `apps/speckit-rest/src/server.ts`, so that T021 passes.
- [X] T024 [P] Document the session-token and settings routes in `apps/speckit-rest/src/openapi.ts`, following the REST contract §A and §B.
- [X] T025 [P] Add `getProjectSettings`, `patchProjectSettings`, `issueSessionToken` and `revokeSessionToken` to `packages/client/src/` (the typed SDK), with matching types.

### Gateway plumbing

- [X] T026 Add `SPECKIT_SBX_BIN` (default `sbx`), `SPECKIT_MCP_SANDBOX_DIR` (default `apps/speckit-mcp/sandbox-bundle`), `SPECKIT_ACP_REAPER_INTERVAL_MS` (default 600000) and `SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS` (default 60000) in `apps/speckit-acp/src/config.ts`.
- [X] T027 [P] Extend `RestProjectResolver` in `apps/speckit-acp/src/projects.ts` to return `settings.sandbox` (`data-model.md §2`) by calling `GET /v1/projects/:projectId/settings` with the caller's token. Defaults apply on 404.
- [X] T028 [P] Implement `apps/speckit-acp/src/rest-tokens.ts`: `issueSessionToken(callerToken, projectId, label)` and `revokeSessionToken(callerToken, id)` against speckit-rest, with a 5 s timeout and coded errors. Write tests first in `apps/speckit-acp/test/rest-tokens.test.ts`, using a stub HTTP server.
- [X] T029 Add the sandbox columns from `data-model.md §4` (`sandbox_name`, `sandbox_mode`, `sandbox_status`, `sandbox_policy`, `export_branch`, `export_commit`, `exported_at`, plus an index on `sandbox_name`) to `apps/speckit-acp/src/registry/schema.ts`.
  - Generate `apps/speckit-acp/drizzle/0001_session_sandbox.sql` with `pnpm db:generate`.
  - Hand-write `0001_session_sandbox.down.sql`.
  - **A human reviews the migration before it's merged or run.**
- [X] T030 Write failing tests in `apps/speckit-acp/test/registry.test.ts`: a database at schema 0000 migrates to 0001 with rows kept and the new columns null, and the down script restores 0000.
- [X] T031 Extend `apps/speckit-acp/src/registry/session-registry.ts` to read and write the new columns, and add `listSandboxed()` for the reaper.
- [X] T032 Change `AgentConnector` in `apps/speckit-acp/src/session.ts` to `(spec, cwd, options?: { sandbox?: SandboxLaunch })`. Existing connectors ignore `options`. Keep the wiring to ≤ 15 lines and leave the existing tests unchanged.

**Checkpoint**: `pnpm -r test` is green. Tokens, settings and the migration work, with no behavior change for existing sessions.

---

## Phase 3: User Story 1: Chat with a multi-agent SDD team (Priority: P1) 🎯 MVP

**Goal**: "SDD Team" appears in the agent picker. It's launched through `docker agent serve acp`, uses Spec Kit tools, persists like other agents, and shows which member is working.

**Independent Test**: quickstart.md §2. Automated: the agent listing and probe tests, the transcript member-attribution tests, and a gateway session test with the team spec pointed at the fake agent.

### Tests for User Story 1 ⚠️

- [X] T033 [P] [US1] Write failing tests in `apps/speckit-acp/test/agents.test.ts`:
  - **Probe**: `data-model.md §1 AgentSpec.probe` exit 0 means available. Non-zero or a > 5 s timeout means unavailable with the install hint. The result is cached, and `?refresh=1` re-probes.
  - **Agents file**: accepts and validates `AgentSpec.probe` and `AgentSpec.sandbox`. Invalid entries name the source file.
  - **Default entry**: `sdd-team` is present, with args holding the absolute YAML path and `--session-db <stateDir>/docker-agent/session.db`.
  - **Listing**: `canSandbox` is true only when `AgentSpec.sandbox` is set.
- [X] T034 [P] [US1] Write failing tests in `apps/speckit-web/src/acp/transcript.test.ts`:
  - **Transfer marker**: a `transfer_task` tool call (shape from research.md R5 / T003) produces a "Handed to <member>" marker, and later items carry `data-model.md §6 memberName` until the next transfer or the end of the turn.
  - **`_meta`**: an `_meta` agent name wins over the transfer marker when present.
  - **Other agents**: transcripts without transfers are unchanged.
- [X] T035 [P] [US1] Add a gateway test in `apps/speckit-acp/test/gateway.test.ts` that starts a session with an `sdd-team`-shaped spec, served by `fake-agent.mjs`. It checks that the `speckit` MCP server is passed, and that reload and resume work as for other agents (spec US1 AC6).

### Implementation for User Story 1

- [X] T036 [US1] Write `apps/speckit-acp/teams/sdd-team.yaml`, following research.md R3:
  - a `root` lead with `sub_agents` specify, clarify, plan, tasks, implement and analyze
  - a `models:` section, plus a per-member `fallback`
  - toolsets: `filesystem` + `shell` for implement; read-only `filesystem` + `think` for the others
  - instructions that point each member at its `speckit_*` tools
  - if T002 found client MCP servers don't reach sub-agents, add the `mcps:` / `ref:` fallback
- [X] T037 [US1] Add `probe` and `sandbox` to `AgentSpec`, extend `validateSpec`, add `sdd-team` to `DEFAULT_AGENTS` (probe `docker agent version`, YAML path resolved from the package directory, `--session-db` under `config.stateDir`) and implement cached probing with a 5 s timeout, all in `apps/speckit-acp/src/agents.ts`. This makes T033 pass.
- [X] T038 [US1] Wire `?refresh=1` and `canSandbox` into `GET /v1/acp/agents` in `apps/speckit-acp/src/server.ts` (gateway contract §A). Create `<stateDir>/docker-agent/` with mode 0700 at startup in `apps/speckit-acp/src/cli.ts`.
- [X] T039 [US1] N/A (R4 default client-passed ACP `mcpServers` path retained per Spike S2 in research.md R4).
- [X] T040 [P] [US1] Add `canSandbox` to `AgentListing` and `memberName` to transcript items in `apps/speckit-web/src/acp/types.ts`.
- [X] T041 [US1] Implement member attribution in `apps/speckit-web/src/acp/transcript.ts` so that T034 passes.
- [X] T042 [US1] Render the member label (as text, e.g. "plan ·") on attributed messages and tool calls, and the "Handed to <member>" marker, in `apps/speckit-web/src/components/agent/conversation-view.tsx`.
- [X] T043 [US1] Show the SDD Team's member list as the picker description, and the install hint when unavailable, in `apps/speckit-web/src/components/agent/agent-composer.tsx`.
- [X] T044 [US1] If T003 found no fallback signal, amend spec.md US1 AC5 to "falls back without failing the turn" and record the amendment in plan.md "Flagged for the user".

**Checkpoint**: US1 is shippable on its own (MVP).

---

## Phase 4: User Story 2: Run an agent session in an isolated sandbox (Priority: P2)

**Goal**: An opt-in "Run in sandbox" option per session, with a per-project default. Each session runs in its own sbx microVM: files are isolated, the user's token never enters, the project deny list applies, Spec Kit tools work through a session token, and sandboxes are cleaned up. It never falls back to running unsandboxed.

**Independent Test**: quickstart.md §3. Automated: the `sandbox-connector.test.ts` and gateway sandbox tests against fake-sbx + fake-agent.

**Requires**: Phase 2 done, and T001 passed.

### Tests for User Story 2 ⚠️

- [X] T045 [P] [US2] Write failing tests in `apps/speckit-acp/test/sandbox-connector.test.ts` (fake-sbx + fake-agent):
  - **Happy path, in order**: preflight → issue token → `create --name speckit-<12-char id>` with the project path and `<mcpBundleDir>:ro` → `policy allow network --sandbox <name> localhost:<restPort>` → `exec -i -w <projectPath>` with no `-t`. ACP `initialize` and `session/new` then succeed over the piped stream.
  - **Deny list**: each entry of `data-model.md §2 ProjectSandboxSettings.denyNetwork` becomes one `--deny-network`.
  - **MCP entry**: uses `/usr/bin/env node <bundle>/dist/cli.js`, `SPECKIT_REST_URL=http://host.docker.internal:<port>` and the **session** token, never the caller's token (assert the caller's token never appears in the fake-sbx call log).
  - **Dispose**: in shared mode it runs `rm --force` and revokes the token.
- [X] T046 [P] [US2] Write failing tests for FR-010 in `apps/speckit-acp/test/sandbox-connector.test.ts`:
  - for each of `FAKE_SBX_FAIL=create|exec|login|policy`, plus the start timeout: the session start fails with the gateway contract §C error code, any sandbox is removed, and the token is revoked
  - no unsandboxed agent process was spawned (assert that `spawnAgentProcess` was not called)
- [X] T047 [P] [US2] Write failing tests in `apps/speckit-acp/test/gateway.test.ts` (and `test/gateway-sandbox.test.ts`):
  - **Request body**: `POST /v1/acp/sessions` with `sandbox: { mode: "shared" }` works. An agent without `AgentSpec.sandbox` gets 409 `agent_not_sandboxable`. Omitting `sandbox` gives today's behavior.
  - **Summary and events**: `data-model.md §5 SessionSummary.sandbox` is populated, and `sandbox_status` events replay on reconnect.
  - **Runtime status**: `GET /v1/acp/sandbox` reports the `data-model.md §8 SandboxRuntime` fields.
  - **Policy**: an `uninitialized` global preset gets 409 `sandbox_policy_uninitialized` with `details.hint`. A `balanced` preset starts and emits a `notice` warning.
- [X] T048 [P] [US2] Write failing tests in `apps/speckit-web/src/acp/session-activity.test.ts` (or a new `sandbox-options.test.ts`):
  - **Default**: the toggle starts from `data-model.md §2 ProjectSandboxSettings.isDefaultEnabled` and `.defaultMode`.
  - **Disabled states**: the toggle is disabled when `!canSandbox` or `!SandboxRuntime.isInstalled`, with a reason string.

### Implementation for User Story 2

- [X] T049 [US2] Implement `apps/speckit-acp/src/sandbox/runtime-status.ts`: `sbx version`, login state and the global preset from `policy ls --json`, cached for 30 s, populating `data-model.md §8 SandboxRuntime`.
- [X] T050 [US2] Implement `apps/speckit-acp/src/sandbox/sandbox-connector.ts` so that T045 and T046 pass. Spawn `sbx exec -i` with stdio pipes and reuse the `ndJsonStream` and dispose logic pattern from `process.ts`. The 60 s start deadline comes from `SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS`.
- [X] T051 [US2] Add a `sandbox` block to the `claude` and `opencode` defaults, and to `sdd-team` (kit `docker-agent`, with the YAML read from the read-only bundle dir), in `apps/speckit-acp/src/agents.ts`. Use the kit and mixin from research.md R7 (T004). `agy` gets no `sandbox` block.
- [X] T052 [US2] In `apps/speckit-acp/src/sessions.ts`:
  - when `sandbox` is requested, pick `SandboxConnector`
  - build the sandbox MCP entry (research.md R8)
  - persist `data-model.md §4` `sandbox_name`, `sandbox_mode`, `sandbox_status` and `sandbox_policy`
  - on close or delete in shared mode, remove the sandbox and revoke the token
  - on reopen, issue a fresh token
- [X] T053 [US2] Make `apps/speckit-acp/src/protocol.ts` and `apps/speckit-acp/src/session.ts` emit `SessionSummary.sandbox` and the `sandbox_status` and `notice` events, and add `sandbox_status` to `LIFECYCLE_EVENTS`.
- [X] T054 [US2] In `apps/speckit-acp/src/server.ts`, accept and validate the `sandbox` body field (only `mode`; any deny list from the client is ignored), add `GET /v1/acp/sandbox`, and map the error codes from gateway contract §C, so that T047 passes.
- [X] T055 [P] [US2] Add a `deploy:sandbox` script to `apps/speckit-mcp/package.json` (`node scripts/deploy-sandbox.mjs`), git-ignore `apps/speckit-mcp/sandbox-bundle/`, and make the root `pnpm build` run it.
- [X] T056 [P] [US2] Add the sandbox fields, `getSandboxRuntime()` and the `sandbox` option on `createSession` to `apps/speckit-web/src/acp/types.ts` and `apps/speckit-web/src/acp/gateway-client.ts`.
- [X] T057 [US2] Pass the sandbox choice through `startSession` in `apps/speckit-web/src/components/agent/use-agent-chat.ts` and `use-gateway-sessions.ts`, so that T048 passes.
- [X] T058 [US2] Add a labelled Astryx `Switch` "Run in sandbox" (off unless the project default is on) and a mode `Selector` (Shared folder, or Isolated copy, which is offered only for git projects) to `apps/speckit-web/src/components/agent/agent-composer.tsx`. Show the disabled reason as text. Show the effective policy and any warning notice.
- [X] T059 [P] [US2] Create `apps/speckit-web/src/components/agent/sandbox-badge.tsx`, a text badge such as "Sandboxed · shared" or "Sandboxed · isolated copy", built from Astryx components and tokens. Use it in `session-list.tsx` and `shell/project-session-nav-items.tsx`.
- [X] T060 [P] [US2] Add `getProjectSettings` and `patchProjectSettings` to `apps/speckit-web/src/api.ts`.
- [X] T061 [US2] Create `apps/speckit-web/src/components/sandbox-settings-panel.tsx` with per-project default on/off, default mode, a deny-list editor (validated as in `data-model.md §2 ProjectSandboxSettings.denyNetwork`, with inline errors) and a "Sandbox jobs" switch (`ProjectSandboxSettings.isJobsSandboxed`). Mount it next to `config-panel.tsx` in the project view.

**Checkpoint**: quickstart.md §3 passes against the real sbx.

---

## Phase 5: User Story 3: Implement several features in parallel without collisions (Priority: P3)

**Goal**: Isolated-copy (clone) sessions that can't see each other's work. Changes come back as a new git branch, delete warns about unexported work, and the reaper cleans up orphans.

**Independent Test**: quickstart.md §4 and §6. Automated: `branch-export.test.ts` and `reaper.test.ts` against fake-sbx with a temporary git repo.

**Requires**: US2.

### Tests for User Story 3 ⚠️

- [X] T062 [P] [US3] Write failing tests in `apps/speckit-acp/test/branch-export.test.ts`:
  - **Validation**: an invalid name gets 400 `invalid_branch_name` (via `git check-ref-format --branch`). An existing `refs/heads/<branch>` gets 409 `branch_exists` and is not modified. A non-clone session gets 409 `not_clone_session`.
  - **Export**: a stopped sandbox is started first. Uncommitted work is committed inside the clone (the argv is checked, no shell). The host gets the new branch, and the user's checked-out branch and working tree are unchanged.
  - **Recording**: `data-model.md §4 export_branch`, `export_commit` and `exported_at` are recorded.
  - **Failures**: each step's failure gives 502 `export_failed` with `details.step`.
- [X] T063 [P] [US3] Write failing tests in `apps/speckit-acp/test/gateway-sandbox.test.ts`:
  - **Isolation**: two clone sessions on one project get distinct sandbox names, and neither sees the other's files.
  - **Ending a session**: closing a clone session runs `sbx stop`, not `rm`.
  - **Delete guard**: deleting with unexported changes gets 409 `unexported_changes` with `details`, and `?discard=true` deletes (`rm --force`, which removes the remote).
  - **Clone check**: `clone_requires_git` is returned for a project that isn't a git repo.
  - **Unexported flag**: `data-model.md §5 SessionSummary.sandbox.hasUnexportedChanges` is computed on request.
- [X] T064 [P] [US3] Write failing tests in `apps/speckit-acp/test/reaper.test.ts`. The reaper runs at startup and on its interval:
  - an orphaned shared `speckit-acp-*` sandbox is removed
  - an orphaned clone sandbox with unexported changes is stopped and kept
  - a `speckit-acp-*` name not in the registry is removed
  - `speckit-job-*` and non-`speckit-*` sandboxes are never touched
  - every action is logged
  - `sbx` missing means a no-op with one warning

### Implementation for User Story 3

- [X] T065 [US3] Implement `apps/speckit-acp/src/sandbox/branch-export.ts` (research.md R11, clone path from T007) so that T062 passes. Use argv arrays only.
- [X] T066 [US3] In `apps/speckit-acp/src/sessions.ts`:
  - clone-mode close runs `stop`
  - add `exportBranch(id, branch)`
  - compute `hasUnexportedChanges`
  - delete guard with `discard`
  - in `apps/speckit-acp/src/sandbox/sandbox-connector.ts`, pass `--clone` and reject non-git projects (`clone_requires_git`)
- [X] T067 [US3] Add `POST /v1/acp/sessions/:id/export` and `DELETE …?discard=true` to `apps/speckit-acp/src/server.ts` (gateway contract §C, write scope), so that T063 passes.
- [X] T068 [US3] Implement `apps/speckit-acp/src/sandbox/reaper.ts` and start it from `apps/speckit-acp/src/cli.ts`, using an `unref`'d interval of `SPECKIT_ACP_REAPER_INTERVAL_MS`, so that T064 passes.
- [X] T069 [P] [US3] Add `exportBranch()` and `deleteSession(id, { discard })` to `apps/speckit-web/src/acp/gateway-client.ts`.
- [X] T070 [US3] Create `apps/speckit-web/src/components/agent/export-branch-dialog.tsx`. It has a labelled branch field defaulting to the active feature name, inline errors for `invalid_branch_name` and `branch_exists` (asking for another name), and shows the exported branch and commit on success. Add an "Export branch" action to the session view for clone sessions.
- [X] T071 [US3] Add the unexported-changes delete confirmation to `apps/speckit-web/src/components/agent/session-list.tsx`. It names the work that will be lost and retries with `discard`.

**Checkpoint**: quickstart.md §4 and §6 pass.

---

## Phase 6: User Story 4: Share team setups across a team (Priority: P4)

**Goal**: Published team references (OCI, pinned) are added as agents through the agents file (plan decision: no API or UI in v1, see plan "Flagged for the user" item 1).

**Independent Test**: quickstart.md §5 (US4).

- [X] T072 [P] [US4] Write a failing test in `apps/speckit-acp/test/gateway-sandbox.test.ts`: an agents-file entry whose args end in an OCI reference is listed under its label. When the agent process exits during start, the `agent_start_failed` message includes the reference (from the stderr tail) so the user can see which one failed (spec US4 AC2).
- [X] T073 [US4] Make sure the start-failure message in `apps/speckit-acp/src/sessions.ts` includes the agent's last argument (the reference) when it looks like an OCI reference, so that T072 passes.
- [X] T074 [P] [US4] Document publishing (`docker agent share push`), pinning (`@sha256:`) and adding a team through `SPECKIT_ACP_AGENTS_FILE`, with an example entry, in `apps/speckit-acp/README.md`.

**Checkpoint**: quickstart.md §5 (US4) passes.

---

## Phase 7: User Story 5: Run verify and workflow jobs in a sandbox (Priority: P5)

**Goal**: When `ProjectSandboxSettings.isJobsSandboxed` is on, verify runs (and workflow runs, if spike S9 allows) execute in a throwaway sandbox with unchanged logs, exit status, timeout and cancel. If the sandbox can't be used, the job fails clearly.

**Independent Test**: quickstart.md §5 (US5). Automated: `sandbox-executor.test.ts` and the verify tests using fake-sbx.

### Tests for User Story 5 ⚠️

- [X] T075 [P] [US5] Write failing tests in `apps/speckit-rest/test/sandbox-executor.test.ts` (fake-sbx):
  - **Lifecycle**: create `speckit-job-<id>` → `exec -w <cwd> <bin> <args…>` → `rm --force` in `finally`, which also runs on failure, timeout and cancel.
  - **Output**: stdout and stderr chunks stream to `onChunk`, and the exit code maps to the same envelope as `runProcess`.
  - **Cancel**: the `sbx exec` process group is killed.
  - **Recording**: `data-model.md §7 Job.sandboxed` and `Job.sandboxName` are set.
- [X] T076 [P] [US5] Write failing tests in `apps/speckit-rest/test/sandbox-jobs.test.ts` (verify & SDD workflow):
  - with `ProjectSandboxSettings.isJobsSandboxed` on, the job and sync verify paths use the executor
  - with it off, the paths are unchanged
  - an unavailable sandbox (sbx missing, logged out or policy uninitialized) gets 409 `sandbox_unavailable`, and nothing runs on the host (FR-022)
  - a workflow run follows the research.md R13 scope decision
- [X] T077 [P] [US5] Write a failing test in a new file `apps/speckit-rest/test/audit.test.ts`: job-starting requests log `sandboxed: true|false`.

### Implementation for User Story 5

- [X] T078 [US5] Implement `apps/speckit-rest/src/sandbox/sandbox-executor.ts`, with the same `RunOptions` and result as `runProcess` in `runner.ts`, so that T075 passes. Use the template from research.md R13 if T009 needed one.
- [X] T079 [US5] Select the executor by project settings at the `verify.ts:155` call site in `apps/speckit-rest/src/verify.ts`, and at the `sdd.ts:542` workflow call site in `apps/speckit-rest/src/sdd.ts`. If research.md R13 says verify only, workflow runs fail with `sandbox_unavailable` and a clear message. Change only the call sites, so that T076 passes.
- [X] T080 [US5] Add `sandboxed` and `sandboxName` to job metadata in `apps/speckit-rest/src/jobs.ts`, and `sandboxed` to entries in `apps/speckit-rest/src/audit.ts`, so that T077 passes.
- [X] T081 [US5] Add a startup sweep that removes `speckit-job-*` sandboxes, in `apps/speckit-rest/src/cli.ts`, using `sandbox/sbx-cli.ts`.
- [X] T082 [P] [US5] Show a "sandboxed" text label on job rows in the web jobs and verify views (`apps/speckit-web/src/components/workspaces/workspace-detail.tsx`).

**Checkpoint**: quickstart.md §5 (US5) passes.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T083 [P] Update `docs/security.md` to cover the sandbox threat model, session tokens and the route allow-list, the "no unsandboxed fallback" rule, the fact that the session token is visible inside the VM (follow-up R8), and that Studio never changes the global sbx policy.
- [X] T084 [P] Document `SPECKIT_SBX_BIN`, `SPECKIT_MCP_SANDBOX_DIR`, `SPECKIT_ACP_REAPER_INTERVAL_MS` and `SPECKIT_ACP_SANDBOX_START_TIMEOUT_MS` in `docs/configuration.md`. Add a Sandbox section and fix the credentials bullet in the security model of `apps/speckit-acp/README.md`.
- [X] T085 [P] Add the prerequisites (optional `docker agent`, `sbx login`, `sbx policy init allow-all`) to `README.md`.
- [X] T086 Run quickstart.md §1 (`pnpm -r test`, `pnpm -r typecheck`, `pnpm -r build`). Every existing test must pass unchanged (SC-007).
- [X] T087 Run quickstart.md §2–§6 manually against the real `docker agent` and `sbx`. Record start-time overhead against SC-005 (≤ 30 s), and the outcomes, in research.md.
- [X] T088 Self-review the diff adversarially. Check for: no shell strings passed to `sbx` or `git`; no tokens in logs, errors or `stderrTail`; all new files ≤ ~300 lines; `session.ts` wiring minimal.

---

## Dependencies & Execution Order

### Phase dependencies

- **Phase 1 (Setup)** has no dependencies. T001 gates US2 and US3. T002 and T003 shape US1. T009 shapes US5.
- **Phase 2 (Foundational)** depends on T006 and T008 (fixture shapes). It blocks US2, US3 and US5, **not** US1.
- **US1 (P1)** depends on T002 and T003 only. It can run in parallel with Phase 2.
- **US2 (P2)** depends on Phase 2 and T001, T004 and T005.
- **US3 (P3)** depends on US2 and T007.
- **US4 (P4)** depends on US1.
- **US5 (P5)** depends on Phase 2 and T009. It's independent of US2 and US3.
- **Polish** comes after the stories you choose to ship.

### Story completion order

```
Setup ─┬─► US1 ──► US4
       └─► Foundational ─┬─► US2 ──► US3
                         └─► US5
```

### Within each story

Tests are written first and must fail. Then the order is: types and schema → services and connectors → endpoints → web wiring → UI.

## Parallel Examples

- **Setup**: T002–T009 in parallel once you're signed in to `sbx`. T001 first, since it can halt US2 and US3.
- **Foundational**:
  - T010 ∥ T011 ∥ T012 ∥ T014 ∥ T016 ∥ T017 ∥ T021 (all tests or fixtures, in different files)
  - then T013 ∥ T015 ∥ T018 → T019, T022 → T023
  - T024 ∥ T025 ∥ T027 ∥ T028
- **US1**: T033 ∥ T034 ∥ T035, then T036 ∥ T040, then T037 → T038, T041 → T042.
- **US2**: T045 ∥ T046 ∥ T047 ∥ T048, then T049, T055, T056, T060 in parallel, then T050 → T052 → T053 → T054. In the UI, T059 ∥ T061 after T056.
- **US3**: T062 ∥ T063 ∥ T064, then T065 ∥ T068 ∥ T069, then T066 → T067 → T070 → T071.
- **US5**: T075 ∥ T076 ∥ T077, then T078 → T079, and T080 ∥ T081 ∥ T082.

## Implementation Strategy

1. **MVP = Setup (T002, T003) + US1.** That ships the SDD Team with no sandbox dependency.
2. **Foundation + US2.** Only if T001 passes. It ships opt-in sandboxed sessions.
3. **US3.** Ships parallel isolated copies plus branch export.
4. **US4 and US5.** These increments are independent.
5. At each checkpoint: `pnpm -r test`, then the matching quickstart section, then commit (`feat(acp): …`, `feat(rest): …`), one concern per PR.
