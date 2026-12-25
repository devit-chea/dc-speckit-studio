# Feature Specification: Domain-Scoped ERD Code View

**Feature Branch**: `024-erd-code-domain-scope`

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "in erd design project, the view code mode in project should be render by selected domain as well, the same as diagram view it show by selected domain from header-top"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Domain-Scoped Code Rendering Following the Header-Top Selector (Priority: P1)

Database architects and developers working in an ERD Schema Project use the header-top domain/view selector to focus on a specific business domain (such as "Identity" or "Billing"), a combined multi-domain view, a custom sub-diagram, or "All Domains". When they open **Code** view, the rendered schema code MUST automatically reflect the exact domain or view currently selected in the header-top selector—matching what **Diagram** view displays. Switching the header-top selector while in Code view immediately updates the rendered code across every supported format (SQL DDL, DBML, JSON schema document, Markdown documentation, and Draw.io diagram XML) so only the tables, intra-selection relationships, referenced custom enums, and relevant domain metadata for that selection are shown.

**Why this priority**: Rendering Code view according to the header-top domain/view selection is the core user request and establishes direct parity between visual diagram inspection and code inspection.

**Independent Test**: Open a Schema Project containing at least two domains (e.g., "Identity" and "Billing") with distinct tables, enums, intra-domain relationships, and a cross-domain relationship. Select "Billing" in the header-top selector, switch to Code view, and verify that SQL DDL, DBML, JSON, Markdown, and Draw.io XML each include only "Billing" tables, relationships between "Billing" tables, and enums used by "Billing" columns. While staying in Code view, switch the header-top selector to "Identity" and then to "All Domains", verifying the rendered code updates immediately in every format.

**Acceptance Scenarios**:

1. **Given** an ERD Schema Project with multiple domains where a single-domain view (e.g., "Billing") is selected in the header-top selector, **When** the user switches to Code view, **Then** Code view immediately renders only the schema definitions belonging to "Billing" (its tables, relationships between those tables, referenced enums, and domain metadata) rather than the entire project.
2. **Given** the user is in Code view viewing any supported format (SQL DDL, DBML, JSON, Markdown, or Draw.io XML), **When** the user selects a different domain, combined multi-domain view, or custom sub-diagram from the header-top selector, **Then** the rendered code immediately updates to match the exact set of tables belonging to the newly selected view.
3. **Given** the user is in Code view with a specific domain selected, **When** the user selects the "All Domains" (full-schema) view in the header-top selector, **Then** Code view immediately renders the complete project schema containing all domains, tables, enums, and relationships.
4. **Given** the user is inspecting a single-domain view in Code view, **When** the user wants to inspect the full schema temporarily without leaving that domain, **Then** Code view provides an explicit scope toggle to switch between the active header-top selection (default) and "Full Project" while clearly showing which scope is currently displayed.

---

### User Story 2 - Synchronized Code Outline, Search, Copy, and Download (Priority: P1)

When Code view is rendered for a selected domain or view from the header-top selector, every companion tool inside Code view MUST stay strictly synchronized with that scoped code. The Symbol Outline lists only the tables, enums, and relationships present in the rendered scoped code; selecting a table in the outline jumps to its lines in the code and opens its Detail View; Find-in-file searches only within the rendered scoped code; and Copy and Download produce the exact scoped code currently displayed, with a downloaded filename that clearly identifies the selected domain or view.

**Why this priority**: In a multi-domain or 1,000-table project, engineers use Code view to inspect, search, copy, and share a single domain's DDL or DBML with their team. If outline counts, search matches, clipboard copy, or downloads silently returned the whole project instead of the selected domain, the workflow would be misleading and error-prone.

**Independent Test**: Select a single domain from the header-top selector, open Code view, confirm the Symbol Outline counts and entries match only the selected domain, click a table in the outline to confirm it scrolls to the right line and selects the table, run Find-in-file for a term that exists only in an unselected domain (confirming 0 matches) and a term in the selected domain (confirming accurate match count), then Copy and Download and verify the clipboard content, downloaded file content, and downloaded filename all reflect only the selected domain.

**Acceptance Scenarios**:

1. **Given** a single domain is selected in the header-top selector and Code view is open, **When** the user inspects the Symbol Outline, **Then** only the tables, enums, and relationships present in that domain's rendered code appear in the outline, and clicking any table jumps to its exact definition in the code and opens its Detail View.
2. **Given** a Find-in-file query is active in Code view, **When** the user switches to a different domain in the header-top selector, **Then** match counts and highlighted occurrences recalculate strictly against the newly rendered domain's code.
3. **Given** a single domain or sub-diagram is selected in Code view, **When** the user clicks Copy or Download, **Then** the copied text or downloaded file matches the displayed scoped code exactly, and the downloaded filename identifies both the project and the selected domain/view (rather than using an ambiguous full-project filename).
4. **Given** Code view is open for a selected domain, **When** the user looks at the Code view header/breadcrumb, **Then** the active scope (selected domain/view name and table count, or "Full Project") is visibly indicated alongside the filename.

---

### User Story 3 - Seamless View Switching & Safe Editing Under Domain Scope (Priority: P2)

Architects frequently switch back and forth between Diagram view and Code view while designing one domain. Moving between Diagram view and Code view preserves the active header-top selection with zero extra clicks. Furthermore, if a user enters Code Edit mode while scoped to a domain or sub-diagram subset, the system protects the rest of the project from accidental data loss: destructive full-project replacement cannot be triggered on a partial domain snippet, and switching the header-top selection while unsaved edits exist warns the user before discarding their draft.

**Why this priority**: Preserving selection across views eliminates friction, and guarding Edit mode against partial-snippet replacement prevents catastrophic accidental deletion of unselected domains.

**Independent Test**: Select a single domain in Diagram view, switch to Code view and confirm the same domain renders immediately, then switch back to Diagram view and confirm the selection is unchanged. Next, enter Code Edit mode while scoped to a single domain, edit a column on one table in that domain, apply the change, and verify that tables belonging to all other unselected domains remain completely untouched—and verify that full-project replacement is blocked or requires explicitly switching to Full Project scope first. Finally, make an unsaved edit in Code Edit mode and change the header-top selector, verifying the user is prompted before unsaved changes are lost.

**Acceptance Scenarios**:

1. **Given** the user is viewing a specific domain in Diagram view, **When** the user switches to Code view and then back to Diagram view, **Then** the active header-top domain selection remains unchanged throughout and both views consistently display the same domain's tables.
2. **Given** the user is in Code view scoped to a single domain or sub-diagram subset and enters Edit mode, **When** the user reviews and applies edits to the scoped code, **Then** destructive full-project replacement is disabled for partial-scope edits and changes apply safely without deleting tables, domains, or enums belonging to unselected domains.
3. **Given** the user is in Code Edit mode with unsaved modifications, **When** the user attempts to switch to a different domain or view in the header-top selector, **Then** the system prompts for confirmation before discarding unsaved edits instead of silently losing the draft.

---

### Edge Cases

- **Empty Selected Domain or Sub-Diagram**: When the selected domain or sub-diagram in the header-top selector contains zero tables, Code view MUST display an accurate empty scoped output or clear empty state for that domain/view (showing 0 tables) and MUST NOT silently fall back to displaying the full project's tables.
- **Cross-Domain Relationships**: When a table inside the selected domain has a relationship pointing to (or from) a table in an unselected domain, that cross-domain relationship is omitted from the scoped code projection so generated SQL DDL and DBML remain valid and self-contained without dangling references to missing tables. Selecting a combined multi-domain view or "All Domains" includes the cross-domain relationship because both endpoints are in scope.
- **Shared and Unrelated Custom Enums**: Custom enums referenced by at least one column in the selected domain's tables MUST be included in the scoped code output (so generated schema definitions remain valid), while enums not referenced by any table in the selected domain are excluded.
- **Combined Multi-Domain & Custom Sub-Diagrams**: When the header-top selection is a combined view of multiple domains (e.g., "Identity + Billing") or a custom hand-picked sub-diagram, Code view MUST render the exact set of tables in that view—matching Diagram view—rather than supporting only single-domain views.
- **Rapid Header-Top Switching & Stale Renders**: If the user rapidly changes the header-top selection multiple times in succession while an earlier view is still loading, stale output from an earlier selection MUST never overwrite the output for the latest active selection.
- **Schema Mutations While in Domain-Scoped Code View**: When the underlying schema changes (for example, via Undo/Redo, Table Detail Inspector edits, or an approved AI Change Proposal) while viewing a domain in Code view, the scoped code automatically refreshes to reflect the latest schema state while maintaining the active domain scope.
- **Projects With No Sub-Diagrams**: If an ERD Schema Project has no sub-diagrams defined yet, Code view falls back cleanly to rendering the Full Project schema without error.
- **Read-Only Mode**: When Studio is in read-only mode, switching the header-top selection updates Code view across all formats, outline, search, copy, and download normally while Code Edit mode remains unavailable.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: When opening Code view in an ERD Schema Project, the system MUST default the rendered code scope to the active domain or sub-diagram currently selected in the workspace header-top selector, displaying the same set of tables shown in Diagram view.
- **FR-002**: Whenever the user changes the active domain or sub-diagram via the header-top selector (or the workspace catalog navigation) while in Code view, the system MUST immediately re-render the displayed code to match the newly selected domain or sub-diagram (resetting any temporary "Full Project" override back to the newly selected view).
- **FR-003**: Domain/view scoping in Code view MUST apply uniformly across all supported code formats: SQL DDL, DBML, JSON schema document, Markdown documentation, and Draw.io diagram XML.
- **FR-004**: When the active header-top selection is an "All Domains" / full-schema view (or when the project has no sub-diagrams), Code view MUST render the complete project schema including all tables, relationships, domains, and custom enums.
- **FR-005**: When the active header-top selection is a single-domain view, a combined multi-domain view, or a custom sub-diagram, the rendered code MUST include only: (a) the tables belonging to that selected view, (b) relationships where both source and target tables are within that selected set, (c) custom enums referenced by columns of those selected tables, and (d) domain metadata associated with those selected tables.
- **FR-006**: When the active header-top selection contains zero tables, Code view MUST render an accurate empty scoped state (0 tables) and MUST NOT silently fall back to rendering tables from the full project.
- **FR-007**: Code view MUST clearly display the active rendered scope (selected domain/view name and table count, or "Full Project") in its header/breadcrumb bar, and MUST allow the user to optionally switch the Code view scope between the active header-top selection and "Full Project" without modifying the header-top selection itself.
- **FR-008**: The Symbol Outline, Find-in-file search, symbol jump/table selection synchronization, Copy action, and Download action in Code view MUST operate strictly on the currently rendered scoped code.
- **FR-009**: When downloading code while scoped to a specific domain or sub-diagram subset, the downloaded filename MUST identify the selected domain or view alongside the project identifier and format extension so scoped downloads are clearly distinguishable from full-project exports.
- **FR-010**: Switching between Diagram view, Code view, and other workspace views MUST preserve the active header-top domain/view selection.
- **FR-011**: Rapidly changing the header-top selection MUST never render stale code from an earlier selection; the rendered code, Symbol Outline, and scope indicator MUST always reflect the current active selection and latest schema state.
- **FR-012**: When the user enters Code Edit mode while scoped to a domain or sub-diagram subset, the system MUST prevent destructive full-project replacement from deleting tables outside the selected scope—restricting subset edits to non-destructive merge semantics and requiring the user to explicitly switch to "Full Project" scope before performing a full-schema replacement.
- **FR-013**: If the user has unsaved edits in Code Edit mode and changes the header-top domain/view selector, the system MUST prompt the user before discarding unsaved edits rather than silently overwriting the draft.
- **FR-014**: In read-only mode, domain-scoped code rendering, header-top switching, outline navigation, search, copy, and download MUST remain fully operational while Edit mode remains disabled.

### Key Entities *(include if feature involves data)*

- **Schema Project**: An isolated ERD design workspace containing canonical namespaces, domains, tables, columns, relationships, indexes, constraints, custom enums, and named sub-diagrams.
- **Header-Top View / Domain Selection**: The active scope chosen in the ERD workspace's top header selector—representing an "All Domains" full-schema overview, a single domain view, a combined multi-domain view, or a custom sub-diagram—shared across Diagram view and Code view.
- **Scoped Code Projection**: A deterministic, self-contained projection of the project's canonical schema filtered to the active Header-Top Selection (or explicit Full Project override), containing the selected tables, intra-selection relationships, referenced custom enums, and relevant domain metadata, formatted into any supported output representation.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Across 100% of supported Code view formats (SQL DDL, DBML, JSON, Markdown, and Draw.io XML), selecting any single domain, combined multi-domain view, or custom sub-diagram from the header-top selector renders the exact same set of tables shown in Diagram view, with 0 out-of-scope tables included.
- **SC-002**: Switching the active domain or view from the header-top selector while in Code view updates the rendered code, Symbol Outline, and scope indicator in under 1 second for projects containing up to 1,000 tables.
- **SC-003**: 100% of generated domain-scoped SQL DDL and DBML outputs are self-contained with 0 unresolved references to tables or enums outside the rendered selection.
- **SC-004**: 100% of Copy and Download operations performed in domain-scoped Code view match the displayed scoped code exactly, with 0 unintended tables from unselected domains included.
- **SC-005**: 0 tables or domains outside the active selection are deleted when users edit and apply changes in Code Edit mode while scoped to a single domain or sub-diagram subset.
- **SC-006**: Users transitioning from a domain-filtered Diagram view to Code view immediately view that selected domain's code in 1 click (0 additional scope-filter clicks required).

## Assumptions

- **Header-Top Selector as Shared Source of Truth**: The ERD workspace already has a header-top selector listing the project's views ("All Domains", single-domain views, combined-domain views, and custom sub-diagrams) that controls Diagram view. Code view adopts this exact same header-top selector rather than introducing a second competing top-bar domain control.
- **Self-Contained Scoped Code**: Omitting cross-domain relationships whose target or source table lies outside the selected domain/view is the intended default so exported SQL DDL and DBML remain valid and runnable on their own; users who need cross-domain foreign keys can select a combined multi-domain view or "All Domains".
- **Canvas-Local Temporary Domain Overrides**: Temporary domain-combiner toggles inside the Canvas toolbar remain local to interactive canvas exploration unless saved as a named view; the shared workspace-level selection synchronized between Diagram view and Code view is the active header-top selection.
- **Safe Partial Editing**: Full-schema replacement is inherently a whole-project action; restricting partial-scope edits to non-destructive merges (and requiring explicit switch to Full Project scope for full replacement) prevents unintended data loss without blocking domain-level code authoring.
- **Existing Workspace Capabilities**: Existing Code view formats (SQL DDL, DBML, JSON, Markdown, Draw.io XML), project isolation, undo/redo, and read-only mode policies remain unchanged outside the domain-scoping behavior specified here.
