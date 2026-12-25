---
name: erd-schema-designer
description: Design, inspect, validate, and evolve isolated ERD schemas in Spec Kit Studio using the erd_* MCP tools and human-reviewed ChangeProposals. Use when asked to create or modify database tables, columns, relationships, indexes, constraints, enums, domains, or sub-diagrams, or when auditing schema quality and diagnostics.
license: MIT
compatibility: Requires speckit-mcp connected to speckit-erd (read-write mode required for erd_propose_changes).
metadata:
  author: speckit-studio
  version: "1.0.0"
allowed-tools: erd_get_summary erd_search_schema erd_get_table_neighborhood erd_list_diagnostics erd_propose_changes
---

# ERD Schema Designer

Use this skill whenever working on an isolated ERD project in Spec Kit Studio.

## Core Rules

1. **Never mutate canonical schema directly.** Submit all schema edits through `erd_propose_changes` (stages a human-reviewed `pending` ChangeProposal in Studio). If MCP write tools are unavailable, emit a fenced ```` ```erd-proposal ```` JSON block.
2. **Read before proposing.** Always inspect the current schema (`erd_get_summary`, `erd_search_schema`, `erd_get_table_neighborhood`, or `erd_list_diagnostics`) before staging changes so you never duplicate tables or guess existing IDs.
3. **Pass explicit IDs for cross-references in the same batch.** When creating tables, columns, domains, or namespaces and referencing them later in the same `operations` array (`create_relationship`, `create_index`, `create_constraint`, `create_sub_diagram`), provide deterministic IDs such as `dom_auth`, `tbl_users`, `col_users_id`, `col_orders_user_id`.
4. **Target 0 errors and 0 warnings.** Every table should have a non-nullable primary key, every foreign key should match its target column base type and be covered by a PK prefix, unique constraint, or index, and tables should be connected into meaningful domains.
5. **Cite tables in replies as `[[table:name]]`.** Always pass `projectId` (and `conversationId` when provided in the prompt context) to `erd_propose_changes`.

## Standard Workflow

1. **Orient**: Call `erd_get_summary(projectId)` to inspect namespaces, domains, enums, sub-diagrams, and diagnostic counts.
2. **Inspect**: For non-empty schemas, call `erd_search_schema` and `erd_get_table_neighborhood(projectId, tableIdOrName, hops)` to retrieve exact existing table and column IDs.
3. **Audit (optional)**: Call `erd_list_diagnostics(projectId)` to see active errors and warnings before designing fixes.
4. **Stage Proposal**: Call `erd_propose_changes` with ordered `operations`:
   - `create_namespace` / `create_domain` / `create_enum` first
   - `create_table` (with inline `columns` and explicit `id`s)
   - `create_index` / `create_constraint` (covering foreign keys and uniqueness rules)
   - `create_relationship` (linking `sourceTableId`/`sourceColumnIds` -> `targetTableId`/`targetColumnIds`)
   - `create_sub_diagram` / `update_sub_diagram` (optional focused view)
5. **Verify response**: Check `proposal.validation.errors` and `proposal.validation.warnings` in the tool response. Summarize staged entities with `[[table:name]]` and tell the user the proposal ID is ready for approval in Studio.

## Available MCP Tools

| Tool | Purpose |
| --- | --- |
| `erd_get_summary` | Compact project summary (revision, namespaces, domains, enums, diagrams, diagnostics summary). Safe for 1,000+ tables. |
| `erd_search_schema` | Search tables, columns, relationships, indexes, enums, domains, and notes. |
| `erd_get_table_neighborhood` | Full table definition (columns, indexes, constraints) plus 1-hop or 2-hop connected tables and FKs. |
| `erd_list_diagnostics` | Full list of schema validation errors and warnings. |
| `erd_propose_changes` | Stage a validated `pending` ChangeProposal (1–2,000 operations) for human approval. |

## Operation Quick List (`op` values)

- **Namespaces**: `create_namespace`, `update_namespace`, `delete_namespace`
- **Domains**: `create_domain`, `update_domain`, `delete_domain`
- **Enums**: `create_enum`, `update_enum`, `delete_enum`
- **Tables**: `create_table`, `update_table`, `delete_table`
- **Columns**: `add_column`, `update_column`, `reorder_columns`, `delete_column`
- **Indexes**: `create_index`, `update_index`, `delete_index`
- **Constraints**: `create_constraint`, `delete_constraint`
- **Relationships**: `create_relationship`, `update_relationship`, `delete_relationship`
- **Sub-diagrams**: `create_sub_diagram`, `update_sub_diagram`

## Detailed References (Load On Demand)

Before constructing `operations` for `erd_propose_changes`, read the reference files via MCP `resources/read`:

- **Exact operation schemas & field definitions**: [references/operations-schema.md](references/operations-schema.md) (`skill://erd-schema-designer/references/operations-schema.md`)
- **Validation diagnostics & zero-warning rules**: [references/diagnostics-and-validation.md](references/diagnostics-and-validation.md) (`skill://erd-schema-designer/references/diagnostics-and-validation.md`)
- **Complete proposal examples & fallback syntax**: [references/examples.md](references/examples.md) (`skill://erd-schema-designer/references/examples.md`)
