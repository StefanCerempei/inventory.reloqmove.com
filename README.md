# RELOQ Inventory

Internal inventory app for RELOQ Moving Services, at **inventory.reloqmove.com**: item inventory with numbered stickers, Bingo verification, storage in transit and customer hand-off, with RELOQ-branded PDFs.

Same stack as app.reloqmove.com, so both can be connected later (CRM, RELOQ Express).

## Status

| Stage | What | Status |
|---|---|---|
| Foundation | Server, database, logins (office: email + password, drivers: phone + password), roles, team management, password reset | ✅ |
| 1 | Jobs (Request #, LOT #, Service Type, Move Type, Storage in Transit, crew), item inventory with catalog autocomplete (~320 items with alternative names, kept in the database), condition codes and photos, materials, CF / weight, pickup review + Customer / Carrier signatures, inventory PDF | ✅ |
| 2 | Bingo (QR scan with the camera or numeric keypad, Check All), 2 or 4 verification stages in order, damage reports with photos, hand-over signatures, delivery signatures (job completed), Storage page (days in the warehouse), Bingo PDF per stage | ✅ |
| 3 | Customer's Turn, customer pages, feedback, links by email / SMS, reports, CSV export, alerts | ✅ Done |

## Roles

- **Administrator** — sees everything, manages dispatchers and drivers.
- **Dispatcher / Office** — creates and assigns jobs, manages drivers (add, edit, reset password, disable).
- **Driver / Crew lead** — logs in with phone + password, sees only their jobs.

## Tech stack

| Part | Tech |
|---|---|
| Backend | Node.js 20+, Express 5 (ESM), MySQL / MariaDB (`mysql2`) |
| Frontend | React + Vite |
| Email | Nodemailer (orders@reloqmove.com) |

```
backend-api/       Express API + serves the built frontend
  index.cjs        Hostinger entry file (loads server.js)
  src/             config, database, auth, email
  src/routes/      HTTP routes
frontend-client/   React app (Vite)
```

Database tables are created automatically on startup. The first administrator account is created from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if none exists.

## Run locally

Requirements: Node.js 20+ and MySQL or MariaDB.

```bash
npm install
npm run build
```

Create `backend-api/.env` with the variables below, then:

```bash
npm run dev:api
```

```bash
npm run dev:web
```

## Configuration

Set these as environment variables (Hostinger: hPanel → the Node.js app → Environment variables). Never commit real values.

| Variable | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Database connection |
| `JWT_SECRET` | Session signing key, at least 32 random characters |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | First administrator, created on first start (password: 10+ characters) |
| `APP_URL` | Public URL, e.g. `https://inventory.reloqmove.com` (email links) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Outgoing email (orders@reloqmove.com) |

## Deploy (Hostinger)

1. Node.js app on the `inventory.reloqmove.com` subdomain, connected to this repository.
2. Build command `npm run build`, entry file `backend-api/index.cjs`.
3. Set the environment variables, then **Redeploy**.

Health check: `https://inventory.reloqmove.com/api/health`.

---

Built by **webshft** for RELOQ.
