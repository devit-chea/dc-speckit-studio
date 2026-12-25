# Phase 0 Research: Dedicated ERD & Production Database Schema Designer

**Feature**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

This document resolves all architectural, dependency, scalability, storage, interoperability, and AI integration choices before Phase 1 data modeling and contract design.

---

## 1. Interactive Draw.io-Like Canvas Engine for 1,000+ Tables

- **Decision**: Use `@xyflow/react` (`13.0.3`, MIT license, `peerDependencies: react >=18, react-dom >=18`, 1.3 MB unpacked) inside `apps/speckit-web` with:
  1. Built-in viewport virtualization (`onlyRenderVisibleElements={true}`),
  2. Strict `React.memo` on custom nodes (`ErdTableNode`, `DomainGroupNode`, `StickyNoteNode`) and custom SVG edges (`CrowFootEdge`),
  3. Semantic zoom via `useStore((s) => s.transform[2])` switching density automatically (`< 0.45` header-only, `0.45–0.75` PK/FK keys-only, `>= 0.75` full columns) or obeying explicit user density override,
  4. Native `MiniMap`, `Background` (toggleable grid + `snapToGrid`), `Controls`, multi-select drag/align, and custom SVG `<defs>` Crow's Foot markers (`ERone`, `ERzeroToOne`, `ERmany`, `ERoneToMany`, `ERzeroToMany`) plus dashed stroke for optional/nullable relationships (so cardinality and optionality are never conveyed by color alone).
- **Rationale**:
  - Verified against npm registry: `@xyflow/react@13.0.3` supports React 19 cleanly, has only 4 lightweight runtime dependencies (`zustand`, `classcat`, `@xyflow/system`, `react-compiler-runtime`), and is MIT licensed.
  - Because custom nodes are standard React components styled with Astryx design tokens (`@astryxdesign/core`), inline editing, keyboard accessibility, focus rings, domain color badges, and dark/light theme parity work natively without duplicating UI primitives on a raw HTML5 `<canvas>`.
  - Combined with **Sub-Diagrams** (typical working views of 20–100 tables), **Domain Overview Mode**, and **1-hop / 2-hop Focus Mode**, viewport virtualization keeps 1,000-table schemas responsive well within SC-002 (<2s load, smooth pan/zoom) and SC-003 (<500ms search, <1s neighborhood focus).
- **Alternatives Considered**:
  - *Raw HTML5 Canvas / Konva*: High rendering ceiling for 1,000+ flat boxes simultaneously, but poor keyboard accessibility (WCAG AA failure without shadow DOM), complex inline editing, and broken Astryx token/theme integration.
  - *Cytoscape.js*: Strong graph layout algorithms, but canvas-based rendering lacks rich structured table rows, inline column editing, and draw.io-like container/note UX.
  - *Excalidraw*: Sketch-oriented freeform drawing rather than structured canonical entity/column modeling with Crow's Foot handles.
  - *Mermaid (`mermaid` already in `speckit-web`)*: Read-only static SVG rendering; cannot support drag-and-drop positioning, inline editing, snap-to-grid, or 1,000-table interactive exploration.

---

## 2. Deterministic Auto-Layout Engine

- **Decision**: Use `@dagrejs/dagre` (`3.1.4`, MIT license, 1.4 MB unpacked, single dep `@dagrejs/graphlib`) for directed layered layout of sub-diagrams and individual domain clusters, paired with a small (~80-line) deterministic **2D shelf/grid domain packer** that arranges multiple Domain containers cleanly without overlap.
- **Rationale**:
  - Verified on npm: `@dagrejs/dagre@3.1.4` is MIT-licensed, ESM-compatible, synchronous, and runs in <25 ms on a 100-table sub-diagram.
  - Separating intra-domain layout (dagre) from inter-domain container packing avoids known compound-graph overlap bugs in dagre while producing crisp, draw.io-like domain blocks for 1,000-table schemas.
- **Alternatives Considered**:
  - *`elkjs` (`0.12.2`)*: Excellent compound hierarchical layouts, but licensed under `EPL-2.0 OR GPL-3.0-or-later` (copyleft friction for an MIT repo) and larger bundled footprint (~1.5 MB WASM/JS wrapper).
  - *Force-directed layouts (`d3-force`)*: Non-deterministic "hairball" results for ERDs; poor readability compared to orthogonal layered left-to-right / top-to-bottom layouts.

---

## 3. Standalone Project Storage & Isolation Architecture

- **Decision**: Add a dedicated NestJS feature module `apps/speckit-rest/src/modules/erd/` storing each isolated Schema Project under `<stateDir>/erd-projects/` with owner-only permissions (`0700` directories, `0600` files), per-project `KeyedMutex` serialization, atomic temp-file-plus-rename writes, and optimistic concurrency checks (`revision` counter returning `409 version_conflict` on stale updates).
  - Storage layout per isolated project:
    - `<stateDir>/erd-projects/index.json`: Registry of all Schema Projects (id, name, description, tableCount, relationshipCount, domainCount, createdAt, updatedAt).
    - `<stateDir>/erd-projects/<projectId>/schema.json`: Single canonical schema model (`revision`, namespaces, domains, enums, tables, columns, keys, constraints, indexes, relationships).
    - `<stateDir>/erd-projects/<projectId>/diagrams/<diagramId>.json`: Independent per-sub-diagram layout (node coordinates, pinned sizes, domain frames, sticky notes, density preference, viewport) so visual edits never rewrite the 1,000-table `schema.json`.
    - `<stateDir>/erd-projects/<projectId>/snapshots/<snapshotId>.json`: Immutable named checkpoints of `schema.json` for version diffing and confirmation-gated restore.
    - `<stateDir>/erd-projects/<projectId>/proposals/<proposalId>.json`: Persisted AI `ChangeProposal` records (`pending | approved | rejected`, structured operations, server-computed validation report, blast radius, timestamps).
    - `<stateDir>/erd-projects/<projectId>/agent-workspace/`: Synced read-only context workspace (`AGENTS.md`, `catalog-summary.json`, `domains/<domainSlug>.json`) used exclusively as the ACP agent's `cwd` so agents explore 1,000-table schemas cleanly without write access to `schema.json`.
- **Rationale**:
  - Matches `speckit-rest`'s existing zero-SQLite, file-backed `stateDir` architecture (`ProjectRegistry`, `GroupRegistry`) and satisfies Constitution Principle IV (`0600`/`0700`, atomic writes, confirmation-gated destructive actions) with zero new database runtime or native addons.
  - Strictly satisfies FR-003 (Q1: Option A — standalone Studio workspaces requiring no Git repo or `.specify/` folder, completely isolated from Spec Kit code projects and from each other).
  - At 1,000 tables + 2,000 relationships, `schema.json` is ~1.5–2.5 MB (~20 ms JSON parse/serialize in Node 20+), while individual sub-diagram layout saves touch only ~15–50 KB files.
- **Alternatives Considered**:
  - *Adding `better-sqlite3` to `speckit-rest`*: Would introduce native C++ addon builds and Node >=22 requirement to `speckit-rest` (currently pure JS on Node >=20.19) and require SQL migration scripts for a pure document-oriented design workspace.
  - *Browser `IndexedDB` / `localStorage` only*: Violates project isolation across clients, prevents `speckit-acp` / `speckit-mcp` agents from accessing canonical schema context, and loses data when browser storage is cleared.

---

## 4. Database-Agnostic Schema Representation & Offline Import / Export

- **Decision**: Implement a focused, **zero-dependency** backend parser/serializer suite in `apps/speckit-rest/src/modules/erd/codecs/`:
  - **Canonical Engine-Agnostic Model**: Represents namespaces, domains, custom enums, tables, columns (neutral presets like `uuid`, `integer`, `bigint`, `decimal`, `varchar`, `text`, `boolean`, `date`, `timestamp`, `json` + any freeform custom type string), composite primary keys, foreign-key relationships (`1:1`, `1:N`, `0..1:N`, `M:N`, `ON DELETE`/`ON UPDATE`), unique/check constraints, and indexes—no real database server or vendor dialect lock-in (per Q2 & Q3).
  - **Offline Import (`POST /v1/erd/projects/:projectId/import/preview` & `.../import/apply`)**: Zero-dep parsers for:
    1. **DBML** (`Table`, `Ref`, `Enum`, `TableGroup`, `Indexes`, `Note`),
    2. **Standard SQL DDL** (`CREATE TABLE`, `PRIMARY KEY`, `FOREIGN KEY ... REFERENCES`, `UNIQUE`, `CHECK`, `CREATE INDEX`, `CREATE TYPE ... AS ENUM`, `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY`),
    3. **Portable Schema Project JSON** (lossless round-trip backup/restore).
    Unrecognized statements (procedures, triggers, views, vendor pragmas) are reported non-destructively in `warnings[]` without failing the import.
  - **Offline Export (`GET /v1/erd/projects/:projectId/export`)**: Deterministic serializers for:
    1. **Standard Portable SQL DDL** (topologically ordered tables, PKs, FKs, indexes, enums, comments),
    2. **DBML**,
    3. **Structured Markdown Documentation** (domain index, per-table column/constraint/relationship tables),
    4. **Portable Project JSON Backup**,
    5. **Draw.io `.drawio` XML** (`<mxfile><diagram><mxGraphModel>` using standard `shape=table`, `shape=tableRow`, domain container swimlanes, and Crow's Foot `startArrow`/`endArrow` values `ERone`, `ERzeroToOne`, `ERmany`, `ERoneToMany`, `ERzeroToMany`).
  - **Visual SVG & PNG Export (Client-Side)**: Pure deterministic SVG renderer built directly from the active Sub-Diagram's canonical geometry and Crow's Foot paths, plus offscreen `<canvas>` rasterization to high-DPI PNG—avoiding fragile DOM-screenshot libraries (`html-to-image`) that break on StyleX variables and clip off-screen nodes.
- **Rationale**:
  - `@dbml/core@13.1.0` was evaluated on npm and rejected due to its **36.9 MB unpacked footprint** and 6 heavy transitive deps (`antlr4`, `lodash`, `lodash-es`, `luxon`, `parsimmon`, `pluralize`), which is disproportionate for a lean database-agnostic design tool.
  - Zero-dep codecs run in <50 ms for 1,000 tables, have deterministic unit tests, and give exact control over skipped-statement warnings and draw.io mxGraph XML output.
- **Alternatives Considered**:
  - *`@dbml/core`*: Rejected for 36.9 MB dependency bloat and multi-vendor parser complexity we explicitly do not need.
  - *`html-to-image` for PNG/SVG export*: Rejected because it misses off-viewport virtualized nodes when `onlyRenderVisibleElements={true}` is active and suffers from CSS/font inlining inconsistencies.

---

## 5. AI Agent & Prompt Integration with Human-Reviewed Proposals

- **Decision**: Reuse `apps/speckit-acp` and `apps/speckit-mcp` additively rather than creating a separate LLM gateway:
  1. **ACP Workspace Kind Extension**: Extend `WorkspaceKind` in `apps/speckit-acp/src/protocol.ts` from `"project" | "group"` to `"project" | "group" | "erd"`. Because `agent_sessions.workspace_kind` in SQLite (`apps/speckit-acp/src/registry/schema.ts`) is an unconstrained `TEXT` column, this is 100% additive with **zero SQLite schema migration**.
  2. **Scoped Project Resolution**: Extend `RestProjectResolver` in `apps/speckit-acp/src/projects.ts` to resolve `erd:<projectId>` workspaces via `speckit-rest` (`/v1/projects?includeGroups=true&includeErd=true`), setting the agent's `cwd` strictly to `<stateDir>/erd-projects/<projectId>/agent-workspace/` (mode `0700`, read-only context mirror of `catalog-summary.json`, `domains/*.json`, and `AGENTS.md`).
  3. **Targeted 1,000-Table MCP Tools (`apps/speckit-mcp`)**: Add project-scoped ERD tools backed by `speckit-rest`:
     - `erd_get_summary` (domains, namespaces, table/relationship counts, diagnostic counts)
     - `erd_search_schema` (fast search across 1,000+ tables/columns/relations/indexes)
     - `erd_get_table_neighborhood` (full table detail + 1–2 hop connected tables)
     - `erd_propose_changes` (submits a structured `ChangeProposal` with typed operations: `create_domain`, `update_domain`, `delete_domain`, `create_table`, `update_table`, `delete_table`, `add_column`, `update_column`, `delete_column`, `create_relationship`, `update_relationship`, `delete_relationship`, `create_index`, `delete_index`, `create_enum`, `update_enum`, `delete_enum`, `create_sub_diagram`, `update_sub_diagram`)
  4. **Zero-MCP Prompt Fallback**: In `apps/speckit-web`, if an ACP agent outputs a fenced ```` ```erd-proposal ```` JSON block without invoking MCP, the UI renders a **"Stage & Review Proposal"** card that posts the block to `POST /v1/erd/projects/:projectId/proposals` for identical server-side validation, blast-radius computation, and human approval.
  5. **Atomic Approval & Single-Step Undo**: Approving a proposal (`POST /v1/erd/projects/:projectId/proposals/:proposalId/apply`) validates all selected operations against the current `revision`, applies them atomically to `schema.json` (and creates/updates sub-diagrams if proposed), records an inverse undo entry in the client undo stack and an automatic pre-apply recovery checkpoint, and refreshes `agent-workspace/`.
- **Rationale**:
  - Works immediately with every ACP agent already supported by Spec Kit Studio (Claude Code, OpenCode, AGY, etc.) with zero extra API keys or provider setup.
  - Enforces Constitution Principles II & IV: agents can NEVER directly mutate `schema.json`, every untrusted LLM proposal is Zod-validated and integrity-checked at the `speckit-rest` boundary, and human confirmation is mandatory before applying.
  - Solves the 1,000-table context window problem cleanly: the agent queries `erd_get_summary`, `erd_search_schema`, and `erd_get_table_neighborhood` (and receives explicit user-selected scope pills in the prompt envelope) so it hooks into existing tables rather than duplicating entities.
- **Alternatives Considered**:
  - *Direct OpenAI/Anthropic SDK inside `speckit-rest`*: Rejected — violates Studio's ACP-first architecture, introduces new provider credentials to manage, and duplicates chat session persistence already solved by `speckit-acp`.
  - *Letting the agent edit `schema.json` directly on disk*: Rejected — violates FR-020/FR-021 (no unreviewed schema mutations, no corrupting canonical schema on malformed output) and Constitution Principle IV.

---

## 6. Undo / Redo & Client State Strategy

- **Decision**: Maintain a per-project command-history stack (up to 50 reversible steps) in `apps/speckit-web` backed by atomic patch/snapshot endpoints (`PATCH /v1/erd/projects/:projectId/schema/batch` and `PUT /v1/erd/projects/:projectId/diagrams/:diagramId`), where every user edit (Detail View field change, canvas node drag, relationship creation, or approved AI Change Proposal) records `{ forwardOps, inverseOps, label, diagramPatch? }`.
- **Rationale**:
  - Keeps undo/redo instant and unified across visual canvas moves, Detail View edits, and multi-table AI proposals (FR-018, SC-005), while every committed state stays durably persisted on `speckit-rest` with optimistic `revision` concurrency protection.
- **Alternatives Considered**:
  - *Server-side unbounded event sourcing*: Adds unnecessary storage and replay complexity for a local-first design tool when explicit named **Snapshots** already provide durable long-term version history and rollback.

---

## 7. Dedicated Sidebar Navigation & Astryx UI Composition

- **Decision**: Extend `apps/speckit-web/src/routes.ts` and `AppSideNav` with a top-level **ERD & Schema Designer** section (`#/erd` and `#/erd/:erdProjectId`) paralleling the existing `Sandbox` section, built 100% with `@astryxdesign/core` primitives (`Layout`, `LayoutPanel` resizable rails, `SideNavSection`, `TabList`, `TreeList`, `Toolbar`, `SegmentedControl`, `SearchInput`/`Input`, `Table`, `Card`, `Badge`, `Banner`, `Dialog`, `Drawer`, `CodeBlock`, `EmptyState`, `StatusDot`, `Kbd`, `Button`, `IconButton`).
- **Rationale**:
  - Satisfies FR-001 (dedicated top-level sidebar menu distinct from code repos and Sandbox), FR-028 (WCAG AA accessibility, keyboard navigation, color-independent indicators), and Constitution Principle V (Astryx-first UI with design tokens and zero hardcoded visual values).
- **Alternatives Considered**:
  - *Adding ERD as a sub-tab inside each Spec Kit code project*: Rejected — directly contradicts user requirement ("in dedicate sidebar menu and support its own project isolation as well") and Q1 Option A.
