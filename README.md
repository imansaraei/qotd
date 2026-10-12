# سوال روز — Question of the Day

A small Persian question-of-the-day web app for a group of up to 10 people.
Each person enters their own name and their partner's name once. Every time they
open the app they get a random question about their partner, followed by any
follow-up questions. Answers are kept, and an admin panel manages the
questions and shows every answer.

- Installable to the home screen on iOS and Android (PWA). No app store.
- Runs free on Cloudflare Workers + D1 (SQLite).
- No runtime dependencies and no build step: plain HTML, CSS and JavaScript.

## Local setup

Needs Node 20+.

```bash
npm install
cp .dev.vars.example .dev.vars        # set ADMIN_PASSWORD and SESSION_SECRET
npm run db:migrate:local
npm run db:seed:local                 # the five default questions (run once)
npm run dev                           # http://localhost:8787
```

- User app: <http://localhost:8787>
- Admin panel: <http://localhost:8787/admin>. Use Chrome locally, because some Safari
  versions drop the admin's `Secure` cookie on plain `http://localhost`.

Run the tests with `npm test`. They run inside the Workers runtime against a
throwaway local D1.

## Deploying (free)

1. Create a free Cloudflare account (no card needed), then:
   ```bash
   npx wrangler login
   npx wrangler d1 create qotd
   ```
2. Copy the `database_id` it prints into `wrangler.toml`. Local D1 data is keyed by `database_id`, so after changing it re-run `npm run db:migrate:local` and `npm run db:seed:local` for local development.
3. Create the database tables and add the default questions:
   ```bash
   npm run db:migrate:remote
   npm run db:seed:remote
   ```
4. Set the two secrets. Use a strong admin password and a long random session secret, for example from `openssl rand -base64 32`:
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put SESSION_SECRET
   ```
5. Deploy:
   ```bash
   npm run deploy
   ```
   The app is live at `https://qotd.<your-subdomain>.workers.dev`. To use your
   own domain, add a custom domain to the Worker in the Cloudflare dashboard.

To ship later changes, run `npm run deploy` again. If you add a new file in
`migrations/`, run `npm run db:migrate:remote` first. When you change files in `public/`, bump the `CACHE` name in `public/sw.js` (e.g. `qotd-v2`) so installed apps pick up the new version.

Changing `SESSION_SECRET` logs the admin out everywhere.

## Adding and editing questions

Open `/admin` and log in with `ADMIN_PASSWORD`.

- **Placeholders:** `{پارتنر}` is replaced with the partner's name and `{اسم}`
  with the user's own name. `{partner}` and `{name}` also work.
- **Answer type:** «متنی» gives a free-text box. «امتیاز ۱ تا ۵» gives five buttons.
- **Follow-ups** are asked in order after the main answer and can be reordered
  with ↑/↓. For a 1–5 question, each follow-up can be limited to
  «فقط اگه امتیاز n یا کمتر بود». The default question 1 uses this to skip
  "what would raise the score" when someone gives a 5.
- **Active:** untick it to hide a question without deleting it.
- Editing or deleting a question never changes answers already given. Each
  answer stores the question exactly as it was shown.

## Installing on a phone

- **iPhone (Safari):** Share → «Add to Home Screen».
- **Android (Chrome):** ⋮ menu → «Install app» / «Add to Home screen».

## Notes

- **No accounts.** Each phone gets a random device id the first time the app is
  opened, and «جواب‌های من» shows the answers given from that phone. Clearing
  the browser's site data starts fresh on that phone. The admin panel still has
  every answer.
- **Backup:**
  `npx wrangler d1 export qotd --remote --output=backup-$(date +%F).sql`
- The app font is [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL OFL, see `public/fonts/OFL.txt`).
- To regenerate the icons, run `npm run icons`.
