# ERD Diagnostics & Validation Rules

Every proposal staged via `erd_propose_changes` is dry-run against the canonical schema and validated by `SchemaValidatorService`. Proposals with `errors` cannot be cleanly approved; aim for **0 errors and 0 warnings**.

## Error Codes (Must Fix)

| Code | Cause | How to Avoid |
| --- | --- | --- |
| `DUPLICATE_TABLE_NAME` | Two tables in the same namespace share a case-insensitive name. | Call `erd_get_summary` / `erd_search_schema` first; check existing table names. |
| `DUPLICATE_COLUMN_NAME` | Two columns in the same table share a case-insensitive name. | Ensure column names are unique within each table. |
| `NULLABLE_PRIMARY_KEY` | Column has `isPrimaryKey: true` and `isNullable: true`. | Always set `isNullable: false` on primary key columns. |
| `DUPLICATE_INDEX_OR_CONSTRAINT_NAME` | Two indexes or constraints on the same table share a case-insensitive name. | Use distinct prefixes: `idx_...` for indexes, `uq_...` for unique constraints, `chk_...` for check constraints. |
| `BROKEN_RELATIONSHIP_REF` | An operation or relationship references a missing namespace, domain, table, column, index, or constraint ID. | Create parent entities earlier in `operations` and pass explicit IDs (`tbl_*`, `col_*`) rather than letting IDs be auto-generated. |
| `FK_COLUMN_COUNT_MISMATCH` | `sourceColumnIds.length !== targetColumnIds.length` or empty. | Match composite FK column counts and order 1-to-1 with target PK columns. |

## Warning Codes (Aim for Zero)

| Code | Cause | How to Avoid |
| --- | --- | --- |
| `MISSING_PRIMARY_KEY` | Table has no column with `isPrimaryKey: true`. | Include a primary key column (e.g. `id uuid` or composite PK with `pkOrder: 1, 2`). |
| `FK_TYPE_MISMATCH` | FK source column and target column have different normalized base types. | Match base types exactly. Equivalent aliases: `int`/`int4`/`serial` = `integer`; `int8`/`bigserial` = `bigint`; `int2`/`smallserial` = `smallint`; `bool` = `boolean`; `character varying`/`nvarchar`/`varchar` = `varchar`; `numeric`/`decimal` = `decimal`; `jsonb` = `json`. |
| `UNINDEXED_FOREIGN_KEY` | Foreign key column list on `sourceTableId` is not covered by a leading index prefix. | Cover every FK via one of: (1) leading prefix of the table's primary key (`pkOrder`), (2) `isUnique: true` on a single-column FK, (3) `create_index` whose `columnIds` starts with `sourceColumnIds`, or (4) `create_constraint` (`kind: "unique"`) whose `columnIds` starts with `sourceColumnIds`. |
| `ORPHANED_TABLE` | In a multi-table schema (`tables.length > 1`), a table has zero incoming and zero outgoing relationships. | Connect every table to the graph via `create_relationship` (or explain intentionally standalone audit/config tables). |
| `CIRCULAR_RELATIONSHIP` | Non-self directed cycle of foreign keys across 2+ tables (e.g. `A -> B -> A`). | Break cycles with a join/mapping table or nullable deferred reference only when truly required. Self-referencing FKs (`A -> A`, e.g. parent/child hierarchy) do **not** trigger this warning. |

## Pre-Submission Checklist

- [ ] Every table has `isPrimaryKey: true, isNullable: false` on its key column(s).
- [ ] Every `create_relationship` sets `sourceTableId` = child (FK holder) and `targetTableId` = parent (PK holder).
- [ ] Every FK's `sourceColumnIds` is covered by a PK prefix, `isUnique: true`, a `create_index`, or a `unique` constraint.
- [ ] Every FK column's `dataType` matches its referenced PK column's base type.
- [ ] All IDs referenced by `create_index`, `create_constraint`, `create_relationship`, and `create_sub_diagram` exist either in the current schema or earlier in the same `operations` array.
- [ ] In a multi-table schema, no table is accidentally left disconnected (`ORPHANED_TABLE`).
