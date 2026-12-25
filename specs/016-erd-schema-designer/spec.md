# Feature Specification: Dedicated ERD & Production Database Schema Designer

**Feature Branch**: `016-erd-schema-designer`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "let do research about creating dedicate EDR and database schema design tools with help from agents and prompt in dedicate sidebar menu and support its own project isolation as well, the tools should be can be use for production like design from begin to can support 1000 of tables, add/modify, view detail , view as draw-io like"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Dedicated Sidebar Workspace & Isolated Schema Projects (Priority: P1)

Database architects and developers need a dedicated top-level **ERD & Schema Designer** section in the main sidebar menu, separate from existing code-repository workflows. Within this workspace, users can create, browse, open, rename, duplicate, and delete independent standalone **Schema Projects**. Every Schema Project operates in complete isolation inside its own Studio workspace—with its own catalog of entities/tables, domains, sub-diagrams, visual layouts, snapshots, and AI agent conversations—requiring no Git repository, no live database server, and zero crossover between projects.

**Why this priority**: Dedicated navigation and strict project isolation form the foundational shell required before any schema authoring, visualization, or AI assistance can safely take place.

**Independent Test**: Can be fully tested by opening the dedicated ERD sidebar menu, creating two separate standalone Schema Projects (e.g., "Commerce Platform" and "Hospital EHR"), adding distinct tables and agent prompts to each, switching between them, and confirming zero data, layout, or conversation crossover—and confirming deleting one project requires explicit confirmation and leaves the other untouched.

**Acceptance Scenarios**:

1. **Given** a user opens Spec Kit Studio, **When** they look at the main sidebar menu, **Then** they see a dedicated **ERD & Schema Designer** top-level navigation section distinct from Spec Kit code projects and Sandbox management.
2. **Given** the user is inside the ERD & Schema Designer section, **When** they create a new Schema Project with a name and optional description, **Then** an isolated empty standalone Schema Project opens immediately ready for design without requiring a pre-existing code repository or database connection.
3. **Given** two Schema Projects exist ("Project A" and "Project B"), **When** the user adds tables, creates sub-diagrams, and chats with the design agent in "Project A" and then switches to "Project B", **Then** only "Project B"'s tables, diagrams, search results, and agent history are visible and accessible.
4. **Given** the user requests to delete an existing Schema Project, **When** they initiate deletion, **Then** the system requires explicit confirmation (naming the project and stating what will be permanently removed) before deleting the project's isolated data.

---

### User Story 2 - Production Schema Authoring & Detailed Entity Inspector (Priority: P1)

Users need a pure, database-agnostic schema and entity design tool that supports production-scale modeling from scratch without requiring any real database engine. Users can add, modify, and remove namespaces/schemas, entities/tables, fields/columns (with standard or freeform data types, lengths/precision, nullability, default values, and documentation notes), primary and composite keys, relationships/foreign keys (with cardinality and referential actions such as cascade, restrict, or set null), unique and check constraints, multi-column indexes, and custom enums/types. Selecting any table opens a dedicated **Detail View** where users can inspect and edit all entity metadata, columns, constraints, indexes, incoming/outgoing relationships, domain assignment, validation warnings, and a portable schema definition preview in one focused place.

**Why this priority**: Complete, flexible entity-relationship modeling and a clear detail view are essential for real production database design while staying decoupled from any specific database server.

**Independent Test**: Can be fully tested by creating a multi-table production schema (e.g., `users`, `organizations`, `memberships`, `invoices`) with composite keys, enums, check constraints, multi-column indexes, and foreign-key relationships, then inspecting and modifying a table exclusively via the Detail View and verifying all structural changes remain consistent across relationships and previews.

**Acceptance Scenarios**:

1. **Given** an open Schema Project, **When** the user adds a new table and defines columns with data types (chosen from standard presets or custom type text), primary key, nullability, defaults, and column descriptions, **Then** the table is persisted in the project's canonical schema catalog and immediately reflects in both the Detail View and diagram views.
2. **Given** two tables exist in the Schema Project, **When** the user creates a relationship linking a child column (or composite columns) to a parent key with specified cardinality and `ON DELETE` / `ON UPDATE` behavior, **Then** both tables' Detail Views display the relationship (outgoing on child, incoming on parent) and flag data-type mismatches if types differ.
3. **Given** a user selects a table from the catalog, search results, or diagram canvas, **When** they open the table's **Detail View**, **Then** they can inspect and modify its columns, keys, indexes, constraints, incoming/outgoing relationships, domain grouping, documentation notes, and read-only portable schema preview (generic SQL DDL / DBML) without leaving the workspace.
4. **Given** a user modifies or removes a column referenced by a relationship or index, **When** they attempt to apply the change, **Then** the system warns them about every affected relationship, index, and constraint and asks how to proceed instead of silently leaving broken references.

---

### User Story 3 - Draw.io-Like Interactive ERD Canvas & 1,000-Table Scalability (Priority: P1)

Users need to view, navigate, and visually edit their database schema in a **draw.io-like** interactive diagram experience: an infinite pannable and zoomable canvas with grid snapping, drag-and-drop table placement, Crow's Foot relationship connectors with orthogonal routing and readable cardinality endpoints, color-coded domain containers, freeform sticky notes/annotations, auto-layout, minimap navigation, and quick inline editing directly on the canvas. Because a single flat canvas of 1,000 tables becomes an unreadable "hairball", the tool MUST scale gracefully to 1,000+ tables through **Domains/Groups**, multiple **Sub-Diagrams (Views)** referencing the single canonical schema model, adjustable **Detail Density / Semantic Zoom** (table headers only, keys only, or full columns), **Focus / Neighborhood Mode** (isolating a table and its 1- or 2-hop related tables), and instant global search and jump.

**Why this priority**: The visual draw.io-like canvas and the ability to navigate and edit 1,000+ tables without visual or performance collapse are core requirements explicitly requested for production-scale design.

**Independent Test**: Can be fully tested by loading a 1,000-table production schema into a Schema Project, creating domain-specific sub-diagrams (e.g., 40–80 tables each), panning/zooming smoothly on the draw.io-like canvas, switching detail density levels, invoking Focus Mode on a central table to inspect its 1- and 2-hop neighborhood, dragging and connecting tables with Crow's Foot notation, and confirming edits made in one sub-diagram propagate everywhere the table appears.

**Acceptance Scenarios**:

1. **Given** a Schema Project with tables and relationships, **When** the user views the diagram canvas, **Then** tables render as structured entity blocks connected by Crow's Foot notation lines showing exact cardinality, and the user can pan, zoom, drag tables with optional snap-to-grid, toggle a minimap, add visual annotations/groups, and invoke auto-layout.
2. **Given** a user is on the draw.io-like canvas, **When** they drag a connector from a column or table handle to another table or double-click a table row, **Then** they can create relationships or edit table/column properties directly on the canvas while keeping the canonical schema synchronized.
3. **Given** a Schema Project containing 1,000+ tables across multiple business domains, **When** the user creates a focused **Sub-Diagram** (e.g., "Payments Domain") and adds a subset of tables (or adds an entire domain), **Then** the sub-diagram maintains its own independent visual layout and annotations while referencing the shared canonical table definitions (renaming a column in one sub-diagram updates it across all sub-diagrams and the Detail View).
4. **Given** a large diagram with hundreds of tables visible, **When** the user zooms out or switches detail density mode, **Then** table cards simplify progressively (from full columns → primary/foreign keys only → compact table header + domain badge) so structure remains legible and interaction stays smooth.
5. **Given** a user is inspecting any table in a 1,000-table schema, **When** they activate **Focus / Neighborhood Mode** (1-hop or 2-hop), **Then** directly connected parent and child tables are highlighted or isolated into a clean local view, and typing in global search jumps to any matching table, column, index, or relationship across all 1,000+ tables.

---

### User Story 4 - AI Agent & Prompt-Driven Schema Co-Design (Priority: P2)

Users need integrated AI agent assistance and prompt workflows inside each Schema Project to add, modify, review, and organize schemas from blank slate to mature 1,000-table architecture. From a dedicated agent/prompt panel scoped strictly to the active Schema Project, users can enter freeform natural-language prompts or choose curated prompt templates (such as generating a new domain from requirements, adding/modifying tables and columns, normalizing entities, proposing indexes, explaining impact of a column change, auditing naming/design anti-patterns, or generating a focused sub-diagram for a cross-cutting concern). The agent reads the active project's schema context (even at 1,000+ table scale, linking into existing tables rather than duplicating them) and returns a **Reviewable Change Proposal (Schema Diff)**—listing exact tables, columns, relationships, constraints, indexes, and sub-diagram updates—which the user can inspect, selectively accept or reject, and apply with full undo support.

**Why this priority**: Agent-assisted prompting turns blank-slate modeling and large-scale schema iteration into a fast, conversational workflow while keeping humans in full control of every schema edit.

**Independent Test**: Can be fully tested by prompting the agent in an isolated Schema Project to (a) generate a 10-table e-commerce schema from a business description, (b) add a multi-currency billing extension linked to existing `users` and `orders` tables without duplicating them, and (c) run an impact analysis before renaming a key column—verifying that every schema mutation is presented as an explicit reviewable diff before being applied and can be undone in one step.

**Acceptance Scenarios**:

1. **Given** an empty or existing Schema Project, **When** the user submits a natural-language design prompt (or selects a built-in prompt template) in the ERD agent panel, **Then** the agent responds with a structured explanation and a reviewable **Change Proposal** detailing every table, column, relationship, index, constraint, or sub-diagram to be added, modified, or removed.
2. **Given** the agent proposes changes to an existing multi-hundred-table schema, **When** the user reviews the Change Proposal, **Then** the proposal references existing tables accurately (flagging any potential naming conflicts or destructive alterations) and does not mutate the schema until the user explicitly approves it.
3. **Given** the user approves an agent Change Proposal, **When** the proposal is applied, **Then** the canonical schema and active diagram update immediately, the operation is recorded as a single undoable step (and labeled checkpoint), and the user can revert the entire batch with one undo action.
4. **Given** a user asks the agent an exploratory or analytical question (e.g., "Which tables are affected if I remove `orders.status`?" or "Create a sub-diagram showing all customer PII tables"), **When** the agent answers, **Then** referenced tables and columns are clickable links that highlight or open the corresponding Detail View or create the requested Sub-Diagram on approval.
5. **Given** two isolated Schema Projects exist, **When** the user chats with the agent in Project A, **Then** the agent can only inspect and propose changes to Project A and has zero access to Project B's schema or conversation history.

---

### User Story 5 - Schema Quality Validation, Snapshots, Text Import & Export (Priority: P2)

To use the designer reliably for production database architecture without requiring live database connections, users need automated schema quality diagnostics, point-in-time version snapshots with structural diffs, and offline text/file import and export. Users can inspect real-time validation diagnostics (such as missing primary keys, unindexed foreign keys, mismatched relationship types, duplicate names, orphaned tables, and circular dependency warnings), save named version snapshots and compare any two versions, import existing schema text definitions (DBML or standard SQL DDL), and export portable schema artifacts (generic SQL DDL, DBML, structured Markdown documentation, and visual diagrams).

**Why this priority**: Production design workflows depend on quality guardrails, iteration history, and clean offline handoff into documentation and engineering repositories.

**Independent Test**: Can be fully tested by importing a multi-table DBML or SQL DDL text file offline, verifying diagnostics flag an intentionally unindexed foreign key and a missing primary key, saving Snapshot v1, modifying tables to fix the warnings, saving Snapshot v2, viewing the structural diff between v1 and v2, and exporting clean portable DDL/DBML and a diagram image.

**Acceptance Scenarios**:

1. **Given** a Schema Project with tables and relationships, **When** the user opens the Validation / Diagnostics panel, **Then** the system reports categorized issues (Errors and Warnings such as missing primary key, relationship type mismatch, unindexed foreign key, circular reference, or duplicate name) with clickable links to the offending table or column.
2. **Given** an active Schema Project, **When** the user creates a named **Snapshot** (e.g., "v1.0-initial-checkout"), makes subsequent edits, and compares the current schema against the snapshot, **Then** the system displays a clear structural diff (added, modified, and removed tables, columns, relationships, and indexes) and allows restoring a snapshot after explicit confirmation.
3. **Given** a user has an existing offline schema definition (text or file in DBML, standard SQL DDL, or project JSON), **When** they import it into a Schema Project, **Then** the system parses entities/tables, columns, keys, constraints, indexes, and relationships, previews the import summary (including any skipped or unrecognized statements), and populates the schema and initial layout upon confirmation.
4. **Given** a completed or in-progress Schema Project (or selected Sub-Diagram / Domain), **When** the user exports it, **Then** they can export standard portable SQL DDL, DBML text definition, structured Markdown documentation, portable project archive (for sharing/backup), and visual diagram files (SVG, PNG, or draw.io-compatible diagram export).

---

### Edge Cases

- **1,000+ Table Canvas Overload**: What happens when a user attempts to open or place all 1,000+ tables onto a single unpartitioned canvas at once? The system MUST remain responsive by defaulting large imports/projects to domain-grouped overview mode or auto-generated domain sub-diagrams, rendering simplified table representations at wide zoom levels, and warning before executing heavy full-canvas operations while still letting users intentionally inspect the full graph.
- **Destructive Schema Edits & Referential Cascades**: What happens when a user or AI agent attempts to delete a table or column referenced by dozens of relationships across multiple sub-diagrams? The system MUST compute and display the full blast radius (affected tables, relationships, indexes, and sub-diagrams) and require explicit confirmation before applying.
- **Conflicting or Invalid AI Proposals**: What happens when an AI agent proposes invalid schema mutations (e.g., referencing a nonexistent table, duplicate column names, or mismatched relationship column types) or returns malformed output? The system MUST validate every AI proposal against the canonical schema rules before allowing "Apply", highlighting invalid items clearly so the user can ask the agent to fix them or edit them manually—never corrupting the project.
- **Partial or Unsupported Text Import**: What happens when an imported SQL DDL or DBML text contains engine-specific procedures, triggers, views, or vendor extensions not modeled as ERD entities? The system MUST import all supported entity, column, key, index, and relationship structures cleanly, report skipped statements in an import preview without failing the entire import, and preserve unrecognized notes non-destructively where possible.
- **Undo / Redo Across Canvas and Detail Views**: What happens when a user mixes visual canvas drags, Detail View column edits, and AI batch proposals? Layout changes and schema mutations MUST both support reliable multi-step undo/redo without desynchronizing sub-diagrams from the canonical schema model.
- **Cross-Sub-Diagram Deletion Ambiguity**: What happens when a user presses Delete on a table inside a Sub-Diagram? The system MUST clearly distinguish between **"Remove from this sub-diagram only"** (non-destructive to the canonical schema) and **"Delete table from entire Schema Project"** (destructive, requiring confirmation and showing impact).
- **Large Context Windows for AI Agent**: What happens when the user asks an AI agent a question or design request in a 1,000-table project whose entire schema exceeds single-prompt context limits? The system MUST automatically scope or retrieve the relevant domains, target tables, and connected neighborhoods (and show the user which tables/domains are in context) rather than silently truncating or failing.
- **Read-Only Mode & Concurrent Edits**: What happens when Studio is running in read-only mode or the same Schema Project is open in two tabs? In read-only mode, viewing, searching, inspecting, zooming, and exporting remain available while all mutating controls and AI apply actions are clearly disabled; concurrent saves MUST detect stale versions and prevent silent overwrites.

## Requirements *(mandatory)*

### Functional Requirements

#### Dedicated Sidebar Menu & Project Isolation

- **FR-001**: The application MUST provide a dedicated top-level **ERD & Schema Designer** entry in the primary sidebar navigation menu, visually and functionally distinct from Spec Kit code projects, project groups, and Sandbox management.
- **FR-002**: Users MUST be able to create, list, search, open, rename, duplicate, and delete independent standalone **Schema Projects** inside the ERD & Schema Designer workspace without requiring a registered code repository or external database.
- **FR-003**: Each Schema Project MUST be stored as an isolated, standalone Studio workspace—maintaining complete separation of its canonical schema catalog, domains, sub-diagrams, visual layouts, annotations, version snapshots, validation state, and AI agent sessions so projects never share or leak state with one another or with Spec Kit code repositories.
- **FR-004**: Deleting a Schema Project, deleting an entity/table from the canonical schema, or restoring an older snapshot MUST require explicit human confirmation summarizing the affected entities and MUST NEVER occur silently.
- **FR-005**: Users MUST be able to switch seamlessly between any Schema Project and any other Spec Kit Studio section while preserving their active sub-diagram viewport, selected table, and open agent session state per Schema Project.

#### Database-Agnostic Schema & Entity Modeling & Detail View

- **FR-006**: The schema model MUST be **database-engine agnostic** (requiring no real database runtime or vendor lock-in), representing logical and physical entities, attributes, keys, relationships, constraints, indexes, and custom enums with standard database-neutral type presets (e.g., `uuid`, `integer`, `bigint`, `decimal`, `varchar`, `text`, `boolean`, `date`, `timestamp`, `json`) plus freeform custom type labels so architects can model for any database target.
- **FR-007**: Users MUST be able to add, modify, reorder, and delete **Schemas/Namespaces**, **Entities/Tables**, **Fields/Columns** (name, data type, optional length/precision/scale, nullable, default value, primary key, auto-increment/identity, unique, description/notes), **Composite Primary Keys**, **Relationships / Foreign Keys** (single or composite columns, cardinality `1:1`, `1:N`, `0..1:N`, `M:N`, `ON DELETE` and `ON UPDATE` referential actions, optional relationship label), **Unique & Check Constraints**, **Indexes** (single/composite, unique, optional filter note), and **Custom Enums / User-Defined Types**.
- **FR-008**: Every table MUST have a dedicated **Detail View / Inspector** displaying and allowing structured editing of all table metadata, columns, keys, indexes, constraints, incoming relationships (tables referencing this table), outgoing relationships (tables this table references), domain/group assignments, documentation notes, validation diagnostics for that table, and a live read-only portable schema preview (generic SQL DDL / DBML).
- **FR-009**: Users MUST be able to browse and manage the entire schema in a structured **Catalog / Entity Explorer** view (filterable by namespace, domain, tag, or validation status) alongside the visual diagram, so bulk review and editing remain practical at 1,000+ table scale.
- **FR-010**: All edits made in the Detail View, Catalog Explorer, Visual Canvas, or approved AI Proposals MUST operate on a single canonical schema model per Schema Project so that every view stays immediately consistent.

#### Draw.io-Like Visual Canvas & 1,000-Table Navigation

- **FR-011**: The workspace MUST provide an interactive, draw.io-like infinite diagram canvas supporting smooth pan and zoom, zoom-to-fit, zoom-to-selection, toggleable grid and snap-to-grid alignment, drag-and-drop table positioning, multi-select move/align/distribute, visual domain/group containers with customizable colors, sticky notes/text annotations, and an overview minimap.
- **FR-012**: Relationships on the canvas MUST render using standard **Crow's Foot notation** showing exact source and target cardinality symbols, readable edge routing (orthogonal/step or smooth routing with manual waypoint adjustment where needed), hover highlighting of connected columns, and clear visual distinction for identifying vs. non-identifying or nullable relationships (never relying on color alone).
- **FR-013**: Users MUST be able to add tables, edit column names/types inline, draw new relationships by dragging between tables/columns, and invoke auto-layout directly from the canvas toolbar and context menus.
- **FR-014**: Users MUST be able to create, rename, duplicate, and delete multiple **Sub-Diagrams (Views)** within a single Schema Project, where each Sub-Diagram selects any subset of tables (or entire domains) and persists its own independent node positions, containers, and annotations while sharing the project's single canonical entity definitions.
- **FR-015**: Removing a table from a Sub-Diagram MUST default to hiding it from that Sub-Diagram only, with a distinct, confirmation-gated action to permanently delete the table from the canonical Schema Project.
- **FR-016**: To keep schemas with 1,000+ tables readable and responsive, the canvas MUST support **Detail Density Modes / Semantic Zoom** (Full Columns, Keys & Relationships Only, and Compact Header Only), **Domain Grouping** (including collapsible domain clusters), and **Focus / Neighborhood Mode** (isolating a selected table and its configurable 1-hop or 2-hop upstream/downstream relationships).
- **FR-017**: The workspace MUST provide instant global search across all tables, columns, relationships, indexes, enums, domains, and notes in the active Schema Project, allowing users to jump directly to a match in the Detail View or center and highlight it on a diagram.
- **FR-018**: All visual and schema edits MUST support multi-step **Undo and Redo** within the editing session.

#### AI Agent & Prompt-Driven Design Assistance

- **FR-019**: Each Schema Project MUST include a dedicated, project-isolated **AI Schema Agent & Prompt Panel** supporting multi-turn conversations, reusable/curated prompt starters (e.g., generate domain from requirements, add/modify entities and columns, normalize tables, suggest indexes, audit design quality, explain impact, build a focused sub-diagram), and scoped context selection (whole project summary, specific domains, active sub-diagram, or selected tables).
- **FR-020**: When an AI agent proposes schema or diagram changes, the system MUST present a structured, human-readable **Change Proposal (Schema Diff)** detailing every addition, modification, and deletion—along with validation checks and blast-radius warnings—and MUST NOT mutate the project until the user explicitly approves (all or selected items).
- **FR-021**: Applying an approved AI Change Proposal MUST validate all proposed mutations against schema integrity rules first, apply them atomically as a single undoable operation, and cleanly reject malformed or invalid proposals with actionable feedback rather than corrupting schema state.
- **FR-022**: When operating on large schemas (up to and exceeding 1,000 tables), the agent workflow MUST supply targeted schema context (domain summaries, matching entities, and relationship neighborhoods) and transparently display which domains/tables were shared with the agent so generated changes integrate with existing tables instead of creating duplicates.
- **FR-023**: Agent responses referencing tables, columns, relationships, or diagnostics MUST render interactive references that let the user jump straight to the corresponding table's Detail View or focus it on the canvas.

#### Validation, Snapshots, Offline Import & Export

- **FR-024**: The system MUST provide automated **Schema Quality Validation** checking production design best practices—including missing primary keys, relationship column type mismatches, unindexed foreign-key columns, duplicate table/column/constraint/index names, orphaned tables, and circular foreign-key references—grouped by severity with clickable navigation to each issue.
- **FR-025**: The tool MUST operate strictly offline and design-first with **no live database connections or database credential management**; users MUST be able to import existing schema definitions from offline text or files (DBML, standard SQL DDL, or exported Schema Project archive), previewing parsed entities and any skipped-statement warnings before committing the import.
- **FR-026**: Users MUST be able to save named **Schema Snapshots (Versions)**, view a structured diff between any two snapshots (or between a snapshot and the current working schema), export a portable change summary or generic DDL diff representing the changes, and restore an earlier snapshot with explicit confirmation.
- **FR-027**: Users MUST be able to export the entire Schema Project, a selected Domain, or a specific Sub-Diagram as: (a) standard portable SQL DDL, (b) DBML text schema, (c) structured Markdown documentation, (d) portable Schema Project backup file (for moving or sharing between workspaces), and (e) visual diagram files (SVG, PNG, and draw.io-compatible diagram file).
- **FR-028**: All interactive views, forms, catalog lists, canvas controls, and detail inspectors MUST be keyboard-operable and meet accessibility standards (clear labels, inline validation messages, sufficient contrast, and status/cardinality indicators never conveyed by color alone).

### Key Entities *(include if feature involves data)*

- **Schema Project**: An isolated standalone database design workspace owned by the dedicated ERD sidebar section; contains a name, description, timestamps, and isolated collections of namespaces, tables, enums, relationships, domains, sub-diagrams, snapshots, and agent sessions.
- **Schema / Namespace**: A logical grouping namespace within a Schema Project (e.g., `core`, `billing`, `analytics`) that scopes table and enum names.
- **Domain (Table Group)**: A business-capability grouping (e.g., "Identity", "Orders", "Ledger") with name, description, and visual color/badge used to organize large 1,000+ table catalogs and group nodes on canvases.
- **Table (Entity)**: A canonical relational entity belonging to a Namespace and optional Domain; contains name, description/notes, tags, Columns, Primary/Composite Keys, Unique & Check Constraints, and Indexes.
- **Column (Field)**: An attribute of a Table with name, data type label (preset or custom), optional length/precision/scale, nullability, default expression, identity flag, ordering position, and documentation note.
- **Relationship (Foreign Key)**: A directed structural link between one or more child columns on a source Table and parent key columns on a target Table, defining cardinality, optionality, `ON DELETE` / `ON UPDATE` referential actions, and optional label.
- **Index & Constraint**: Named performance and integrity definitions on a Table (multi-column indexes, uniqueness, optional filter/check expressions).
- **Custom Type / Enum**: A reusable named enumeration or custom type defined within a Namespace and referenced by table columns.
- **Sub-Diagram (Canvas View)**: A named visual view over a subset (or all) of a Schema Project's canonical tables, storing per-table canvas coordinates, visual density preference, domain container frames, sticky notes/annotations, and custom connector routing without duplicating underlying table definitions.
- **Schema Snapshot**: An immutable, timestamped, user-labeled checkpoint of a Schema Project's canonical schema state used for history, structural diffing, change summaries, and rollback.
- **Agent Design Session & Change Proposal**: A project-isolated AI conversation thread and its structured, pending/approved/rejected schema mutation diffs with validation results and audit metadata.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can navigate to the dedicated ERD & Schema Designer sidebar menu, create an isolated standalone Schema Project, add 5 related tables with columns, keys, indexes, and Crow's Foot relationships, and view their Detail Inspector and portable DDL/DBML export in under 5 minutes without external tools or database servers.
- **SC-002**: A Schema Project containing **1,000 tables and 2,000+ relationships** loads, searches, and opens any table's Detail View in under 2 seconds, while panning, zooming, and editing within focused sub-diagrams (up to 100 tables) and domain overview mode remain smooth and responsive without perceptible lag or interface freezes.
- **SC-003**: Global search across a 1,000-table Schema Project returns matching tables, columns, indexes, and relationships in under 500 milliseconds, and activating 1-hop or 2-hop Focus Mode isolates the target table's neighborhood in under 1 second.
- **SC-004**: 100% of schema edits made in the Detail View, Catalog Explorer, draw.io-like Canvas, or approved AI Change Proposals remain synchronized across all Sub-Diagrams in the same Schema Project, with zero cross-project data leakage verified across isolated projects.
- **SC-005**: 100% of AI-generated schema modifications pass through a human-reviewable Change Proposal diff and integrity validation before mutating project state, and 100% of approved AI proposals can be cleanly reversed via a single undo action.
- **SC-006**: Exporting a Schema Project or Sub-Diagram produces well-formed portable SQL DDL, DBML, Markdown documentation, and visually complete diagram exports (including Crow's Foot cardinality and table structures) verified on 100% of modeled constructs (tables, composite keys, relationships, indexes, enums, and constraints).
- **SC-007**: At least 90% of test users can locate a specific table in a 500+ table project, inspect its incoming and outgoing relationships in the Detail View, and create a new focused Sub-Diagram for a feature change on their first attempt without reading documentation.

## Assumptions

- **Pure Design Tool (No Live Database Execution)**: The tool focuses strictly on visual and AI-assisted schema & entity design; executing migrations, storing live database credentials, or connecting to live database engines is explicitly out of scope.
- **Standalone Project Isolation**: Schema Projects live exclusively inside Studio's isolated ERD workspace storage without requiring local Git repositories or `.specify/` directories; sharing across machines or repositories happens via portable export/import files.
- **Single-User / Local-First Workspace Baseline**: Consistent with Spec Kit Studio's workspace model, v1 targets individual architects or small teams working against a Studio instance rather than real-time multi-cursor collaborative editing (real-time presence is out of scope for v1, though concurrent-tab conflict detection is required).
- **Existing Studio Auth & Security Model**: The ERD & Schema Designer inherits Spec Kit Studio's existing authentication, read-only mode semantics, confirmation rules for destructive actions, and agent runtime configuration rather than introducing a separate login system.
- **Desktop / Wide-Viewport Focus**: Primary visual canvas design and 1,000-table inspection target desktop and laptop screens; mobile/phone visual diagram editing is out of scope for v1.
- **AI Agent Availability**: AI-assisted prompting uses Studio's configured agent capability; if no agent is configured or available, all manual ERD modeling, Detail View editing, draw.io-like canvas operations, validation, snapshots, and offline import/export continue to function fully without degradation.
- **Sub-Diagrams Over Flat Monoliths**: At 1,000+ tables, users work primarily through Domains, Sub-Diagrams, Focus/Neighborhood Mode, and the Catalog/Detail View rather than laying out all 1,000 tables at full column detail simultaneously in one viewport.
