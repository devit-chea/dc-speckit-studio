# Quickstart & Validation Guide: Dedicated ERD & Production Database Schema Designer

**Feature**: `016-erd-schema-designer` | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

This guide documents end-to-end validation scenarios proving all 5 user stories, performance targets at 1,000-table scale, project isolation, draw.io-like visualization, and human-gated AI proposal safety.

---

## Prerequisites

- Monorepo dependencies installed: `pnpm install`
- Studio services running locally: `pnpm dev` (starts `speckit-rest` on `127.0.0.1:8765`, `speckit-acp` on `127.0.0.1:8766`, and `speckit-web` on `127.0.0.1:5173`)
- API key configured in the web dashboard Settings → Connection (from `~/.local/state/speckit-rest/token`)
- *(Optional for Story 4 live agent verification)* At least one ACP agent harness installed (`agy`, `opencode`, or `claude`); automated test suites run deterministically using `fake-agent.mjs` with zero network access.

---

## Automated Verification Commands

```bash
# 1. Typecheck and build the entire workspace
pnpm typecheck && pnpm build

# 2. Run deterministic unit & integration test suites across all packages/apps
pnpm test

# 3. Targeted ERD verification suites (added during implementation)
pnpm --filter speckit-rest test -- erd
pnpm --filter speckit-acp test -- erd
pnpm --filter speckit-mcp test -- erd
pnpm --filter speckit-web test -- erd

# 4. Verify Spec Kit CLI drift gate remains green
pnpm --filter @speckit-studio/specify-cli test
```

---

## End-to-End Validation Scenarios

### Scenario 1 — Dedicated Sidebar Menu & Strict Project Isolation (US1)
1. Open `http://127.0.0.1:5173` and verify the top-level **ERD Designer** section appears in the left sidebar distinct from Spec Kit Projects, Project Groups, and Sandbox.
2. Click **`+ New Schema Project`** and create **"Commerce Platform"** (no Git folder or DB connection required).
3. Add a table `orders` with column `id` (`uuid`, PK) and create a second Schema Project **"Hospital EHR"** with table `patients`.
4. Switch between **"Commerce Platform"** and **"Hospital EHR"**; verify:
   - Global search in "Hospital EHR" returns zero matches for `orders`.
   - Agent sessions started in "Commerce Platform" do not appear in "Hospital EHR".
5. Click **Delete** on "Hospital EHR": verify a confirmation dialog displays the entity count and blocks deletion until explicitly confirmed; confirm deletion and verify "Commerce Platform" remains intact.

### Scenario 2 — Production Schema Authoring & Detail View (US2)
1. Inside **"Commerce Platform"**, create tables `users`, `organizations`, `memberships` (composite PK `(user_id, organization_id)`), and `invoices`, plus custom enum `invoice_status`.
2. Add foreign-key relationships (`memberships.user_id -> users.id`, `memberships.organization_id -> organizations.id`, `invoices.organization_id -> organizations.id`) with `1:N` cardinality and `ON DELETE CASCADE`.
3. Select `invoices` to open the **Detail View / Inspector** and verify all columns, keys, indexes, check constraints, incoming/outgoing relationships, domain assignment, notes, and live portable SQL DDL / DBML preview render cleanly.
4. Attempt to delete `organizations.id`: verify the system displays the **Blast Radius** warning listing `memberships` and `invoices` relationships and requires explicit confirmation.

### Scenario 3 — Draw.io-Like Canvas & 1,000-Table Scalability Benchmark (US3)
1. Use the offline **Import** dialog to import a synthetic **1,000-table / 2,000-relationship** multi-domain DBML or JSON schema fixture (provided in the test fixtures).
2. Verify:
   - Import preview completes cleanly and auto-generates domain-scoped Sub-Diagrams when table count `> 120`.
   - Project loads and opens any table's **Detail View** in `< 2s` (SC-002).
   - Global search (`⌘K` / `/`) for any table or column returns results in `< 500ms` (SC-003).
   - Activating **Focus Mode** (`1-hop` and `2-hop`) on a hub table isolates its connected neighborhood in `< 1s` (SC-003).
   - Panning, zooming, dragging nodes with **Snap-to-Grid**, toggling **MiniMap**, running **Auto-Layout**, and zooming out to trigger **Semantic Zoom** (Full → Keys Only → Header Only) remain smooth without freezes.
   - Pressing `Delete` on a table inside a Sub-Diagram removes it from that Sub-Diagram only while leaving it in the canonical Catalog and other Sub-Diagrams.
   - Editing a column in Sub-Diagram A immediately updates the same table in Sub-Diagram B and the Detail View (SC-004).

### Scenario 4 — AI Agent & Prompt Co-Design with Human-Reviewed Proposals (US4)
1. Open the **AI Agent** tab in the right inspector panel of **"Commerce Platform"**.
2. Verify the **Context Scope** badge clearly states which domain/sub-diagram/tables are attached.
3. Submit a prompt (e.g., *"Add a refunds table linked to invoices and users with an index on invoice_id"*).
4. Verify:
   - The canonical schema is **not** mutated automatically.
   - A **Change Proposal Diff** card appears listing exact additions/modifications, server validation status, and blast radius.
   - Clicking **Approve & Apply** commits the change atomically, updates the canvas and Detail View, and updates `schema.revision`.
   - Pressing **Undo (`⌘Z`)** cleanly reverts the entire AI batch in one step (SC-005).
   - Verify a malformed/conflicting proposal is flagged by validation (`422 invalid_proposal`) and cannot corrupt project state.

### Scenario 5 — Validation Diagnostics, Snapshots & Offline Export (US5)
1. Create a table without a primary key and an unindexed foreign-key column; open **Diagnostics** and verify `MISSING_PRIMARY_KEY` and `UNINDEXED_FOREIGN_KEY` appear with clickable links that jump to the exact table/column.
2. Save **Snapshot `v1.0`**, fix both diagnostics, save **Snapshot `v1.1`**, and open **Compare Snapshots** (`v1.0` → `v1.1`) to verify the structural diff and portable DDL diff preview.
3. Export the active Sub-Diagram in every supported format (`SQL DDL`, `DBML`, `Markdown`, `Project JSON`, `.drawio` XML, `SVG`, `PNG`) and verify:
   - `.drawio` XML contains valid `<mxfile><diagram><mxGraphModel>` table cells and Crow's Foot `ERone`/`ERmany`/`ERzeroToMany` edges.
   - Re-importing the exported `Project JSON` or `DBML` into a new Schema Project reproduces all entities, columns, keys, indexes, and relationships faithfully.

---

## Reference Contracts

- Data Model & Validation Rules: [data-model.md](./data-model.md)
- REST API & Client SDK: [contracts/rest-api.md](./contracts/rest-api.md)
- ACP Agent & MCP Tools: [contracts/mcp-and-agent.md](./contracts/mcp-and-agent.md)
- Web Routes, Canvas & Accessibility: [contracts/ui-routes-and-views.md](./contracts/ui-routes-and-views.md)
