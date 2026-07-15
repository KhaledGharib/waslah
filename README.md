# وَصلة — Waslah

An AI-assisted Odoo implementation platform. Connect an Odoo database, pick the
apps you want, answer a few questions about how you work, and Waslah generates an
ordered, reviewable configuration plan. **Nothing is applied to Odoo automatically** —
every plan is a draft for a human to review and check off.

## What's in this slice

A production-structured, end-to-end vertical slice:

- **Landing** (`/`) — Arabic, RTL, with the signature "wiring graph" hero.
- **Auth** — register / login via Auth.js (credentials), bcrypt-hashed passwords, JWT sessions.
- **Connect** — verifies an Odoo instance over **JSON-RPC**, auto-detects the version.
- **Wizard** — connect → select apps → per-app questions → review.
- **Plan engine** — Anthropic (Claude) or OpenAI (GPT) when a key is set, deterministic fallback otherwise. Pin one with `AI_PROVIDER`.
- **Dashboard & project view** — track status and check off tasks; progress persists.

## Stack

Next.js 15 (App Router) · TypeScript · Tailwind v4 · Auth.js v5 · Prisma · SQLite (dev).

## Security

- Odoo passwords are encrypted at rest with **AES-256-GCM** (`src/lib/crypto.ts`),
  never written to logs, and decrypted in memory only when a connection is made.
- Odoo is accessed **only** through its public JSON-RPC endpoint — no changes to Odoo's code.

## Getting started

```bash
npm install

# create your env file
cp .env.example .env
# then fill in:
#   CREDENTIAL_ENCRYPTION_KEY  (node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")
#   AUTH_SECRET                (openssl rand -base64 32)
#   ANTHROPIC_API_KEY          (optional — Claude engine)
#   OPENAI_API_KEY             (optional — GPT engine; omit both for the rule-based fallback)

npm run db:push   # create the SQLite schema
npm run dev       # http://localhost:3000
```

## Going to production

- Set `DATABASE_URL` to a Postgres URL and change `provider` to `postgresql` in
  `prisma/schema.prisma`, then `npm run db:push`.
- Set all secrets via your host's env manager (never commit `.env`).
- Odoo cloud instances can be slow to wake; the RPC client uses a 20s timeout.

## Layout

```
src/
  auth.ts               Auth.js config (credentials)
  middleware.ts         Protects /dashboard and /projects
  lib/
    db.ts               Prisma client
    crypto.ts           AES-256-GCM seal/open
    odoo.ts             JSON-RPC client, version detect, module read
    apps.ts             App catalog + per-app questions
    ai.ts               Plan engine (Anthropic + OpenAI + fallback)
  app/
    page.tsx            Landing
    login, register     Auth pages
    dashboard           Project list
    projects/new        The 4-step wizard
    projects/[id]       Plan + task tracking
    api/                register, odoo/connect, projects, plan, tasks
```
