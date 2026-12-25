# Data Model: ERD Relational Persistence & Multi-Conversation Agent Composer

**Feature**: `017-erd-persistence-agent-chat`  
**Database Engine**: SQLite (`better-sqlite3`, WAL mode, `foreign_keys = ON`, `busy_timeout = 5000`)  
**ORM & Migrations**: Drizzle ORM (`0.45.4`) + `drizzle-kit` (`0.31.11`), append-only `.sql` migrations with paired `.down.sql` rollback scripts under `apps/speckit-erd/drizzle/`.  
**Constitution Compliance**: Every table has a single-column primary key (`id`), `created_at` and `updated_at` ISO-8601 UTC timestamps, explicit column selection (no `SELECT *`), parameterized queries only, and `ON DELETE CASCADE` from `erd_projects`.

---

## 1. Entity-Relationship Overview

```mermaid
erDiagram
  erd_projects ||--o{ erd_namespaces : owns
  erd_projects ||--o{ erd_domains : owns
  erd_projects ||--o{ erd_enums : owns
  erd_projects ||--o{ erd_tables : owns
  erd_projects ||--o{ erd_relationships : owns
  erd_projects ||--o{ erd_diagrams : owns
  erd_projects ||--o{ erd_snapshots : owns
  erd_projects ||--o{ erd_proposals : owns
  erd_projects ||--o{ erd_conversations : owns

  erd_namespaces ||--o{ erd_tables : scopes
  erd_namespaces ||--o{ erd_enums : scopes
  erd_domains |o--o{ erd_tables : groups

  erd_tables ||--o{ erd_columns : has
  erd_tables ||--o{ erd_indexes : has
  erd_tables ||--o{ erd_constraints : has
  erd_tables ||--o{ erd_relationships : source_fk
  erd_tables ||--o{ erd_relationships : target_pk

  erd_diagrams ||--o{ erd_diagram_nodes : places
  erd_diagrams ||--o{ erd_diagram_frames : wraps
  erd_diagrams ||--o{ erd_diagram_notes : annotates
  erd_tables ||--o{ erd_diagram_nodes : positioned_in
  erd_domains |o--o{ erd_diagram_frames : framed_by

  erd_conversations |o--o{ erd_proposals : originates
```

---

## 2. Table Definitions

### 2.1 `erd_projects`
Root isolated ERD schema project.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | URL-safe slug (`^[a-z0-9][a-z0-9._-]{0,63}$`) |
| `name` | `TEXT` | `NOT NULL` | Display name (1..120 chars) |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` | Optional summary (0..1000 chars) |
| `revision` | `INTEGER` | `NOT NULL DEFAULT 1` | Monotonic optimistic concurrency counter |
| `workspace_path` | `TEXT` | `NOT NULL` | Derived isolated scratch directory path for ACP `cwd` |
| `created_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC |
| `updated_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC |

- **Indexes**: `erd_projects_updated_idx (updated_at DESC)`.

### 2.2 `erd_namespaces`
Logical schema namespaces (e.g., `public`, `billing`, `analytics`).

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`ns_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | Owning project |
| `name` | `TEXT` | `NOT NULL` | Unique per project |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**: `erd_namespaces_project_name_uq UNIQUE (project_id, name)`.

### 2.3 `erd_domains`
Business domain groupings with visual color tokens.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`dom_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | |
| `name` | `TEXT` | `NOT NULL` | Unique per project |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `color_token` | `TEXT` | `NOT NULL DEFAULT 'blue'` | `blue\|teal\|green\|amber\|purple\|pink\|coral\|slate` |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**: `erd_domains_project_name_uq UNIQUE (project_id, name)`.

### 2.4 `erd_enums`
Named enumerated value types.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`enum_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | |
| `namespace_id` | `TEXT` | `NOT NULL REFERENCES erd_namespaces(id) ON DELETE CASCADE` | |
| `name` | `TEXT` | `NOT NULL` | |
| `values_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON `string[]` ordered enum values |
| `note` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**: `erd_enums_project_ns_name_uq UNIQUE (project_id, namespace_id, name)`.

### 2.5 `erd_tables`
Canonical database tables/entities.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`tbl_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | |
| `namespace_id` | `TEXT` | `NOT NULL REFERENCES erd_namespaces(id) ON DELETE CASCADE` | |
| `domain_id` | `TEXT` | `REFERENCES erd_domains(id) ON DELETE SET NULL` | Optional domain |
| `name` | `TEXT` | `NOT NULL` | |
| `note` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `tags_json` | `TEXT` | `NOT NULL DEFAULT '[]'` | JSON `string[]` |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**:
  - `erd_tables_project_ns_name_uq UNIQUE (project_id, namespace_id, name)`
  - `erd_tables_project_domain_idx (project_id, domain_id)`
  - `erd_tables_project_name_idx (project_id, name)`

### 2.6 `erd_columns`
Ordered columns belonging to an `erd_tables` row.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`col_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | Denormalized for fast project-wide search |
| `table_id` | `TEXT` | `NOT NULL REFERENCES erd_tables(id) ON DELETE CASCADE` | |
| `name` | `TEXT` | `NOT NULL` | |
| `data_type` | `TEXT` | `NOT NULL` | Engine-agnostic type (e.g., `uuid`, `text`, `timestamptz`) |
| `length` | `INTEGER` | `NULL` | Optional length |
| `precision` | `INTEGER` | `NULL` | Optional numeric precision |
| `scale` | `INTEGER` | `NULL` | Optional numeric scale |
| `is_primary_key` | `INTEGER` | `NOT NULL DEFAULT 0` | Boolean (`0`/`1`) |
| `pk_order` | `INTEGER` | `NULL` | Composite PK position |
| `is_nullable` | `INTEGER` | `NOT NULL DEFAULT 1` | Boolean (`0`/`1`) |
| `is_unique` | `INTEGER` | `NOT NULL DEFAULT 0` | Boolean (`0`/`1`) |
| `is_auto_increment` | `INTEGER` | `NOT NULL DEFAULT 0` | Boolean (`0`/`1`) |
| `default_value` | `TEXT` | `NULL` | |
| `note` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `sort_order` | `INTEGER` | `NOT NULL DEFAULT 0` | Column display order |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**:
  - `erd_columns_table_order_idx (table_id, sort_order)`
  - `erd_columns_table_name_uq UNIQUE (table_id, name)`
  - `erd_columns_project_name_idx (project_id, name)`

### 2.7 `erd_indexes` & `erd_constraints`
Table indexes and check/unique/exclusion constraints.

- `erd_indexes`: `id` PK, `project_id` FK, `table_id` FK CASCADE, `name`, `column_ids_json` (JSON `string[]` ordered index columns), `is_unique` (bool), `method` (`btree|hash|gin|gist|brin`), `where_clause` (nullable), `created_at`, `updated_at`. Index: `(table_id)`.
- `erd_constraints`: `id` PK, `project_id` FK, `table_id` FK CASCADE, `name`, `kind` (`check|unique|exclude`), `expression`, `column_ids_json` (JSON `string[]`), `created_at`, `updated_at`. Index: `(table_id)`.

### 2.8 `erd_relationships`
Foreign-key relationships between `source_table_id` (child/FK side) and `target_table_id` (parent/PK side).

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`rel_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | |
| `name` | `TEXT` | `NOT NULL` | Constraint / relationship name |
| `source_table_id` | `TEXT` | `NOT NULL REFERENCES erd_tables(id) ON DELETE CASCADE` | Child table holding FK |
| `source_column_ids_json` | `TEXT` | `NOT NULL` | JSON `string[]` |
| `target_table_id` | `TEXT` | `NOT NULL REFERENCES erd_tables(id) ON DELETE CASCADE` | Parent table referenced |
| `target_column_ids_json` | `TEXT` | `NOT NULL` | JSON `string[]` |
| `cardinality` | `TEXT` | `NOT NULL DEFAULT '1:N'` | `1:1\|1:N\|0..1:N\|M:N` |
| `is_identifying` | `INTEGER` | `NOT NULL DEFAULT 0` | Boolean |
| `on_delete` | `TEXT` | `NOT NULL DEFAULT 'NO ACTION'` | `NO ACTION\|RESTRICT\|CASCADE\|SET NULL\|SET DEFAULT` |
| `on_update` | `TEXT` | `NOT NULL DEFAULT 'NO ACTION'` | |
| `note` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**:
  - `erd_relationships_project_source_idx (project_id, source_table_id)`
  - `erd_relationships_project_target_idx (project_id, target_table_id)`

### 2.9 Sub-Diagrams & Visual Layout Tables

- **`erd_diagrams`**: `id` PK, `project_id` FK CASCADE, `name`, `mode` (`overview|domain|custom`), `domain_ids_json`, `density` (`auto|full|keys|header`), `is_grid_visible` (bool), `is_snap_to_grid` (bool), `viewport_x` (REAL), `viewport_y` (REAL), `viewport_zoom` (REAL), `created_at`, `updated_at`. Index: `(project_id)`.
- **`erd_diagram_nodes`**: `id` PK, `diagram_id` FK CASCADE, `project_id` FK CASCADE, `table_id` FK CASCADE, `x` (REAL), `y` (REAL), `collapsed` (bool), `created_at`, `updated_at`. Unique index: `(diagram_id, table_id)`.
- **`erd_diagram_frames`**: `id` PK, `diagram_id` FK CASCADE, `project_id` FK CASCADE, `domain_id` FK SET NULL, `label`, `color_token`, `x` (REAL), `y` (REAL), `width` (REAL), `height` (REAL), `collapsed` (bool), `created_at`, `updated_at`. Index: `(diagram_id)`.
- **`erd_diagram_notes`**: `id` PK, `diagram_id` FK CASCADE, `project_id` FK CASCADE, `text`, `color_token`, `x` (REAL), `y` (REAL), `width` (REAL), `height` (REAL), `created_at`, `updated_at`. Index: `(diagram_id)`.

### 2.10 `erd_snapshots`
Immutable revision snapshots for diffing & reversible restore.

| Column | Type | Constraints |
| --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` |
| `revision` | `INTEGER` | `NOT NULL` |
| `label` | `TEXT` | `NOT NULL` |
| `author` | `TEXT` | `NOT NULL DEFAULT 'user'` |
| `schema_json` | `TEXT` | `NOT NULL` (frozen `CanonicalSchemaDocument` JSON) |
| `created_at` | `TEXT` | `NOT NULL` |
| `updated_at` | `TEXT` | `NOT NULL` |

- **Index**: `erd_snapshots_project_created_idx (project_id, created_at DESC)`.

### 2.11 `erd_conversations` *(NEW — Multi-Conversation & Harness Session Persistence)*
Persists multiple independent AI chat conversations per ERD project along with both the ACP gateway session ID and the underlying harness agent session ID.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`conv_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | Strict per-project isolation |
| `gateway_session_id` | `TEXT` | `NULL` | `speckit-acp` session ID (bound on first turn or session create) |
| `harness_session_id` | `TEXT` | `NULL` | Underlying ACP harness `agentSessionId` (e.g., opencode / claude / agy session ID) |
| `agent_id` | `TEXT` | `NULL` | Harness ID (e.g., `opencode`, `claude`, `agy`) |
| `agent_label` | `TEXT` | `NULL` | Human-readable harness label |
| `title` | `TEXT` | `NOT NULL DEFAULT 'New Chat'` | Auto-titled or user-renamed |
| `default_scope` | `TEXT` | `NOT NULL DEFAULT 'active_diagram'` | `selected_table\|active_diagram\|project_summary` |
| `status` | `TEXT` | `NOT NULL DEFAULT 'ready'` | `draft\|starting\|ready\|closed\|failed` |
| `is_archived` | `INTEGER` | `NOT NULL DEFAULT 0` | Boolean (`0`/`1`) |
| `last_activity_at` | `TEXT` | `NOT NULL` | ISO-8601 UTC; used for newest-first sorting |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**:
  - `erd_conversations_project_activity_idx (project_id, is_archived, last_activity_at DESC)`
  - `erd_conversations_gateway_session_uq UNIQUE (gateway_session_id)` (SQLite permits multiple `NULL`s for unstarted draft conversations while enforcing 1:1 session ownership once started)
  - `erd_conversations_harness_session_idx (project_id, harness_session_id)`

### 2.12 `erd_proposals`
Human-gated AI Change Proposals, optionally linked to the originating `erd_conversations` record.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `TEXT` | `PRIMARY KEY` | Prefixed ID (`prop_...`) |
| `project_id` | `TEXT` | `NOT NULL REFERENCES erd_projects(id) ON DELETE CASCADE` | |
| `conversation_id` | `TEXT` | `NULL REFERENCES erd_conversations(id) ON DELETE SET NULL` | Originating ERD conversation |
| `session_id` | `TEXT` | `NULL` | Gateway/harness session reference |
| `title` | `TEXT` | `NOT NULL` | |
| `rationale` | `TEXT` | `NOT NULL DEFAULT ''` | |
| `base_revision` | `INTEGER` | `NOT NULL` | Revision when staged |
| `status` | `TEXT` | `NOT NULL DEFAULT 'pending'` | `pending\|applied\|rejected\|superseded` |
| `operations_json` | `TEXT` | `NOT NULL` | JSON `SchemaMutationOp[]` |
| `validation_json` | `TEXT` | `NOT NULL` | JSON `{ valid, errors, diagnostics }` |
| `blast_radius_json` | `TEXT` | `NOT NULL` | JSON `BlastRadiusReport` |
| `applied_revision` | `INTEGER` | `NULL` | Resulting revision if applied |
| `created_at` | `TEXT` | `NOT NULL` | |
| `updated_at` | `TEXT` | `NOT NULL` | |

- **Indexes**: `erd_proposals_project_status_idx (project_id, status, created_at DESC)`.

---

## 3. State Transitions & Concurrency Rules

### 3.1 Optimistic Concurrency on Schema Writes
Every mutating schema operation (`applyOperations`, `applyProposal`, `restoreSnapshot`, `importSchema`) runs inside a single synchronous SQLite transaction:
1. Check `expectedRevision` against `erd_projects.revision`. If mismatched, abort transaction and throw `409 version_conflict` with `{ currentRevision, expectedRevision }`.
2. Apply all relational `INSERT` / `UPDATE` / `DELETE` statements across tables/columns/indexes/constraints/relationships/diagrams.
3. Increment `erd_projects.revision = revision + 1` and `updated_at = now`.
4. After commit, asynchronously refresh derived workspace scratch files (`<stateDir>/workspaces/<projectId>/catalog-summary.json` & `domains/*.json`) without blocking or risking database consistency.

### 3.2 Conversation & Harness Session Lifecycle
```text
[draft] (gateway_session_id = null, harness_session_id = null)
   │  first prompt submitted via AgentComposer
   ▼
[starting] ──(gateway creates session)──► [ready] (gateway_session_id + harness_session_id persisted)
   │                                         │
   │                                         ├──(reopen after reload/restart)──► [ready]
   │                                         │     (lookup by gateway_session_id; fallback restoreAgentSessionId via harness_session_id)
   │                                         │
   └──(startup error)──► [failed]            └──(user ends / idle eviction / harness gone)──► [closed]
```

### 3.3 Reversible Migrations
- `apps/speckit-erd/drizzle/0000_erd_initial.sql`: Creates all 15 tables and all composite/unique indexes.
- `apps/speckit-erd/drizzle/0000_erd_initial.down.sql`: Drops all 15 tables in reverse foreign-key dependency order (`erd_proposals`, `erd_conversations`, `erd_snapshots`, `erd_diagram_notes`, `erd_diagram_frames`, `erd_diagram_nodes`, `erd_diagrams`, `erd_relationships`, `erd_constraints`, `erd_indexes`, `erd_columns`, `erd_tables`, `erd_enums`, `erd_domains`, `erd_namespaces`, `erd_projects`).
- Forward-version guard (`assertNotNewer`) refuses to open a database migrated by a newer `speckit-erd` build.
