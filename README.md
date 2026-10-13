# سوال روز — Question of the Day

A small Persian question-of-the-day web app for a group of up to 10 people.
Each person enters their own name and their partner's name once. Every time they
open the app they get a random question about their partner, followed by any
follow-up questions. Answers are kept, and an admin panel manages the
questions and shows every answer.

- Installable to the home screen on iOS and Android (PWA). No app store.
- Runs free on Cloudflare Workers + D1 (SQLite).
- No runtime dependencies and no build step: plain HTML, CSS and JavaScript.
- Optional daily reminders at 10:00 and 22:00 on each phone (Web Push).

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
throwaway local D1, with a fresh VAPID key pair generated for every run.

Daily reminders stay off locally until you add VAPID keys: run
`node scripts/make-vapid.mjs`, copy the two `.dev.vars` lines it prints to the
end of `.dev.vars`, and restart `npm run dev`. To run the reminder cron by hand,
start `npx wrangler dev --test-scheduled` and open
<http://localhost:8787/__scheduled>. It sends to every subscription whose local
time is 10:xx or 22:xx right now and that hasn't had that reminder yet.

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
5. Create the keys for the daily reminders (Web Push / VAPID):
   ```bash
   node scripts/make-vapid.mjs
   ```
   Put the printed public key in `wrangler.toml` under `[vars]` as
   `VAPID_PUBLIC_KEY`, and set `VAPID_SUBJECT` there to your app's URL (push
   services use it to contact you). Then store the private key as a secret by
   pasting the whole `{"kty":"EC",…}` line when asked:
   ```bash
   npx wrangler secret put VAPID_PRIVATE_KEY
   ```
   Never commit the private key. Without these keys the app still works, but
   reminders are off.
6. Deploy:
   ```bash
   npm run deploy
   ```
   This also registers the cron trigger (every 15 minutes) that sends the
   reminders. The app is live at `https://qotd.<your-subdomain>.workers.dev`. To use your
   own domain, add a custom domain to the Worker in the Cloudflare dashboard.

To ship later changes, run `npm run deploy` again. If you add a new file in
`migrations/`, run `npm run db:migrate:remote` first. When you change files in `public/`, bump the `CACHE` name in `public/sw.js` (e.g. `qotd-v3` → `qotd-v4`) so installed apps pick up the new version.

Changing `SESSION_SECRET` logs the admin out everywhere. Changing the VAPID
keys turns everyone's reminders off; each person has to switch them off and then
on again in settings (the browser keeps the old subscription otherwise).

### Adding daily reminders to an existing deployment

The live site's D1 `database_id` is already in `wrangler.toml`, so there is
nothing to create. Just:

1. Run `node scripts/make-vapid.mjs`. Put the public key in `wrangler.toml`
   `[vars]` as `VAPID_PUBLIC_KEY`, then run
   `npx wrangler secret put VAPID_PRIVATE_KEY` and paste the private JWK.
2. `npm run db:migrate:remote` (applies `migrations/0002_push.sql`).
3. `npm run deploy` (also registers the 15-minute cron trigger).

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

## Daily reminders

Every phone that turns reminders on gets «سوال امروز رو پاسخ دادی؟» at 10:00
and 22:00 in the phone's own time zone, every day, whether or not it already
answered. Tapping the notification opens the app on a new question. Coming back
to the app after a minute or more also shows a new question, unless something
is half typed.

- **Turning them on:** after the first answer the app asks once
  («یادآوری روزانه بفرستم؟»). They can be switched on or off any time in
  settings (⚙︎) → «یادآوری روزانه».
- **iPhone / iPad:** needs iOS/iPadOS 16.4 or later, and only works in the app
  opened from the Home Screen. In a Safari tab the app says
  «برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن». Add it to the Home Screen,
  open it from there, then turn reminders on.
- **Android:** works in Chrome, in the browser or installed.
- **Permission refused:** the switch is greyed out. Allow notifications for the
  app in the phone's settings.
- **Testing:** in the admin panel, «یادآوری آزمایشی برای این گوشی» sends one
  reminder now to the user app in the same browser on the same phone. On iPhone
  the Home Screen app keeps its own storage, separate from Safari, so open the
  admin panel from the «پنل ادمین» link in the settings of the installed Home
  Screen app, then press the button there.
- **How it works:** a Cloudflare cron runs every 15 minutes and sends a
  content-free Web Push through Apple's, Google's or Mozilla's push service
  (all free). The notification text lives in `public/sw.js`. At most 500 phones
  can subscribe.
- **If iPhones get nothing but Android does:** run `npx wrangler tail` around
  10:00 or 22:00 and look for `push failed web.push.apple.com …`. Apple may
  require encrypted payloads, which is a known follow-up.

## Installing on a phone

- **iPhone (Safari):** Share → «Add to Home Screen».
- **Android (Chrome):** ⋮ menu → «Install app» / «Add to Home screen».
- Daily reminders on iPhone only work in the Home Screen app (iOS 16.4+).

## Notes

- **No accounts.** Each phone gets a random device id the first time the app is
  opened, and «جواب‌های من» shows the answers given from that phone. Clearing
  the browser's site data starts fresh on that phone. The admin panel still has
  every answer.
- **Backup:**
  `npx wrangler d1 export qotd --remote --output=backup-$(date +%F).sql`
- The app font is [Vazirmatn](https://github.com/rastikerdar/vazirmatn) (SIL OFL, see `public/fonts/OFL.txt`).
- To regenerate the icons, run `npm run icons`.
