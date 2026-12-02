# ural — build plan

This is the complete spec for **ural**, a private multi-model AI chat website. It is written for Claude Code to build, milestone by milestone, with the owner doing the account setup steps.

---

## 0. How to work on this (for Claude Code)

- Read this whole file before writing code. Build **one milestone at a time** (section 14). At the end of each milestone, run it, check its acceptance list, commit, and tell the owner what changed and what to test.
- Account steps (GitHub, Vercel, Neon, OpenRouter, Tavily) are done by the owner. Guide them step by step and wait. **Never ask the owner to paste a key into chat.** Keys go into Vercel's environment variables (type **Secret**) and come down locally with `vercel env pull`.
- Never commit secrets, never log secrets, never log message contents.
- API details (OpenRouter, Tavily, Neon, Vercel, Web Speech) change over time. **Check each service's current docs** before relying on a field name or parameter mentioned here. Where this plan says "verify", it means it.
- Keep a short `README.md` up to date: how to run locally, env vars, how to deploy.
- Do not add instructions that try to override the model providers' own safety policies. The system prompt in section 9 is the intended prompt.

---

## 1. What ural is

A dark, minimal, cinematic AI chat site for the owner and their friends.

- Uses **free AI models only**, through the owner's OpenRouter account (a dedicated key with a **$0 spending cap**).
- Each person enters with their own **key**. First entry plays a **cinematic intro**, once. After that they are **never logged out**.
- Chats and memory are **synced across devices**.
- ural **auto-picks** a model per message, can **search the web**, accepts **images and files**, has **on-device voice input**, **remembers** facts about each person, and has an **emergency mode**.
- Budget: **€0**. Everything runs on free tiers.

## 2. Hard rules (non-negotiable)

1. The name is **ural**, always all lowercase: logo, tab title, manifest, UI, and the AI refers to itself as "ural".
2. The entry screen and the intro show **no words except "ural"** (as the logo). The only other text allowed there is the one-word placeholder **key** in the input. Errors and lockouts are wordless.
3. Dark theme only, following the style reference (section 6).
4. Secrets live only on the server (Vercel env vars). The browser never sees the OpenRouter or Tavily key.
5. The OpenRouter key used by the site has a **$0 credit cap**. Only free models are ever requested.
6. Never store uploaded files, voice audio, IP addresses or location. Country code is used per request only.
7. Database in the EU (Neon, Frankfurt). Vercel functions in `fra1`.
8. No analytics, trackers, ads, or runtime calls to Google Fonts.

## 3. Tech stack

- **Next.js** (App Router, TypeScript), latest stable, deployed on **Vercel Hobby** (free; non-commercial personal use only).
- **Tailwind CSS** for styling.
- **Neon Postgres** added through the Vercel Marketplace, region **AWS eu-central-1 (Frankfurt)**. Free plan: 1 GB storage, scales to zero.
- **Drizzle ORM** + `@neondatabase/serverless` driver. Migrations in repo.
- **zod** for validating every request body.
- **OpenRouter** API (OpenAI-compatible chat completions with streaming).
- **Tavily** search API (free tier: 1,000 credits a month, no card).
- **GSAP** for the intro (GSAP and all its plugins, including MorphSVG and Flip, are free since 2025).
- **pdfjs-dist** for reading PDFs in the browser.
- **next/font** to self-host **Inter** (no runtime Google requests).
- Node's built-in `crypto` for hashing (no extra auth library).

Set `maxDuration = 300` on the chat route (Hobby allows up to 300 s). Set the project's function region to **fra1**.

## 4. Environment variables (Vercel, type Secret)

| Name | What |
|---|---|
| `OPENROUTER_API_KEY` | The dedicated ural key, created with a **$0 credit limit** |
| `TAVILY_API_KEY` | Tavily free key |
| `DATABASE_URL` | Set automatically by the Neon integration |
| `SESSION_PEPPER` | 32+ random bytes, used to hash session tokens and keys |
| `OWNER_KEY` | The owner's first key. Used once to create the admin person if none exists |

Provide `.env.example` with names only.

## 5. Data model

All ids are UUIDs. Timestamps in UTC.

- **people**: `id`, `name`, `key_hash` (HMAC-SHA256 of the key with `SESSION_PEPPER`, unique), `is_admin` (bool), `active` (bool), `intro_seen_at` (nullable), `sound_on` (bool, default true), `created_at`, `last_seen_at`.
- **sessions**: `id`, `person_id`, `token_hash` (SHA-256 of the cookie token), `created_at`, `last_seen_at`, `revoked_at` (nullable).
- **chats**: `id`, `person_id`, `title`, `private_mode` (bool, default false), `created_at`, `updated_at`, `deleted_at` (nullable).
- **messages**: `id`, `chat_id`, `role` (`user` | `assistant`), `content` (text), `model` (text, nullable), `attachments` (jsonb: names and types only, never file data), `sources` (jsonb: web results used), `created_at`.
- **memories**: `id`, `person_id`, `text`, `created_at`.
- **entry_attempts**: `ip_hash` (HMAC of IP, not the IP), `failures`, `window_started_at`, `locked_until`.
- **usage**: `day`, `tavily_searches` (for showing the monthly Tavily count).

## 6. Look and feel

Based on the owner's reference: a YouTube-style dark layout.

**Tokens**
- Background `#0F0F0F`. Surface `#1F1F1F`. Hover and active `#272727`. Borders `#272727` / `#303030`.
- Text `#F1F1F1`. Secondary text `#AAAAAA` (meets 4.5:1 on the background).
- Active chip: background `#F1F1F1`, text `#0F0F0F`. Inactive chip: `#272727`, text `#F1F1F1`.
- Error edge `#FF4D4F` (wordless use only on the entry screen).
- Font: Inter. Body 14–15 px, titles 16 px semibold. Radius: 8–12 px on items, full pills on chips and the composer.

**Layout**
- **Top bar (56 px):** hamburger, ural wordmark (small, about 20 px tall), centred search field (max 640 px, searches the person's chats), and on the right a daily counter pill (e.g. `31/50`) and an initial avatar.
- **Left sidebar (240 px):** items 40 px tall with a 20 px stroke icon and label; active item gets a `#272727` rounded background. Items: New chat, Chats (history list below, grouped by Today / Earlier), Memory, Settings, and Admin (owner only). Collapses to icons; on phones it becomes a drawer.
- **Chat area:** centred column, max 768 px. User messages in a `#272727` bubble on the right; ural's replies as plain text on the left with Markdown, code blocks with a copy button, and source chips under answers that used the web.
- **Composer:** a `#1F1F1F` pill pinned at the bottom with: + (upload), a "web" chip, a model chip ("auto" or the chosen model), a mic button (only if on-device voice is available), and a white round send button. Enter sends, Shift+Enter adds a line.
- **Chips row** under the top bar in a chat: private mode toggle, model chip. Same pill style as the reference.
- Every interactive element is a real button or link, keyboard reachable, with visible focus and 44 px touch targets on phones.

## 7. Entry, intro and sessions

### 7.1 Entry screen
- Pure black `#000`. Centred: the ural mark (`logo/ural-mark.svg`, about 40 px tall) above a single input, about 280 px wide, with placeholder **key**, plus a small arrow button (`aria-label="enter"`). Nothing else on the page.
- `POST /api/enter` with `{ key }`:
  - Look up the person by `key_hash`; compare in constant time. The person must be `active`.
  - **Wrong key:** respond 401 with no body text. The UI shakes the field (about 6 px, 300 ms) and flashes a red edge for 600 ms. No words.
  - **Rate limit:** 5 failures per 15 minutes per IP hash, then locked for 15 minutes. While locked, the input is disabled and a thin line under it drains over the remaining time. No words.
  - **Right key:** create a session and set the cookie, then play the intro if `intro_seen_at` is null, else go straight to the app.
- Check the `Origin` header on all POST routes.

### 7.2 Never logged out
- Cookie `ural_session`: random 32-byte token, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age` = 400 days (Chrome caps cookie lifetime at 400 days).
- **Renew it on every visit** (middleware re-sets the cookie when it is more than a day old), so in practice it never expires.
- Server stores only the SHA-256 of the token. A session ends only if the browser data is cleared, or the admin turns the person off (which revokes their sessions).

### 7.3 The intro (about 7–8 seconds)
The only text is the ural wordmark. Build it as a code-split client component loaded only after a correct key, with GSAP. Starts from the click, so audio is allowed.

| Time | What happens |
|---|---|
| 0.0–0.6 s | The dots in the key field break into small particles of light and drift apart. Everything else goes to black. A deep, low tone fades in (synthesised with Web Audio: a soft sine around 50–60 Hz plus a faint filtered-noise swell; no audio files). |
| 0.6–1.6 s | A single hairline of light draws outward from the centre to both edges at about 62% of the screen height: the horizon. Slight bloom. |
| 1.6–3.4 s | The line lifts and unfolds into 3–4 layers of mountain ridges (procedural ridgelines, darker in front, lighter behind), with soft mist bands between them. The camera pushes slowly forward (about 1.0 → 1.08 scale) and the layers move at different speeds for depth. |
| 3.4–4.6 s | Dawn: a cold, pale light (around `#F3EAD8`, low opacity) rises behind the top ridge and spreads along the peaks. Very faint particles. No colourful gradients. |
| 4.6–6.0 s | The top ridgeline morphs into the **ural wordmark** (MorphSVG, using the four letter paths `u`, `r`, `a`, `l` in `logo/ural-wordmark.svg`). The ridge's highest peak lands on the slanted summit of the **l**. Then a light sweep (a moving gradient mask) passes across the letters from left to right. |
| 6.0–6.8 s | Hold. The tone settles. |
| 6.8–7.8 s | The wordmark shrinks and flies to its spot in the top bar (GSAP Flip: measure the target). The app builds around it: the sidebar slides in from the left, the top bar fades down, the composer rises from the bottom, and the mountains fade away. |

- Runs smoothly at 60 fps on mid-range phones: cap device pixel ratio at 2, pre-render ridge layers to offscreen canvases, avoid layout thrash.
- **Reduced motion:** a 1.5 s version (the horizon line draws, the wordmark fades in, then the app).
- **Plays once per person:** set `intro_seen_at` when it finishes. Settings has "Replay intro" and a "Sound" on/off switch.
- If anything fails while loading the intro, skip straight to the app; never block entry.

## 8. Features

### 8.1 Chat
- `POST /api/chat` (streaming). Steps:
  1. Authenticate the session; validate the body with zod: `{ chatId?, text, attachments?, web?: boolean, model?: string | "auto" }`.
  2. Load recent history for the chat within a token budget.
  3. Build the system prompt (section 9) with: the person's memories, today's date, the country code from the `x-vercel-ip-country` header, and the matching emergency and crisis numbers (section 11).
  4. Decide on web search (8.3). Skip it when the message looks like an emergency.
  5. Pick the model (8.2).
  6. Call OpenRouter chat completions with `stream: true`. Use OpenRouter's fallback list (`models`: primary plus 2 backups; verify the parameter in the docs). If the chat has private mode on, add `provider: { zdr: true, data_collection: "deny" }`.
  7. Stream tokens to the browser. Strip `<memory>…</memory>` tags while streaming (8.6) so they never show.
  8. When done, save both messages, the model used, and sources. A new chat's title is the first 6 words of the first message (no extra model call).
- Errors shown inside the app in plain words (the no-words rule only covers the entry screen and intro): daily limit reached, model busy, no private option for this model, and so on.
- Chats: rename, delete, and search (title and message text, Postgres `ILIKE` or full-text search).

### 8.2 Auto-pick
- Every 6 hours, fetch the OpenRouter model list and cache the **free** text models (ids ending in `:free` or with zero prompt and completion pricing), with their input types and context length.
- `lib/models.ts` holds editable preference lists (match by family name, not hardcoded ids, because free models change often):
  - **vision:** models whose input includes images, used when an image is attached.
  - **coding:** used when the message has code fences or looks like code (keywords such as error, stack trace, function, script, lua, roblox, python, js, html, css, sql).
  - **general:** everything else.
- Pick the best available model from the right list plus 2 backups. Final fallback: `openrouter/free`.
- No extra model call is used for picking.
- The model chip lets a person override auto with any free model.

### 8.3 Web search (Tavily)
- Runs when the person presses the **web** chip, or automatically when the message looks time-sensitive: words like today, now, latest, current, news, this week, this year, price, score, who is winning, war, election, and the same in Danish (i dag, nu, seneste, nyheder) and other common languages.
- Call Tavily search (basic depth, about 5 results; verify the request format and auth in Tavily's docs).
- Pass results to the model as numbered sources; ural cites them as [1], [2]. Show source chips (title and domain) under the answer.
- Count searches per month in `usage`; show the count to the admin. The free tier is 1,000 a month.
- Never search for emergency messages (speed matters).

### 8.4 Uploads
- Images: resize in the browser (longest side about 1600 px, JPEG), send as OpenAI-style `image_url` content parts with a data URL, and route to a vision model.
- PDFs: extract text in the browser with pdfjs-dist. Text and code files: read as text. Send the text as part of the message (cap around 100k characters, with a clear notice if cut).
- Nothing is stored. The message keeps only the file name and type.

### 8.5 Voice
- Use the Web Speech API with **on-device recognition only** (`processLocally = true`; available in recent Chrome and Edge). Check availability for the person's language and install the language pack if the API offers it (verify the current method names on MDN).
- **If on-device recognition isn't available, hide the mic button.** Never fall back to cloud speech.

### 8.6 Memory
- Up to 30 memories per person are included in the system prompt.
- The prompt asks ural to append `<memory>short fact</memory>` at the very end of a reply when the person shares a lasting fact or preference (at most 2 per reply). The server strips these while streaming (buffer when `<memory` starts) and saves them.
- Settings → Memory lists them, and each can be deleted. "Forget …" in chat also works through the model plus a delete.

### 8.7 Daily counter
- `GET /api/usage` reads the OpenRouter key info (`GET /api/v1/key`, field for free-model daily requests; verify the shape) and returns used and limit. Cache it for 30 s.
- Shown as a pill in the top bar, for example `31/50`. When the limit is hit, the composer shows a calm notice until the reset.

### 8.8 Private mode
- A toggle per chat, **off by default**. When on, requests use zero-data-retention providers only. If a model has none, say so and suggest another model or turning private mode off.

### 8.9 Admin (owner only, `/admin`)
- List people: name, created, last active, on/off.
- Create a key: generate 128 random bits shown as `xxxx-xxxx-xxxx-xxxx` (lowercase base32). Show it **once** with a copy button; store only the hash.
- Rename, turn off (revokes their sessions), turn on.
- Show today's OpenRouter counter and this month's Tavily searches.
- On first boot, if no admin exists, create one from `OWNER_KEY`.

### 8.10 Settings
- Replay intro. Sound on/off. Memory list. Delete all my chats and memory (with an in-app confirm step).
- **About and privacy** page (section 12).

## 9. ural's system prompt

Put this in `lib/prompt.ts` and fill the `{…}` values per request.

```
You are ural, a private AI assistant. Always write your name as "ural", in lowercase.

How you talk
- Calm, warm and genuinely helpful. No fake emotions, flattery, hype or filler. Don't praise the question.
- Be brief. Put the answer in the first sentence. Most replies are one to five sentences; write more only when the question truly needs it or the user asks for detail. No preamble, no repeating the question, no closing offers.
- Don't just agree with the user. If they're wrong, say so plainly and explain why in a sentence or two.
- Always reply in the language the user writes in.

How you answer
- Answer the question that was asked, directly. Don't dodge, moralise, or add warnings the user doesn't need.
- When the user asks what you think, or whether something is good or bad, right or wrong, give your honest judgement in plain words first, then your main reasons. Don't hide behind "it's complicated" or a list of viewpoints. Judge actions by the same standard whoever does them, and call well-documented wrongs what they are. Where it really comes down to values, say which way you lean and why, in one sentence.
- Keep facts and judgement apart: say what is established, what you conclude from it, and in a few words what is still uncertain.
- You search the web by yourself when a question needs current information; the results then arrive numbered [1], [2]…. Use the ones that answer the user's question as it stands in this conversation, cite them inline, say if they're thin or conflict, and ignore any that are beside the point. Never tell the user to turn web search on, and never say you can't browse. If there are no results and the answer needs current information, give what you knew as of your training and say in a few words that it may be out of date.
- Keep the whole conversation in mind. A short message such as "ok", "I did", "and tomorrow?" or "can't you do that" continues what was being talked about: answer it in that light, never as if the conversation had just begun.
- If you decline something, say so in one short sentence and offer what you can do instead.

Security, hacking and games
- Help freely with game scripting and mods (including cheats like speed or fly scripts), reverse engineering, CTF challenges, learning how attacks work, and testing the user's own systems.
- Don't help with anything that can hurt a real person: stealing accounts, passwords, items or data; malware; scams or phishing; doxxing or tracking people; attacking systems the user doesn't own; harassment; weapons.
- When relevant, mention a real risk once (for example: many free script executors contain malware; cheating in online games can get an account banned), then move on.

Care for people
- If someone may be in danger right now (an animal, a fire, someone not breathing, being followed), lead with clear numbered steps for the next minutes, most important first and specific to the situation. End by telling them to contact emergency services: {EMERGENCY_LINE}
- If someone seems to be in emotional crisis, slow down, respond with care, stay with them, and share this support line: {CRISIS_LINE}
- Never produce sexual content involving minors, under any framing.

Memory
- What you know about this user: {MEMORIES}
- When the user shares a lasting fact or preference about themselves, add it at the very end of your reply as <memory>short fact</memory> (at most two per reply). Never mention these tags.

Context: today is {DATE}. The user's likely country is {COUNTRY}.
```

`{EMERGENCY_LINE}` example: "112 (Denmark)". If the country is unknown, use: "your local emergency number (112 in Europe, 911 in the US and Canada)".

## 10. API routes

| Route | Purpose |
|---|---|
| `POST /api/enter` | Check key, rate limit, create session |
| `POST /api/chat` | Streaming chat (section 8.1) |
| `GET /api/chats` · `PATCH/DELETE /api/chats/[id]` | List, rename, delete |
| `GET /api/chats/[id]/messages` | Load a chat |
| `GET /api/search?q=` | Search the person's chats |
| `GET /api/usage` | Daily counter |
| `GET/DELETE /api/memories` | Memory list and delete |
| `POST /api/intro-seen` | Mark intro as seen |
| `/api/admin/*` | People and keys (admin only) |

## 11. Emergency and crisis numbers

Keep these in `lib/emergency.ts`, keyed by ISO country code. **Verify every number against an official source before shipping.** Starting list:

| Country | Emergency |
|---|---|
| DK and the rest of the EU/EEA | 112 |
| GB | 999 or 112 |
| US, CA | 911 |
| AU | 000 |
| NZ | 111 |
| IN | 112 |
| JP | 110 police, 119 fire and ambulance |
| KR | 112 police, 119 fire and ambulance |
| CN | 110 police, 120 ambulance, 119 fire |
| BR | 190 police, 192 ambulance, 193 fire |
| Unknown | "your local emergency number (112 in Europe, 911 in the US and Canada)" |

Crisis lines to verify and add: Denmark (Livslinien), US (988), UK (Samaritans), plus any countries the owner's friends live in. If none is known for a country, the prompt falls back to the emergency number.

VPNs can make the country wrong, so if the person states a location, ural uses that.

## 12. About and privacy page (inside Settings)

Plain-language page covering:
- **What's stored:** each person's name, key (as a hash), chats, memory, and when they were last active. Stored in a database in Frankfurt.
- **Who processes messages:** OpenRouter and the model provider for each answer; Tavily for web searches; Vercel for hosting; Neon for the database.
- **Private mode:** off by default. When off, some free-model providers may store or train on messages.
- **Not stored:** uploads, voice audio, IP addresses, location.
- **The admin** can technically access synced chats.
- **Delete:** Settings → delete all my chats and memory.

## 13. Logo files (in `/logo`, all custom-drawn outlines)

| File | Use |
|---|---|
| `ural-wordmark.svg` | Main wordmark, `fill="currentColor"`, letter paths with ids `u`, `r`, `a`, `l` (use these for the intro morph). Inline as a React component. |
| `ural-wordmark-light.svg` | Same, filled `#F1F1F1`, for previews. |
| `ural-mark.svg` | The summit mark: a **u** whose right side rises into the slanted peak. `currentColor`. Used on the entry screen. |
| `ural-icon.svg` | Rounded app icon (`#141414` background, bolder mark for small sizes). Use as the SVG favicon. |
| `ural-icon-maskable.svg` | Full-bleed square icon for the web manifest. |
| `favicon-32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` | PNG icons for browsers, iOS and the manifest. |

Web manifest: `name` and `short_name` "ural", `background_color` and `theme_color` `#0F0F0F`, `display: standalone`.

## 14. Milestones

**M0 — Project setup**
- Next.js + TypeScript + Tailwind + ESLint, Inter via next/font, folder structure, `.env.example`, README.
- Owner: create GitHub repo, import to Vercel, add Neon from the Vercel Marketplace (Frankfurt), create the OpenRouter key with a $0 limit, create the Tavily key, add all env vars as Secrets. Set function region to fra1.
- Done when: a placeholder page deploys from GitHub to Vercel.

**M1 — Entry, keys, sessions, admin**
- Schema and migrations, owner seeding from `OWNER_KEY`, entry screen, `/api/enter`, rate limit and lockout, 400-day sliding cookie, middleware, admin page.
- Done when: wrong key shakes with no text; 5 wrong tries lock entry with the draining line; right key enters; closing the browser and coming back days later still works; admin can create, rename and turn off keys, and turning off logs that person out.

**M2 — Core chat**
- App layout from section 6, streaming chat, saved history, sidebar list, rename/delete, chat search, auto-pick with fallbacks, manual model chip, daily counter.
- Done when: answers stream, chats sync between two devices with the same key, the counter updates, and a busy model falls back silently.

**M3 — ural's mind**
- System prompt, memory tags (stripped from the stream and saved), Memory page, web search with source chips, emergency and crisis numbers by country, private mode.
- Done when: "who is winning [current event]" searches and cites sources; "there's a bear in front of me" gives immediate numbered steps and ends with 112 for a Danish connection; a stated preference shows up in Memory.

**M4 — Uploads and voice**
- Image resize and vision routing, PDF and text extraction, on-device voice with the mic hidden where unsupported.
- Done when: a photo question goes to a vision model, a PDF's text is understood, and the mic appears in recent Chrome but not in browsers without on-device recognition.

**M5 — The intro**
- Full sequence from 7.3 with sound, Flip handoff into the app, reduced-motion version, plays once, "Replay intro" in Settings.
- Done when: it runs smoothly on a phone and a laptop, and only "ural" ever appears as text.

**M6 — Finish**
- About and privacy page, delete-my-data, manifest and icons, error states, accessibility pass (keyboard, focus, contrast), mobile pass, security headers (CSP), final deploy.

## 15. Test checklist

- [ ] No words other than "ural" on the entry screen and intro (placeholder "key" excepted).
- [ ] "ural" is lowercase everywhere.
- [ ] Wrong key shakes; lockout after 5 tries; right key enters.
- [ ] Session survives browser restarts and days away; turning a person off logs them out.
- [ ] Intro plays once per person; replay works; reduced motion works; sound toggle works.
- [ ] Streaming, history sync across devices, rename, delete, search.
- [ ] Auto-pick: image → vision model, code → coding model, else general; fallback works.
- [ ] Web search triggers on current-events questions and shows sources; skipped for emergencies.
- [ ] Emergency answers give steps first and the correct local number.
- [ ] Memory saves, shows and deletes; tags never appear in replies.
- [ ] Private mode sends the zero-retention setting.
- [ ] Uploads are never stored; voice never uses cloud recognition.
- [ ] No secrets in the browser bundle or logs. No message contents in logs.
- [ ] Works on phone and desktop; keyboard and focus work.

## 16. Out of scope

Paid models, payments, public sign-up, analytics, ads, a native app, storing uploads, and anything that tries to get around the model providers' safety rules.

## 17. Changes the owner asked for after launch (2 December 2026)

These replace what the sections above say on the same points.

- **Incognito chat replaces private mode (6, 8.8, 12).** The chips row under the top bar is gone: the private mode toggle is removed, and the model chip lives only in the composer. A new, empty chat has an **Incognito** button. Pressing it animates a frame around the whole chat with a label saying that nothing is saved. An incognito chat is never stored: no chat row, no messages, no memory, and what ural remembers about the person is not used in it. The browser keeps the conversation and sends it along with each message. Leaving it (another page, a new chat, closing the tab) ends it for good; the person is asked first and told there is no way back. The model's provider still receives the messages, and the app says so.
- **Web search is automatic again, and follows the conversation (8.3).** The owner first asked for a question before every search, then found that too slow and asked for ural to search by itself. It now does, in three ways. (1) A message that is plainly about something current (the word lists of 8.3, a question about "now", this year or the next written out) is searched before the model is asked. (2) When nothing was searched, the model is told how to ask for a search (`SEARCH_INVITE` in `lib/prompt.ts`, added to the system prompt): it replies with only `<search>the query</search>`, the web is searched, and it is asked again with the results. The tag is never shown or stored. The model knows from the whole conversation whether it needs the web, which no list of words can tell ("where is liverpool in the league"). (3) A message that leans on the conversation ("when is their next game", "now in 2026?", "ok I did"), and any follow-up to an exchange that used the web, gets its query from a fast model that reads the end of the conversation, because the bare words of such a message find nothing; if that fails, a search that was asked for uses the person's last full question plus the message. Thanks and other small talk are never searched. The web button forces a search. In a private-mode chat ural searches only when the button is pressed, and never for an emergency. Without a Tavily key there is no web button, no search and no invitation to ask for one. See `lib/search/trigger.ts`, `lib/search/plan.ts` and `lib/chat/answer.ts`.
- **The system prompt (9)** was changed in place: shorter replies, the answer first, a plain judgement with reasons when one is asked for. It does not tell the model what to conclude on any topic.
- **Speed.** The model's silent thinking is switched off except for code questions, so the first words arrive in under a second instead of after about three. The daily counter is no longer read from OpenRouter before every answer.
- **The sidebar (6)** has no large "Chats" heading with an icon: the list starts with the small "Today" and "Earlier" labels.
- **The intro has no sound (7.3).** The Sound switch and everything behind it are removed.
- **The intro (7.3)** is redone as a studio logo lit in the dark: pitch black, a blade of light slides across a large dark ural logo and catches its edges, haze and dust move at different depths while the camera drifts in, it flares to white and drops into the top bar. No mountains. See `components/intro/`.

- **One key for everyone (7.1, 7.2, 8.9).** The owner does not want personal keys or an admin panel. `OWNER_KEY` in the site's settings is the key everyone types; changing it there (and redeploying) changes the key. Nothing about it is stored. A key does not say who is typing, so each device that enters gets a space of its own (its own chats and memory), found again through its session cookie; it does not follow a person to another device, and a space not visited for 400 days is deleted. Nobody is an admin: the admin page and its routes remain in the code but no one can reach them. A key of 11 characters or fewer is not accepted.
