# ural

A private, dark, minimal AI chat site for the owner and their friends. Free
models only, through OpenRouter. The full spec is in [PLAN.md](PLAN.md).

## Status

| Milestone | State |
|---|---|
| M0 project setup | done |
| M1 entry, keys, sessions, admin | done |
| M2 core chat | done (tested against a local stand-in for OpenRouter; not yet against the real service) |
| M3 ural's mind | done (tested against local stand-ins for OpenRouter and Tavily) |
| M4 uploads and voice | done (uploads checked in a real browser; the microphone could not be tried here: it needs a desktop Chrome with on-device speech) |
| M5 the intro | done (checked frame by frame in a browser at desktop and phone sizes, at real speed with a 4x slowed CPU, and in the reduced-motion version; the sound has not been heard by a person yet) |
| M6 finish | in progress (Settings and delete-my-data are done) |

## Run locally

Needs Node 22 or newer and a Postgres database.

```bash
npm install
```

Create `.env.local` (git ignores it) with local-only values:

```bash
DATABASE_URL=postgres://postgres@127.0.0.1:54330/ural_dev
SESSION_PEPPER=<any 32+ random characters>
OWNER_KEY=<the key you will type on the entry screen>
OPENROUTER_API_KEY=<your key, or any text until the chat is needed>
TAVILY_API_KEY=<your key, or any text until web search is needed>
```

If Postgres is installed but not running (as in a Claude Code cloud session),
this starts a throwaway server on port 54330 with the `ural_dev` and
`ural_test` databases:

```bash
scripts/local-db.sh start
```

Create the tables, then start the site:

```bash
npm run db:migrate
```

```bash
npm run dev
```

Open http://localhost:3000 and enter with your `OWNER_KEY`. The first entry
creates the admin person; after that `OWNER_KEY` is no longer used.

Other commands:

```bash
npm run lint
npm run typecheck
npm run build
npm test
```

### Trying the chat without real keys

Two small stand-ins answer like OpenRouter and Tavily, so the whole chat can
be used locally without an account. Start them, and point the site at them in
`.env.local`:

```bash
node tests/mocks/openrouter-server.mjs --port 4010
node tests/mocks/tavily-server.mjs --port 4011
```

```bash
OPENROUTER_BASE_URL=http://127.0.0.1:4010/api/v1
TAVILY_BASE_URL=http://127.0.0.1:4011
```

Never set those two variables on Vercel.

After changing `lib/db/schema.ts`, generate a migration and commit it:

```bash
npm run db:generate
```

## Environment variables

All of these are set in Vercel with type **Secret**. Never put real values in
this repo or in chat. `.env.example` lists the names.

| Name | What |
|---|---|
| `OPENROUTER_API_KEY` | The dedicated ural key, created with a $0 credit limit |
| `TAVILY_API_KEY` | Tavily free key |
| `DATABASE_URL` | Set automatically by the Neon integration |
| `SESSION_PEPPER` | 32+ random characters, used to hash session tokens and keys. Changing it later invalidates every key |
| `OWNER_KEY` | The owner's first key; creates the admin person on first entry |

Secret values cannot be downloaded again from Vercel, so local development
uses its own values in `.env.local`.

## Deploy

The site deploys from GitHub to Vercel (Hobby plan).

- `main` is the production branch. Every other branch and pull request gets a
  preview deployment.
- Functions run in Frankfurt (`fra1`); this is set in `vercel.json`.
- The database is Neon Postgres in Frankfurt, added from the Vercel
  Marketplace.
- Every Vercel build first applies pending database migrations
  (`npm run build:vercel`). Preview deployments use the same database as
  production unless preview branches are switched on in the Neon integration,
  so migrations only ever add things.

## How entry works

- A person enters with a key. Only an HMAC of the key is stored.
- Keys the admin creates are 28 random base32 characters shown in 7 groups of
  4 (140 bits). They can be typed in any case, with or without the dashes.
- A correct key sets the `ural_session` cookie for 400 days, and it is renewed
  as the person keeps using the site, so they are never logged out. The
  database stores only a SHA-256 of the cookie's token.
- Five wrong keys within 15 minutes from one address lock entry for 15
  minutes. The address is stored only as an HMAC.
- Turning a person off on the admin page (`/admin`) ends all their sessions.

## Layout

| Path | What |
|---|---|
| `app/` | Pages, layouts and API routes (Next.js App Router) |
| `components/` | React components, including the inlined logo |
| `lib/` | Server and shared logic: `auth/`, `api/`, `db/`, `admin/`, `chat/`, `openrouter/`, `memory/`, `search/`, plus `models.ts` (auto-pick lists), `prompt.ts` and `emergency.ts` |
| `tests/` | Unit tests (`npm test`) and local stand-ins for OpenRouter and Tavily (`tests/mocks/`) |
| `drizzle/` | Database migrations, generated from `lib/db/schema.ts` |
| `proxy.ts` | Renews the session cookie (Next.js 16's name for middleware) |
| `scripts/` | Local database helper and the deploy-time migration step |
| `logo/` | Original logo files; `components/logo.tsx` and `public/` icons are copies |
| `public/` | Static files served as-is |
