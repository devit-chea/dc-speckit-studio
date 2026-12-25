# Daily SDD Operations

[← Docs Home](./README.md)

The `/v1/projects/:projectId/sdd/*` endpoints expose the full day-to-day Spec-Driven Development loop over HTTP — both **agentic slash commands** (invoked via Spec Kit's integration dispatcher) and **deterministic workspace/script operations** (instant, no LLM required).

```text
constitution -> specify -> clarify (sessions) -> plan -> checklist -> tasks -> analyze -> implement -> converge
```

---

## 1. Agentic SDD slash commands & ad-hoc prompts

These endpoints generate a safe, temporary 1-step Spec Kit workflow YAML, execute `specify workflow run` with your project's configured coding-agent integration (`claude`, `copilot`, `opencode`, `cursor_agent`, etc.), and delete the temporary YAML automatically when finished.

### Endpoints

| Method | Path | Dispatches |
|---|---|---|
| `POST` | `/v1/projects/{projectId}/sdd/constitution` | `speckit.constitution` |
| `POST` | `/v1/projects/{projectId}/sdd/specify` | `speckit.specify` |
| `POST` | `/v1/projects/{projectId}/sdd/clarify` | `speckit.clarify` |
| `POST` | `/v1/projects/{projectId}/sdd/plan` | `speckit.plan` |
| `POST` | `/v1/projects/{projectId}/sdd/checklist` | `speckit.checklist` |
| `POST` | `/v1/projects/{projectId}/sdd/tasks` | `speckit.tasks` |
| `POST` | `/v1/projects/{projectId}/sdd/analyze` | `speckit.analyze` |
| `POST` | `/v1/projects/{projectId}/sdd/implement` | `speckit.implement` |
| `POST` | `/v1/projects/{projectId}/sdd/converge` | `speckit.converge` |
| `POST` | `/v1/projects/{projectId}/sdd/commands/{command}` | Any installed `speckit.<name>` or `speckit.<ext>.<name>` |
| `POST` | `/v1/projects/{projectId}/sdd/prompt` | Free-form prompt via Spec Kit's `type: prompt` step |

### Request body

| Field | Type | Default | Notes |
|---|---|---|---|
| `args` | `string` | `""` | Natural-language instructions / arguments (for slash commands; do not send on `/prompt`). |
| `prompt` | `string` | *(required on `/prompt`)* | Prompt text (only for `/sdd/prompt`). |
| `feature` | `string` | *(active feature)* | Feature directory slug under `specs/` (sets `SPECIFY_FEATURE` and `SPECIFY_FEATURE_DIRECTORY`). |
| `integration` | `string` | `"auto"` | Override coding-agent integration (e.g. `claude`, `copilot`, `opencode`). |
| `model` | `string` | *(agent default)* | Model override passed to the integration. |
| `reasoning_effort` | `string` | *(unset)* | Dispatch setting forwarded to integrations that support it. |
| `context_size` | `string` | *(unset)* | Dispatch setting forwarded to integrations that support it. |
| `stream` | `boolean` | `false` | When `true`, disables step buffering (`capture: false`) and streams live agent stdout/stderr over SSE `/v1/jobs/{id}/events`. |
| `capture` | `boolean` | `!stream` | Capture step output inside the workflow JSON result. |
| `timeout` | `integer` | *(CLI default)* | Per-step capture timeout in seconds (`5`–`3600`). |
| `sync` | `boolean` | `false` | When `false`, returns `202` with a job ID. When `true`, waits and returns the final envelope (`200` / `422`). |

### Example: live-streaming `/speckit.plan`

```bash
JOB_ID=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/sdd/plan" \
  -d '{
    "args": "Use Fastify + Postgres + Prisma. Expose REST endpoints with OpenAPI.",
    "feature": "001-user-auth",
    "integration": "claude",
    "stream": true
  }' | jq -r '.job.id')

# Watch live agent output over Server-Sent Events
curl -N -H "Authorization: Bearer $TOKEN" "$BASE/v1/jobs/$JOB_ID/events"
```

---

## 2. Multi-turn SDD sessions (for `/speckit.clarify` & Q&A)

Commands like `/speckit.clarify` ask targeted questions and wait for answers. Because headless agent CLI calls are stateless, `speckit-rest` provides a **session API** that stores turns (and persists them to `<stateDir>/sessions.json` when `--state-dir` is enabled) and feeds the accumulated transcript into each follow-up reply.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/v1/projects/{projectId}/sdd/sessions` | List sessions for a project |
| `POST` | `/v1/projects/{projectId}/sdd/sessions` | Start a session (`command` defaults to `"speckit.clarify"`, optional `message`, `feature`, `integration`, `model`, `stream`, `sync`) |
| `GET` | `/v1/projects/{projectId}/sdd/sessions/{sessionId}` | Inspect session metadata and all `turns` (`user` / `assistant`) |
| `POST` | `/v1/projects/{projectId}/sdd/sessions/{sessionId}/reply` | Send follow-up answers (`{ "message": "...", "stream"?: bool, "sync"?: bool }`) |
| `DELETE` | `/v1/projects/{projectId}/sdd/sessions/{sessionId}` | Delete a session |

### Example: two-turn `/speckit.clarify`

```bash
# Turn 1: ask the agent to inspect spec.md and raise questions
SESSION_ID=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/sdd/sessions" \
  -d '{"command":"speckit.clarify","message":"Focus on session expiry and rate limits","feature":"001-user-auth","sync":true}' \
  | jq -r '.session.id')

# Read the assistant's questions
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects/demo/sdd/sessions/$SESSION_ID" \
  | jq -r '.session.turns[-1].text'

# Turn 2: send your answers so the agent updates spec.md
curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/sdd/sessions/$SESSION_ID/reply" \
  -d '{"message":"1) Access tokens expire in 15m, refresh in 7d. 2) Rate limit login to 10/min per IP.","sync":true}' | jq
```

---

## 3. Deterministic workspace & feature CRUD (no LLM)

Use these endpoints to build dashboards, review/edit artifacts between phases, or track task progress instantly.

| Method | Path | Risk | Purpose |
|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/sdd/status` | `read` | Dashboard: `initialized`, `hasConstitution`, `activeFeature`, and every feature with files & `tasks.md` counts (`total`, `completed`, `remaining`). |
| `GET` | `/v1/projects/{projectId}/sdd/constitution` | `read` | Read `.specify/memory/constitution.md`. |
| `PUT` | `/v1/projects/{projectId}/sdd/constitution` | `write` | Create/overwrite `.specify/memory/constitution.md` (`{ "content": "..." }`). |
| `PUT` | `/v1/projects/{projectId}/sdd/active-feature` | `write` | Switch active feature in `.specify/feature.json` (`{ "feature": "001-user-auth" }`). |
| `GET` | `/v1/projects/{projectId}/sdd/features` | `read` | List feature directories under `specs/`. |
| `GET` | `/v1/projects/{projectId}/sdd/features/{feature}` | `read` | Feature detail including full file list and parsed `tasks.md` items (`line`, `done`, `id`, `text`). |
| `GET` | `/v1/projects/{projectId}/sdd/features/{feature}/files/*` | `read` | Read any file inside `specs/{feature}/` (e.g. `spec.md`, `plan.md`, `tasks.md`, `contracts/api.md`). |
| `PUT` | `/v1/projects/{projectId}/sdd/features/{feature}/files/*` | `write` | Create/update any file inside `specs/{feature}/` (`{ "content": "..." }`, creates nested subdirectories automatically). |

## 4. Deterministic Spec Kit helper scripts

These endpoints execute the project's `.specify/scripts/bash/*.sh` scripts (falling back to `.specify/scripts/powershell/*.ps1` on Windows or when bash scripts are absent) with `--json`.

| Method | Path | Script | Body / Query parameters |
|---|---|---|---|
| `POST` | `/v1/projects/{projectId}/sdd/features` | `create-new-feature` | Body: `description` *(required)*, `short_name`, `number`, `timestamp`, `allow_existing_branch`, `dry_run` *(allowed in read-only mode)*. Returns `201` (or `200` for dry run). |
| `POST` | `/v1/projects/{projectId}/sdd/features/{feature}/setup-plan` | `setup-plan` | Body: optional `{ "persist": true }` (defaults to `SPECIFY_FEATURE_NO_PERSIST=1`). |
| `POST` | `/v1/projects/{projectId}/sdd/features/{feature}/setup-tasks` | `setup-tasks` | Body: optional `{ "persist": true }`. |
| `GET` | `/v1/projects/{projectId}/sdd/features/{feature}/prerequisites` | `check-prerequisites` | Query: `require_spec`, `require_tasks`, `include_tasks`, `paths_only`, `template`. |
| `GET` | `/v1/projects/{projectId}/sdd/templates/{name}` | `resolve-template` | Resolves composed template content (including preset overrides). |
