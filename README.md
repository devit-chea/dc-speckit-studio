# speckit-studio

**Spec Kit Studio** is a local workspace for Spec-Driven Development with [GitHub Spec Kit](https://github.com/github/spec-kit): chat with coding agents, track each feature through the workflow, and edit its specs, all in your browser.

## Workspace

| Path | Description |
|---|---|
| `apps/speckit-web` | Astryx React + Vite web dashboard (`speckit-web`) |
| `apps/speckit-rest` | Localhost REST API for `specify` CLI, daily SDD, verify, and Scalar `/docs/` |
| `apps/speckit-mcp` | Read/write MCP server over stdio backed by `speckit-rest` |
| `apps/speckit-acp` | Agent Client Protocol (ACP) gateway for web agent chat |
| `apps/speckit-sandbox` | Localhost HTTP service & CLI for managing Docker Sandboxes (`sbx`) |
| `apps/speckit-ide` | Dedicated stateless NestJS read-only Online IDE & Git diff server (`127.0.0.1:8770`, `/v1/ide`) |
| `packages/client` | Typed HTTP client SDK (`@speckit-studio/client`) |
| `packages/sandbox-sdk` | Typed TypeScript SDK wrapping the `sbx` CLI (`@speckit-studio/sandbox-sdk`) |
| `packages/specify-cli` | Typed zero-dependency wrapper for the `specify` CLI (`@speckit-studio/specify-cli`) |

## Prerequisites

- Node.js `>= 20` (`>= 22` for `apps/speckit-acp`)
- `pnpm`
- `specify` CLI on `PATH`
- *(Optional)* **Docker Sandboxes**: `sbx` (`brew install docker/tap/sbx`), signed in via `sbx login` and initialized via `sbx policy init allow-all`

## Quick Start

```bash
pnpm install

# Everything for development in one terminal: REST API (8765), ACP gateway (8766),
# Sandbox service (8767), and web dashboard (5173), with output prefixed per service.
# Ctrl-C stops all of them.
pnpm dev
```

`pnpm dev` first builds `@speckit-studio/client`, `@speckit-studio/sandbox-sdk`, `@speckit-studio/specify-cli`, and `speckit-mcp`
(plus its sandbox bundle), then starts all four services in parallel. The web app reloads on
changes (Vite); the backend services don't, so restart `pnpm dev` after changing their code.

For production, build everything once and run the built services together:

```bash
pnpm start   # builds, then REST API (8765), ACP gateway (8766), Sandbox service (8767), and web app (http://127.0.0.1:4173)
```

The web app is served from its production build by `vite preview`, which proxies `/v1` to the REST
API, `/v1/acp` to the gateway, and `/v1/sandbox` to the sandbox service, like the dev server. Everything listens on `127.0.0.1` only.

To keep the built studio running in the background under [pm2](https://pm2.keymetrics.io/) (restarts on crash, logs in `.run/pm2/`):

```bash
pnpm pm2:start     # build, then start all four services
pnpm pm2:status    # process table
pnpm pm2:logs      # tail logs
pnpm pm2:restart   # rebuild, then restart (after pulling or changing code)
pnpm pm2:stop      # stop (pm2:delete removes them from pm2)
```

To run the built services separately instead:

```bash
pnpm install && pnpm build

# 1. Start the REST API (Scalar docs at http://127.0.0.1:8765/docs/)
pnpm start:rest

# 2. Launch the web dashboard (http://127.0.0.1:5173)
pnpm dev:web

# 3. (Optional) Start the ACP gateway for agent chat (http://127.0.0.1:8766)
pnpm start:acp

# 4. (Optional) Start the MCP server over stdio
node apps/speckit-mcp/dist/cli.js --url http://127.0.0.1:8765
```

Register an existing Spec Kit project (must contain `.specify/` at its root):

```bash
TOKEN=$(cat ~/.local/state/speckit-rest/token)
curl -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -X POST http://127.0.0.1:8765/v1/projects/register \
  -d '{"path":"/abs/path/to/my-speckit-repo"}'
```

## Development

```bash
pnpm test
pnpm typecheck && pnpm build
```

## Documentation

- [Full Documentation](./docs/README.md)
- [Web Dashboard](./docs/web-dashboard.md)
- [API Reference](./docs/api-reference.md)
- [Configuration](./docs/configuration.md) · [Security Model](./docs/security.md)
- [MCP Server](./docs/mcp-server.md) · [ACP Gateway](./apps/speckit-acp/README.md)

## License

[MIT](./LICENSE)
