# ural

A private, dark, minimal AI chat site for the owner and their friends. Free
models only, through OpenRouter. The full spec is in [PLAN.md](PLAN.md).

## Status

| Milestone | State |
|---|---|
| M0 project setup | done |
| M1 entry, keys, sessions, admin | not started |
| M2 core chat | not started |
| M3 ural's mind | not started |
| M4 uploads and voice | not started |
| M5 the intro | not started |
| M6 finish | not started |

## Run locally

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:3000.

Other commands:

```bash
npm run lint
npm run typecheck
npm run build
```

## Environment variables

All of these are set in Vercel with type **Secret**. Never put real values in
this repo or in chat. `.env.example` lists the names.

| Name | What |
|---|---|
| `OPENROUTER_API_KEY` | The dedicated ural key, created with a $0 credit limit |
| `TAVILY_API_KEY` | Tavily free key |
| `DATABASE_URL` | Set automatically by the Neon integration |
| `SESSION_PEPPER` | 32+ random bytes, used to hash session tokens and keys |
| `OWNER_KEY` | The owner's first key; creates the admin person on first boot |

Secret values cannot be downloaded again from Vercel. For local development,
put local-only values in `.env.local` (git ignores it).

## Deploy

The site deploys from GitHub to Vercel (Hobby plan).

- `main` is the production branch. Every other branch and pull request gets a
  preview deployment.
- Functions run in Frankfurt (`fra1`); this is set in `vercel.json`.
- The database is Neon Postgres in Frankfurt, added from the Vercel
  Marketplace.

## Layout

| Path | What |
|---|---|
| `app/` | Pages, layouts and API routes (Next.js App Router) |
| `components/` | React components, including the inlined logo |
| `lib/` | Server and shared logic (from M1) |
| `logo/` | Original logo files; `components/logo.tsx` and `public/` icons are copies |
| `public/` | Static files served as-is |
