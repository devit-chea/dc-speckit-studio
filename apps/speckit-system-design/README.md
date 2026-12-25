# `apps/speckit-system-design`

Dedicated standalone NestJS 12 + Fastify 5 + Drizzle SQLite persistence and modeling service for **Spec Kit Studio's System Design Studio**.

## Purpose

Provides isolated, offline, design-first system architecture projects (C4 multi-level modeling, deployment topologies, numbered runtime flows, NFRs, capacity estimates, ADRs, static architecture diagnostics, immutable snapshots, and human-gated agent change proposals) behind `/v1/system-design/*`.

## Prerequisites

- Node.js >= 20
- `pnpm` (managed at the monorepo root)

## Local Setup & Commands

Run from the monorepo root (`/Users/thorn/Downloads/speckit-studio` or your clone root):

```bash
# Start alongside the full Studio stack (API :8765, ACP :8766, ERD :8768, System Design :8769, Web :5173)
pnpm dev

# Run only speckit-system-design in watch mode
pnpm dev:system-design

# Typecheck, build, and test
pnpm --filter speckit-system-design typecheck
pnpm --filter speckit-system-design build
pnpm --filter speckit-system-design test
```

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `SPECKIT_SYSTEM_DESIGN_HOST` | `127.0.0.1` | Bind host (loopback by default) |
| `SPECKIT_SYSTEM_DESIGN_PORT` | `8769` | TCP port |
| `SPECKIT_SYSTEM_DESIGN_STATE_DIR` | `$XDG_STATE_HOME/speckit-system-design` | Directory for `system-design.db` (`0600`) and derived `workspaces/<projectId>/` (`0700`) |
| `SPECKIT_SYSTEM_DESIGN_API_KEY` | Falls back to `SPECKIT_REST_API_KEY` | Single Bearer API key |
| `SPECKIT_SYSTEM_DESIGN_API_KEYS` | Falls back to `SPECKIT_REST_API_KEYS` | Comma-separated named Bearer API keys (`key` or `name:key`) |
| `SPECKIT_SYSTEM_DESIGN_API_KEY_FILE` | Falls back to `SPECKIT_REST_API_KEY_FILE` | Shared `0600` Studio API-key file |
| `SPECKIT_SYSTEM_DESIGN_READONLY` | `false` | Reject all non-read routes with `403 read_only_mode` |
| `SPECKIT_SYSTEM_DESIGN_ALLOWED_ORIGINS` | Falls back to `SPECKIT_REST_ALLOWED_ORIGINS` | Additional browser `Origin` allowlist entries |
| `SPECKIT_SYSTEM_DESIGN_AUDIT_LOG` | *(unset)* | Optional `0600` append-only JSONL audit log path |

## Database & Migrations

- Schema source: `src/db/schema.ts` (21 normalized SQLite tables, explicit column projections, no `SELECT *`).
- Forward migration: `drizzle/0000_initial.sql` (applied automatically on boot via Drizzle migrator).
- Paired reversible down migration: `drizzle/0000_initial.down.sql`.

## Deployment & Security Notes

- Binds to `127.0.0.1:8769` by default.
- Enforces `SdOriginGuard` (CSRF), fail-closed SHA-256 constant-time Bearer API-key authentication (`SdAuthGuard`), and `SPECKIT_SYSTEM_DESIGN_READONLY`.
- See `../../docs/configuration.md` and `../../docs/security.md` for full deployment and security guidance.
