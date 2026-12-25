# Web Dashboard (`apps/speckit-web`)

[← Docs Home](./README.md)

**Spec Kit Studio** (`apps/speckit-web`) is a React 19 + Vite + TypeScript web dashboard built with Meta's [**Astryx Design System**](https://astryx.atmeta.com/docs/getting-started) (`@astryxdesign/core`, `@astryxdesign/theme-neutral`, `@stylexjs/stylex`) and backed by `@speckit-studio/client/browser`.

## Features

- **100% Native Astryx Design System:** Built directly on `@astryxdesign/core` primitives (`AppShell`, `TopNav`, `SideNav`, `Layout`, `LayoutPanel` with resizable split rails, `Section`, `Grid`, `Card`, `ClickableCard`, `Stepper`/`Step`, `SegmentedControl`, `Selector`, `Toolbar`, `TabList`/`Tab`, `Markdown`, `CodeBlock` with diff highlighting, `Code`, `CommandPalette`, `Drawer`, `Outline` + `useOutlineFromMarkdown`, `TreeList`, `List`, `Table`, `ProgressBar`, `StatusDot`, `Kbd`, `EmptyState`, `ScrollableArea`, `Dialog`, `Banner`, `Badge`, `Button`, `IconButton`) with virtually zero custom CSS (`styles.css` is just 26 lines for Astryx CSS layers and the raw monospace editor fill).
- **Validated Full-Path Project Registration Only:**
  - Starts with **no default root project** and **no project initialization** — you explicitly add existing Spec Kit repositories by full path via `POST /v1/projects/register` (strictly validating `.specify/` at the root of the provided path) and can unregister cleanly without deleting disk files.
- **Spec-Kit-First Project Detail (`#/projects/:projectId`):**
  - Flush header with copyable path, inline `Selector` feature switcher + `+ New Feature` modal, centered `TopNav` `⌘K` Command Palette trigger, and **Spaces** launch (`S`).
  - **Smart Next-Step Card:** Inspects `constitution.md`, `spec.md`, `plan.md`, `tasks.md`, and remaining task count to recommend the next SDD phase with a 1-click jump.
  - **Interactive Astryx `Stepper` + Adaptive Stage Studio:** Navigate all 9 SDD phases (`Constitution` → `Converge`) with live artifact completion status, clickable target artifact links, stage-specific prompt starters, contextual helper scripts (`New Feature`, `setup-plan`, `setup-tasks`, `prerequisites`), tucked integration/model options, and live SSE `CodeBlock` output.
  - **2-Zone Editorial Canvas:** Tabbed Astryx `Markdown` artifact reader on the left; **Feature Tracks** (`List` with `ProgressBar` & `S · P · T` badges), 1-click **Verify** buttons, and `ClickableCard` tiles for Bugs & Ideas on the right.
- **Dedicated Spaces Page (`#/projects/:projectId/spaces`):**
  - Full-viewport Astryx `Layout` with draggable **resizable** explorer (`TreeList`) and inspector (`Outline` via `useOutlineFromMarkdown` + Quick SDD Runner) panels, plus multi-file `TabList` tabs.
  - **Markdown Studio (`Render` · `Split` · `Edit`):** Native Astryx `Markdown` (`autolink="gfm"`, syntax-highlighted `CodeBlock` fences, centered prose measure), Astryx `Toolbar` formatting shortcuts, live side-by-side Split preview, and `Kbd` shortcut bar.
- **Native Astryx Command Palette (`⌘K`):** Powered by `@astryxdesign/core/CommandPalette` + `createStaticSource` for instant jump to files, SDD phases, tabs, or projects.
- **Full Coverage Tabs:** `Specs & Scripts`, `Sessions`, `Bugs & Ideas`, `Config & CLI`, plus a native slide-over Astryx `Drawer` for live Background Jobs.
- **Dedicated Read-Only Online IDE (`#/projects/:projectId/code`):**
  - Backed by the dedicated stateless NestJS server `apps/speckit-ide` (`127.0.0.1:8770`, proxied at `/v1/ide`, configurable **IDE Server URL** in Settings → Connection).
  - Powered by `@pierre/trees` (virtualized Explorer & Changes trees with `flattenEmptyDirectories`, built-in search, and Git status badges) and `@pierre/diffs` + `@pierre/highlights` (WASM off-thread syntax highlighting, Split & Unified diff layouts, on-demand context expansion, line selection, and **Ask Agent** draft handoff).
  - Strictly read-only with canonical path containment, `.git` exclusion, secret-pattern masking (`Reveal file` gate), Quick Open (`⌘P`), Full-Text Project Search (`⌘⇧F`), and Find in File (`⌘F`).
- **Dedicated ERD & Schema Designer (`#/erd`, `#/erd/:projectId`):**
  - Top-level **ERD Designer** sidebar section backed by `apps/speckit-erd` (Drizzle + SQLite, configurable **ERD Server URL** in Settings → Connection), managing strictly isolated standalone **Schema Projects** and nested per-project **AI Conversations**.
  - Three-zone resizable Astryx workspace: searchable **Catalog & Sub-Diagrams** rail, **Draw.io-Like Interactive ERD Canvas** (`@xyflow/react` viewport virtualization, Crow's Foot notation, dark/light Astryx tokens, snap-to-grid, MiniMap, `@dagrejs/dagre` + domain shelf auto-layout, semantic zoom density, 1-/2-hop Focus Mode) + 1,000-table **Catalog Grid**, and tabbed right inspector (**Detail View**, full **AgentComposer** + rich Markdown **ConversationView** with multi-conversation switcher, saved harness session ID reload & **Change Proposal Diff Reviewer**, **Diagnostics**, and **Snapshots/Diff**).
  - Offline import/export supporting DBML, portable SQL DDL, Markdown documentation, lossless JSON backup, `.drawio` mxGraph XML, SVG, and PNG.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Open global Command Palette (jump to file, phase, tab, or project) |
| `S` | Open Spaces for the active project (from Project Detail) |
| `⌘S` / `Ctrl+S` | Save current document in Markdown Studio / Spaces |
| `⌘E` / `Ctrl+E` | Toggle between **Render** and **Edit** mode |
| `⌘\` / `Ctrl+\` | Toggle **Split** (side-by-side Edit + Render) mode |
| `⌘B` / `Ctrl+B` | Toggle Spaces / Read-Only IDE explorer sidebar |
| `⌘P` / `Ctrl+P` | Quick Open file in Read-Only Online IDE |
| `⌘⇧F` / `Ctrl+Shift+F` | Focus project-wide Search in Read-Only Online IDE |
| `Alt+↑` / `Alt+↓` | Step to previous / next changed file in Read-Only Online IDE |
| `R` | Refresh snapshot, tree, and open file/diff in Read-Only Online IDE |
| `⌘↵` / `Ctrl+↵` | Run the selected SDD phase or prompt immediately |

## Running the Web Dashboard

1. Start `speckit-rest` (from the monorepo root — no default root project is loaded):
   ```bash
   pnpm install && pnpm build
   node apps/speckit-rest/dist/main.js
   ```
2. Start the Vite dev server (proxies `/v1`, `/healthz`, and `/docs` to `http://127.0.0.1:8765`):
   ```bash
   pnpm dev:web
   ```
3. Open `http://127.0.0.1:5173` — Studio opens the dedicated `#/login` page where you paste your API key from `~/.local/state/speckit-rest/token` (optionally expanding **Server endpoints** for remote or custom service URLs) and click **Sign in**. Once verified, the API key is persisted in browser-wide `localStorage` so newly opened tabs and browser restarts stay signed in automatically and synchronize across open tabs; click **Sign out** in the sidebar footer (or **Clear token** in **Settings → Connection**) when using a shared computer, then click **`+`** next to **Projects** to add an existing repository containing `.specify/` at its root.

## Agent Composer Voice Dictation

The shared agent composer (main Agent workspace, IDE agent panel, ERD panel, System Design panel, and Spaces assistant) includes a microphone control for local-only voice dictation powered by the running **Hex desktop app** on the same machine.

- **Prerequisite**: start Hex desktop, ensure a dictation model is ready and OS microphone access is granted to Hex. Open **Settings → Voice dictation** to see which Hex model and language Studio is currently using. Studio does not install Hex or download/install/verify models; the selector lists Hex's catalog, enables only models already installed and verified in Hex (install others in Hex first), supports **Refresh models**, and blocks switching during an active dictation. If Hex is unavailable the control and model settings stay disabled with the reason and actionable guidance, and **Check again** or refocusing the composer re-probes without losing your draft.
- **Dictate**: click the microphone (or focus it and press Enter/Space), speak, then click **Stop voice dictation**. You can also use the composer shortcut **⌘⇧Space** on macOS (or **Ctrl+Shift+Space** on Windows/Linux) to start dictation while focus is in a composer and toggle it to stop recording from anywhere in Studio; during transcription the shortcut waits for the result. Recording shows elapsed time and input-level bars (static under reduced motion); stopping shows **Transcribing voice dictation…**. When complete, the transcript is inserted verbatim at the composer caret/selection (replacing any selection) as a normal editable draft edit and is **never sent automatically**—review/edit and use the existing Send/Steer action. Multiple dictations insert at the then-current caret.
- **Cancel**: while recording or transcribing, use **Cancel voice dictation** to discard audio/pending result; your existing draft is left unchanged and late results are ignored. Switching chat session/conversation/workspace, disabling/read-only state, sending, unmounting, or closing/reloading the page cancels active dictation safely.
- **Safety/status**: one dictation session is active app-wide (other composers show busy/disabled); recordings auto-stop at the 5-minute limit with a clear notice; silence shows "No speech was recognized."; microphone/engine/timeout failures show accessible alerts with Try again/Dismiss guidance. Audio is captured and transcribed locally by Hex; Studio logs/telemetry never contain transcript or level content, and no audio leaves the machine.
- **Model settings**: **Settings → Voice dictation** shows the current Hex model (and language), an installed-count summary, and a selector for installed Hex models; successful switches announce the new model and errors surface safe copy (for example, installing a missing model in Hex first). The Shortcuts pane also lists the composer dictation shortcut.
