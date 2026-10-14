"<h1 align="center">
  <span style="background: linear-gradient(90deg, #ff4d4d, #ff8a00, #ffd166, #7ae582, #4dabf7, #845ef7); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; color: transparent;">
    UniPOS SaaS Platform
  </span>
</h1>

<div align="center">
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-API-000000?style=for-the-badge&logo=express" alt="Express" />
  <img src="https://img.shields.io/badge/PostgreSQL-Database-4169E1?style=for-the-badge&logo=postgresql" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Stripe-Billing-635BFF?style=for-the-badge&logo=stripe" alt="Stripe" />
</div>

<p align="center">
  <strong>Retail operations, POS workflows, billing, approvals, and multi-tenant SaaS orchestration in one platform.</strong>
</p>

UniPOS is a full-stack SaaS point-of-sale and business management platform built for retail teams that need a polished admin experience, flexible product catalog workflows, and real-world operational controls.

## ✨ Highlights

- 🏪 Multi-tenant POS and business workflows
- 👤 Business registration, approval, and admin access flows
- 🛒 Product catalog, promotions, carts, orders, and receipts
- 📦 Inventory, pricing, and renewal logic
- 💳 Stripe billing and webhook integration
- 📧 Email lifecycle flows with local mail-outbox fallback
- 🚀 Embedded local demo mode for fast setup and testing
- 🧩 Production-ready frontend/backend structure with Docker-friendly Postgres support

## 🧭 Platform overview

| Area | Purpose |
|---|---|
| `client/` | Vite + React frontend experience |
| `server/` | Express API, auth, business logic, integrations |
| `docs/` | Requirements, scope, and implementation notes |
| `scripts/` | Setup, demo, reset, and utility scripts |
| `.env.example` | Example environment configuration |
| `START-HERE.md` | Complete local setup and workflow guide |

## 🚀 Quick start

From the project root:

```bash
npm ci
npm run setup
npm run dev:local
```

Then open the app:

- Frontend: http://localhost:5173
- Backend health: http://localhost:3001/api/health

> `npm run setup` creates your private `.env` file and prints generated credentials. Keep them secure.

For setup details, login recovery, PostgreSQL workflows, and production guidance, see [START-HERE.md](./START-HERE.md).

## 🛠️ Common commands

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

## 🎯 Local demo mode

The default local workflow uses an embedded PostgreSQL instance and seeded demo business data so you can explore the POS and admin flows without configuring external services.

Reset the demo if needed:

```bash
npm run demo:reset
```

## 📚 Documentation

- [START-HERE.md](./START-HERE.md) — full local setup and development guide
- [docs/REQUIREMENTS.md](./docs/REQUIREMENTS.md) — project requirements and backlog notes

## ✅ Notes

- Do not commit your `.env` file.
- Run workspace commands from the project root, not only inside `client/` or `server/`.
- Local mode and PostgreSQL mode use separate databases and credentials.

---

<p align="center">
  <sub>Built for modern retail operations and SaaS-ready expansion.</sub>
</p>
"
