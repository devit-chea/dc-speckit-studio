---

description: "Actionable, dependency-ordered implementation tasks for Dedicated ERD & Production Database Schema Designer"
---

# Tasks: Dedicated ERD & Production Database Schema Designer

**Input**: Design documents from `/specs/016-erd-schema-designer/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `quickstart.md`, `contracts/rest-api.md`, `contracts/mcp-and-agent.md`, `contracts/ui-routes-and-views.md`

**Tests**: Included per project Constitution Principle III (Test-First Verification — NON-NEGOTIABLE). Write each story's tests FIRST and verify they fail before implementing.

**Organization**: Tasks are grouped by user story (`US1`–`US5`) in priority order so each story can be implemented, tested, and demonstrated independently.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`..`[US5]`) — omitted for Setup, Foundational, and Polish phases
- Exact file paths are included in every task description; constrained entity fields cite `data-model.md` (`Entity.field`) directly

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install verified canvas/layout dependencies, scaffold the NestJS ERD module and shared DTOs, and create the synthetic 1,000-table test fixture.

- [X] T001 Install npm-verified MIT dependencies `@xyflow/react@13.0.3` and `@dagrejs/dagre@3.1.4` in `apps/speckit-web/package.json` and update `pnpm-lock.yaml`
- [X] T002 [P] Define canonical backend ERD domain types and `SchemaMutationOp` discriminated union in `apps/speckit-rest/src/modules/erd/erd.types.ts` covering `data-model.md` entities (`ErdProjectSummary`, `CanonicalSchemaDocument`, `ErdNamespace`, `ErdDomain`, `ErdEnum`, `ErdTable`, `ErdColumn`, `ErdIndex`, `ErdConstraint`, `ErdRelationship`, `SubDiagramDocument`, `SchemaSnapshotDocument`, `ChangeProposalDocument`)
- [X] T003 [P] Define shared public ERD client DTO types in `packages/client/src/erd-types.ts` aligned with `contracts/rest-api.md`
- [X] T004 [P] Create deterministic synthetic 1,000-table / 2,000-relationship multi-domain test schema generator in `apps/speckit-rest/test/erd/fixtures/generate-1000-table-schema.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core isolated persistence, Zod schema validation, schema quality validator, blast-radius/diff engine, read-only agent workspace mirror, and OpenAPI registration that ALL user stories depend on.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T005 [P] Write failing unit tests for owner-only (`0700`/`0600`) atomic file IO, slug path confinement, and Zod schema bounds (10 MB cap, field constraints) in `apps/speckit-rest/test/erd/erd-fs-and-schemas.test.ts`
- [X] T006 [P] Write failing unit tests for all 11 `ErdDiagnostic` rules (including Tarjan SCC cycle detection) and blast-radius/structural diff calculations in `apps/speckit-rest/test/erd/erd-validator-and-impact.test.ts`
- [X] T007 Implement atomic temp-file-plus-rename JSON storage and strict `projectId` path confinement under `<stateDir>/erd-projects/` in `apps/speckit-rest/src/modules/erd/erd-fs.ts` (enforcing `0700`/`0600` permissions per `data-model.md` §1)
- [X] T008 Implement Zod request, entity, and `SchemaMutationOp` validation schemas with 10 MB payload cap in `apps/speckit-rest/src/modules/erd/erd.schemas.ts` enforcing all constrained fields from `data-model.md` (`ErdProjectSummary.id`, `ErdProjectSummary.name`, `ErdProjectSummary.description`, `ErdProjectSummary.revision`, `ErdProjectSummary.tableCount`, `ErdProjectSummary.relationshipCount`, `ErdProjectSummary.domainCount`, `ErdProjectSummary.diagramCount`, `ErdProjectSummary.createdAt`, `ErdProjectSummary.updatedAt`; `CanonicalSchemaDocument.schemaVersion`, `CanonicalSchemaDocument.projectId`, `CanonicalSchemaDocument.revision`, `CanonicalSchemaDocument.namespaces`, `CanonicalSchemaDocument.domains`, `CanonicalSchemaDocument.enums`, `CanonicalSchemaDocument.tables`, `CanonicalSchemaDocument.relationships`, `CanonicalSchemaDocument.createdAt`, `CanonicalSchemaDocument.updatedAt`; `ErdNamespace.id`, `ErdNamespace.name`, `ErdNamespace.description`, `ErdNamespace.createdAt`, `ErdNamespace.updatedAt`; `ErdDomain.id`, `ErdDomain.name`, `ErdDomain.description`, `ErdDomain.colorToken`, `ErdDomain.createdAt`, `ErdDomain.updatedAt`; `ErdEnum.id`, `ErdEnum.namespaceId`, `ErdEnum.name`, `ErdEnum.values`, `ErdEnum.note`, `ErdEnum.createdAt`, `ErdEnum.updatedAt`; `ErdTable.id`, `ErdTable.namespaceId`, `ErdTable.domainId`, `ErdTable.name`, `ErdTable.note`, `ErdTable.tags`, `ErdTable.columns`, `ErdTable.indexes`, `ErdTable.constraints`, `ErdTable.createdAt`, `ErdTable.updatedAt`; `ErdColumn.id`, `ErdColumn.name`, `ErdColumn.dataType`, `ErdColumn.length`, `ErdColumn.precision`, `ErdColumn.scale`, `ErdColumn.isPrimaryKey`, `ErdColumn.pkOrder`, `ErdColumn.isNullable`, `ErdColumn.isUnique`, `ErdColumn.isAutoIncrement`, `ErdColumn.defaultValue`, `ErdColumn.note`, `ErdColumn.order`; `ErdIndex.id`, `ErdIndex.name`, `ErdIndex.columnIds`, `ErdIndex.isUnique`, `ErdIndex.filterNote`, `ErdIndex.note`; `ErdConstraint.id`, `ErdConstraint.name`, `ErdConstraint.kind`, `ErdConstraint.columnIds`, `ErdConstraint.expression`, `ErdConstraint.note`; `ErdRelationship.id`, `ErdRelationship.name`, `ErdRelationship.sourceTableId`, `ErdRelationship.sourceColumnIds`, `ErdRelationship.targetTableId`, `ErdRelationship.targetColumnIds`, `ErdRelationship.cardinality`, `ErdRelationship.isIdentifying`, `ErdRelationship.onDelete`, `ErdRelationship.onUpdate`, `ErdRelationship.note`, `ErdRelationship.createdAt`, `ErdRelationship.updatedAt`; `SubDiagramDocument.id`, `SubDiagramDocument.projectId`, `SubDiagramDocument.name`, `SubDiagramDocument.description`, `SubDiagramDocument.mode`, `SubDiagramDocument.domainIds`, `SubDiagramDocument.density`, `SubDiagramDocument.isGridVisible`, `SubDiagramDocument.isSnapToGrid`, `SubDiagramDocument.nodes`, `SubDiagramDocument.domainFrames`, `SubDiagramDocument.notes`, `SubDiagramDocument.edgeWaypoints`, `SubDiagramDocument.viewport`, `SubDiagramDocument.createdAt`, `SubDiagramDocument.updatedAt`; `SchemaSnapshotDocument.id`, `SchemaSnapshotDocument.projectId`, `SchemaSnapshotDocument.name`, `SchemaSnapshotDocument.description`, `SchemaSnapshotDocument.source`, `SchemaSnapshotDocument.baseRevision`, `SchemaSnapshotDocument.tableCount`, `SchemaSnapshotDocument.relationshipCount`, `SchemaSnapshotDocument.schema`, `SchemaSnapshotDocument.createdAt`; `ChangeProposalDocument.id`, `ChangeProposalDocument.projectId`, `ChangeProposalDocument.sessionId`, `ChangeProposalDocument.source`, `ChangeProposalDocument.title`, `ChangeProposalDocument.rationale`, `ChangeProposalDocument.status`, `ChangeProposalDocument.baseRevision`, `ChangeProposalDocument.operations`, `ChangeProposalDocument.validation`, `ChangeProposalDocument.blastRadius`, `ChangeProposalDocument.appliedRevision`, `ChangeProposalDocument.createdAt`, `ChangeProposalDocument.updatedAt`)
- [X] T009 [P] Implement deterministic `SchemaValidatorService` (all 11 `ErdDiagnostic` codes from `data-model.md` §3 including Tarjan SCC cycle check) in `apps/speckit-rest/src/modules/erd/erd-validator.service.ts`
- [X] T010 [P] Implement `SchemaImpactService` (blast-radius computation per `data-model.md` §4 and structural `SchemaDiff` between two `CanonicalSchemaDocument` states) in `apps/speckit-rest/src/modules/erd/erd-impact.service.ts`
- [X] T011 Implement `ErdWorkspaceSyncService` (atomic regeneration of read-only `<projectId>/agent-workspace/` containing `AGENTS.md`, `catalog-summary.json`, and `domains/*.json` per `contracts/mcp-and-agent.md` §1.3) in `apps/speckit-rest/src/modules/erd/erd-workspace-sync.service.ts`, wire `ErdModule` in `apps/speckit-rest/src/modules/erd/erd.module.ts` and `apps/speckit-rest/src/app.module.ts`, and register `/v1/erd/*` OpenAPI specs in `apps/speckit-rest/src/modules/meta/openapi-paths.ts`

**Checkpoint**: Foundation ready — user story implementation can now proceed incrementally (and in parallel where independent).

---

## Phase 3: User Story 1 - Dedicated Sidebar Workspace & Isolated Schema Projects (Priority: P1) 🎯 MVP

**Goal**: Provide a dedicated top-level **ERD Designer** sidebar menu with standalone, strictly isolated Schema Projects (create, list, open, rename, duplicate, deletion preview, confirmation-gated delete) requiring no Git repository or live database.

**Independent Test**: Open the dedicated ERD sidebar menu, create two standalone Schema Projects ("Commerce Platform" and "Hospital EHR"), switch between them and other Studio sections verifying zero data crossover and preserved state, and delete one project verifying explicit confirmation is required and the other project remains untouched.

### Tests for User Story 1 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T012 [P] [US1] Write failing REST integration tests for `/v1/erd/projects` CRUD, duplicate, deletion preview, `confirm: true` gate, read-only `403`, and strict cross-project isolation in `apps/speckit-rest/test/erd/erd-projects.integration.test.ts`
- [X] T013 [P] [US1] Write failing typed client tests for ERD project endpoints in `packages/client/test/erd-projects.test.ts`
- [X] T014 [P] [US1] Write failing web routing and dedicated sidebar section tests (`#/erd`, `#/erd/:projectId`, project switcher, read-only create/delete disabled) in `apps/speckit-web/src/components/erd/__tests__/erd-navigation.test.tsx`

### Implementation for User Story 1

- [X] T015 [US1] Implement `ErdProjectService` (standalone workspace creation with default `public` namespace and `Overview` sub-diagram, list, get, update, deep duplicate, deletion preview, confirmed delete) in `apps/speckit-rest/src/modules/erd/erd-project.service.ts` persisting `data-model.md` (`ErdProjectSummary.id`, `ErdProjectSummary.name`, `ErdProjectSummary.description`, `ErdProjectSummary.revision`, `ErdProjectSummary.tableCount`, `ErdProjectSummary.relationshipCount`, `ErdProjectSummary.domainCount`, `ErdProjectSummary.diagramCount`, `ErdProjectSummary.createdAt`, `ErdProjectSummary.updatedAt`)
- [X] T016 [US1] Implement `ErdProjectsController` (`/v1/erd/projects*` routes with `@Mutating()`, `@TelemetryMeta`, `KeyedMutex`, and `confirm: true` delete guard per `contracts/rest-api.md` §1) in `apps/speckit-rest/src/modules/erd/erd-projects.controller.ts`
- [X] T017 [P] [US1] Implement ERD project methods (`listErdProjects`, `createErdProject`, `getErdProject`, `updateErdProject`, `duplicateErdProject`, `getErdProjectDeletionPreview`, `deleteErdProject`) in `packages/client/src/erd.ts` and re-export from `packages/client/src/browser.ts` and `packages/client/src/index.ts`
- [X] T018 [P] [US1] Add `#/erd` and `#/erd/:projectId` hash route types, parser, and URL builders (preserving `view`, `diagramId`, `tableId`, `inspector`, `sessionId` per `contracts/ui-routes-and-views.md` §1) in `apps/speckit-web/src/routes.ts`
- [X] T019 [US1] Add dedicated top-level **ERD Designer** collapsible sidebar section (`Database` icon, `+ New Schema Project`, isolated project list with table counts, rename/duplicate/delete menu) in `apps/speckit-web/src/components/shell/app-side-nav.tsx`
- [X] T020 [US1] Create `ErdPage` landing/workspace shell (3-zone Astryx `Layout` + resizable `LayoutPanel`) in `apps/speckit-web/src/components/erd/erd-page.tsx`, project Create/Rename/Duplicate/Delete-confirmation dialogs in `apps/speckit-web/src/components/erd/erd-dialogs.tsx`, and wire routes & ERD project list state in `apps/speckit-web/src/app.tsx`

**Checkpoint**: User Story 1 (MVP) is complete and independently testable — dedicated sidebar menu and strictly isolated standalone Schema Projects work end-to-end.

---

## Phase 4: User Story 2 - Production Schema Authoring & Detailed Entity Inspector (Priority: P1)

**Goal**: Enable database-agnostic production schema authoring (namespaces, domains, enums, tables, columns with standard presets or freeform types, composite PKs, relationships/FKs, unique/check constraints, multi-column indexes), a high-density 1,000-table Catalog Explorer, and a dedicated Detail View / Inspector with blast-radius warnings and live portable DDL/DBML preview.

**Independent Test**: Create a multi-table production schema (`users`, `organizations`, `memberships` with composite PK, `invoices`, enum `invoice_status`, multi-column index, and FK referential actions), inspect and edit `invoices` exclusively in the Detail View, verify live DDL/DBML preview and incoming/outgoing links, and verify attempting to delete a referenced PK triggers a Blast-Radius confirmation warning.

### Tests for User Story 2 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T021 [P] [US2] Write failing REST integration tests for canonical schema read, global search (`<500ms` at 1,000 tables), 1-/2-hop neighborhood (`<1s`), impact preview, atomic batch mutations (`409 version_conflict`, `confirm: true` destructive guard, `inverseOperations`), and diagnostics endpoint in `apps/speckit-rest/test/erd/erd-schema.integration.test.ts`
- [X] T022 [P] [US2] Write failing web component tests for `ErdTableInspector` (columns, composite PK, indexes, constraints, incoming/outgoing relationship jump, DDL/DBML preview, blast-radius warning) and `ErdCatalogTable` filtering in `apps/speckit-web/src/components/erd/__tests__/erd-inspector-and-catalog.test.tsx`

### Implementation for User Story 2

- [X] T023 [US2] Implement `ErdSchemaService` (canonical read, ranked search across tables/columns/relations/indexes/enums/domains/notes, 1-/2-hop neighborhood graph extraction, atomic `SchemaMutationOp[]` execution with `expectedRevision` conflict detection, blast-radius `confirm: true` enforcement, `inverseOperations` generation, and `agent-workspace/` sync) in `apps/speckit-rest/src/modules/erd/erd-schema.service.ts` enforcing `data-model.md` (`CanonicalSchemaDocument.revision`, `ErdNamespace.name`, `ErdDomain.colorToken`, `ErdEnum.values`, `ErdTable.namespaceId`, `ErdTable.domainId`, `ErdTable.name`, `ErdColumn.dataType`, `ErdColumn.isPrimaryKey`, `ErdColumn.isNullable`, `ErdColumn.pkOrder`, `ErdColumn.order`, `ErdIndex.columnIds`, `ErdConstraint.kind`, `ErdConstraint.expression`, `ErdRelationship.sourceColumnIds`, `ErdRelationship.targetColumnIds`, `ErdRelationship.cardinality`, `ErdRelationship.isIdentifying`, `ErdRelationship.onDelete`, `ErdRelationship.onUpdate`)
- [X] T024 [US2] Implement canonical schema, search, neighborhood, impact-preview, batch-mutate, and diagnostics endpoints in `apps/speckit-rest/src/modules/erd/erd-schema.controller.ts` per `contracts/rest-api.md` §2
- [X] T025 [P] [US2] Add schema, search, neighborhood, impact-preview, batch-mutate, and diagnostics methods in `packages/client/src/erd.ts`
- [X] T026 [US2] Implement `useErdWorkspace` state hook (loads canonical schema + diagnostics, tracks `revision`, surfaces `409 version_conflict` reload banner, maintains 50-step Undo/Redo command stack across schema & layout edits) in `apps/speckit-web/src/components/erd/use-erd-workspace.ts`
- [X] T027 [P] [US2] Implement left-rail `ErdCatalogRail` (Sub-Diagrams list, Domains manager with Astryx color tokens, virtualized 1,000-table Entity Tree with domain/namespace/status filters) in `apps/speckit-web/src/components/erd/erd-catalog-rail.tsx`
- [X] T028 [P] [US2] Implement `ErdCatalogTable` (high-density filterable/sortable Catalog Grid for bulk review across 1,000+ tables with quick create/inspect actions) in `apps/speckit-web/src/components/erd/erd-catalog-table.tsx`
- [X] T029 [US2] Implement right-panel `ErdTableInspector` (Detail View for metadata, columns CRUD with database-agnostic presets + custom types, composite PK ordering, indexes, unique/check constraints, clickable incoming/outgoing relationships, domain assignment, notes, per-table diagnostics, and live SQL DDL / DBML preview) in `apps/speckit-web/src/components/erd/erd-table-inspector.tsx` and wire Blast-Radius confirmation dialog in `apps/speckit-web/src/components/erd/erd-dialogs.tsx` and `apps/speckit-web/src/components/erd/erd-page.tsx`

**Checkpoint**: User Stories 1 and 2 work independently — full production schema modeling, 1,000-table catalog browsing, and Detail View editing with blast-radius safety are live.

---

## Phase 5: User Story 3 - Draw.io-Like Interactive ERD Canvas & 1,000-Table Scalability (Priority: P1)

**Goal**: Deliver an interactive draw.io-like infinite ERD canvas (`@xyflow/react`) with Crow's Foot relationship notation, snap-to-grid, minimap, collapsible domain containers, sticky notes, auto-layout (`@dagrejs/dagre` + domain shelf packer), multiple independent Sub-Diagrams sharing one canonical schema, semantic zoom density modes, 1-/2-hop Focus Mode, and instant global search across 1,000+ tables.

**Independent Test**: Load the 1,000-table / 2,000-relationship fixture, verify auto-generated domain Sub-Diagrams load smoothly (`<2s`), pan/zoom through Semantic Zoom levels (Full → Keys → Header), toggle Snap-to-Grid & Auto-Layout, activate 1-hop and 2-hop Focus Mode (`<1s`), drag a Crow's Foot connector to add a relationship, press Delete to remove a table from a Sub-Diagram only without deleting it from the canonical schema, and confirm inline column edits sync across all Sub-Diagrams and the Detail View.

### Tests for User Story 3 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T030 [P] [US3] Write failing REST integration tests for Sub-Diagram CRUD, duplicate, layout persistence (separate from `schema.json`), auto-domain slicing above 120 tables, and 1,000-table load/search/neighborhood timing assertions in `apps/speckit-rest/test/erd/erd-diagrams-and-scale.integration.test.ts`
- [X] T031 [P] [US3] Write failing unit tests for `@dagrejs/dagre` intra-domain layout and non-overlapping 2D domain shelf packing in `apps/speckit-web/src/components/erd/__tests__/erd-layout.test.ts`
- [X] T032 [P] [US3] Write failing web tests for semantic zoom density transitions, Crow's Foot cardinality markers & solid/dashed non-color strokes, 1-/2-hop Focus Mode filtering, keyboard shortcuts, and non-destructive Sub-Diagram removal vs. canonical deletion in `apps/speckit-web/src/components/erd/__tests__/erd-canvas.test.tsx`

### Implementation for User Story 3

- [X] T033 [US3] Implement `ErdDiagramService` (Sub-Diagram CRUD, duplicate, per-diagram JSON persistence, non-destructive table hide, and automatic domain-grouped Sub-Diagram creation when table count `> 120`) in `apps/speckit-rest/src/modules/erd/erd-diagram.service.ts` persisting `data-model.md` (`SubDiagramDocument.id`, `SubDiagramDocument.projectId`, `SubDiagramDocument.name`, `SubDiagramDocument.description`, `SubDiagramDocument.mode`, `SubDiagramDocument.domainIds`, `SubDiagramDocument.density`, `SubDiagramDocument.isGridVisible`, `SubDiagramDocument.isSnapToGrid`, `SubDiagramDocument.nodes`, `SubDiagramDocument.domainFrames`, `SubDiagramDocument.notes`, `SubDiagramDocument.edgeWaypoints`, `SubDiagramDocument.viewport`, `SubDiagramDocument.createdAt`, `SubDiagramDocument.updatedAt`)
- [X] T034 [US3] Add Sub-Diagram endpoints (`/v1/erd/projects/:projectId/diagrams*` per `contracts/rest-api.md` §3) in `apps/speckit-rest/src/modules/erd/erd-schema.controller.ts` and client SDK methods in `packages/client/src/erd.ts`
- [X] T035 [P] [US3] Implement deterministic `@dagrejs/dagre` intra-domain layout and 2D shelf domain container packer in `apps/speckit-web/src/components/erd/erd-layout.ts`
- [X] T036 [P] [US3] Implement memoized `ErdTableNode` (`React.memo`, `useStore` semantic zoom `<0.45` header / `0.45–0.75` keys / `>=0.75` full, inline column quick-edit, Astryx tokens, explicit `PK`/`FK`/`UQ`/`NN` non-color badges) in `apps/speckit-web/src/components/erd/erd-table-node.tsx`
- [X] T037 [P] [US3] Implement `ErdDomainNode` (collapsible Astryx color-token domain container frame) in `apps/speckit-web/src/components/erd/erd-domain-node.tsx` and `ErdNoteNode` (freeform sticky note annotation) in `apps/speckit-web/src/components/erd/erd-note-node.tsx`
- [X] T038 [P] [US3] Implement `CrowFootEdge` (custom SVG Crow's Foot cardinality markers `1`, `0..1`, `1..N`, `0..N`, orthogonal/smoothstep routing with manual waypoint adjustment, solid identifying vs. dashed optional stroke, hover column highlight & accessible label) in `apps/speckit-web/src/components/erd/erd-crow-foot-edge.tsx`
- [X] T039 [US3] Implement `ErdCanvas` (`@xyflow/react` with `onlyRenderVisibleElements={true}`, `MiniMap`, toggleable `Background` snap-to-grid, floating Astryx `Toolbar` for `+ Table`, `+ Group`, `+ Note`, `Auto-Layout`, `Density`, `Focus 1-Hop/2-Hop`, drag-to-connect relationships, `Delete` removes from Sub-Diagram only with undoable toast) in `apps/speckit-web/src/components/erd/erd-canvas.tsx`
- [X] T040 [US3] Implement `ErdTopBar` (Sub-Diagram selector & manager, Canvas/Catalog `SegmentedControl`, instant global `⌘K` / `/` search popover across 1,000+ tables/columns/indexes/relations, Undo/Redo buttons, Save status, keyboard shortcut handler per `contracts/ui-routes-and-views.md` §4.4) in `apps/speckit-web/src/components/erd/erd-top-bar.tsx`
- [X] T041 [US3] Integrate `ErdTopBar`, `ErdCanvas`, Focus Mode, and Sub-Diagram persistence/undo into `apps/speckit-web/src/components/erd/use-erd-workspace.ts` and `apps/speckit-web/src/components/erd/erd-page.tsx`

**Checkpoint**: All three P1 stories (MVP + Production Schema Authoring + Draw.io-Like 1,000-Table Canvas) work cohesively and pass scale benchmarks.

---

## Phase 6: User Story 4 - AI Agent & Prompt-Driven Schema Co-Design (Priority: P2)

**Goal**: Embed a project-isolated AI Schema Agent & Prompt panel inside every Schema Project (backed by `speckit-acp` and `speckit-mcp` plus zero-MCP fenced-block fallback) that understands 1,000+ table schemas via targeted context/tools and produces human-reviewable, server-validated **Change Proposals (Schema Diffs)** with atomic apply and single-step undo.

**Independent Test**: Prompt the agent in an isolated Schema Project to generate a domain, extend existing tables without duplicating them, and perform impact analysis—verifying strict project isolation (`cwd` confined to `agent-workspace/`), zero unapproved mutations, server validation rejecting malformed proposals (`422 invalid_proposal`), clickable entity links in responses, atomic approval with `pre_proposal` snapshot, and single-step Undo (`⌘Z`).

### Tests for User Story 4 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T042 [P] [US4] Write failing REST integration tests for `/v1/erd/projects/:projectId/proposals` (stage, validate, reject invalid `422`, stale `409`, destructive `confirm: true`, atomic apply with `pre_proposal` snapshot, reject status transition, and `/v1/projects?includeErd=true` bridge) in `apps/speckit-rest/test/erd/erd-proposals.integration.test.ts`
- [X] T043 [P] [US4] Write failing ACP gateway tests verifying `WorkspaceKind = "erd"`, `erd:<projectId>` resolution via `RestProjectResolver`, `agent-workspace` `cwd` confinement, and session isolation in `apps/speckit-acp/test/erd-workspace.test.ts`
- [X] T044 [P] [US4] Write failing MCP tool contract tests for `erd_get_summary`, `erd_search_schema`, `erd_get_table_neighborhood`, `erd_list_diagnostics`, and `erd_propose_changes` in `apps/speckit-mcp/test/erd-tools.test.ts`
- [X] T045 [P] [US4] Write failing web component tests for `ErdAgentPanel` (context scope badge, prompt starters, clickable `[[table:...]]` links, zero-MCP ```` ```erd-proposal ```` staging) and `ErdProposalReview` (selective approve, reject, validation error display, undo registration) in `apps/speckit-web/src/components/erd/__tests__/erd-agent-and-proposals.test.tsx`

### Implementation for User Story 4

- [X] T046 [US4] Add additive `?includeErd=true` support returning `erdProjects` (`id`, `name`, `workspaceId: "erd:<id>"`, `path: "<agent-workspace>"`) in `apps/speckit-rest/src/modules/projects/projects.controller.ts` per `contracts/rest-api.md` §1
- [X] T047 [US4] Implement `ErdProposalService` (stage `pending` proposal without mutating `schema.json`, validate every `SchemaMutationOp` against canonical rules, compute `BlastRadiusSummary`, atomic selective/full apply with automatic `pre_proposal` snapshot and `inverseOperations`, reject transition) in `apps/speckit-rest/src/modules/erd/erd-proposal.service.ts` persisting `data-model.md` (`ChangeProposalDocument.id`, `ChangeProposalDocument.projectId`, `ChangeProposalDocument.sessionId`, `ChangeProposalDocument.source`, `ChangeProposalDocument.title`, `ChangeProposalDocument.rationale`, `ChangeProposalDocument.status`, `ChangeProposalDocument.baseRevision`, `ChangeProposalDocument.operations`, `ChangeProposalDocument.validation`, `ChangeProposalDocument.blastRadius`, `ChangeProposalDocument.appliedRevision`, `ChangeProposalDocument.createdAt`, `ChangeProposalDocument.updatedAt`)
- [X] T048 [US4] Implement proposal endpoints (`/v1/erd/projects/:projectId/proposals*` per `contracts/rest-api.md` §6) in `apps/speckit-rest/src/modules/erd/erd-lifecycle.controller.ts` and client SDK methods (`listErdProposals`, `stageErdProposal`, `applyErdProposal`, `rejectErdProposal`) in `packages/client/src/erd.ts`
- [X] T049 [P] [US4] Extend `WorkspaceKind` additively to `"project" | "group" | "erd"` in `apps/speckit-acp/src/protocol.ts` and resolve `erd:<projectId>` workspaces via `?includeErd=true` in `apps/speckit-acp/src/projects.ts` (zero SQLite migration per `contracts/mcp-and-agent.md` §1)
- [X] T050 [P] [US4] Implement the 5 project-scoped ERD MCP tools (`erd_get_summary`, `erd_search_schema`, `erd_get_table_neighborhood`, `erd_list_diagnostics`, `erd_propose_changes`) in `apps/speckit-mcp/src/erd-tools.ts` and register them in `apps/speckit-mcp/src/server.ts` per `contracts/mcp-and-agent.md` §2
- [X] T051 [P] [US4] Implement `ErdProposalReview` (structured diff cards for added/modified/deleted tables, columns, relationships, indexes, sub-diagrams; validation error/warning callouts; blast-radius confirmation; selective op toggles; Approve & Apply / Reject actions) in `apps/speckit-web/src/components/erd/erd-proposal-review.tsx`
- [X] T052 [US4] Implement `ErdAgentPanel` (reuses `useAgentChat`, `ConversationView`, and `AgentComposer` scoped strictly to `erd:<projectId>`, 5 curated prompt starters, transparent Context Scope badge, clickable `[[table:...]]`/`[[column:...]]` entity links, and zero-MCP fenced ```` ```erd-proposal ```` JSON parser with "Stage for Review") in `apps/speckit-web/src/components/erd/erd-agent-panel.tsx`
- [X] T053 [US4] Wire `ErdAgentPanel` and `ErdProposalReview` into the right inspector tabs and single-step Undo stack in `apps/speckit-web/src/components/erd/erd-page.tsx` and `apps/speckit-web/src/components/erd/use-erd-workspace.ts`

**Checkpoint**: User Story 4 is complete — AI agents collaborate safely on isolated Schema Projects up to 1,000+ tables with human-approved, single-step undoable Change Proposals.

---

## Phase 7: User Story 5 - Schema Quality Validation, Snapshots, Offline Import & Export (Priority: P2)

**Goal**: Provide a dedicated Validation Diagnostics panel, named Snapshots with structural diff and confirmed restore, strictly offline DBML/SQL DDL/JSON import (with preview and non-fatal skipped-statement warnings), and full offline export (portable SQL DDL, DBML, Markdown docs, JSON backup, `.drawio` mxGraph XML, SVG, and PNG).

**Independent Test**: Import an offline DBML or SQL DDL file with an intentionally missing PK and unindexed FK plus an unsupported `CREATE TRIGGER` statement; verify import preview reports the skipped warning cleanly, Diagnostics flags both issues with click-to-jump, save Snapshot `v1.0`, fix both issues, save `v1.1`, view structural & DDL diff between `v1.0` and `v1.1`, and export valid SQL DDL, DBML, Markdown, JSON backup, `.drawio` XML, SVG, and PNG.

### Tests for User Story 5 ⚠️

> **NOTE: Write these tests FIRST, ensure they FAIL before implementation**

- [X] T054 [P] [US5] Write failing unit tests for zero-dependency DBML parser and standard SQL DDL parser (including composite keys, enums, indexes, `ALTER TABLE ... FOREIGN KEY`, and non-fatal skipped-statement warnings) in `apps/speckit-rest/test/erd/erd-parsers.test.ts`
- [X] T055 [P] [US5] Write failing unit tests for portable SQL DDL, DBML, Markdown, JSON backup, and `.drawio` mxGraph XML (`shape=table`, `ERone`/`ERmany`/`ERzeroToMany`/`ERzeroToOne`) exporters (including lossless round-trip on 100% of modeled constructs) in `apps/speckit-rest/test/erd/erd-exporters.test.ts`
- [X] T056 [P] [US5] Write failing REST integration tests for Snapshots (create, list, structural diff, confirmed restore with automatic `pre_restore` snapshot), offline Import preview/apply (`merge` & `replace` confirmation gate, auto domain sub-diagrams above 120 tables), and Export formats in `apps/speckit-rest/test/erd/erd-lifecycle.integration.test.ts`
- [X] T057 [P] [US5] Write failing web tests for deterministic SVG/PNG exporter, `ErdDiagnosticsPanel` click-to-jump, `ErdSnapshotsPanel` diff & restore confirmation, and Import/Export dialogs in `apps/speckit-web/src/components/erd/__tests__/erd-lifecycle-ui.test.tsx`

### Implementation for User Story 5

- [X] T058 [P] [US5] Implement zero-dependency DBML parser (`Table`, `Ref`, `Enum`, `TableGroup`, `Indexes`, `Note`, skipped-statement `warnings[]`) in `apps/speckit-rest/src/modules/erd/codecs/dbml-parser.ts`
- [X] T059 [P] [US5] Implement zero-dependency standard SQL DDL parser (`CREATE TABLE`, inline & `ALTER TABLE` PK/FK/UNIQUE/CHECK, `CREATE INDEX`, `CREATE TYPE ... AS ENUM`, non-fatal `warnings[]` for triggers/views/procedures) in `apps/speckit-rest/src/modules/erd/codecs/sql-ddl-parser.ts`
- [X] T060 [P] [US5] Implement deterministic portable SQL DDL (topologically ordered), DBML, Markdown documentation, and lossless JSON backup serializers in `apps/speckit-rest/src/modules/erd/codecs/schema-exporter.ts`
- [X] T061 [P] [US5] Implement zero-dependency `.drawio` mxGraph XML serializer (`<mxfile><diagram><mxGraphModel>`, `shape=table`, domain swimlanes, Crow's Foot `ERone`/`ERzeroToOne`/`ERmany`/`ERoneToMany`/`ERzeroToMany`) in `apps/speckit-rest/src/modules/erd/codecs/drawio-exporter.ts`
- [X] T062 [US5] Implement `ErdSnapshotService` (capture immutable named snapshots, list summaries, structural + portable DDL diff via `SchemaImpactService`, confirmation-gated restore with automatic `pre_restore` checkpoint) in `apps/speckit-rest/src/modules/erd/erd-snapshot.service.ts` persisting `data-model.md` (`SchemaSnapshotDocument.id`, `SchemaSnapshotDocument.projectId`, `SchemaSnapshotDocument.name`, `SchemaSnapshotDocument.description`, `SchemaSnapshotDocument.source`, `SchemaSnapshotDocument.baseRevision`, `SchemaSnapshotDocument.tableCount`, `SchemaSnapshotDocument.relationshipCount`, `SchemaSnapshotDocument.schema`, `SchemaSnapshotDocument.createdAt`)
- [X] T063 [US5] Add Snapshot CRUD/diff/restore, offline Import preview/apply (with 10 MB bound, `replace` `confirm: true` guard, `pre_import` snapshot, and `>120`-table domain auto-slicing), and Export endpoints in `apps/speckit-rest/src/modules/erd/erd-lifecycle.controller.ts` and client SDK methods in `packages/client/src/erd.ts`
- [X] T064 [P] [US5] Implement deterministic pure SVG renderer and high-DPI offscreen `<canvas>` PNG exporter (capturing full active Sub-Diagram geometry + Crow's Foot edges even beyond current viewport) in `apps/speckit-web/src/components/erd/erd-svg-export.ts`
- [X] T065 [P] [US5] Implement `ErdDiagnosticsPanel` (categorized `error` / `warning` list with non-color severity icons + text badges and click-to-jump to table/column Detail View & canvas focus) in `apps/speckit-web/src/components/erd/erd-diagnostics-panel.tsx`
- [X] T066 [P] [US5] Implement `ErdSnapshotsPanel` (create named snapshot, compare any two snapshots or snapshot vs. current with structural & DDL diff viewer, confirmation-gated restore) in `apps/speckit-web/src/components/erd/erd-snapshots-panel.tsx`
- [X] T067 [US5] Implement offline Import Preview/Apply dialog (file upload or text paste for DBML/SQL/JSON, `merge`/`replace` selector, warning report) and Export dialog (full project / domain / sub-diagram scope across SQL, DBML, Markdown, JSON, `.drawio`, SVG, PNG) in `apps/speckit-web/src/components/erd/erd-dialogs.tsx` and wire Diagnostics & Snapshots tabs in `apps/speckit-web/src/components/erd/erd-page.tsx`

**Checkpoint**: All 5 User Stories are independently complete and verified.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Accessibility audit, security/read-only verification, documentation updates, and full workspace quality gate execution.

- [X] T068 [P] Audit WCAG AA accessibility and Astryx token purity across all components in `apps/speckit-web/src/components/erd/` (keyboard navigation for canvas toolbar, catalog tree, inspector forms, modal focus traps, inline form errors, light/dark theme parity, zero hardcoded visual values)
- [X] T069 [P] Audit security boundaries and telemetry coverage across `apps/speckit-rest/src/modules/erd/`, `apps/speckit-acp/src/projects.ts`, and `apps/speckit-mcp/src/erd-tools.ts` (`0700`/`0600` file modes, path confinement, 10 MB payload limits, `@TelemetryMeta` actions without sensitive content, read-only `403` enforcement, `409 version_conflict` UI reload recovery)
- [X] T070 [P] Update workspace documentation covering the new ERD Designer feature in `docs/web-dashboard.md`, `docs/api-reference.md`, `docs/mcp-server.md`, and `docs/security.md`
- [X] T071 Run full workspace verification ladder (`pnpm typecheck && pnpm build && pnpm test`) and Spec Kit CLI drift check (`pnpm --filter @speckit-studio/specify-cli test`) confirming zero regressions
- [X] T072 Execute all 5 end-to-end validation scenarios and 1,000-table timing checks documented in `specs/016-erd-schema-designer/quickstart.md` and record verification evidence

---

## Dependencies & Execution Order

### Phase Dependencies

- **Phase 1 (Setup)**: No dependencies — starts immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all user stories (`US1`–`US5`).
- **Phase 3 (US1 — P1 🎯 MVP)**: Depends on Phase 2 — establishes dedicated sidebar menu and isolated standalone Schema Projects.
- **Phase 4 (US2 — P1)**: Depends on Phase 2 and integrates into `ErdPage` / `erd-dialogs.tsx` from US1 (backend `ErdSchemaService` and client methods can start in parallel with US1 frontend).
- **Phase 5 (US3 — P1)**: Depends on US2 canonical schema state (`useErdWorkspace`) for canvas-to-canonical sync; backend `ErdDiagramService` and `erd-layout.ts` can run in parallel with US2 UI.
- **Phase 6 (US4 — P2)**: Depends on Phase 2 and US2 `ErdSchemaService` (proposals apply via canonical `SchemaMutationOp[]`); ACP (`T049`) and MCP (`T050`) extensions can run in parallel with `ErdProposalService` (`T047`).
- **Phase 7 (US5 — P2)**: Depends on Phase 2 (`SchemaValidatorService`, `SchemaImpactService`) and US2/US3 for UI integration; all 4 zero-dep codecs (`T058`–`T061`) and SVG exporter (`T064`) can run completely in parallel.
- **Phase 8 (Polish)**: Depends on all desired user stories being complete.

### Within Each User Story

1. Write failing automated tests FIRST (`⚠️` section) and confirm red run (Constitution Principle III).
2. Implement backend service/codec logic before controllers and client SDK methods.
3. Implement isolated leaf UI components (`[P]`) before wiring into `ErdPage` and `useErdWorkspace`.
4. Confirm story tests pass green and verify independent test criteria before advancing.

---

## Parallel Execution Examples

### User Story 1 (MVP)
```bash
# 1. Failing tests in parallel:
T012 apps/speckit-rest/test/erd/erd-projects.integration.test.ts
T013 packages/client/test/erd-projects.test.ts
T014 apps/speckit-web/src/components/erd/__tests__/erd-navigation.test.tsx

# 2. Independent SDK & route plumbing in parallel after T015/T016:
T017 packages/client/src/erd.ts
T018 apps/speckit-web/src/routes.ts
```

### User Story 3 (Draw.io-Like Canvas & 1,000-Table Scale)
```bash
# Independent canvas building blocks in parallel:
T035 apps/speckit-web/src/components/erd/erd-layout.ts
T036 apps/speckit-web/src/components/erd/erd-table-node.tsx
T037 apps/speckit-web/src/components/erd/erd-domain-node.tsx + erd-note-node.tsx
T038 apps/speckit-web/src/components/erd/erd-crow-foot-edge.tsx
```

### User Story 4 (AI Agent & Proposals)
```bash
# Cross-package agent extensions in parallel once T046/T047 are defined:
T049 apps/speckit-acp/src/protocol.ts + projects.ts
T050 apps/speckit-mcp/src/erd-tools.ts + server.ts
T051 apps/speckit-web/src/components/erd/erd-proposal-review.tsx
```

### User Story 5 (Codecs, Snapshots & Diagnostics)
```bash
# All four zero-dependency codecs in parallel:
T058 apps/speckit-rest/src/modules/erd/codecs/dbml-parser.ts
T059 apps/speckit-rest/src/modules/erd/codecs/sql-ddl-parser.ts
T060 apps/speckit-rest/src/modules/erd/codecs/schema-exporter.ts
T061 apps/speckit-rest/src/modules/erd/codecs/drawio-exporter.ts
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)
1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)** (`T001`–`T011`).
2. Complete **Phase 3 (US1)** (`T012`–`T020`).
3. **STOP and VALIDATE**: Confirm dedicated sidebar entry, isolated standalone Schema Projects, rename/duplicate/confirmed delete, and read-only enforcement work end-to-end.

### Production-Core Visual Designer Milestone (US1 + US2 + US3)
4. Add **Phase 4 (US2)** (`T021`–`T029`) for full entity/column/key/relationship authoring, 1,000-table Catalog, and Detail Inspector.
5. Add **Phase 5 (US3)** (`T030`–`T041`) for draw.io-like Crow's Foot canvas, Sub-Diagrams, Semantic Zoom, Auto-Layout, and Focus Mode — validate 1,000-table timing targets (`SC-002`, `SC-003`).

### Full AI-Assisted & Portable Studio Release (US4 + US5 + Polish)
6. Add **Phase 6 (US4)** (`T042`–`T053`) for project-isolated ACP/MCP AI co-design and human-reviewed Change Proposals.
7. Add **Phase 7 (US5)** (`T054`–`T067`) for Diagnostics, Snapshots/Diff, offline DBML/SQL/JSON Import, and SQL/DBML/Markdown/JSON/`.drawio`/SVG/PNG Export.
8. Complete **Phase 8 (Polish)** (`T068`–`T072`) before merge.

---

## Notes

- `[P]` tasks operate on separate files with no unmet dependencies and can be dispatched concurrently.
- All file writes under `<stateDir>/erd-projects/` must preserve `0700`/`0600` permissions and atomic rename semantics.
- Every task should remain small and cohesive (~150–300 lines per module) and be committed cleanly in logical increments after its tests turn green.
