# ural

A private, dark, minimal AI chat site for the owner and their friends. Free
models only, through OpenRouter. The full spec is in [PLAN.md](PLAN.md).

## Status

| Milestone | State |
|---|---|
| M0 project setup | done |
| M1 entry, keys, sessions, admin | done |
| M2 core chat | done |
| M3 ural's mind (prompt, memory, web search, emergency numbers, incognito chat) | done |
| M4 uploads and voice | done |
| M5 the intro | done |
| M6 finish (settings, delete my data, privacy page, security headers, manifest) | done |

Everything was built and tested against a local Postgres and local stand-ins
for OpenRouter and Tavily.

Tried against the real OpenRouter on 2 December 2026, through ural's own chat
route: the daily counter, the list of free models, streamed answers, a
picture and a text file as attachments, memory (the model's tags are stripped
and saved), the emergency number of the visitor's country, and private mode
(which correctly reported that no free model offers it today).

Still to be tried with real accounts:

- A key whose credit limit is $0. The key used for the test above had no
  limit set, so whether OpenRouter serves free models to a $0 key is still
  an open question. If the chat says "ural isn't set up yet", raise the
  key's limit to $1: with no credits bought, nothing can be spent.
- A real Tavily search.
- The first deployment on Vercel with the Neon database.
- The microphone: it needs a desktop Chrome that can recognise speech on the
  device, which the test browser cannot.
- The intro on a real phone.

Known behaviour: OpenRouter's counter of free messages runs a few minutes
behind, so the number in the top bar can lag after a message.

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

Open http://localhost:3000 and enter with your `OWNER_KEY`.

Other commands:

```bash
npm run lint
npm run typecheck
npm run build
npm test
npm run test:e2e
```

`npm test` runs the unit tests against the `ural_test` database.
`npm run test:e2e` builds the site, starts it together with the stand-ins for
OpenRouter and Tavily, and drives it in a real browser (Chromium) at desktop
and phone size, using the `ural_test_e2e` database. Both empty the database
they use, and refuse a database whose name does not contain "test".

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
| `TAVILY_API_KEY` | Tavily free key. Optional: without it everything works except searching the web |
| `DATABASE_URL` | Set automatically by the Neon integration |
| `SESSION_PEPPER` | 32+ random characters, used to hash session tokens and keys. Changing it later invalidates every key |
| `OWNER_KEY` | The key everyone types to get in: at least 12 characters. Change it here and redeploy to change the key |

Secret values cannot be downloaded again from Vercel, so local development
uses its own values in `.env.local`.

## First-time setup check

The entry screen shows no words, so a site that is not set up yet only
shakes when a key is typed. Until the first admin exists, the address
`/api/setup` says in plain words what is missing (the database, a setting).
It names settings and never shows a value. After the first successful entry
it answers 404.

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

- There is one key for everyone: `OWNER_KEY` in Vercel. Whoever types it gets
  in. To change the key, change it in Vercel and redeploy. It must be at
  least 12 characters. Nothing about it is stored in the database.
- A key does not say who is typing, so each device that enters gets a space
  of its own: its own chats and memory. Nobody sees anyone else's.
- A correct key sets the `ural_session` cookie for 400 days, renewed as the
  site is used, so a device is never logged out. The cookie is what brings a
  device back to its space; the database stores only a SHA-256 of its token.
  A space does not follow a person to another device, and one that has not
  been visited for 400 days is deleted.
- Five wrong keys within 15 minutes from one address lock entry for 15
  minutes. The address is stored only as an HMAC.
- Nobody is an admin. The admin page and its routes are still in the code
  (a person can be made admin in the database) but nothing leads to them.

## What is and is not stored

- Stored: each person's name, a hash of their key, their chats and messages,
  their memory, when they were last active, whether they have seen the intro.
- Never stored: attached files and images (only a file's name and type stay
  with the message), voice audio, IP addresses, location.
- Deleting a chat removes its messages at once. "Delete all my chats and
  memory" in Settings removes everything but the person and their key.
- An incognito chat is never stored at all: the browser keeps it, and it is
  gone when the person leaves it.
- ural searches the web by itself when a question is about something
  current. What goes to the search service is a short query: the message, or
  a query written from the conversation. In private mode it searches only
  when the web button is pressed.
- The browser only ever talks to this site: a Content Security Policy in
  `next.config.ts` enforces it. There are no analytics or trackers.

The in-app page "About and privacy" (`/settings/about`) says the same in
plain words. If the code changes what is stored, change that page too.

## Layout

| Path | What |
|---|---|
| `app/` | Pages, layouts and API routes (Next.js App Router) |
| `components/` | React components, including the inlined logo |
| `lib/` | Server and shared logic: `auth/`, `api/`, `db/`, `admin/`, `chat/`, `openrouter/`, `memory/`, `search/`, plus `models.ts` (auto-pick lists), `prompt.ts` and `emergency.ts` |
| `components/intro/` | The intro: a separate chunk (GSAP) that is fetched only after a first correct key |
| `tests/` | Unit tests (`tests/unit`, `npm test`), browser tests (`tests/e2e`, `npm run test:e2e`) and local stand-ins for OpenRouter and Tavily (`tests/mocks/`) |
| `drizzle/` | Database migrations, generated from `lib/db/schema.ts` |
| `proxy.ts` | Renews the session cookie (Next.js 16's name for middleware) |
| `scripts/` | Local database helper and the deploy-time migration step |
| `logo/` | Original logo files; `components/logo.tsx` and `public/` icons are copies |
| `public/` | Static files served as-is |
