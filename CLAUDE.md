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

## Working here

- Check: `npm run lint`, `npm run typecheck`, `npm run build`.
- The logo is `components/logo.tsx`; the originals are in `logo/`.
- Keep `README.md` current (status table, how to run, env vars, deploy).
- Commit with the repo owner as author, or Vercel Hobby will not deploy the
  commit from a private repo:
  `git commit --author="chariacthus <163328317+chariacthus@users.noreply.github.com>"`
- `main` is production. Milestone work goes on a branch and a pull request.
