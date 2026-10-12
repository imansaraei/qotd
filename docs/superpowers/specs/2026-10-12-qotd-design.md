# Question of the Day — Design

Date: 2026-10-12 · Status: approved design, pending spec review

## Purpose

A small Persian-language question-of-the-day web app for a group of at most
10 people, used mainly on phones. Each user answers questions about their
partner; answers are stored and reviewed by an admin. Installable to the home
screen (PWA), free to host, minimal dependencies.

## Stack and hosting

- **Cloudflare Workers + D1** (free tier: 100k requests/day, 5 GB D1, no card).
  One `wrangler deploy` ships the API and the static frontend (Workers static
  assets). URL: `qotd.<account>.workers.dev`, or a custom subdomain later.
- **Backend:** a single Worker in plain JavaScript (ES modules) with a small
  hand-rolled router. **Zero runtime dependencies.**
- **Frontend:** plain HTML/CSS/JS, no framework, no build step. Web app
  manifest + a small service worker for installability.
- **Dev dependencies only:** `wrangler`, `vitest` 4.x,
  `@cloudflare/vitest-plugin` (tests run inside the Workers runtime against a
  real local D1; this is the renamed `vitest-pool-workers`).

## Language and localisation

- The entire UI — user app **and** admin panel — is Persian: `<html lang="fa"
  dir="rtl">`, RTL layout throughout.
- Font: **Vazirmatn** (OFL), self-hosted woff2 in `public/fonts/` so it works
  offline and needs no third-party request.
- Numbers shown in Persian digits (۱۲۳). Dates shown in the Persian (Jalali)
  calendar via `Intl.DateTimeFormat('fa-IR', …)` — no date library.
- Stored data stays plain: timestamps in UTC ISO-8601, scale answers as the
  ASCII digits `"1"`–`"5"`.

## Placeholders

- `{پارتنر}` → partner's name; `{اسم}` → the user's own name.
- English aliases `{partner}` and `{name}` are accepted too.
- Unknown placeholders are left untouched. Filling is a pure function
  `fill(text, {name, partner})` in `public/shared/questions.js` (imported by
  both the browser and the Worker, so the logic exists once).

## Data model (D1 / SQLite)

```sql
questions (
  id          INTEGER PRIMARY KEY,
  text        TEXT NOT NULL,
  answer_type TEXT NOT NULL DEFAULT 'text',   -- 'text' | 'scale' (1–5)
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
)

follow_ups (
  id          INTEGER PRIMARY KEY,
  question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  text        TEXT NOT NULL,
  position    INTEGER NOT NULL,
  max_score   INTEGER            -- NULL = always shown; otherwise shown only
                                 -- when the main (scale) answer ≤ max_score
)

answers (
  id           INTEGER PRIMARY KEY,
  device_id    TEXT NOT NULL,
  user_name    TEXT NOT NULL,
  partner_name TEXT NOT NULL,
  question_id  INTEGER REFERENCES questions(id) ON DELETE SET NULL,
  question_text TEXT NOT NULL,   -- snapshot, placeholders already filled
  answer       TEXT NOT NULL,
  follow_ups   TEXT NOT NULL,    -- JSON [{question, answer}] in asked order
  created_at   TEXT NOT NULL
)
CREATE INDEX answers_device ON answers(device_id, created_at);
```

- Answers snapshot the question text as displayed, so editing or deleting a
  question never rewrites history.
- Follow-ups are always free text. Only the main question may be `scale`.
- `max_score` is only meaningful when the parent question is `scale`; the
  admin UI shows the field only then.

## Identity without accounts

- First open generates a random `device_id` (`crypto.randomUUID()`), stored in
  `localStorage` with both names. Users never type a password.
- "My answers" is fetched by `device_id`, so typing someone else's name does
  not expose their history. Clearing browser data loses that device's history
  view (the admin still has everything); the README notes this.

## Question selection

- Every app open (and every "another question" / "skip") requests a random
  **active** question, excluding the one just shown so the same question
  never appears twice in a row (unless it is the only active question).
- Pure function `pickQuestion(questions, excludeId, rng = Math.random)` in
  `public/shared/questions.js`; the route loads active questions and calls it.
- Follow-ups visible for a given main answer:
  `visibleFollowUps(followUps, mainAnswer)` — ordered by `position`, dropping
  any whose `max_score` is set and the score exceeds it.

## User screens (mobile-first, RTL)

1. **Setup** (first open only): «اسم تو» and «اسم پارتنرت», then «شروع».
2. **Question:** the filled question. `text` → large textarea; `scale` → five
   large buttons ۱–۵. «بعدی» steps through visible follow-ups in order with
   progress dots; «یه سوال دیگه» skips. The whole answer is sent in **one
   request** at the end (no partial saves).
3. **Done:** thank-you message, «یه سوال دیگه», «جواب‌های من».
4. **My answers:** history newest first — question, answer, follow-ups,
   Jalali date.
5. **Settings** (gear icon): change either name. Past answers keep the names
   they were saved with.

Offline: the cached shell opens and shows an "you're offline" message instead
of a question. Validation: empty answers can't be submitted; names are trimmed
and limited to 40 characters; answers limited to 2,000 characters.

## Admin panel (`/admin`, Persian)

- **Login:** single shared password from the Worker secret `ADMIN_PASSWORD`.
  Success sets an HMAC-signed, `HttpOnly; Secure; SameSite=Strict` cookie
  valid 30 days (signing key: secret `SESSION_SECRET`). Password compared in
  constant time. Logout clears the cookie.
- **Questions:** list; add / edit / delete; set answer type; active toggle
  (hide without deleting); follow-ups edited inline — add, remove, reorder,
  and (for scale questions) an optional "only show if score ≤ n".
- **Answers:** all answers in one list; filter by person (matches user *or*
  partner name, chosen from a dropdown of names seen); sort by date
  newest/oldest. Cards; a two-column card grid on wide screens.

## API

```
GET    /api/question?exclude=<id>      random active question + follow-ups
POST   /api/answers                    {device_id, user_name, partner_name,
                                        question_id, answer, follow_ups:[…]}
GET    /api/answers/mine?device=<id>   that device's history
POST   /api/admin/login                {password}
POST   /api/admin/logout
GET    /api/admin/questions
POST   /api/admin/questions
PUT    /api/admin/questions/:id
DELETE /api/admin/questions/:id
GET    /api/admin/answers?person=&sort=asc|desc
```

The server fills placeholders and builds the snapshot when saving: the client
sends `question_id`, the raw answers, and the follow-up answers by follow-up
id; the server re-loads the question, checks the follow-ups match
`visibleFollowUps`, fills text with the submitted names, and stores the
snapshot. Errors return JSON `{error}` with a 4xx status; the UI shows a
Persian message and keeps the user's typed answers so they can retry.

## Default questions (seed)

Seeded by `seed.sql` (run once on a fresh database):

1. *(scale)* امروز از ۱ تا ۵ به رابطه ات با {پارتنر} چه امتیازی میدی؟
   - چه چیزی باعث شد این امتیاز رو بهش بدی؟
   - *(only if score ≤ 4)* اگر {پارتنر} چه کاری انجام بده می تونه این نمره رو
     بالا ببره؟
2. مهمترین حرفی که می خوای به {پارتنر} بزنی چیه؟
3. حس میکنی چه موضوعی هست که دوست داری درباره اش با {پارتنر} حرف بزنی؟
4. آیا این روزا چیزی توی رابطه ات با {پارتنر} نگرانت کرده است؟
5. آخرین بار راجع به چه موضوعی با {پارتنر} صحبت کردی؟
   - این مکالمه تون چه حسی بهت داد؟

## Repo layout

```
qotd/
  public/      index.html, app.js, admin.html, admin.js, styles.css,
               manifest.webmanifest, sw.js, icons/, fonts/
  public/shared/questions.js   pick, fill, visibleFollowUps (shared by
               browser and Worker)
  src/         worker.js (router), http.js (JSON helpers), routes/public.js,
               routes/admin.js, validate.js (answer + question input),
               db.js (queries), auth.js (cookie sign/verify)
  migrations/  0001_init.sql
  seed.sql
  scripts/     make-icons.mjs (zero-dependency PNG icon generator)
  test/        questions.test.js, answers.test.js, admin.test.js
  README.md, wrangler.toml, package.json
```

## Testing

- `questions.test.js` (pure): `pickQuestion` — only active, excludes last,
  falls back when one question, uses injected rng; `fill` — both placeholders,
  English aliases, repeated occurrences, unknown placeholders untouched;
  `visibleFollowUps` — ordering and `max_score` (5 hides the conditional,
  4 shows it).
- `answers.test.js` (local D1): saving stores the filled snapshot and ordered
  follow-ups JSON; rejects empty answers, out-of-range scale values and
  follow-ups that shouldn't be visible; `mine` returns only that device's rows,
  newest first.
- `admin.test.js`: admin routes return 401 without a valid cookie; login with
  wrong password fails; question CRUD round-trip; answers filter/sort.

## README

Local setup (`npm install`, apply migration + seed locally, `npm run dev`),
deployment (free Cloudflare account, `wrangler login`, create D1, set the two
secrets, migrate + seed remote, `wrangler deploy`), adding questions (admin
panel, placeholder syntax, scale + conditional follow-ups), installing to the
home screen on iOS/Android, and exporting a backup (`wrangler d1 export`).

## Out of scope

Partner pairing / seeing each other's answers, notifications, user accounts,
i18n beyond Persian, analytics.
