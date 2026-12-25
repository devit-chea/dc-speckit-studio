# ERD `SchemaMutationOp` Reference

Authoritative schema for the `operations` array passed to `erd_propose_changes` (1 to 2,000 operations per proposal).

## Tool Parameters (`erd_propose_changes`)

| Field | Type | Required | Constraints |
| --- | --- | --- | --- |
| `projectId` | `string` | Yes | `^[a-z0-9][a-z0-9._-]{0,63}$` |
| `title` | `string` | Yes | 1–160 chars |
| `rationale` | `string` | No | Max 4,000 chars |
| `conversationId` | `string` | No | Max 128 chars (pass the active ERD conversation ID if present) |
| `sessionId` | `string` | No | Max 128 chars |
| `operations` | `SchemaMutationOp[]` | Yes | 1–2,000 items |

## Shared Enums & Value Types

- **`DomainColorToken`**: `"blue" | "teal" | "green" | "amber" | "purple" | "pink" | "coral" | "slate"`
- **`RelationshipCardinality`**: `"1:1" | "1:N" | "0..1:N" | "M:N"`
- **`ReferentialAction`**: `"NO ACTION" | "RESTRICT" | "CASCADE" | "SET NULL" | "SET DEFAULT"`
- **`SubDiagramMode`**: `"custom" | "domain" | "all"`
- **`EntityId`**: non-empty trimmed string, 1–128 chars (recommended prefixes: `ns_`, `dom_`, `enum_`, `tbl_`, `col_`, `idx_`, `chk_`, `rel_`).
- **`SubDiagramId`** (`id` on `create_sub_diagram` / `update_sub_diagram`): `^[a-z0-9][a-z0-9._-]{0,63}$` (lowercase only).
- **`NamespaceName`**: `^[A-Za-z_][A-Za-z0-9_]{0,63}$`.

### `ErdColumnInput` (used in `create_table.columns` and `add_column.column`)

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `id` | `string` | No* | **Provide explicitly** when referenced by `create_index`, `create_constraint`, or `create_relationship` in the same proposal. |
| `name` | `string` | Yes | 1–128 chars |
| `dataType` | `string` | Yes | 1–128 chars (e.g. `uuid`, `varchar`, `text`, `integer`, `bigint`, `boolean`, `timestamptz`, `jsonb`, or enum name) |
| `length` | `number \| null` | No | Positive int `<= 10000000` (e.g. `255` for `varchar`) |
| `precision` | `number \| null` | No | Positive int `<= 1000` |
| `scale` | `number \| null` | No | Non-negative int `<= 1000` |
| `isPrimaryKey` | `boolean` | No | Defaults `false`. **Cannot be `true` while `isNullable: true`** (rejected by schema validation). |
| `pkOrder` | `number \| null` | No | Positive int (`1`, `2`, ...) for composite PK column ordering |
| `isNullable` | `boolean` | No | Defaults `true` (forced `false` if `isPrimaryKey: true`) |
| `isUnique` | `boolean` | No | Defaults `false` |
| `isAutoIncrement` | `boolean` | No | Defaults `false` |
| `defaultValue` | `string \| null` | No | Max 500 chars (e.g. `"now()"`, `"false"`, `"'active'"`) |
| `note` | `string` | No | Max 4,000 chars |
| `order` | `number` | No | Non-negative int (defaults to array index) |

`ColumnPatch` (used in `update_column.patch`) accepts any subset of `ErdColumnInput` fields except `id`.

---

## All 26 Operations

Operations execute sequentially in memory during dry-run validation and on approval. Always declare dependencies (namespaces, domains, enums, tables) before operations that reference their IDs.

### Namespaces

- **`create_namespace`**: `{ op: "create_namespace", id?: string, name: string, description?: string }`
- **`update_namespace`**: `{ op: "update_namespace", id: string, name?: string, description?: string }`
- **`delete_namespace`**: `{ op: "delete_namespace", id: string }` (cannot delete the last remaining namespace)

### Domains

- **`create_domain`**: `{ op: "create_domain", id?: string, name: string, description?: string, colorToken?: DomainColorToken }`
- **`update_domain`**: `{ op: "update_domain", id: string, name?: string, description?: string, colorToken?: DomainColorToken }`
- **`delete_domain`**: `{ op: "delete_domain", id: string }` (clears `domainId` on member tables)

### Enums

- **`create_enum`**: `{ op: "create_enum", id?: string, namespaceId?: string, name: string, values: string[], note?: string }` (`values`: 1–500 non-empty strings; `namespaceId` defaults to the first namespace, usually `public`)
- **`update_enum`**: `{ op: "update_enum", id: string, namespaceId?: string, name?: string, values?: string[], note?: string }`
- **`delete_enum`**: `{ op: "delete_enum", id: string }`

### Tables

- **`create_table`**:
  ```json
  {
    "op": "create_table",
    "id": "tbl_users",
    "namespaceId": "ns_default",
    "domainId": "dom_identity",
    "name": "users",
    "note": "Core user accounts",
    "tags": ["pii", "core"],
    "columns": [
      { "id": "col_users_id", "name": "id", "dataType": "uuid", "isPrimaryKey": true, "isNullable": false }
    ]
  }
  ```
  - Required: `op`, `name`.
  - Optional: `id`, `namespaceId` (defaults to project's first namespace), `domainId` (`string | null`), `note`, `tags` (max 50), `columns` (max 500).
- **`update_table`**: `{ op: "update_table", id: string, namespaceId?: string, domainId?: string | null, name?: string, note?: string, tags?: string[] }`
- **`delete_table`**: `{ op: "delete_table", id: string }` (destructive; cascades removal of connected relationships)

### Columns

- **`add_column`**: `{ op: "add_column", tableId: string, column: ErdColumnInput }`
- **`update_column`**: `{ op: "update_column", tableId: string, columnId: string, patch: ColumnPatch }`
- **`reorder_columns`**: `{ op: "reorder_columns", tableId: string, columnIds: string[] }` (`columnIds`: min 1)
- **`delete_column`**: `{ op: "delete_column", tableId: string, columnId: string }` (destructive; removes dependent indexes, constraints, relationships)

### Indexes

- **`create_index`**:
  ```json
  {
    "op": "create_index",
    "id": "idx_sessions_user_id",
    "tableId": "tbl_sessions",
    "name": "idx_sessions_user_id",
    "columnIds": ["col_sessions_user_id"],
    "isUnique": false,
    "filterNote": null,
    "note": "Covers FK lookup by user"
  }
  ```
  - Required: `op`, `tableId`, `name`, `columnIds` (1–32 valid column IDs on `tableId`).
  - Optional: `id`, `isUnique`, `filterNote` (max 500), `note` (max 2,000).
- **`update_index`**: `{ op: "update_index", tableId: string, indexId: string, name?: string, columnIds?: string[], isUnique?: boolean, filterNote?: string | null, note?: string }`
- **`delete_index`**: `{ op: "delete_index", tableId: string, indexId: string }`

### Constraints

- **`create_constraint`**:
  ```json
  {
    "op": "create_constraint",
    "id": "uq_users_realm_username",
    "tableId": "tbl_users",
    "name": "uq_users_realm_username",
    "kind": "unique",
    "columnIds": ["col_users_realm_id", "col_users_username"],
    "note": "Username is unique per realm"
  }
  ```
  - Required: `op`, `tableId`, `name`, `kind` (`"unique" | "check"`).
  - For `kind: "unique"`: `columnIds` MUST have at least 1 column ID.
  - For `kind: "check"`: `expression` MUST be a non-empty SQL check expression (max 2,000 chars).
- **`delete_constraint`**: `{ op: "delete_constraint", tableId: string, constraintId: string }`

### Relationships (Foreign Keys)

- **`create_relationship`**:
  ```json
  {
    "op": "create_relationship",
    "id": "rel_sessions_user",
    "name": "fk_sessions_user_id",
    "sourceTableId": "tbl_sessions",
    "sourceColumnIds": ["col_sessions_user_id"],
    "targetTableId": "tbl_users",
    "targetColumnIds": ["col_users_id"],
    "cardinality": "1:N",
    "isIdentifying": false,
    "onDelete": "CASCADE",
    "onUpdate": "NO ACTION",
    "note": "User owns many sessions"
  }
  ```
  - **Direction convention**: `sourceTableId` / `sourceColumnIds` is the **child (referencing / FK) table**, and `targetTableId` / `targetColumnIds` is the **parent (referenced / PK) table**.
  - Required: `op`, `sourceTableId`, `sourceColumnIds` (1–16), `targetTableId`, `targetColumnIds` (1–16, same length as `sourceColumnIds`).
  - Optional: `id`, `name` (defaults to `fk_<source>_<target>`), `cardinality` (default `"1:N"`), `isIdentifying` (default `false`), `onDelete` (default `"NO ACTION"`), `onUpdate` (default `"NO ACTION"`), `note`.
- **`update_relationship`**: `{ op: "update_relationship", id: string, name?: string, sourceColumnIds?: string[], targetColumnIds?: string[], cardinality?: RelationshipCardinality, isIdentifying?: boolean, onDelete?: ReferentialAction, onUpdate?: ReferentialAction, note?: string }`
- **`delete_relationship`**: `{ op: "delete_relationship", id: string }`

### Sub-Diagrams

- **`create_sub_diagram`**: `{ op: "create_sub_diagram", id?: string, name: string, description?: string, mode?: SubDiagramMode, domainIds?: string[], tableIds?: string[] }`
  - Note: `id`, if supplied, must match `^[a-z0-9][a-z0-9._-]{0,63}$`.
- **`update_sub_diagram`**: `{ op: "update_sub_diagram", id: string, name?: string, description?: string, domainIds?: string[], addTableIds?: string[], removeTableIds?: string[] }`
