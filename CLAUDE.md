@AGENTS.md

# ural

The spec is `PLAN.md`. Read the sections relevant to your task before writing
code. Its hard rules (section 2) are non-negotiable. The ones most often
broken:

- The name is always lowercase: ural.
- The entry screen and the intro show no words except the logo and the
  one-word placeholder `key`. Errors and lockouts there are wordless.
- Dark theme only. Use the tokens in `app/globals.css` (`bg-canvas`,
  `bg-surface`, `bg-raised`, `border-line`, `border-line-strong`, `text-fg`,
  `text-muted`, `border-danger`), not raw hex values.
- Secrets stay on the server. Never commit or log secrets. Never log message
  contents, keys, IP addresses or request bodies.
- Only free OpenRouter models are ever requested.
- No analytics, trackers, or third-party requests from the browser.

## How the code is put together

- **API routes** are built with `route()` from `lib/api/route.ts`. It checks
  the Origin header, the session (`access: "public" | "person" | "admin"`)
  and the zod body schema, in that order. Do not write a bare handler. A
  `route.ts` file may only export HTTP methods and `maxDuration`.
- **Database**: `getDb()` from `lib/db`, schema in `lib/db/schema.ts`. Use the
  query builder and write every operation as one SQL statement. No
  transactions, `batch` or raw `execute`: production uses Neon's HTTP driver,
  which has none, while local tests use node-postgres. Schema changes need a
  migration: `npm run db:generate`.
- **Server-only code** starts with `import "server-only"`. Environment
  variables are read through `lib/env.ts`, never at module top level.
- **Sessions**: `getCurrentPerson()` (`lib/auth/session.ts`); pages use
  `requirePerson()` / `requireAdmin()` (`lib/auth/guards.ts`). Every page and
  route checks access itself; the layout is not a security boundary.
- **Cache Components are on** (`next.config.ts`). Anything that reads cookies,
  headers, params or the database must be inside `<Suspense>`: the app layout
  has one, and each page that loads data needs its own. The route segment
  exports `dynamic`, `runtime` and `revalidate` are build errors here.
  `Date.now()` and `Math.random()` are only allowed after an awaited request
  API.
- **Logo**: `components/logo.tsx`; the originals are in `logo/`.

## Working here

- Check: `npm run lint`, `npm run typecheck`, `npm run build`, `npm test`,
  `npm run test:e2e`.
- `npm test` uses the `ural_test` database, `npm run test:e2e` uses
  `ural_test_e2e` and starts its own server on port 3210 with stand-ins for
  OpenRouter and Tavily on 3211 and 3212. Never run two browser runs at once,
  and stop a leftover `next-server` on 3210 before starting one.
- Tests never reach the real OpenRouter or Tavily. `tests/mocks/` holds the
  stand-ins; a word in double square brackets in a message (`[[down]]`,
  `[[memory:a fact]]`, `[[echo-request]]`) tells the model stand-in how to
  answer.
- The intro lives in `components/intro/`. Only `index.ts` may be imported by
  the rest of the app: everything else, GSAP included, must stay behind its
  dynamic `import()`.
- The entry screen and the wordless error pages have no heading on purpose
  (hard rule 2). Every other page has exactly one `<h1>`.
- On phones every control is at least 44 px: use `pointer-coarse:h-11`, or
  the `hit-44` class for a small control that should keep its size.
- Local database: `scripts/local-db.sh start` (Postgres on port 54330), then
  `npm run db:migrate`. `.env.local` holds local-only values.
- Keep `README.md` current (status table, how to run, env vars, deploy).
- Commit with the repo owner as author, or Vercel Hobby will not deploy the
  commit from a private repo:
  `git commit --author="chariacthus <163328317+chariacthus@users.noreply.github.com>"`
- `main` is production. Milestone work goes on a branch and a pull request.
