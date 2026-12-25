# Research & Design Decisions: Domain-Scoped ERD Code View

**Feature**: `024-erd-code-domain-scope` | **Date**: 2026-12-11

## Codebase Findings (Current Gaps)

Inspection of the existing ERD designer implementation identified six concrete gaps preventing Code view from matching Diagram view's header-top domain/sub-diagram selection:

1. **Server export ignores `diagramId` for non-Draw.io formats**:
   - In `apps/speckit-erd/src/modules/erd/erd-schema.service.ts`, `exportSchema(projectId, opts)` only passes `opts.domainId` to `getSchema()` and ignores `opts.diagramId` for `sql`, `dbml`, `markdown`, and `json`. Even when the frontend explicitly requests `?diagramId=...`, the server returns the full project schema.
2. **Server filtered schema leaks unrelated enums, domains, and namespaces**:
   - `ErdSchemaService.getSchema(projectId, opts)` filters `tables` and `relationships`, leaving `enums`, `domains`, and `namespaces` unfiltered. Unrelated enums and domains from unselected domains appear in scoped SQL DDL, DBML, Markdown, and JSON exports.
3. **Draw.io exporter falls back to full project on empty diagrams**:
   - In `apps/speckit-erd/src/modules/erd/codecs/drawio-exporter.ts`, `diagram && diagram.nodes.length > 0 ? diagram.nodes : schema.tables.map(...)` causes an explicitly selected empty sub-diagram (`nodes.length === 0`) to fall back to rendering all tables in the project instead of an empty diagram.
4. **Code view defaults to `"project"` scope and ignores header-top diagram switches**:
   - In `apps/speckit-web/src/components/erd/erd-code-view.tsx`, `scope` initializes to `"project"`, `fallbackCode` runs `buildClientSchemaCode` on the unfiltered full `props.schema`, and `hasMatchingServerOutput` does not check `diagramId` or `diagramUpdatedAt`—causing stale server output from a previous diagram to remain visible when switching diagrams.
5. **Async race condition in `useErdWorkspace.loadDiagram`**:
   - In `apps/speckit-web/src/components/erd/use-erd-workspace.ts`, rapid calls to `loadDiagram(id)` lack a monotonic sequence check before `setActiveDiagram(res.diagram)`, allowing an earlier slow response to overwrite a newer selection.
6. **Unsafe partial-scope Edit mode & unguarded unsaved edits on diagram switch**:
   - In `apps/speckit-web/src/components/erd/erd-code-view.tsx`, Edit mode defaults `applyMode` to `"replace"`. If Code view renders a single domain subset by default, allowing `"replace"` on a partial snippet would wipe all unselected domains. Additionally, switching the header-top diagram selector while `isDirty` is true would silently overwrite unsaved edits.

---

## Design Decisions

### Decision 1: Authoritative Table Resolution for a Selected Sub-Diagram

- **Decision**: Resolve a sub-diagram's table set using the exact same source of truth as Diagram view (`ErdCanvas`) and the header-top selector badge (`SubDiagramSummary.tableCount`):
  - When `diagram.mode === "all"` (or no diagram is selected): include the full canonical schema (`all` tables, relationships, enums, domains, namespaces).
  - When `diagram.mode === "domain"` or `diagram.mode === "custom"`: include `schema.tables` whose `id` appears in `diagram.nodes` (`new Set(diagram.nodes.map((n) => n.tableId))`).
  - When `opts.domainId` is supplied on `GET /export` (e.g., direct API or domain-specific callers): filter to `t.domainId === opts.domainId` (intersecting with `diagram.nodes` if both `diagramId` and `domainId` are provided).
- **Rationale**: `ErdDiagramService.create` already populates `diagram.nodes` from `domainIds` for `mode === "domain"` diagrams, `ErdCanvas` renders `diagram.nodes`, and `ErdTopBar` displays `diagram.tableCount` (which equals `diagram.nodes.length`). Using `diagram.nodes` guarantees 100% 1:1 parity between the header-top table count, Diagram view, and Code view—including for single-domain, multi-domain combined, custom, and empty views.
- **Alternatives considered**:
  - *Filtering solely by `diagram.domainIds`*: Rejected because custom sub-diagrams have `domainIds: []`, and users may intentionally add/remove individual tables on a domain sub-diagram, which would cause Diagram view and Code view to diverge.

### Decision 2: Self-Contained Enum, Relationship, Domain, and Namespace Projection

- **Decision**: For any scoped subset (`filteredTables`), build a self-contained `CanonicalSchemaDocument` projection:
  - `tables`: `filteredTables` (preserving canonical order).
  - `relationships`: relationships where **both** `sourceTableId` and `targetTableId` belong to `filteredTables`.
  - `enums`: enums referenced by at least one column `dataType` in `filteredTables`. Matching normalizes `dataType` by trimming whitespace, stripping trailing array brackets `[]`, lowercasing, and matching either `en.name` (preferring same `namespaceId` or `"public"`) or `${namespaceName}.${en.name}`.
  - `domains`: domains referenced by `filteredTables` (`table.domainId`), plus explicit `diagram.domainIds` (or `opts.domainId`) so domain metadata remains accurate even for an empty domain view.
  - `namespaces`: namespaces referenced by `filteredTables` or `filteredEnums`.
- **Rationale**: Ensures every generated SQL DDL, DBML, JSON, Markdown, and Draw.io output is valid, deterministic, free of unresolved foreign-key or enum references, and free of out-of-scope domain clutter.
- **Alternatives considered**:
  - *Emitting cross-domain FKs as SQL/DBML comments*: Rejected because commented FKs complicate round-trip parsing/editing and diverge from existing `getSchema` filtering behavior; users wanting cross-domain FKs can select a combined multi-domain view or "All Domains".
  - *Including all project enums regardless of table references*: Rejected because a 1,000-table project can have dozens of domain-specific enums that pollute unrelated domains' DDL/DBML and Outline counts.

### Decision 3: Scoped Export Filenames & Sanitization

- **Decision**:
  - Full-project exports (`scope === "project"` or `diagram.mode === "all"` without `domainId`): keep existing filenames (`${project.id}.sql`, `${project.id}.dbml`, `${project.id}.md`, `${project.id}.schema.json`, `${project.id}-${diagram.id}.drawio`).
  - Scoped exports (subset `diagram` or `domainId`): derive a sanitized slug from `diagram.name` (or domain name, falling back to `diagram.id` / `domainId`) by lowercasing, replacing non-alphanumeric runs with `-`, trimming leading/trailing hyphens, and bounding length to 48 characters. Emit `${project.id}-${slug}.<ext>` (e.g., `billing-core-payments.sql`, `billing-core-payments.schema.json`, `billing-core-payments.drawio`).
- **Rationale**: Clearly distinguishes domain-scoped downloads from full-project exports while guaranteeing safe, portable filenames across macOS, Linux, and Windows with no path traversal or special-character injection.
- **Alternatives considered**:
  - *Using opaque internal IDs like `diag_abc123`*: Rejected as less readable for architects sharing SQL/DBML files, though retained as a safe fallback when a name contains no ASCII alphanumeric characters.

### Decision 4: Client + Server Projection Parity Without Premature Package Abstraction

- **Decision**: Implement the pure ~70-line projection function (`projectSchemaDocument`) in `apps/speckit-erd/src/modules/erd/codecs/schema-projection.ts` for authoritative server exports, and implement the matching client-side preview helper (`projectSchemaForDiagram`) in `apps/speckit-web/src/components/erd/erd-code-utils.ts` for zero-flash instant rendering, offline/SSR tests, and accurate symbol extraction.
- **Rationale**: Directly follows Constitution Principle V ("prefer writing small utilities twice before abstracting a shared workspace package") while ensuring zero visual flash when switching domains in Code view and keeping `packages/client` minimal (types + HTTP methods only).
- **Alternatives considered**:
  - *Creating a new shared `packages/erd-projection` workspace package*: Rejected as unnecessary workspace overhead for a single ~70-line pure function.
  - *Removing client fallback preview and showing a spinner on every switch*: Rejected because it causes jarring flashes on every header-top switch and breaks instant SSR/test rendering.

### Decision 5: Default Scope, Temporary Full-Project Toggle & Stale-Response Protection

- **Decision**:
  - Initialize `ErdCodeView` `scope` to `"diagram"` (following the header-top selection).
  - Whenever `props.activeDiagram?.id` changes, reset `scope` to `"diagram"`, reset `focusedSymbolId` to `null`, and reset `activeMatchIdx` to `0`.
  - Include `diagramId`, `diagramUpdatedAt`, `format`, `scope`, and `revision` in `serverOutput` matching and guard async fetches with a cancellation flag / sequence counter so out-of-order responses never overwrite the active view.
  - Guard `useErdWorkspace.loadDiagram` with a monotonic sequence ref so rapid header-top switches always settle on the latest clicked diagram.
  - Display an explicit scope badge in the Code view breadcrumb (`Domain: <name> · N tables` / `View: <name> · N tables` / `All Domains · N tables` / `Full Project · N tables`) and offer the scope selector (`<diagram.name> (N)` vs `Full Project (M)`) whenever the active header-top diagram is a subset (`mode !== "all"`).
- **Rationale**: Satisfies FR-001, FR-002, FR-007, FR-008, FR-010, and FR-011 cleanly with minimal UI chrome.

### Decision 6: Safe Partial-Scope Edit Mode & Unsaved-Edits Switch Guard

- **Decision**:
  - When `isScopedToSubset` is true (`effectiveScope === "diagram"` and `activeDiagram.mode !== "all"`), entering Edit mode enforces `effectiveApplyMode = "merge"` (disabling `"replace"` both visually and at the `previewErdImport` / `applyErdImport` call sites) and displays a clear inline indicator (`Merge only (scoped)`) plus a `"Switch to Full Project"` action for users who intentionally want full-schema replacement.
  - When `isDirty` is true in `ErdCodeView`, `ErdCodeView` notifies `ErdPage` via an `onDirtyChange` callback. If the user selects a different diagram from `ErdTopBar` or `ErdCatalogRail` while `viewMode === "code" && isCodeDirty`, `ErdPage` opens an Astryx `<Dialog>` asking to `"Keep Editing"` or `"Discard & Switch"` before invoking `ws.loadDiagram(id)`.
- **Rationale**: Satisfies FR-012, FR-013, and Constitution Principle IV (never silently destroy user state or unselected domains) without altering backend `applyImport` semantics.
- **Alternatives considered**:
  - *Disabling Edit mode completely when scoped to a domain*: Rejected because users still benefit from adding/merging tables or columns inside a domain via SQL/DBML without wiping other domains.
  - *Implementing partial-table diff replacement on the backend*: Rejected as high-risk scope creep; existing safe `merge` mode already guarantees 0 deletions outside scope and creates an automatic pre-import snapshot.
