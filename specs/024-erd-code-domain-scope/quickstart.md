# Quickstart Validation Guide: Domain-Scoped ERD Code View

**Feature**: `024-erd-code-domain-scope` | **Date**: 2026-12-11

This guide documents runnable automated and manual checks to verify domain-scoped Code view end-to-end against [spec.md](./spec.md), [data-model.md](./data-model.md), and [contracts/erd-export-contract.md](./contracts/erd-export-contract.md).

---

## Prerequisites

- Workspace dependencies installed (`pnpm install`)
- Node.js `>= 22` (for `apps/speckit-erd` SQLite tests)

---

## 1. Automated Verification Commands

Run targeted test suites first, followed by the full workspace quality gate:

```bash
# 1. Backend scoped export, projection, enum filtering, and empty-diagram tests
pnpm --filter speckit-erd test

# 2. Web UI Code view domain scoping, outline, copy/download, safe edit & switch guard tests
pnpm --filter speckit-web test -- erd-code-view

# 3. Full ERD web test suite (ensures Canvas, TopBar, Catalog, Navigation remain green)
pnpm --filter speckit-web test -- src/components/erd/__tests__

# 4. Full workspace verification ladder (types, build, all tests, CLI drift)
pnpm typecheck && pnpm build && pnpm test
```

---

## 2. End-to-End Validation Scenarios

### Scenario A — Header-Top Domain Parity Across All Formats (US1)
1. Start Studio (`pnpm dev`) and open an ERD project containing at least two domains (e.g., `Identity` with `users` + enum `user_role`, and `Billing` with `invoices` + enum `invoice_status`, plus a cross-domain FK `invoices.user_id -> users.id`) and an `All Domains` overview.
2. In the **header-top** selector, choose `Billing`.
3. Click **Code** in the workspace view switcher.
4. **Verify**:
   - Breadcrumb clearly displays the active scope (e.g., `Billing · 1 table`) and scoped filename (`<project>-billing.sql`).
   - Switching tabs across `schema.sql`, `schema.dbml`, `schema.json`, `schema.md`, and `diagram.drawio` renders **only** `invoices` and `invoice_status` (no `users`, no `user_role`, no dangling FK to `users`).
   - While staying in Code view, switch the header-top selector to `Identity` → code immediately updates to `users` and `user_role`.
   - Switch the header-top selector to `All Domains` → code immediately updates to include both domains, both enums, and the cross-domain FK.
   - Switch back to `Billing`, then temporarily select `Full Project` in Code view's scope selector → full schema renders; then pick `Identity` in the header-top selector → Code view automatically resets to `Identity`.

### Scenario B — Outline, Search, Copy, Download & Empty Domain (US2 & Edge Cases)
1. Select `Billing` in the header-top selector while in Code view.
2. **Verify**:
   - **Symbol Outline** lists only `Billing` tables/enums/relations; clicking `invoices` highlights its lines and selects it in the Table Detail Inspector.
   - **Find in file** for `users` reports `0 matches`; searching `invoices` highlights matches and recalculates when switching to `Identity`.
   - **Copy** and **Download** produce byte-for-byte the scoped `Billing` code, with filename `<project>-billing.<ext>`.
3. Create an empty domain view (0 tables) and select it from the header-top selector in Code view.
4. **Verify**:
   - Code view displays a clear empty state (`No tables in "<Domain>"`) and never falls back to rendering the full project's tables in any format (including `.drawio`).

### Scenario C — View Switching Parity & Safe Partial Editing (US3)
1. Select `Billing` in **Canvas** (Diagram view), switch to **Code** view, and switch back to **Canvas**.
   - **Verify**: `Billing` stays active across all transitions with zero extra scope clicks.
2. In Code view with `Billing` selected, switch to **Edit** mode.
   - **Verify**: Destructive `Replace Schema` is unavailable; editing is restricted to non-destructive `Merge Changes` (with an explicit option to switch to `Full Project` if full replacement is desired).
3. Add a new table in Edit mode, click **Preview Diff** → **Apply Merge**.
   - **Verify**: All tables in `Identity` remain completely intact (0 out-of-scope deletions).
4. Re-enter **Edit** mode, type an unsaved change, and select `Identity` in the **header-top** selector.
   - **Verify**: A confirmation dialog prompts before discarding unsaved edits; choosing **Keep Editing** preserves the draft on `Billing`, and choosing **Discard & Switch** switches cleanly to `Identity`.
