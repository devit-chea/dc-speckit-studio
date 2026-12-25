# Workspaces & Verification

[← Docs Home](./README.md)

Beyond core SDD specs, `speckit-rest` provides dedicated APIs for Spec Kit's bundled **Bug Fixing** and **Idea Assessment** workspaces, project/hook/extension configs, and a safe **project verification** runner.

---

## 1. Bug Fixing Workspace (`.specify/bugs/<slug>/`)

Works alongside Spec Kit's bundled `bug` extension (`speckit.bug.assess`, `speckit.bug.fix`, `speckit.bug.test`). Every path check enforces Spec Kit's strict no-symlink-ancestor rule (refuses to follow symlinks anywhere under `.specify`, `.specify/bugs`, or the target file).

| Method | Path | Risk | Purpose |
|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/bugs` | `read` | List bug directories with `files` and `stages: { assessed, fixed, tested }`. |
| `GET` | `/v1/projects/{projectId}/bugs/{slug}` | `read` | Show one bug and its artifacts. |
| `GET` | `/v1/projects/{projectId}/bugs/{slug}/files/*` | `read` | Read a file inside `.specify/bugs/{slug}/` (`assessment.md`, `fix.md`, `test.md`, etc.). |
| `PUT` | `/v1/projects/{projectId}/bugs/{slug}/files/*` | `write` | Write a file (`{ "content": "..." }`). Creates `.specify/bugs/{slug}/` if needed. |
| `POST` | `/v1/projects/{projectId}/bugs/{slug}/assess` | `write` | Dispatch `/speckit.bug.assess` with `slug={slug}` pre-bound. |
| `POST` | `/v1/projects/{projectId}/bugs/{slug}/fix` | `write` | Dispatch `/speckit.bug.fix` with `slug={slug}` pre-bound. |
| `POST` | `/v1/projects/{projectId}/bugs/{slug}/test` | `write` | Dispatch `/speckit.bug.test` with `slug={slug}` pre-bound. |

The `assess`, `fix`, and `test` routes accept the same dispatch options as `/sdd/*` (`args`, `integration`, `model`, `stream`, `sync`, etc.).

```bash
curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/bugs/login-500/assess" \
  -d '{"args":"POST /auth/refresh returns 500 when token expired","stream":true}' | jq
```

---

## 2. Idea Assessment Workspace (`.specify/assessments/<slug>/`)

Works alongside Spec Kit's bundled `assess` extension (`intake.md`, `research.md`, `problem.md`, `concept.md`, `decision.md`), with the same strict no-symlink-ancestor enforcement.

| Method | Path | Risk | Purpose |
|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/assessments` | `read` | List assessments with `files` and `stages: { intake, research, defined, shaped, decided }`. |
| `GET` | `/v1/projects/{projectId}/assessments/{slug}` | `read` | Show one assessment and its files. |
| `GET` | `/v1/projects/{projectId}/assessments/{slug}/files/*` | `read` | Read a file inside `.specify/assessments/{slug}/`. |
| `PUT` | `/v1/projects/{projectId}/assessments/{slug}/files/*` | `write` | Write a file (`{ "content": "..." }`). |
| `POST` | `/v1/projects/{projectId}/assessments/{slug}/intake` | `write` | Dispatch `/speckit.assess.intake slug={slug}`. |
| `POST` | `/v1/projects/{projectId}/assessments/{slug}/research` | `write` | Dispatch `/speckit.assess.research slug={slug}`. |
| `POST` | `/v1/projects/{projectId}/assessments/{slug}/define` | `write` | Dispatch `/speckit.assess.define slug={slug}`. |
| `POST` | `/v1/projects/{projectId}/assessments/{slug}/shape` | `write` | Dispatch `/speckit.assess.shape slug={slug}`. |
| `POST` | `/v1/projects/{projectId}/assessments/{slug}/decide` | `write` | Dispatch `/speckit.assess.decide slug={slug}`. |

---

## 3. Project, Hooks & Extension Config API

Inspect and manage `.specify/` configuration files directly.

| Method | Path | Risk | Purpose |
|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/config/project` | `read` | Returns parsed `initOptions`, `integration`, `feature`, plus raw `hooksYaml` (`.specify/extensions.yml`) and `catalogsYaml` (`.specify/extension-catalogs.yml`). |
| `GET` | `/v1/projects/{projectId}/config/hooks` | `read` | Read `.specify/extensions.yml`. |
| `PUT` | `/v1/projects/{projectId}/config/hooks` | `write` | Update `.specify/extensions.yml` (`{ "content": "..." }`). |
| `GET` | `/v1/projects/{projectId}/config/extensions/{extensionId}` | `read` | Read `.specify/extensions/{id}/{id}-config.yml` (plus its template if present). |
| `PUT` | `/v1/projects/{projectId}/config/extensions/{extensionId}` | `write` | Update `.specify/extensions/{id}/{id}-config.yml` (`{ "content": "..." }`). |

---

## 4. Safe Project Verification Runner

Verify that code written by `/sdd/implement` passes tests, builds, and lints — **without** exposing arbitrary shell execution.

| Method | Path | Risk | Purpose |
|---|---|---|---|
| `GET` | `/v1/projects/{projectId}/verify/targets` | `read` | Auto-detect available verification targets in the project. |
| `POST` | `/v1/projects/{projectId}/verify/{target}` | `write` | Run one detected target as an async job (`202` + live SSE logs at `/v1/jobs/{id}/events`), or wait with `{ "sync": true }`. |

### Auto-detected targets

- **Node (`package.json`):** Standard scripts named `test`, `build`, `lint`, `typecheck`, `check` — executed via `pnpm`, `yarn`, or `npm` (detected from lockfiles).
- **Python (`pyproject.toml` / `pytest.ini`):** `pytest` (also aliased as `test` if unset).
- **Go (`go.mod`):** `go-test` (`go test ./...`), `go-build` (`go build ./...`).
- **Rust (`Cargo.toml`):** `cargo-test` (`cargo test`), `cargo-check` (`cargo check`).

```bash
# Discover targets
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/v1/projects/demo/verify/targets" | jq

# Run tests with live SSE output
JOB_ID=$(curl -s -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST "$BASE/v1/projects/demo/verify/test" -d '{}' | jq -r '.job.id')
curl -N -H "Authorization: Bearer $TOKEN" "$BASE/v1/jobs/$JOB_ID/events"
```
