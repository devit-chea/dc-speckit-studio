# Feature Specification: Rename Focus to Spaces

**Feature Branch**: `020-rename-focus-to-spaces`

**Created**: 2026-12-07

**Status**: Draft

**Input**: User description: "let rename focus to spaces in speckit-studio"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consistent "Spaces" Terminology Across All Entry Points and Workspace Chrome (Priority: P1)

As a Spec Kit Studio user working on a project or project group, I want the distraction-free document workspace previously called "Focus" (or "Focus Workspace" / "Focus mode") to be consistently named **Spaces** everywhere in the application—navigation menus, command palette, section action buttons, workspace toolbar, settings, browser tab titles, and screen-reader labels—so the product vocabulary is unified and unambiguous.

**Why this priority**: User-visible labels are the primary surface through which users discover, open, and understand the workspace. Partial renaming would create immediate confusion between "Focus" and "Spaces".

**Independent Test**: Can be fully tested by visiting a project, a project group, the command palette, the settings shortcuts view, and the full-screen document workspace (including a read-only shared link) and verifying that every visible label, tooltip, browser title, and accessible landmark uses "Spaces" instead of "Focus", while all existing reading, editing, saving, sharing, Zen mode, and assistant capabilities continue working identically.

**Acceptance Scenarios**:

1. **Given** a user is viewing the sidebar with registered projects and initialized project groups, **When** they open the action menu for a project, a project group, or a member project inside a group, **Then** the entry to launch the document workspace is labeled **"Open in Spaces"** (replacing "Open in Focus Workspace").
2. **Given** a user opens the command palette while viewing a project, **When** they search for or browse workspace navigation commands, **Then** the launch command is labeled **"Open Spaces"** (and no longer refers to "Focus Workspace"), and selecting it opens the project's Spaces view.
3. **Given** a user is viewing a document in the Specs & Scripts view or the Bugs & Assessments view, **When** they look at the action button to open that document in the full-screen document workspace, **Then** the button is labeled **"Spaces"** (in Specs & Scripts) and **"Open in Spaces"** (in Bugs & Assessments), and clicking it opens that exact document in Spaces.
4. **Given** a user is inside Spaces for a project or a project group, **When** they inspect the browser tab title, toolbar labels, feature selector label, and screen-reader headings, **Then** all titles and accessible labels refer to **Spaces** (e.g., `<project> · Spaces — Spec Kit Studio`, `<group> · Spaces — Spec Kit Studio`, `"Spaces toolbar"`, `"Spaces workspace"`, `"Spaces: <project>"`, and `"Feature in Spaces"`).
5. **Given** a user creates a new project group or inspects an initialized project group's members panel, **When** they read the helper guidance describing available group capabilities, **Then** it refers to **Spaces** rather than "Focus Workspace".
6. **Given** a stakeholder opens a read-only shared feature link, **When** they inspect the page chrome and accessible landmark labels, **Then** the shared view refers to **Shared Spaces** (e.g., `"Shared spaces toolbar"` and `"Shared spaces workspace"`) rather than "Shared focus", while keeping all read-only viewing behavior unchanged.

---

### User Story 2 - Updated Navigation Addresses with Seamless Legacy Bookmark Compatibility (Priority: P2)

As a Spec Kit Studio user who navigates via browser addresses or holds existing bookmarks to project or group Focus views, I want canonical workspace addresses to use the `spaces` path segment while legacy `focus` addresses continue working seamlessly without broken pages or lost document targets.

**Why this priority**: URLs are visible to users in the browser address bar, bookmarks, and pasted links. Updating canonical addresses completes the rename, while preserving legacy `focus` links prevents breaking existing user workflows and bookmarks.

**Independent Test**: Can be fully tested by navigating to Spaces from the UI and verifying the address uses `/spaces`, then manually visiting legacy `/projects/<project>/focus` and `/groups/<group>/focus` addresses (both bare and with specific document query parameters) and confirming they resolve to Spaces with the exact target document open.

**Acceptance Scenarios**:

1. **Given** a user opens Spaces for a project or a project group from any UI entry point, **When** the view loads, **Then** the browser address uses the canonical Spaces path (`/projects/<project>/spaces` or `/groups/<group>/spaces`), preserving any selected document query parameters.
2. **Given** a user switches documents inside Spaces, **When** the active document changes, **Then** the browser address updates using the canonical `/spaces` path with the new document parameters.
3. **Given** a user opens an existing bookmark or pasted link pointing to `/projects/<project>/focus` or `/groups/<group>/focus` (with or without a specific document query such as a feature file, constitution, bug, assessment, or hooks file), **When** the page loads, **Then** the application opens the corresponding Spaces view with that exact document selected and normalizes the browser address to the canonical `/spaces` path.
4. **Given** a user clicks a read-only shared feature link (`/share/<token>`), **When** the page loads, **Then** the shared link continues to work unchanged without requiring any change to previously generated share URLs.

---

### User Story 3 - Keyboard Shortcuts and Settings Documentation Reflect "Spaces" (Priority: P2)

As a keyboard-driven user, I want the shortcuts that launch and control Spaces—and the Shortcuts panel in Settings—to clearly reflect the **Spaces** name and operate predictably without conflicts.

**Why this priority**: Keyboard shortcuts are a primary way power users enter and navigate Spaces; mismatched shortcut descriptions or unexpected key behavior undermine discoverability and trust.

**Independent Test**: Can be fully tested by opening Settings → Shortcuts to verify all descriptions reference Spaces, then invoking the launch shortcut from a project page and an initialized project group page, and invoking the document panel and Zen mode shortcuts inside Spaces.

**Acceptance Scenarios**:

1. **Given** a user opens Settings and views the Shortcuts section (or searches for shortcut settings), **When** they read the section description and shortcut rows, **Then** every reference to "Focus" or "Focus workspace" is replaced with **Spaces** (e.g., `"Command palette, agent controls, and Spaces keys"`, `"Show or hide documents in Spaces"`, `"Zen mode in Spaces"`).
2. **Given** a user is on a project page or an initialized project group page (and not typing in a text field), **When** they press `S`, **Then** the application opens Spaces for that project or group.
3. **Given** a user is on a project page or an initialized project group page (and not typing in a text field), **When** they press the retired `F` key, **Then** nothing happens (the old Focus shortcut is no longer bound).
4. **Given** a user is on an uninitialized project group page, **When** they press `S`, **Then** nothing happens (matching prior behavior for groups without Spec Kit initialized).
5. **Given** a user is inside Spaces (or a read-only shared Spaces view), **When** they press the existing document panel toggle (`⌘B` / `Ctrl+B`) or Zen mode toggle (`⌘.` / `Ctrl+.`), **Then** those shortcuts continue to work identically.

---

### User Story 4 - User Documentation Updated to "Spaces" (Priority: P3)

As a new or returning user reading Spec Kit Studio's user guides and dashboard documentation, I want all documentation describing the full-screen document workspace to use **Spaces** terminology, updated addresses, and updated shortcut references so guides match the live application.

**Why this priority**: Accurate documentation prevents confusion during onboarding and keeps user-facing references aligned with the product.

**Independent Test**: Can be fully tested by reviewing all user-facing documentation files and confirming that references to the document workspace use "Spaces", the canonical `/spaces` paths, and the agreed keyboard shortcut, while unrelated features (such as ERD graph Focus Mode) remain accurately documented.

**Acceptance Scenarios**:

1. **Given** a user reads the main usage guide, web dashboard documentation, or web application README, **When** they look up the distraction-free document workspace section or keyboard shortcut tables, **Then** the workspace is documented as **Spaces** with matching route paths and shortcut keys.
2. **Given** a user reads documentation for the ERD Schema Designer's 1-/2-hop table isolation feature, **When** they check its description, **Then** that distinct ERD canvas feature remains intact and is not erroneously renamed.

---

### Edge Cases

- **Unrelated "focus" concepts**: Renaming the Focus workspace to Spaces MUST NOT alter unrelated concepts that legitimately use the word "focus", including:
  - The ERD Schema Designer's 1-/2-hop table isolation ("Focus Mode") and its canvas controls.
  - Standard browser/accessibility keyboard focus styling and focus indicators.
  - Natural-language prose in prompts or placeholders (e.g., asking what constraints or files to focus on for a bug fix).
  - Historical specification records already archived under past feature directories.
- **Legacy bookmarks with deep document links**: A legacy `/projects/<project>/focus?kind=feature&feature=...&file=...` or `/groups/<group>/focus?kind=constitution` link MUST preserve the full document query when resolving to `/spaces`, rather than dropping the user at an empty or default view.
- **Browser history navigation**: When a legacy `/focus` URL is normalized to `/spaces`, pressing the browser Back button SHOULD NOT trap the user in a redirect loop back to `/spaces`.
- **Previously saved user workspace layout preferences**: Users who previously resized panels inside Focus SHOULD retain a clean, functional layout in Spaces (preserving saved panel sizes where feasible, or falling back gracefully to default sizes without layout glitches).
- **Read-only server mode**: Opening Spaces in read-only mode MUST continue respecting all read-only restrictions (no saving, creating files, or creating/revoking shares), with updated Spaces labels.
- **Unauthenticated access to Spaces vs Shared links**: Visiting `/projects/<project>/spaces`, `/groups/<group>/spaces`, or legacy `/focus` URLs MUST continue to require normal workspace authentication; only read-only `/share/<token>` links bypass workspace authentication.
- **Typing inside inputs**: Pressing `S` while the cursor is inside a text input, textarea, or editable field (or with modifier keys such as `⌘S` / `Ctrl+S`) MUST NOT trigger navigation away from the current page.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Every user-visible label, menu item, action button, tooltip, helper message, and command palette entry in Spec Kit Studio that previously referred to "Focus", "Focus Workspace", or "Focus mode" for the document workspace MUST be renamed to use **Spaces** (e.g., "Spaces", "Open Spaces", "Open in Spaces").
- **FR-002**: Browser tab titles for the document workspace MUST display **Spaces** instead of **Focus** for both projects (`<project> · Spaces — Spec Kit Studio`) and project groups (`<group> · Spaces — Spec Kit Studio`).
- **FR-003**: Accessible landmark labels, toolbar labels, visually hidden headings, and form control labels within the document workspace and read-only shared feature view MUST replace "Focus" / "Shared focus" with **Spaces** / **Shared spaces**.
- **FR-004**: Canonical navigation addresses for the document workspace MUST use `/projects/<project>/spaces` for projects and `/groups/<group>/spaces` for project groups, preserving all existing document selection query parameters (`constitution`, `hooks`, `feature`, `bug`, `assessment`).
- **FR-005**: Legacy navigation addresses using `/projects/<project>/focus` and `/groups/<group>/focus` (with or without document query parameters) MUST remain functional by opening Spaces with the requested document intact and normalizing the address to `/spaces` without creating a Back-button redirect loop.
- **FR-006**: Existing read-only shared feature links (`/share/<token>` and optional `?file=...` query parameter) MUST remain unchanged and continue opening the read-only shared view without requiring authentication.
- **FR-007**: Authentication boundaries MUST remain unchanged: `/projects/<project>/spaces`, `/groups/<group>/spaces`, and legacy `/focus` routes MUST enforce the same authentication protections as before.
- **FR-008**: The keyboard shortcut to open Spaces from a project or initialized project group view MUST change from `F` to `S` (removing the old `F` binding), MUST be ignored when typing in an editable input or when modifier keys are held, and MUST be inactive on uninitialized project groups and read-only shared views.
- **FR-009**: The Settings Shortcuts panel and Settings search metadata MUST display updated **Spaces** terminology and list `S` as the shortcut to open Spaces for the active project.
- **FR-010**: All existing document workspace capabilities—document navigator, feature switcher, artifact tabs (Spec, Plan, Tasks, Constitution), Read/Split/Write modes, saving and unsaved-change protection, creating files/features, Zen mode, AI assistant / Outline / Tasks panel, and feature share management—MUST continue to operate with zero loss of functionality.
- **FR-011**: Unrelated features and concepts containing the word "focus"—specifically ERD Schema Designer 1-/2-hop table Focus Mode, browser/keyboard accessibility focus management, natural-language prompt placeholders, and archived historical feature specs—MUST remain unaltered.
- **FR-012**: User-facing documentation (usage guide, web dashboard guide, and web application README) MUST be updated to replace all Focus Workspace references, routes, and shortcut descriptions (`F` → `S`) with **Spaces**.

### Key Entities

- **Spaces View (Project / Group)**: The full-screen, three-pane document reading, editing, and assistant workspace scoped to either a registered project or an initialized project group, addressed canonically at `/projects/<project>/spaces` or `/groups/<group>/spaces`.
- **Legacy Focus Route**: A backward-compatible address alias (`/projects/<project>/focus` or `/groups/<group>/focus`, plus optional document query parameters) that resolves to the corresponding Spaces View and normalizes the displayed address.
- **Shared Spaces View**: The unauthenticated, read-only document viewer accessed via `/share/<token>`, presenting a single shared feature's documents, outline, and tasks using updated Shared Spaces accessible labels.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of user-facing labels, buttons, menu items, command palette entries, browser tab titles, settings descriptions, and accessible landmarks for the document workspace use "Spaces" with zero remaining user-facing "Focus Workspace" or "Focus mode" strings for that feature.
- **SC-002**: 100% of legacy project and group `/focus` URLs (bare and with document query parameters) resolve directly to the corresponding Spaces view and target document on first load without error or Back-button redirect loops.
- **SC-003**: 100% of existing document workspace workflows (opening, reading, editing, saving, switching features, Zen mode, assistant panel, and read-only feature sharing) pass end-to-end verification with zero functional regressions.
- **SC-004**: 0 unintended changes occur to unrelated features (ERD Schema Designer Focus Mode, accessibility keyboard focus behavior, and historical archived specs).
- **SC-005**: 100% of user-facing documentation references to the document workspace accurately reflect "Spaces", its `/spaces` routes, and its documented keyboard shortcut.

## Assumptions

- **Display naming**: The product name is **Spaces** (plural, matching the user's request "rename focus to spaces"), used directly in UI copy (e.g., "Open Spaces", "Open in Spaces", "<project> · Spaces — Spec Kit Studio") rather than "Spaces Workspace", keeping labels concise and consistent with other top-level Studio concepts like "Sandboxes".
- **Backward compatibility for bookmarks**: Legacy `/focus` URLs will continue to resolve and normalize cleanly to `/spaces` so users with saved bookmarks or links in external docs do not hit dead ends.
- **No conflict with existing sections**: The existing "Bugs & Assessments" section uses the path segment `workspaces`; the new `spaces` path segment is distinct and introduces no routing ambiguity.
- **Share link stability**: Read-only share links already use `/share/<token>` (with no `focus` segment), so previously distributed share links require no URL migration.
- **Out-of-scope terminology**: ERD Schema Designer's 1-/2-hop table Focus Mode is an independent graph-isolation tool and stays named "Focus Mode". Historical specifications in `specs/` (such as `018-focus-feature-share`) are immutable historical records and remain untouched.
