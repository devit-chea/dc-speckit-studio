# REST API & Client SDK Contract: ERD & Schema Designer

**Feature**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

All endpoints live under `/v1/erd` in `apps/speckit-rest`, follow Studio's structured response envelope (`{ ok: true, ... }` on success; `{ ok: false, error: { code, message, details? } }` on failure), enforce API-key authentication (`Bearer` token), `Origin`/CSRF validation, `@Mutating()` read-only guards, Zod payload validation, size bounds, and OpenAPI documentation in `apps/speckit-rest/src/modules/meta/openapi-paths.ts`.

---

## 1. Schema Projects (Isolated Workspaces)

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `GET` | `/v1/erd/projects` | Auth | List all isolated Schema Projects (`{ ok: true, projects: ErdProjectSummary[] }`). |
| `POST` | `/v1/erd/projects` | Auth + `@Mutating()` | Create standalone Schema Project `{ name, description?, id? }`. Initializes default namespace `public` and default sub-diagram `Overview`. Returns `201` `{ ok: true, project, schema, defaultDiagram }`. |
| `GET` | `/v1/erd/projects/:projectId` | Auth | Get project summary + list of sub-diagram summaries (`{ ok: true, project, diagrams }`). |
| `PATCH` | `/v1/erd/projects/:projectId` | Auth + `@Mutating()` | Rename or update description `{ name?, description? }`. |
| `POST` | `/v1/erd/projects/:projectId/duplicate` | Auth + `@Mutating()` | Deep-copy isolated project `{ name }` into a new independent `projectId` (excluding old ACP sessions). Returns `201`. |
| `GET` | `/v1/erd/projects/:projectId/deletion-preview` | Auth | Returns counts of tables, relationships, domains, sub-diagrams, and snapshots that will be permanently removed. |
| `DELETE` | `/v1/erd/projects/:projectId` | Auth + `@Mutating()` | Permanently delete isolated project. **Requires** `confirm=true` (query or body `{ confirm: true }`); returns `400 confirmation_required` otherwise. |

### ACP Project Resolver Bridge (Additive Extension)

- `GET /v1/projects?includeGroups=true&includeErd=true`
  - Existing callers without `includeErd=true` receive the exact unchanged response shape.
  - When `includeErd=true`, response additionally includes `erdProjects: Array<{ id: string; name: string; workspaceId: string; path: string }>` where `workspaceId` is `erd:<projectId>` and `path` is the project's read-only `<stateDir>/erd-projects/<projectId>/agent-workspace` directory.

---

## 2. Canonical Schema, Search, Neighborhood & Atomic Batch Edits

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `GET` | `/v1/erd/projects/:projectId/schema` | Auth | Fetch full `CanonicalSchemaDocument` (supports `?domainId=` or `?namespaceId=` optional filtering for lightweight loads). |
| `GET` | `/v1/erd/projects/:projectId/search` | Auth | Global search across 1,000+ tables (`?q=&domainId=&namespaceId=&tag=&limit=50`). Returns ranked matches across tables, columns, relationships, indexes, enums, domains, and notes (`<500ms`). |
| `GET` | `/v1/erd/projects/:projectId/tables/:tableId/neighborhood` | Auth | Returns target `ErdTable`, incoming/outgoing `ErdRelationship[]`, and connected neighbor tables within `?hops=1\|2` (default `1`). |
| `POST` | `/v1/erd/projects/:projectId/impact-preview` | Auth | Computes `BlastRadiusSummary` for a candidate list of `SchemaMutationOp[]` without mutating state. |
| `PATCH` | `/v1/erd/projects/:projectId/schema/batch` | Auth + `@Mutating()` | Atomically applies `{ expectedRevision: number, confirm?: boolean, operations: SchemaMutationOp[] }`. Rejects stale revisions with `409 version_conflict`; requires `confirm: true` if any operation has destructive blast radius (`400 confirmation_required`). Returns `{ ok: true, revision, schema, diagnostics, inverseOperations }`. |
| `GET` | `/v1/erd/projects/:projectId/diagnostics` | Auth | Runs `SchemaValidatorService` and returns `{ ok: true, revision, summary: { errors, warnings }, diagnostics: ErdDiagnostic[] }`. |

### `SchemaMutationOp` Discriminated Union

Supported atomic operations (used identically by manual UI edits, undo/redo, and AI Change Proposals):
- Namespaces: `create_namespace`, `update_namespace`, `delete_namespace`
- Domains: `create_domain`, `update_domain`, `delete_domain`
- Enums: `create_enum`, `update_enum`, `delete_enum`
- Tables: `create_table`, `update_table`, `delete_table`
- Columns: `add_column`, `update_column`, `reorder_columns`, `delete_column`
- Indexes & Constraints: `create_index`, `update_index`, `delete_index`, `create_constraint`, `delete_constraint`
- Relationships: `create_relationship`, `update_relationship`, `delete_relationship`
- Sub-Diagrams (in proposals): `create_sub_diagram`, `update_sub_diagram`

---

## 3. Sub-Diagrams (Canvas Views)

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `GET` | `/v1/erd/projects/:projectId/diagrams` | Auth | List all Sub-Diagram summaries (`id`, `name`, `mode`, `tableCount`, `updatedAt`). |
| `POST` | `/v1/erd/projects/:projectId/diagrams` | Auth + `@Mutating()` | Create Sub-Diagram `{ name, description?, mode, domainIds?, tableIds? }`. Returns `201`. |
| `GET` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Auth | Fetch full `SubDiagramDocument` (coordinates, frames, notes, waypoints, density, viewport). |
| `PUT` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Auth + `@Mutating()` | Persist updated Sub-Diagram layout/metadata/table membership (removing a table here hides it from this sub-diagram only; never deletes from canonical schema). |
| `POST` | `/v1/erd/projects/:projectId/diagrams/:diagramId/duplicate` | Auth + `@Mutating()` | Duplicate Sub-Diagram layout under a new name. Returns `201`. |
| `DELETE` | `/v1/erd/projects/:projectId/diagrams/:diagramId` | Auth + `@Mutating()` | Delete Sub-Diagram view (never deletes canonical tables; prevents deleting the last remaining diagram or auto-recreates empty Overview). |

---

## 4. Snapshots & Structural Diff

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `GET` | `/v1/erd/projects/:projectId/snapshots` | Auth | List snapshot summaries ordered newest first. |
| `POST` | `/v1/erd/projects/:projectId/snapshots` | Auth + `@Mutating()` | Capture named snapshot `{ name, description? }`. Returns `201`. |
| `GET` | `/v1/erd/projects/:projectId/snapshots/diff` | Auth | Compare two states (`?from=<snapshotId>&to=<snapshotId\|current>`). Returns structured `SchemaDiff` (added/modified/removed tables, columns, relationships, indexes, enums, domains) + portable DDL diff text. |
| `POST` | `/v1/erd/projects/:projectId/snapshots/:snapshotId/restore` | Auth + `@Mutating()` | Restore canonical schema to snapshot state. **Requires** `{ confirm: true, expectedRevision }`; automatically saves a `pre_restore` snapshot first. |
| `DELETE` | `/v1/erd/projects/:projectId/snapshots/:snapshotId` | Auth + `@Mutating()` | Delete a snapshot (requires `confirm=true`). |

---

## 5. Offline Import & Export (No Live DB Connections)

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `POST` | `/v1/erd/projects/:projectId/import/preview` | Auth | Parse offline text payload `{ format: "dbml" \| "sql" \| "json", content: string, mode: "merge" \| "replace" }` (bounded to 10 MB). Returns parsed summary (`tables`, `relationships`, `enums`, `domains`), conflicts, and non-fatal `warnings[]` for skipped statements. |
| `POST` | `/v1/erd/projects/:projectId/import/apply` | Auth + `@Mutating()` | Commit parsed import `{ format, content, mode, expectedRevision, confirm? }` (`confirm: true` required when `mode === "replace"`). Captures automatic `pre_import` snapshot, generates domain sub-diagrams automatically when imported table count `> 120`, and returns updated schema + diagrams. |
| `GET` | `/v1/erd/projects/:projectId/export` | Auth | Export full project, `?domainId=`, or `?diagramId=` in `?format=sql\|dbml\|markdown\|json\|drawio`. Returns `{ ok: true, filename, mimeType, content }` (or downloadable attachment when `?download=1`). |

---

## 6. AI Change Proposals (Human-Reviewed Diffs)

| Method | Path | Guard | Description |
|--------|------|-------|-------------|
| `GET` | `/v1/erd/projects/:projectId/proposals` | Auth | List proposals (`?status=pending\|approved\|rejected`). |
| `POST` | `/v1/erd/projects/:projectId/proposals` | Auth + `@Mutating()` | Stage a new `ChangeProposal` `{ title, rationale, sessionId?, source, operations }`. Server validates every operation against canonical schema and computes `validation` + `blastRadius` **without mutating `schema.json`**. Returns `201` `{ ok: true, proposal }`. |
| `POST` | `/v1/erd/projects/:projectId/proposals/:proposalId/apply` | Auth + `@Mutating()` | Human approval gate: `{ expectedRevision, selectedOperationIndexes?, confirm? }`. Re-validates against current revision; returns `422 invalid_proposal` if invalid, `409 version_conflict` if stale, `400 confirmation_required` if destructive without `confirm: true`. On success, captures `pre_proposal` snapshot, applies atomically, marks proposal `approved`, and returns `{ ok: true, revision, schema, diagrams, diagnostics, inverseOperations }`. |
| `POST` | `/v1/erd/projects/:projectId/proposals/:proposalId/reject` | Auth + `@Mutating()` | Marks proposal `rejected` with optional `{ reason? }` without mutating schema. |

---

## 7. Standard Error Codes

| HTTP Status | `error.code` | When Returned |
|-------------|--------------|---------------|
| `400` | `bad_request` | Zod schema validation failure or malformed payload |
| `400` | `confirmation_required` | Destructive delete, replace import, restore, or destructive batch/proposal missing `confirm: true` |
| `401` | `unauthorized` | Missing or invalid Studio API key |
| `403` | `readonly_mode` | Mutating request when Studio runs in read-only mode |
| `404` | `erd_project_not_found` / `not_found` | Unknown ERD project, table, diagram, snapshot, or proposal |
| `409` | `version_conflict` | `expectedRevision` does not match current canonical `schema.revision` (returns `details.currentRevision`) |
| `413` | `payload_too_large` | Import or batch payload exceeds 10 MB safety cap |
| `422` | `invalid_proposal` | AI proposal contains invalid or conflicting operations (returns `details.errors`) |

---

## 8. Typed Client SDK (`@speckit-studio/client`)

`packages/client/src/erd.ts` (re-exported from `packages/client/src/browser.ts` and `packages/client/src/index.ts`) exposes typed methods mirroring every endpoint above:
- `listErdProjects`, `createErdProject`, `getErdProject`, `updateErdProject`, `duplicateErdProject`, `getErdProjectDeletionPreview`, `deleteErdProject`
- `getErdSchema`, `searchErdSchema`, `getErdTableNeighborhood`, `previewErdImpact`, `applyErdSchemaBatch`, `getErdDiagnostics`
- `listErdDiagrams`, `createErdDiagram`, `getErdDiagram`, `saveErdDiagram`, `duplicateErdDiagram`, `deleteErdDiagram`
- `listErdSnapshots`, `createErdSnapshot`, `diffErdSnapshots`, `restoreErdSnapshot`, `deleteErdSnapshot`
- `previewErdImport`, `applyErdImport`, `exportErdSchema`
- `listErdProposals`, `stageErdProposal`, `applyErdProposal`, `rejectErdProposal`
