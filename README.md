# سوال روز و مربی رابطه — Dyad Coach & Question of the Day

A Persian relationship-coaching and daily-reflection PWA built on Cloudflare Workers + D1 (SQLite) with a 3-layer AI privacy boundary (Private Vault + Coach, Sealed Relationship Analyst, and Disclosure Gate).

- Installable to the home screen on iOS and Android (PWA). No app store.
- Runs on Cloudflare Workers + D1 (SQLite).
- Zero runtime dependencies and no build step: plain HTML, CSS, and JavaScript (`h()` DOM builder, no `innerHTML`).
- Invite-code authentication (`XXXX-XXXX`), informed consent, private vault & AI coach chat, shared dyad pulse, and a 5-tab pseudonymous research console.
- Optional daily reminders at 10:00 and 22:00 on each phone (Web Push).

## Architecture & Privacy Boundaries

1. **Layer 1 — Private Vault & Coach (`src/db/coach-db.js`, `src/agents/coach.js`):**
   Each person logs in with an invite code (`POST /api/auth/invite`), signs the consent form (`POST /api/me/consent`), answers daily questions (`POST /api/me/answers`), and chats privately with their AI Coach (`POST /api/chat/messages`). Every query in `coach-db.js` is strictly scoped to `(person_id, dyad_id)` and never reads the partner's vault entries or raw `relationship_models`.
2. **Layer 2 — Sealed Relationship Analyst (`src/db/analyst-db.js`, `src/agents/analyst.js`):**
   Runs nightly via Cron (`23:00 UTC`) or on demand from the Admin panel (`POST /api/admin/dyads/:id/analyze`). Reads both members' vault entries and updates the versioned `relationship_models` record, two per-person coaching `briefs`, and one dyad-level `shared_view`.
3. **Layer 3 — Disclosure Gate (`src/db/gate-db.js`, `src/agents/gate.js`):**
   Audits every generated brief, shared view, and coach reply before storage/delivery (`passed | rewritten | blocked` with `leak_risk_score` 0–100). If a brief or shared view is `blocked`, the previous active safe version remains active. All decisions are logged to `gate_logs`.
4. **Research & Admin Console (`src/db/admin-db.js`, `src/routes/admin.js`, `public/admin.js`):**
   5-tab Farsi console («افراد و زوج‌ها», «سوال‌ها», «تحلیل‌گر و مدل‌ها», «صندوق پژوهشی», «گزارش دروازه امنیت»). The research vault only returns entries where the person's latest consent has `research_access = 1`, replaces names with pseudonymous IDs (`P-<id>`, `D-<id>`), and writes an audit row to `research_access_logs`.

## Local setup

Needs Node 20+.

```bash
npm install
cp .dev.vars.example .dev.vars        # set ADMIN_PASSWORD, SESSION_SECRET, GEMINI_API_KEY
npm run db:migrate:local
npm run db:seed:local                 # default questions (run once)
npm run dev                           # http://localhost:8787
```

- User app: <http://localhost:8787>
- Admin & Research panel: <http://localhost:8787/admin>. Use Chrome locally, because some Safari versions drop the admin's `Secure` cookie on plain `http://localhost`.

Run the tests with `npm test`. They run inside the Workers runtime against a throwaway local D1 with all migrations applied (`0001_init.sql`, `0002_push.sql`, `0003_dyad_coach.sql`).

## Per-Dyad Gemini API Keys (`GEMINI_KEY_DYAD_<id>`)

To isolate token usage and quotas across the 5-dyad research cohort, `resolveDyadApiKey(env, dyadId)` in `src/agents/gemini.js` resolves the API key for each dyad in order:

1. `env.GEMINI_KEY_DYAD_<dyad_id>` (e.g. `GEMINI_KEY_DYAD_1` through `GEMINI_KEY_DYAD_5`)
2. `env.GEMINI_API_KEY` (fallback default key)

Set per-dyad keys in `.dev.vars` locally or as Cloudflare Worker secrets in production:

```bash
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put GEMINI_KEY_DYAD_1
npx wrangler secret put GEMINI_KEY_DYAD_2
npx wrangler secret put GEMINI_KEY_DYAD_3
npx wrangler secret put GEMINI_KEY_DYAD_4
npx wrangler secret put GEMINI_KEY_DYAD_5
```

The Admin panel's «افراد و زوج‌ها» tab displays whether each dyad has an active Gemini API key (`has_api_key`).

## Onboarding a Dyad (Invite-Code Flow)

1. Open `/admin` and log in with `ADMIN_PASSWORD`.
2. In Tab 1 («افراد و زوج‌ها»), create each person to generate their unique `XXXX-XXXX` invite code.
3. Pair two people into a dyad (`couple`, `friends`, `colleagues`, or `manager_employee`). A person can belong to multiple dyads and switch between them in the PWA header.
4. Share each person's invite code with them. When they open `/`, they enter their invite code, review and accept the consent screen (choosing whether to grant pseudonymous `research_access`), and access the 4-tab PWA («سوال امروز», «گفتگو با مربی», «وضعیت ما», «یادداشت‌های من»).

## Deploying

1. Create the D1 database and apply migrations:
   ```bash
   npx wrangler login
   npm run db:migrate:remote
   npm run db:seed:remote
   ```
2. Set the required secrets:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   npx wrangler secret put GEMINI_API_KEY
   ```
3. Optional Web Push reminders (VAPID):
   ```bash
   node scripts/make-vapid.mjs
   npx wrangler secret put VAPID_PRIVATE_KEY
   ```
4. Deploy:
   ```bash
   npm run deploy
   ```
   When changing files in `public/`, bump the `CACHE` name in `public/sw.js` so installed PWAs pick up the new assets.
