# AI Agent, ACP & MCP Contract: ERD & Schema Designer

**Feature**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

This contract defines how ACP coding agents (`apps/speckit-acp`) and MCP tools (`apps/speckit-mcp`) collaborate with users on isolated Schema Projects—including 1,000+ table context scoping—while guaranteeing that **no agent can mutate a Schema Project without human approval**.

---

## 1. ACP Gateway Isolation (`apps/speckit-acp`)

### 1.1 Additive `WorkspaceKind` Extension
- In `apps/speckit-acp/src/protocol.ts`:
  ```ts
  export type WorkspaceKind = "project" | "group" | "erd";
  ```
- SQLite compatibility: `agent_sessions.workspace_kind` is already an unconstrained `TEXT` column in `apps/speckit-acp/src/registry/schema.ts`, requiring **no database migration**.

### 1.2 Project Resolution & Isolation
- `RestProjectResolver.listVisible(token)` queries `GET /v1/projects?includeGroups=true&includeErd=true`.
- Each ERD Schema Project resolves to:
  - `id`: `"erd:<projectId>"` (namespaced so it can never collide with Spec Kit repository or group IDs)
  - `kind`: `"erd"`
  - `path`: `<stateDir>/erd-projects/<projectId>/agent-workspace` (mode `0700`)
- Session isolation:
  - Agent sessions created for `"erd:<projectId>"` appear ONLY in that Schema Project's AI panel (filtered by `projectId === "erd:<projectId>"`) and are hidden from Spec Kit code project sidebars.
  - Because `cwd` is strictly confined to `<stateDir>/erd-projects/<projectId>/agent-workspace`, the agent has zero filesystem access to other ERD projects or to `schema.json`.

### 1.3 Read-Only `agent-workspace/` Mirror
Maintained automatically by `ErdWorkspaceSyncService` in `apps/speckit-rest` on project creation and after every committed schema mutation:
- `AGENTS.md`: Instructs the agent on the active project's name, table/domain counts, how to inspect large schemas via `catalog-summary.json` / `domains/*.json` or `erd_*` MCP tools, how to cite entities with clickable tokens `[[table:<tableName>]]` or `[[column:<tableName>.<columnName>]]`, and how to submit changes via `erd_propose_changes` (or a fenced ```` ```erd-proposal ```` JSON block).
- `catalog-summary.json`: Compact overview (namespaces, domains with table counts, table names + primary keys + outgoing FK target IDs, diagnostic summary) so even a 1,000-table project fits comfortably inside a small context window (~60–120 KB).
- `domains/<domainSlug>.json` (and `domains/_unassigned.json`): Full table, column, index, constraint, and relationship details partitioned by domain so the agent reads only the relevant domain slice(s).

---

## 2. MCP Tools (`apps/speckit-mcp`)

All ERD tools accept `projectId` (matching `^[a-z0-9][a-z0-9._-]{0,63}$`) and delegate over authenticated HTTP to `speckit-rest` `/v1/erd/projects/:projectId/...`. Tools never bypass `speckit-rest` validation or mutate `schema.json` directly.

| Tool Name | Mode | Input Schema | Returns |
|-----------|------|--------------|---------|
| `erd_get_summary` | Read | `{ projectId: string }` | Project summary, revision, namespaces, domains (with table counts), sub-diagram list, and diagnostic counts. |
| `erd_search_schema` | Read | `{ projectId: string, query: string, domainId?: string, namespaceId?: string, limit?: number }` | Top matching tables, columns, relationships, indexes, enums, and domains across 1,000+ tables. |
| `erd_get_table_neighborhood` | Read | `{ projectId: string, tableIdOrName: string, hops?: 1 \| 2 }` | Full target `ErdTable` detail, all incoming/outgoing `ErdRelationship`s, and 1- or 2-hop neighbor tables so the agent links into existing entities without duplicating them. |
| `erd_list_diagnostics` | Read | `{ projectId: string, severity?: "error" \| "warning" }` | Active schema quality diagnostics (missing PKs, unindexed FKs, type mismatches, cycles, orphans). |
| `erd_propose_changes` | Stage (`pending`) | `{ projectId: string, title: string, rationale: string, sessionId?: string, operations: SchemaMutationOp[] }` | Stages a `pending` `ChangeProposal` via `POST /v1/erd/projects/:projectId/proposals`, returning `{ proposalId, status: "pending", validation, blastRadius }` so the user can review and approve/reject in the UI. |

---

## 3. Prompt Context Envelope & Zero-MCP Fallback

### 3.1 Explicit Context Scoping in the Web Prompt Composer
Before sending a user prompt to the ACP session, the ERD AI panel displays a transparent **Context Scope** badge showing exactly what was attached to the prompt envelope (FR-022):
- **Selected Table + Neighborhood** (target table + 1-hop/2-hop related tables), OR
- **Active Sub-Diagram** (tables visible in current sub-diagram + domain metadata), OR
- **Selected Domain(s)** (tables in selected domain(s) + cross-domain FK targets), OR
- **Project Summary** (domains, namespaces, table counts, and pointer to `catalog-summary.json` / MCP tools).

### 3.2 Curated Prompt Starters
Built-in quick-launch prompt templates tailored for database architecture:
1. **Design New Domain**: Generate entities, columns, keys, relationships, indexes, and a focused sub-diagram from natural-language business requirements.
2. **Add / Modify Entities**: Extend or refactor selected tables while preserving existing keys and foreign-key integrity.
3. **Audit Production Readiness**: Review missing primary keys, unindexed foreign keys, normalization issues, and naming consistency across the active scope.
4. **Impact Analysis**: Trace all downstream tables, relationships, indexes, and sub-diagrams affected by changing or dropping a selected table/column.
5. **Slice Focused Sub-Diagram**: Build a new Sub-Diagram highlighting a cross-cutting concern (e.g., PII/GDPR, billing ledger, auth/tenant isolation).

### 3.3 Zero-MCP Fallback (`erd-proposal` Fenced Block)
If an ACP agent replies without invoking `erd_propose_changes` and emits a fenced block:
````markdown
```erd-proposal
{
  "title": "Add subscription billing tables",
  "rationale": "Links subscriptions and invoices to existing users table.",
  "operations": [ ... ]
}
```
````
The web UI parses the JSON safely (rejecting malformed blocks with an inline error), displays a **"Stage for Review"** button, posts it to `POST /v1/erd/projects/:projectId/proposals`, and renders the exact same server-validated **Change Proposal Diff** card for human approval.

### 3.4 Interactive Entity Links in Agent Messages
Assistant messages referencing `[[table:<name>]]` or `[[column:<tableName>.<columnName>]]` (or exact backtick-quoted canonical table names matching the active project) render as interactive Astryx buttons/links that:
- Open the table's **Detail View / Inspector**, and
- Center & highlight the table on the active diagram (or offer to focus/add it if hidden from the current sub-diagram).
