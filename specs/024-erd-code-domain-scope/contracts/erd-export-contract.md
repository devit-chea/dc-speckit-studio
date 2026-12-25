# Interface Contract: Scoped ERD Export & Code View

**Feature**: `024-erd-code-domain-scope` | **Date**: 2026-12-11

## 1. HTTP API Contract (`apps/speckit-erd`)

### `GET /v1/erd/projects/:projectId/export`

Additive refinement of the existing authenticated export endpoint (`ErdLifecycleController.exportSchema`) and OpenAPI specification (`apps/speckit-erd/src/modules/meta/openapi.ts`).

#### Query Parameters

| Parameter | Type | Required | Description |
|---|---|---|---|
| `format` | `"sql" \| "dbml" \| "markdown" \| "json" \| "drawio"` | No (default `"dbml"`) | Output representation format. Unknown values return `400 invalid_export_format`. |
| `diagramId` | `string` | No | Sub-diagram ID to scope the export. Applies to **all** formats (`sql`, `dbml`, `markdown`, `json`, `drawio`). If the referenced diagram has `mode === "all"`, exports the full project schema. If the diagram does not exist in `projectId`, returns `404 not_found`. |
| `domainId` | `string` | No | Domain ID to scope the export. If supplied together with a subset `diagramId`, intersects table membership. |

#### Response (`200 OK`)

```json
{
  "ok": true,
  "filename": "billing-core-payments.sql",
  "mimeType": "application/sql",
  "content": "-- Portable SQL DDL Export (Project: billing-core, Revision: 4)\n..."
}
```

#### Behavioral Contract by Scope

1. **Full Project** (neither `diagramId` nor `domainId`, OR `diagramId` points to a `mode === "all"` diagram with no `domainId`):
   - `content` contains all project tables, relationships, enums, domains, and namespaces.
   - `filename`:
     - `sql`: `${projectId}.sql`
     - `dbml`: `${projectId}.dbml`
     - `markdown`: `${projectId}.md`
     - `json`: `${projectId}.schema.json`
     - `drawio`: `${projectId}-${diagram.id}.drawio` (preserves existing behavior)
2. **Subset Scope** (`diagramId` pointing to `mode === "domain"` or `mode === "custom"`, OR `domainId` provided):
   - `content` is generated from `projectSchemaDocument(fullSchema, { diagram, domainId })`:
     - Only tables in scope are emitted.
     - Only relationships where both endpoints are in scope are emitted.
     - Only custom enums referenced by columns of in-scope tables are emitted.
     - Only domains/namespaces relevant to in-scope tables/enums (plus explicit target domain metadata) are emitted.
   - **Empty Subset** (`0` tables in scope):
     - Never falls back to full project tables in ANY format (including `drawio`, which renders an empty `<mxGraphModel>` canvas with root cells `0` and `1` and any diagram notes/frames, with zero table shapes).
   - `filename`:
     - Derives `scopeSlug = sanitizeFilenameSlug(scopeLabel, fallbackId)` (`[a-z0-9-]`, max 48 chars).
     - `sql`: `${projectId}-${scopeSlug}.sql`
     - `dbml`: `${projectId}-${scopeSlug}.dbml`
     - `markdown`: `${projectId}-${scopeSlug}.md`
     - `json`: `${projectId}-${scopeSlug}.schema.json`
     - `drawio`: `${projectId}-${scopeSlug}.drawio`

#### Error Envelopes (Unchanged)

- `400`: `{ "ok": false, "error": { "code": "invalid_export_format", "message": "..." } }`
- `401` / `403`: Standard ERD API-key authentication / origin errors.
- `404`: `{ "ok": false, "error": { "code": "not_found", "message": "..." } }` when `projectId` or `diagramId` does not exist.

---

## 2. Client SDK Contract (`packages/client`)

No breaking changes required. Existing `exportErdSchema(projectId, opts: { format: ErdExportFormat; domainId?: string; diagramId?: string })` in `packages/client/src/erd.ts` already supports `diagramId` and `domainId` query parameters and returns `{ ok: true } & ErdExportResult`.

---

## 3. Frontend Component Interface Contract (`apps/speckit-web`)

### `ErdCodeViewProps` (Additive)

Adds optional dirty-state notification so `ErdPage` can guard header-top diagram switching when unsaved edits exist:

```ts
export interface ErdCodeViewProps {
  // ...existing props unchanged
  onDirtyChange?: (isDirty: boolean) => void;
}
```

### Pure Utility Contracts (`apps/speckit-web/src/components/erd/erd-code-utils.ts`)

- `projectSchemaForDiagram(schema: CanonicalSchemaDocument, activeDiagram: SubDiagramDocument | null, scope: "diagram" | "project"): CanonicalSchemaDocument`
- `sanitizeScopeSlug(rawName: string, fallbackId: string): string`
- `formatScopedExportFilename(projectId: string, format: ErdExportFormat, activeDiagram: SubDiagramDocument | null, scope: "diagram" | "project"): string`
- `describeCodeScope(schema: CanonicalSchemaDocument, scopedSchema: CanonicalSchemaDocument, activeDiagram: SubDiagramDocument | null, scope: "diagram" | "project"): { label: string; tableCount: number; isSubset: boolean }`
