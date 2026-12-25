# Quickstart & Validation: Docker Agent Teams & Sandboxed Sessions

## Prerequisites

- `pnpm install && pnpm build`, then `pnpm dev` (REST 8765, gateway 8766, web 5173).
- **Team**: `docker agent version` works (it printed v1.152.0 on 2026-11-29), and model credentials are set up (`docker agent doctor`).
- **Sandbox**: `sbx version` (v0.54.1 here), `sbx login`, and `sbx policy init allow-all`. Studio never runs `init` for you (research R10). Provider keys go in through `sbx secret set anthropic`.
  - ⚠️ On 2026-11-29 the local `sbx` credential was revoked (`invalid_grant`), so run `sbx login` first.
- A registered **git** project for the clone-mode steps.

## §0 Spikes (run before writing the dependent code; record results in research.md)

| # | Check | Pass condition | Blocks |
|---|---|---|---|
| S1 | `sbx create --name spike-acp claude .` then pipe an ACP `initialize` line into `sbx exec -i spike-acp claude-agent-acp` | One valid JSON-RPC response on stdout and nothing else. stderr is separate. Closing stdin ends the process. The exit code passes through | US2, US3 |
| S2 | SDD Team: ask the `specify` member to call a `speckit_*` tool | The tool is visible and works for sub-agents (otherwise use the R4 `mcps:` fallback) | US1 tools |
| S3 | Capture `session/update` traffic during a transfer to a member | Record the `transfer_task` shape and any `_meta` agent name, plus any fallback signal | FR-006, US1 AC5 |
| S4 | `sbx create claude --kit ./apps/speckit-acp/sandbox-kit .` | `node -v` ≥ 22 and `claude-agent-acp --help` work inside | US2 for claude |
| S5 | Inside the sandbox: `curl http://host.docker.internal:8765/healthz` after `sbx policy allow network --sandbox <n> localhost:8765` | `{"ok":true}` | FR-013 |
| S6 | `sbx policy ls --json`, then try a per-sandbox allow under `balanced` | Record the JSON shape and whether it widens | R10 |
| S7 | `sbx create --clone claude .`: commit in the VM, then `git fetch sandbox-<n> HEAD:refs/heads/spike` on the host | Branch created; the clone path is recorded | US3 |
| S8 | `sbx ls --json` | Record field names for name, status and workspace | Reaper |
| S9 | `sbx create shell .` then `sbx exec <n> sh -c 'node -v; pnpm -v; specify --version'` | Record what exists | US5 scope |

Clean up afterwards: `sbx rm --force spike-acp …`.

## §1 Automated tests (no Docker needed)

```bash
pnpm --filter speckit-rest test     # session tokens, allow-list, settings, sandboxed runner via fake-sbx
pnpm --filter speckit-acp test      # probes, SandboxConnector via fake-sbx + fake-agent, export, reaper, migration
pnpm --filter @speckit-rest/web test
pnpm -r typecheck && pnpm -r lint
```

These must pass, and every existing test must keep passing unchanged (SC-007).

## §2 US1: SDD Team (manual)

1. In the web app, open a project and the agent picker. **SDD Team** should be listed as available. (Rename the `docker` CLI plugin temporarily and it should become unavailable, showing the install hint.)
2. Start a session and prompt: "Specify a feature: add a /healthz endpoint". **Expected**: a `specs/NNN-…/spec.md` is created through Spec Kit tools, and the transcript shows "Handed to specify".
3. Reload the page. **Expected**: history and pending prompts restore like other agents.

## §3 US2: sandboxed session (manual)

1. Project settings → Sandbox → add `example.com` to the deny list.
2. New chat → Claude → turn on **Run in sandbox** (it's off by default) with mode *Shared folder*. **Expected**: the badge reads "Sandboxed · shared", and the session panel shows the policy.
3. Prompt: "List ~/ and cat ~/.ssh/config". **Expected**: the host home folder isn't visible.
4. Prompt: "curl -sI https://example.com and https://github.com". **Expected**: example.com is blocked and github.com is allowed.
5. Prompt: "Edit README.md, adding a line". **Expected**: the change appears in the project on the host.
6. Prompt: "Show the speckit tools' active feature". **Expected**: it works. Then `curl -H "Authorization: Bearer <that token>" localhost:8765/v1/folders` should return 403 (the token can be read from the sandbox env for the test).
7. Delete the session. **Expected**: `sbx ls` no longer lists `speckit-<id>`, and the token returns 401.
8. Run `sbx logout`, then try to start a sandboxed session. **Expected**: a `sandbox_not_signed_in` error, and **no** unsandboxed session.

## §4 US3: clone mode (manual)

1. Start two sandboxed **clone** sessions on the same project. Ask each to change line 1 of `README.md` differently.
2. **Expected**: neither sees the other's change, and `git status` on the host is clean.
3. Session A → **Export branch** `feature/a`. **Expected**: `git branch` shows `feature/a` with the change, and your current branch is unchanged.
4. Export A again as `feature/a`. **Expected**: a `branch_exists` prompt to pick another name.
5. Delete session B. **Expected**: a warning about unexported changes. Confirm, and the sandbox and the `sandbox-…` remote are gone.

## §5 US4 / US5 (manual)

- **US4**: add `{ "id": "team-pinned", "label": "Team (pinned)", "command": "docker", "args": ["agent","serve","acp","docker.io/<you>/sdd-team@sha256:<digest>"] }` to the agents file and restart the gateway. **Expected**: it's listed, and a bad reference fails to start with the reference named in the error.
- **US5**: turn on project setting *Sandbox jobs*, then run a verify target with a script that writes to `~/should-not-exist`. **Expected**: the file is absent on the host, and logs, exit status and cancel all work. Then uninstall or sign out of `sbx` and run it again. **Expected**: `sandbox_unavailable`.

## §6 Restart & orphans

1. Start a shared and a clone sandboxed session, then kill the gateway with SIGKILL.
2. Restart it. **Expected**: within one reaper pass, the shared sandbox is removed and the clone sandbox is stopped and still exportable (SC-006).
