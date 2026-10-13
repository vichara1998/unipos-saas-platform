"# UniPOS SaaS Platform

UniPOS is a full-stack SaaS point-of-sale and business management platform for a multi-tenant retail workflow. It includes a React client, an Express API, embedded local development data, PostgreSQL support, admin approval flows, Stripe billing hooks, and email-based account lifecycle flows.

## Features

- Business registration and approval workflows
- Business owner and super-admin login flows
- Super-admin management of business profiles, access, products, promotions, orders, and payment history
- POS UI with products, promotions, carts, orders, and receipts
- Inventory and pricing logic
- License and renewal checks
- Stripe integration for billing and webhooks
- Email delivery with a local mail outbox fallback
- Local demo mode for fast development without external services
- Production-ready build and test setup

## Project structure

- `client/` — Vite + React frontend
- `client/src/App.jsx` — top-level authentication, routing, and workspace shell
- `client/src/components/` — shared UI plus feature modules for account, catalog, orders, POS, and administration
- `client/src/utils.js` — shared display helpers and navigation metadata
- `server/` — Express API and server-side business logic
- `scripts/` — setup, demo, reset, and helper scripts
- `docs/` — scope, requirements, and supporting documentation
- `.env.example` — example environment configuration
- `START-HERE.md` — full setup and development guide

## Requirements

- Node.js 22.12+ or 24
- npm
- VS Code (recommended)
- Docker Desktop (optional, for PostgreSQL mode)
- Stripe and SMTP credentials (optional, for integrations)

## Quick start

From the project root:

```bash
npm ci
npm run setup
npm run dev:local
```

Then open:

- Frontend: http://localhost:5173
- Backend health: http://localhost:3001/api/health

The `npm run setup` command creates your private `.env` file and prints the generated credentials. Keep those values secure. For the complete local-development flow, login recovery instructions, PostgreSQL setup, and production guidance, see [START-HERE.md](./START-HERE.md).

## Common commands

```bash
npm run dev            # PostgreSQL-backed development mode
npm run dev:local      # local embedded database dev mode
npm run dev:frontend   # frontend only
npm run dev:backend    # backend only
npm run db:migrate     # apply database schema changes
npm run db:seed        # seed demo/development data
npm run demo           # production-style local build preview
npm test               # run API integration tests
npm run build          # build the frontend
```

## Local demo mode

The default local workflow uses an embedded PostgreSQL instance and a seeded demo business, which makes it easy to test UI changes without setting up external services. To reset demo credentials if needed:

```bash
npm run demo:reset
```

## Full documentation

- [START-HERE.md](./START-HERE.md) — end-to-end setup and development instructions
- [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — project requirements and backlog notes

## Notes

- Do not commit your `.env` file.
- Use the project root folder, not only the `client/` or `server/` folder, when running the workspace commands.
- Local mode and PostgreSQL mode use separate databases and credentials.
  "
