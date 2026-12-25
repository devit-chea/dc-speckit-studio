# Web UI Routes, Layout & Accessibility Contract: ERD & Schema Designer

**Feature**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

All UI components in `apps/speckit-web` MUST use `@astryxdesign/core` primitives and Astryx design tokens (zero hardcoded colors, spacing, or radii) and satisfy WCAG AA accessibility (keyboard operability, labeled inputs, inline errors, and status/cardinality never conveyed by color alone).

---

## 1. Hash Routes (`apps/speckit-web/src/routes.ts`)

Additive extension to `AppRoute`:
```ts
export type ErdViewMode = "canvas" | "catalog";
export type ErdInspectorTab = "detail" | "agent" | "diagnostics" | "snapshots";

export type AppRoute =
  | ... // existing detail, focus, group, group-focus, sandbox routes
  | {
      page: "erd";
      projectId: string | null;
      view?: ErdViewMode;
      diagramId?: string;
      tableId?: string;
      inspector?: ErdInspectorTab;
      sessionId?: string;
    };
```

URL patterns:
- `#/erd` — ERD Schema Projects landing / project switcher + `+ New Schema Project` CTA.
- `#/erd/:projectId` — Opens isolated Schema Project (defaults to `view=canvas`, active sub-diagram, right panel `detail` or `agent`).
- `#/erd/:projectId?view=canvas&diagram=<diagramId>&table=<tableId>&inspector=<tab>&session=<sessionId>` — Deep-linkable state preserved when switching back from other Studio sections (FR-005).

---

## 2. Dedicated Sidebar Menu (`AppSideNav`)

- Add a dedicated collapsible top-level section **`ERD Designer`** (icon: `Database`) in `AppSideNav`, visually distinct from `Projects`, `Project Groups`, and `Sandbox`.
- Displays:
  - `+ New Schema Project` action button (disabled in read-only mode),
  - List of standalone `ErdProjectSummary` entries (showing project name + compact table count badge),
  - Active highlight when `route.page === "erd"`,
  - Row actions menu: Rename, Duplicate, Delete (opens explicit confirmation dialog showing table/relationship/diagram counts).

---

## 3. Three-Zone Workspace Layout (Astryx `Layout` + Resizable `LayoutPanel`)

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ Top Bar: Project Name · Sub-Diagram Selector · [Canvas | Catalog] · Search  │
│          Undo/Redo · Import · Export · Diagnostics Badge · Save Status      │
├──────────────────┬───────────────────────────────────────┬───────────────────┤
│ Left Rail        │ Center Stage                          │ Right Inspector   │
│ (Resizable)      │                                       │ (Resizable Tabs)  │
│                  │ [Canvas Mode — Draw.io-like]          │                   │
│ • Sub-Diagrams   │  - Infinite pan/zoom (@xyflow/react)  │ 1. Detail View    │
│   (+ New View)   │  - Floating Astryx Toolbar:           │    - Columns CRUD │
│ • Domains        │    + Table | + Group | + Note |       │    - PK / FK      │
│   (+ New Domain) │    Auto-Layout | Grid/Snap |          │    - Indexes      │
│ • Entity Tree    │    Density [Auto|Full|Keys|Header] |  │    - Constraints  │
│   (Virtualized   │    Focus [Off|1-Hop|2-Hop] | Fit      │    - In/Out Rels  │
│    for 1,000+    │  - Crow's Foot edges (SVG markers +   │    - Notes        │
│    tables,       │    solid/dashed + cardinality text)   │    - DDL / DBML   │
│    filterable)   │  - Collapsible Domain Containers      │ 2. AI Agent       │
│                  │  - MiniMap + Zoom indicator           │    - Prompt chat  │
│                  │                                       │    - Starters     │
│                  │ [Catalog Mode — 1,000-table Grid]     │    - Scope pill   │
│                  │  - Filter by namespace/domain/tag/    │    - Proposal     │
│                  │    diagnostic status; bulk inspect    │      Diff Review  │
│                  │                                       │ 3. Diagnostics    │
│                  │                                       │ 4. Snapshots/Diff │
└──────────────────┴───────────────────────────────────────┴───────────────────┘
```

---

## 4. Draw.io-Like Canvas Visual & Interaction Rules

### 4.1 Semantic Zoom & Detail Density (`FR-016`)
| Density Mode | Zoom Threshold (when `auto`) | Rendered Table Card Content |
|--------------|------------------------------|-----------------------------|
| **Full Columns** | `zoom >= 0.75` | Header (namespace + name + domain badge) + all columns (PK/FK/UQ/NN glyphs, column name, type label) + footer summary |
| **Keys & Relations** | `0.45 <= zoom < 0.75` | Header + PK and FK columns only + `"+N more columns"` badge |
| **Header Only** | `zoom < 0.45` | Compact card showing table name, domain color token + text badge, and column/FK count |

### 4.2 Crow's Foot Notation & Non-Color Indicators (`FR-012`, `FR-028`)
- Every relationship edge displays:
  - Explicit Crow's Foot SVG endpoint markers (`1`, `0..1`, `1..N`, `0..N`),
  - Stroke pattern: **solid line** for identifying relationships, **dashed line** for non-identifying / optional relationships,
  - Accessible tooltip & hover label showing `sourceTable.col -> targetTable.col (cardinality, ON DELETE ...)`.
- Primary keys use key icon + `PK` text badge; foreign keys use link icon + `FK` text badge; nullable/not-null uses explicit `NULL` / `NN` badge; validation errors/warnings use distinct icons + severity labels (`Error`, `Warning`), never color alone.

### 4.3 Sub-Diagram Removal vs. Canonical Deletion (`FR-015`)
- Pressing `Delete` / `Backspace` on a selected node on the canvas **removes it from the current Sub-Diagram only** (non-destructive, undoable, toast confirms `"Removed from '<diagramName>'. Table remains in project catalog."`).
- Permanently deleting a table from the canonical Schema Project is an explicit separate action (**"Delete table from project…"**) that opens a confirmation dialog displaying the server-computed `BlastRadiusSummary` (affected relationships, indexes, and sub-diagrams).

### 4.4 Keyboard Shortcuts
| Shortcut | Action |
|----------|--------|
| `⌘K` / `Ctrl+K` (or `/`) | Global ERD Search across 1,000+ tables, columns, indexes, relationships |
| `⌘Z` / `Ctrl+Z` | Undo last schema, canvas, or AI proposal action |
| `⌘⇧Z` / `Ctrl+Y` | Redo |
| `N` (when canvas focused) | Add new table at viewport center |
| `F` (when table selected) | Cycle Focus / Neighborhood Mode (`Off` → `1-Hop` → `2-Hop` → `Off`) |
| `0` | Zoom to fit active sub-diagram |
| `Escape` | Exit Focus Mode or clear selection |

---

## 5. Read-Only Mode & Concurrent Tab Protection
- When `serverInfo.readonly === true`: all creation, editing, drag-save, import-apply, snapshot-restore, and AI proposal-apply controls render disabled with clear tooltip explanations; viewing, searching, zooming, Focus Mode, Detail Inspection, and Exporting remain 100% enabled.
- When any mutation returns `409 version_conflict`: an inline Astryx `Banner` alerts the user that the Schema Project changed in another tab/client and offers **"Reload Latest Revision"** (never silently overwriting newer changes).
