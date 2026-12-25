# Data Model: Domain-Scoped ERD Code View

**Feature**: `024-erd-code-domain-scope` | **Date**: 2026-12-11

No relational database tables or SQLite migrations are added or modified by this feature. All entities below represent in-memory domain projections and UI state derived from existing canonical ERD entities (`CanonicalSchemaDocument` and `SubDiagramDocument`).

---

## Existing Canonical Entities (Unchanged)

- **`CanonicalSchemaDocument`**: Project-scoped schema containing `projectId`, `revision`, `namespaces`, `domains`, `enums`, `tables`, and `relationships`.
- **`SubDiagramDocument`**: Named canvas/header-top view belonging to a project, with `id`, `name`, `mode` (`"all" | "domain" | "custom"`), `domainIds`, `nodes` (`Array<{ tableId, x, y, ... }>`), `domainFrames`, `notes`, and `updatedAt`.
- **`SubDiagramSummary`**: Lightweight summary listed in the header-top selector, containing `id`, `name`, `mode`, `domainIds`, and `tableCount` (equal to `nodes.length`).

---

## Derived Entities & Value Objects

### 1. `SchemaScopeFilter` (Backend Projection Input)

Represents the filtering criteria applied before formatting an export.

| Field | Type | Validation / Rules |
|---|---|---|
| `diagram` | `SubDiagramDocument \| null` | Optional resolved sub-diagram from `diagramId`. If `diagram.mode === "all"`, no table filtering is applied from `diagram`. |
| `domainId` | `string \| undefined` | Optional explicit domain ID filter. If present alongside a subset `diagram`, table membership is the intersection of both filters. |

### 2. `ScopedSchemaProjection` (Derived `CanonicalSchemaDocument`)

A deterministic, self-contained subset of `CanonicalSchemaDocument` produced by `projectSchemaDocument(schema, filter)` (server) and `projectSchemaForDiagram(schema, activeDiagram, scope)` (client).

| Field | Projection Rule |
|---|---|
| `tables` | Full `schema.tables` when `scope === "project"` or `diagram.mode === "all"` (and no `domainId`); otherwise `schema.tables` matching `diagram.nodes` table IDs (and/or `domainId`). Preserves canonical table order. |
| `relationships` | `schema.relationships` where **both** `sourceTableId` and `targetTableId` exist in projected `tables`. |
| `enums` | `schema.enums` referenced by at least one column's normalized `dataType` across projected `tables` (stripping whitespace and trailing `[]`, matching either unqualified name in the table's namespace / `public` or `namespace.enum_name`). |
| `domains` | `schema.domains` whose `id` is referenced by any projected table's `domainId`, unioned with explicit `diagram.domainIds` (for `mode === "domain"`) or `filter.domainId`. |
| `namespaces` | `schema.namespaces` whose `id` is referenced by any projected table or projected enum. |
| `projectId`, `revision`, `schemaVersion`, `createdAt`, `updatedAt` | Preserved verbatim from source `CanonicalSchemaDocument`. |

**Invariants**:
1. **Parity**: For any `diagram` with `mode !== "all"`, `projected.tables.map(t => t.id)` is identical to the existing tables placed in `diagram.nodes` (the exact table set rendered in Diagram view).
2. **Self-containment**: Every relationship in `projected.relationships` references two tables present in `projected.tables`; every enum referenced by a column in `projected.tables` (when defined in `schema.enums`) is present in `projected.enums`.
3. **Empty Preservation**: When `diagram.mode !== "all"` and `diagram.nodes.length === 0`, `projected.tables` is `[]` (never falls back to full `schema.tables`).

### 3. `CodeViewScopeState` (Frontend UI State)

| Field | Type | Default & Transitions |
|---|---|---|
| `scope` | `"diagram" \| "project"` | Defaults to `"diagram"`. Resets to `"diagram"` whenever `activeDiagram?.id` changes. Can be toggled to `"project"` temporarily by user without mutating `activeDiagram`. |
| `effectiveScope` | `"diagram" \| "project"` | `"diagram"` if `scope === "diagram" && activeDiagram !== null`, else `"project"`. |
| `isScopedToSubset` | `boolean` | `effectiveScope === "diagram" && activeDiagram !== null && activeDiagram.mode !== "all"`. |
| `effectiveApplyMode` | `"merge" \| "replace"` | Forced to `"merge"` whenever `isScopedToSubset === true`; user-selectable (`"replace" \| "merge"`) only when `isScopedToSubset === false`. |
| `serverOutput` | `{ format, scope, diagramId, diagramUpdatedAt, revision, filename, mimeType, content } \| null` | Considered matching only when ALL five keys (`format`, `scope`, `diagramId`, `diagramUpdatedAt`, `revision`) match the current active view. |
| `pendingDiagramSwitchId` | `string \| null` (in `ErdPage`) | Set when `viewMode === "code" && isCodeDirty` and the user attempts to select a different diagram from the header-top or catalog rail; cleared on confirm or cancel. |

### State Transitions (Header-Top Switch While in Code View)

```text
[Code View: Clean (View or Edit, !isDirty)]
  -- select diagram B in header-top -->
  loadDiagram(B) -> activeDiagram = B -> scope resets to "diagram"
  -> focusedSymbolId = null, activeMatchIdx = 0
  -> scopedSchema recomputes immediately (zero-flash client preview)
  -> authoritative server export fetched with latest sequence guard

[Code View: Edit Mode (isDirty === true)]
  -- select diagram B in header-top -->
  pendingDiagramSwitchId = B -> Confirmation Dialog shown
    |-- "Keep Editing" ----> pendingDiagramSwitchId = null (draft preserved, stays on A)
    |-- "Discard & Switch" -> pendingDiagramSwitchId = null -> loadDiagram(B)
                              -> mode resets to "view", draft cleared, renders B
```
