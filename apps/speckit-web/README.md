# speckit-web

Web dashboard for Spec Kit Studio: a React + Vite app built with the
[Astryx](https://www.npmjs.com/package/@astryxdesign/core) design system. It talks to `speckit-rest`
for projects and specs, and to `speckit-acp` for agent chat.

```text
browser ──► speckit-web ──/v1/acp──► speckit-acp  (agent chat, HTTP + SSE)
                              └─/v1──────► speckit-rest (projects, specs, workspaces)
```

Pages, per project:

- **Agent:** chat with a coding agent over ACP, with a spec panel beside it (spec switcher, next-step
  card, phase progress).
- **Spaces** (`S`): a full-screen Markdown editor with a document navigator, outline and
  inline agent chat.

`⌘K` / `Ctrl+K` opens the command palette.

## Prerequisites

- Node ≥ 20 and pnpm (run commands from the repo root).
- A running [`speckit-rest`](../speckit-rest/README.md); for agent chat, also
  [`speckit-acp`](../speckit-acp/README.md).
- `@speckit-studio/client` built, because the app imports its `dist/`:
  `pnpm --filter @speckit-studio/client build`. The root `pnpm dev` does this for you.

## Running

```bash
pnpm dev:web          # Vite dev server on http://127.0.0.1:5173
pnpm dev              # from the repo root: REST API, agent gateway and web app together
```

The dev server (and `vite preview`) proxies `/v1`, `/healthz` and `/docs` to `speckit-rest`, and
`/v1/acp` to `speckit-acp`, so the browser talks to one origin. On first load, Studio redirects
to `#/login` where you paste the API key from `~/.local/state/speckit-rest/token` (and optionally
expand **Server endpoints** for remote/custom URLs). The verified API key and service URLs are
saved in `localStorage` so new tabs, new windows, and future browser sessions stay signed in
automatically and synchronize across open tabs. Click **Sign out** in the sidebar footer (or
**Clear token** in **Settings → Connection**) to sign out across all open tabs (recommended on
shared computers).

To build and serve the production bundle:

```bash
pnpm --filter speckit-web build   # typecheck, then build into dist/
pnpm --filter speckit-web start   # vite preview on http://127.0.0.1:4173, same proxy
```

## Configuration

Read by `vite.config.ts` when the dev or preview server starts:

| Variable                | Default                 | Purpose                          |
| ----------------------- | ----------------------- | -------------------------------- |
| `VITE_SPECKIT_REST_URL` | `http://127.0.0.1:8765` | Proxy target for `speckit-rest`  |
| `VITE_SPECKIT_ACP_URL`  | `http://127.0.0.1:8766` | Proxy target for `speckit-acp`   |

Without the proxy, set both server URLs in the **Server connection** dialog instead.
`ALLOWED_HOSTS` in `vite.config.ts` lists reverse-proxy hostnames that may reach the proxy besides
loopback.

## Tests

```bash
pnpm --filter speckit-web test        # vitest, pure logic only (no browser)
pnpm --filter speckit-web typecheck
```

## Conventions

- File names are kebab-case (`agent-chat-page.tsx`); exported components stay PascalCase.
- Features live together under `src/components/<feature>/`. Helpers shared by several features go
  in `src/utils/`; agent-gateway client code is in `src/acp/`.
- UI uses Astryx components and tokens only. See [`AGENTS.md`](./AGENTS.md) for the Astryx rules
  and the `astryx` CLI (`pnpm --filter speckit-web astryx <cmd>`).
- The theme is the stock `neutral` Astryx theme, wired through the generated `src/astryx-themes.ts`.
  Change it with the `astryx theme` commands, not by hand.

## Layout

| Path                     | What it holds                                                   |
| ------------------------ | --------------------------------------------------------------- |
| `src/app.tsx`            | App shell, routing, connection and global state                 |
| `src/routes.ts`          | Hash routes (`#/projects/:id/...`)                              |
| `src/api.ts`             | Saved settings and the REST client                              |
| `src/acp/`               | Agent gateway client, transcript and session state              |
| `src/components/agent/`  | Agent chat page and spec panel                                  |
| `src/components/auth/`   | Dedicated `#/login` API key sign-in page and verifier           |
| `src/components/spaces/` | Spaces document workspace                                       |
| `src/components/shell/`  | Sidebar, dialogs and page frame                                 |
| `src/utils/`             | Helpers shared across features                                  |

More: [`docs/web-dashboard.md`](../../docs/web-dashboard.md).

## License

[MIT](../../LICENSE)
