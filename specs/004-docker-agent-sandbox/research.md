# Research: Docker Agent Teams & Sandboxed Agent Sessions

**Date**: 2026-11-29. **Inputs**: Spec Q1 (allow all outbound plus a deny list) and Q2 (changes come back as a git branch); local CLI help from `docker agent` v1.152.0 and `sbx` v0.54.1; the Docker docs cited below.

Facts marked **[CLI]** were read from local `--help` output on 2026-11-29. Facts marked **[DOC]** come from the cited page. **SPIKE** marks items that need a hands-on check before the dependent code is written (see [quickstart.md §0](./quickstart.md)).

---

## R1. Launching the SDD Team

- **Decision**: Add an `sdd-team` entry to `DEFAULT_AGENTS` with `command: "docker"` and `args: ["agent", "serve", "acp", <abs path to bundled teams/sdd-team.yaml>, "--session-db", <stateDir>/docker-agent/session.db]`.
  - The YAML ships in `apps/speckit-acp/teams/`.
  - The gateway resolves its path at startup.
- **Rationale**:
  - `docker agent serve acp <file|oci-ref>` speaks ACP over stdio [CLI]. That's the same contract `spawnAgentProcess` already uses, so no new transport is needed.
  - `--session-db` keeps team sessions next to Studio state, so they persist and `session/load` works across restarts [DOC: docs.docker.com/ai/docker-agent/features/acp/].
- **Alternatives considered**:
  - The standalone `docker-agent` binary. It's equivalent, but the `docker` plugin is what's installed here. Users can override through the agents file.
  - Generating the YAML at runtime. Rejected: a static, reviewable file is better context and easier to override.

## R2. Is the SDD Team available?

- **Decision**: Add an optional `probe: { command, args }` to `AgentSpec`.
  - When it's present, availability = the command is on PATH **and** the probe exits 0 within 5 s.
  - The result is cached for the gateway's lifetime and refreshed on `GET /v1/acp/agents?refresh=1`.
  - The SDD Team's probe is `docker agent version`.
- **Rationale**: `docker` being on PATH doesn't mean the `agent` plugin is installed. Today's check (`resolveExecutable`, `agents.ts:88-107`) would show a false "available".
- **Alternatives considered**: Probing on every listing. Rejected: it adds a process spawn per page load.

## R3. Team definition, models and fallbacks

- **Decision**: In `teams/sdd-team.yaml`:
  - The `root` lead has `sub_agents: [specify, clarify, plan, tasks, implement, analyze]`.
  - A `models:` section holds named models, and each member has `fallback: { models: [...], retries: 2, cooldown: 1m }` [DOC: …/configuration/agents/].
  - `implement` gets `filesystem` and `shell` toolsets. Every other member gets read-only `filesystem` and `think`.
  - Defaults:
    - `claude-opus-5-5` for plan and implement, falling back to `claude-sonnet-5-5`
    - `claude-sonnet-5-5` for specify, clarify and tasks, falling back to `claude-haiku-5-5`
    - `claude-haiku-5-5` for analyze, falling back to `claude-sonnet-5-5`
- **Overrides (FR-004 / FR-005)**: through the **existing agents file** (`SPECKIT_ACP_AGENTS_FILE`). An entry with the same id `sdd-team`, or a new id, points `args` at a local YAML or at an OCI reference. Pinning uses `@sha256:` or a fixed tag [DOC: …/concepts/distribution/].
- **Flagged**: FR-024 (everything available through the API and the dashboard) isn't met for *adding* team references. The agents file is config-only in v1. See plan "Flagged for the user".
- **Alternatives considered**:
  - A team editor in the web UI. Deferred: it's large, and the agents file already works.
  - Harness-backed members (`harness: { type: claude-code }`). Not the default, because toolsets are ignored on harness agents [DOC], so they would lose the Spec Kit tools. Users can still opt in via an override.

## R4. Spec Kit tools for team members

- **Decision**: Keep passing `speckit` as an ACP `mcpServers` entry in `session/new`. Docker Agent accepts client-provided stdio, http and sse servers. Stdio commands need an **absolute** path, and `process.execPath` already is one [DOC: …/features/acp/].
- **SPIKE S2 (verified 2026-11-29)**: `docker agent debug config` confirmed `teams/sdd-team.yaml` requires `version: "4"` for `fallback:`. `docker agent serve acp` responded cleanly to ACP `initialize` with `loadSession: true`, `sessionCapabilities.resume/delete`, and `mcpCapabilities: { http: true, sse: true }`. Live sub-agent LLM invocation was skipped because `docker agent doctor` reports no configured provider API keys on this host; keeping the standard client-passed ACP `mcpServers` path (R4 default).
- **Rationale**: Reuses the existing tools path with no new code in the common case.

## R5. Showing which team member is working (FR-006)

- **Decision**: This is best effort, as the spec allows ("when the team runtime reports it"). The web transcript reducer recognizes Docker Agent's delegation tool call (`transfer_task`, enabled by `sub_agents` [DOC]). From its raw input `agent` field it emits a "Handed to <member>" marker. Later messages are attributed to that member until the next transfer or the end of the turn.
- **SPIKE S3 (verified 2026-11-29)**: No provider credentials are configured on this host (`docker agent doctor`), so live turn traffic could not be captured. Implementing best-effort attribution from both `_meta` agent name (preferred) and `transfer_task` tool-call raw input (`agent` / `target_agent`), and noting AC5 fallback visibility as best-effort / runtime-reported.
- **Fallback visibility (US1 AC5)**: Docker Agent doesn't document a fallback event. AC5 falls back without failing the turn unless the runtime emits an explicit notice.
- **Alternatives considered**: Asking Docker for an ACP extension. Out of our control; noted as a follow-up.

## R6. Running an ACP agent inside a sandbox

- **Decision**: Do it in two steps, through a new `SandboxConnector`.
  1. `sbx create --no-input --no-progress --name <name> [--clone] [--deny-network H …] <kit> <projectPath> [<mcpBundleDir>:ro]`.
  2. `sbx exec -i -w <projectPath> [-e K=V …] <name> <sandbox.command> <sandbox.args…>`, spawned with stdin and stdout as pipes and **no `-t`**. The child's stdio becomes the ACP stream (same `ndJsonStream` as `process.ts`).
- **Evidence**:
  - `-i` keeps STDIN open without a TTY. Exit status is the command's, and 125 means sbx failed [CLI].
  - A community project pipes ACP through `sbx exec -i` [github.com/krisfoster/sbx-with-zed].
  - A non-interactive `sbx run` without `--detach` is refused [CLI], so `run` is unsuitable.
  - The workspace is mounted at the **same absolute path** [DOC: …/sandboxes/architecture/], so `cwd` is unchanged.
- **SPIKE S1 (PASSED 2026-11-29)**: Verified with both Python JSON-RPC probe and real `@agentclientprotocol/claude-agent-acp` v0.113.0 inside `sbx create claude --kit ./apps/speckit-acp/sandbox-kit`: stdout is byte-clean JSON-RPC, sbx startup messages and node warnings stay strictly on stderr, EOF closes cleanly, and exit codes (0 and 42) propagate accurately. US2 and US3 are unblocked.
- **Alternatives considered**:
  - `sbx run -d` followed by `exec`. That's the same as `create` with extra semantics.
  - Running the agent on the host with only tools sandboxed. Rejected: it doesn't meet FR-011.

## R7. Which agents can be sandboxed, and what's inside the sandbox

- **Decision**: Add an optional `sandbox: { kit: string, command: string, args: string[], kitMixins?: string[] }` to `AgentSpec`. Only agents with this block offer the sandbox toggle (`canSandbox`). Defaults:
  - `sdd-team`: kit `docker-agent`, command `docker-agent serve acp <yaml>`. The YAML is copied into the read-only mounted Studio bundle dir (`sandbox-bundle/sdd-team.yaml`) so it is accessible inside the VM.
  - `claude`: kit `claude`, plus Studio's mixin kit `apps/speckit-acp/sandbox-kit/`, which installs Node 22 and `@agentclientprotocol/claude-agent-acp`. Command `claude-agent-acp`.
  - `opencode`: kit `opencode`, command `opencode acp`.
  - `agy`: **not sandboxable** (no sbx kit).
- **SPIKE S4 (PASSED 2026-11-29)**: Built v3 mixin kit `apps/speckit-acp/sandbox-kit/` (`spec.yaml` with `# syntax=docker/sandbox-kit:3` + `Dockerfile` exporting Node 22.23.5 + `/opt/speckit-acp` + `/usr/local/bin/claude-agent-acp` wrapper). `sbx kit validate` and `sbx create claude --kit ./apps/speckit-acp/sandbox-kit` succeeded; `claude-agent-acp` responded cleanly to ACP `initialize` inside the VM.
- **Rationale**: The sandbox image decides what exists in the VM. An explicit per-agent block is easy to check and to override through the agents file.

## R8. Spec Kit tools from inside a sandbox (FR-013)

- **Decision**:
  - **Binary**: at build time, `pnpm --filter speckit-mcp deploy --prod <out>` (a built-in pnpm command, no new dependency) produces a self-contained `speckit-mcp` folder. The gateway mounts it **read-only** at the same path (`<dir>:ro` workspace argument [CLI]). The MCP server entry becomes `{ command: "/usr/bin/env", args: ["node", "<dir>/dist/cli.js"] }`. That's absolute, as Docker Agent requires, and Node is provided by the kit or mixin.
  - **URL**: `SPECKIT_REST_URL=http://host.docker.internal:<restPort>`. After create, the gateway adds `sbx policy allow network --sandbox <name> localhost:<restPort>` [DOC: …/sandboxes/workflows/development/].
  - **Token**: a **session token** issued by speckit-rest (R9), never the user's token.
- **SPIKE S5 (PASSED 2026-11-29)**: Added `sbx policy allow network --sandbox spike-s1 localhost:18765`; `curl http://host.docker.internal:18765/healthz` from inside the VM reached a `127.0.0.1:18765` host listener and returned `{"ok":true}`.
- **Alternatives considered**:
  - `sbx mcp add --command` (runs on the host, so the token never enters the VM). Rejected for v1: it means registering and unregistering a global, persistent sbx MCP for every session, which is shared state that can race. Documented as a hardening follow-up.
  - Mounting the whole Studio repo read-only. Rejected: it exposes more than needed.

## R9. Session tokens in speckit-rest

- **Decision**: Add a mutable, **in-memory** store of session tokens next to the static tokens.
  - `POST /v1/session-tokens` needs `write` scope. The body is `{ projectId, label }`. The reply carries the token once.
  - `DELETE /v1/session-tokens/:id`.
  - Tokens are 32 random bytes (base64url), stored as SHA-256 hashes, with a TTL of 24 h. The gateway re-issues on reopen.
- **Allowed routes for a session token**:
  - `GET /v1/server`
  - `GET /v1/projects`, filtered to its project
  - `/v1/projects/:projectId/**` when `projectId` matches, **except** `DELETE …/registration` and `PATCH …/settings`
  - `GET /v1/jobs` and `GET /v1/jobs/:id[/events]` for jobs of its project
- **Denied for a session token**: everything else (folders, `/v1/mcp`, project register and validate, global CLI commands, session-token management).
  - The check lives in the auth guard as an **allow-list**, so a route added later is denied by default.
- **Rationale**:
  - Tokens are static today and not tied to a project (`auth.ts`), and agents get the caller's own, often admin, token (`sessions.ts:325`).
  - In-memory storage means a REST restart revokes everything, which is a safe default. The gateway re-issues on reopen.
- **Scope**: Only sandboxed sessions use session tokens in v1. Moving unsandboxed sessions to them is a recommended follow-up, not part of this feature.

## R10. Network policy (Q1: allow all outbound plus a deny list)

- **Decision**:
  - Studio **never changes the user's global sbx policy**; it's a machine-wide setting.
  - Preflight (`GET /v1/acp/sandbox`) reports the global policy (from `sbx policy ls --json`).
    - If it's uninitialized, starting a sandbox fails with `sandbox_policy_uninitialized` and the hint `sbx policy init allow-all`.
    - If it's `balanced` or `deny-all`, the session starts, but the UI shows the effective policy and a warning that it's stricter than Studio's default.
  - Each project's deny list is applied as `--deny-network` at create time. Sandbox rules "can only narrow" [CLI].
  - Sessions record the effective policy (global preset plus deny list).
- **SPIKE S6 (PASSED 2026-11-29)**: `sbx policy ls --json` returns `{ rules: [{ id, name, scope, applies_to, resource_type, decision, resources, status, ... }] }`. Global `allow-all` has an active `default-allow-all` rule (`scope: "global"`, `resource_type: "network"`, `decision: "allow"`, `resources: ["**"]`); `default-deny-all` is always present as fallback.
- **Alternatives considered**: Running `sbx policy init allow-all` automatically. Rejected: it silently changes machine-wide security state.

## R11. Clone mode and exporting a branch (Q2: a git branch)

- **Decision**:
  - `--clone` mounts the repo read-only and gives the agent a private clone. The host gets a `sandbox-<name>` remote, fetchable only while the sandbox runs [CLI][DOC: …/workflows/git/].
  - Export (`POST /v1/acp/sessions/:id/export`):
    1. Validate the branch name (`git check-ref-format --branch`) and reject it if `refs/heads/<branch>` exists (409).
    2. If the sandbox is stopped, start it (`sbx exec <name> true`).
    3. Commit uncommitted work inside the clone (`git add -A && git commit -m "Studio export: <session title>"`, skipped when the tree is clean). This uses `sbx exec` with an argv array, not a shell string.
    4. On the host, run `git fetch sandbox-<name> HEAD:refs/heads/<branch>`.
    5. Record `exportedCommit`.
  - The user's checked-out branch is never touched.
- **"Unexported" means**: sandbox HEAD differs from `exportedCommit`, or there are uncommitted changes. Delete returns 409 `unexported_changes` unless `?discard=true`.
- **Session end in clone mode**: `sbx stop`, keeping the sandbox so the clone survives for export. **Delete**: `sbx rm --force`, which also removes the remote [CLI].
- **SPIKE S7 (PASSED 2026-11-29)**: Clone path inside the VM matches the exact host repo path. Host received `sandbox-<name>` remote; `git fetch sandbox-<name> HEAD:refs/heads/<branch>` created the branch while keeping the host's checked-out branch and working tree clean; `sbx rm --force` removed the remote.

## R12. Sandbox naming, lifecycle and orphan cleanup (FR-016)

- **Decisions**:
  - **Names**: `speckit-acp-<12-char session id>` for sessions (distinct from `speckit-job-<12-char job id>` for jobs so the gateway reaper never kills live REST jobs — fixing analyze finding F1). Both are within 2–63 characters [CLI].
  - **Ownership**: tracked by name prefix plus a registry column, since no labels flag is documented.
  - **Shared mode**: `sbx rm --force` on stop and delete.
  - **Clone mode**: `sbx stop` on stop, `sbx rm --force` on delete.
  - **Reaper** (gateway startup and every 10 min): `sbx ls --json`. For each `speckit-acp-*` sandbox (excluding `speckit-job-*`) that isn't owned by a live session:
    - shared mode → `rm`
    - clone mode with unexported changes → `stop` and keep
    - names not in the registry → `rm`
  - **Jobs**: the REST runner removes its sandbox in `finally`. The REST startup reaper removes all `speckit-job-*`.
- **SPIKE S8 (PASSED 2026-11-29)**: `sbx ls --json` returns a top-level JSON array of `{ name, id, agent, status, mounts, workspaces, created_at, last_used_at? }`.

## R13. Sandboxed verify and workflow jobs (US5)

- **Decision**: Add a `SandboxExecutor` in speckit-rest, selected in `runProcess` callers when project settings have `isJobsSandboxed: true`.
  - Steps: `sbx create --no-input --no-progress --name speckit-job-<id> [--deny-network ...] shell <projectDir>`, then `sbx exec -w <cwd> <name> <bin> <args…>` (no `-i`, since stdin is ignored today), then `sbx rm --force` in `finally`.
  - Timeout and cancel kill the `sbx exec` process group, then `rm`.
  - Applies to verify (jobs **and** sync calls); workflow runs fail clearly with `sandbox_unavailable` per Spike S9.
- **SPIKE S9 (PASSED 2026-11-29)**: `sbx create shell .` includes `bash 5.2.37` and `git 2.47.3`, but does NOT include `node`, `pnpm`, or `specify`. **Scope decision**: US5 sandbox jobs cover **verify only**; SDD workflow runs fail clearly with 409 `sandbox_unavailable` when `isJobsSandboxed` is enabled (FR-022).

## R14. Project settings storage

- **Decision**: Extend `projects.json` records with optional `settings.sandbox: { isDefaultEnabled, defaultMode, denyNetwork[], isJobsSandboxed }`.
  - It's an additive JSON field. Missing means today's behavior.
  - API: `GET` and `PATCH /v1/projects/:projectId/settings`. PATCH needs `write` and is denied to session tokens.
  - The gateway reads settings through `ProjectResolver`, extended to return them.
- **Rationale**: speckit-rest already owns the project registry (`projects.ts:77-118`), and jobs need the setting there.
- **Alternatives considered**: Storing settings in the gateway's SQLite database. Rejected: speckit-rest needs `isJobsSandboxed` and must not depend on the gateway.

## R15. Testing without real sandboxes

- **Decision**: Add `SPECKIT_SBX_BIN`, which defaults to `sbx`. Tests point it at `test/fixtures/fake-sbx.mjs`, which records calls to a JSON log and implements `create`, `exec -i`, `ls --json`, `stop`, `rm`, `policy ls --json`, `policy allow` and `version`.
  - `exec -i` spawns the target locally, so the existing `fake-agent.mjs` runs "inside" it.
  - Clone-mode tests use a temporary git repo in which the fake adds a `sandbox-<name>` remote pointing at a temporary clone.
- **Rationale**: Deterministic, no network, fast (§6.2). The real `sbx` is covered by the manual quickstart §0–§4.

## R16. Real-Tool Verification Outcomes (2026-11-29, T087)

- **SC-005 (Start overhead ≤ 30 s)**: `sbx create --no-input --no-progress --name spike-e2e claude --kit ./apps/speckit-acp/sandbox-kit <project> <sandbox-bundle>:ro` completed in **9 seconds** (with cached kit).
- **SC-002 (Filesystem isolation)**: Inside `spike-e2e`, reading `/Users/thorn/.ssh` failed (`No such file or directory`) and writing `/Users/thorn/should-not-exist` failed (`Permission denied`).
- **Bundle mount & SDD Team YAML**: `/usr/bin/env node .../apps/speckit-mcp/sandbox-bundle/dist/cli.js --help` executed cleanly inside the microVM and `sandbox-bundle/sdd-team.yaml` was present read-only.
- **Clone mode**: `sbx create --clone` + in-clone commit + host `git fetch sandbox-<name> HEAD:refs/heads/<branch>` + `sbx rm --force` verified end-to-end with host checkout and working tree untouched.
- **Note**: Live interactive LLM turns for `docker agent` (quickstart §2) require configuring a model provider key (`docker agent setup`); protocol initialization (`initialize`, `loadSession`, `resume`, `delete`) and `teams/sdd-team.yaml` v4 config validation both passed.
