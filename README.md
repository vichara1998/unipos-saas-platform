<p align="center">
  <img src="./client/public/icon.svg" alt="UniPOS logo" width="120" height="120" />
</p>

<h1 align="center">
<span style="background: linear-gradient(90deg, #ff4d4d, #ff8a00, #ffd166, #7ae582, #4dabf7, #845ef7); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; color: transparent;">
UniPOS SaaS Platform
</span>
</h1>

<div align="center">
  <img src="https://img.shields.io/badge/React-18-61DAFB?style=for-the-badge&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933?style=for-the-badge&logo=nodedotjs" alt="Node.js" />
  <img src="https://img.shields.io/badge/Express-API-000000?style=for-the-badge&logo=express" alt="Express" />
  <img src="https://img.shields.io/badge/PostgreSQL-Database-4169E1?style=for-the-badge&logo=postgresql" alt="PostgreSQL" />
</div>

<p align="center">
  <strong>Retail operations, POS workflows, approvals, and multi-tenant SaaS orchestration in one platform.</strong>
</p>

UniPOS is a full-stack SaaS point-of-sale and business management platform built for retail teams that need a polished admin experience, flexible product catalog workflows, and real-world operational controls.

## ** Highlights

- Multi-tenant POS and business workflows
- Business registration with industry categories and relevant POS feature requests, followed by approval and admin access flows
- Product catalog, promotions, carts, orders, and receipts
- Business-specific product categories with add/remove controls
- Inventory, pricing, and renewal logic
- Email lifecycle flows with local mail-outbox fallback
- Embedded local demo mode for fast setup and testing
- Production-ready frontend/backend structure with Docker-friendly Postgres support

## 🧭 Platform overview

| Area       | Purpose                                         |
| ---------- | ----------------------------------------------- |
| `client/`  | Vite + React frontend experience                |
| `server/`  | Express API, auth, business logic, integrations |
| `docs/`    | Requirements, scope, and implementation notes   |
| `scripts/` | Setup, demo, reset, and utility scripts         |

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

## Email delivery with Brevo

Business users who forget their password can select **Forgot password?** on the sign-in page and enter their business email. Eligible accounts receive a one-time reset link that expires after one hour. After choosing and confirming a new password, sign in again; existing sessions are signed out. Reset emails use the SMTP configuration below.

UniPOS sends registration and account lifecycle messages, order receipts, and license-expiration reminders through SMTP. Businesses create and confirm their password after opening the activation link in the approval email. The local development server uses the SMTP settings from `.env` too. To send email using Brevo's free email service, create a Brevo account, verify a sender address or domain, then obtain the SMTP login and SMTP key from Brevo's SMTP settings (the SMTP key is not the API key).

Configure the backend environment:

```dotenv
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=2525
SMTP_USER=your-brevo-smtp-login
SMTP_PASSWORD=your-brevo-smtp-key
MAIL_FROM=UniPOS <no-reply@your-verified-domain.com>
```

Replace the sample values with your Brevo credentials and verified sender. Port `587` is also supported; use `2525` if port `587` times out before the SMTP greeting. Keep credentials in the deployment's secret environment or `.env`; never commit them. Restart the backend after configuration. The mail worker polls the outbox every 15 seconds. License reminders are queued for the 30-, 7-, and 0-day expiry thresholds by `npm run reminders`; schedule that command once daily in production. After approval, admins can resend the password setup link for businesses that have not set a password yet.

Administrators can temporarily suspend a business and reactivate it later, or permanently delete the account and its UniPOS records. Permanent deletion requires typing the business name; the audit log is retained.

## 🛠️ Common commands

```bash
npm run dev            # PostgreSQL-backed development mode
npm run dev:local      # local embedded database dev mode
npm run dev:frontend   # frontend only
npm run dev:backend    # backend only
npm run db:migrate     # apply database schema changes
npm run db:seed        # seed demo/development data
npm run reminders      # queue due license reminders (schedule daily)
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

## Documentation

- [Netlify deployment](./docs/NETLIFY.md)

## ✅ Notes

- Do not commit your `.env` file.
- Run workspace commands from the project root, not only inside `client/` or `server/`.
- Local mode and PostgreSQL mode use separate databases and credentials.

---

<p align="center">
  <sub>Built for modern retail operations and SaaS-ready expansion.</sub>
</p>
"
