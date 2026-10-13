# Daily Reminders and Fresh Questions — Design

Date: 2026-10-13 · Status: approved design · Extends `2026-10-12-qotd-design.md` (all of its
global rules still apply: Persian informal copy, RTL, zero runtime dependencies, no build step,
`h()`-only DOM, names never in user-app URLs).

## Goals

1. Every subscribed device gets a notification at **10:00 and 22:00 device-local time, every
   day** (both reminders always — no skipping when already answered), title «سوال روز», body
   «سوال امروز رو پاسخ دادی؟».
2. Tapping the notification opens the app (or focuses it) on a **new question**.
3. Each time the app comes back to the foreground, a new question is ready — unless the user has
   typed part of an answer (draft is kept).

## Platform facts that shape the design

- Web pages cannot schedule local notifications (Notification Triggers never shipped), so the
  **server sends Web Push** at the right local time.
- iOS/iPadOS: Web Push works only on **16.4+** and only when the app runs **from the Home
  Screen**; permission must be requested from a **user gesture**. Plain Safari tabs have no
  `PushManager`.
- Android Chrome: works in the browser and installed.
- Push services (Apple, Google/FCM, Mozilla) are free; Cloudflare Cron Triggers are free.

## Server

### Data — `migrations/0002_push.sql`

```sql
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL,
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  timezone   TEXT NOT NULL,          -- IANA name, e.g. Asia/Tehran
  last_sent  TEXT,                   -- slot key of the last reminder sent, e.g. '2026-10-13 10'
  created_at TEXT NOT NULL
);
CREATE INDEX push_subscriptions_device ON push_subscriptions(device_id);
```

`p256dh`/`auth` are stored although the first version sends payload-less pushes, so payload
encryption can be added later without re-subscribing everyone.

### Configuration

- `VAPID_PUBLIC_KEY` — `[vars]` in `wrangler.toml`: base64url of the 65-byte uncompressed P-256
  public key (used by the browser as `applicationServerKey` and in the `k=` header).
- `VAPID_PRIVATE_KEY` — Worker secret: the private key as a JWK JSON string.
- `VAPID_SUBJECT` — `[vars]`: `https://relosdraft.imansaraei.com`.
- `scripts/make-vapid.mjs` — zero-dependency Node script that generates the pair and prints the
  public key and the private JWK (never written to the repo).
- `[triggers] crons = ["*/15 * * * *"]` (15 minutes so half-hour and 45-minute offsets such as
  Asia/Tehran +03:30 are hit).
- If the VAPID keys are missing, push endpoints return 503 and the cron does nothing (fail
  closed, logs once).

### API

| Method | Path | Body / result |
|---|---|---|
| GET | `/api/push/config` | `{ publicKey }` (503 if not configured) |
| POST | `/api/push/subscribe` | `{ device_id, timezone, subscription: { endpoint, keys: { p256dh, auth } } }` → 201; upsert by endpoint (updates device/timezone/keys, keeps `last_sent`) |
| POST | `/api/push/unsubscribe` | `{ endpoint }` → 200 (also 200 if unknown) |
| POST | `/api/admin/push/test` | admin-only; `{ device_id }` → sends one reminder now to that device's subscriptions; `{ sent, failed, removed }` |

Validation (400 with a Persian `{error}`):
- `device_id` 1–64 chars; `timezone` must be accepted by `Intl.DateTimeFormat` and ≤ 64 chars.
- `endpoint` must be an `https:` URL whose host is a known push service:
  `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com`,
  `*.notify.windows.com`. (Prevents the cron from POSTing to arbitrary hosts.)
- `p256dh`/`auth` non-empty base64url strings ≤ 200 chars.
- At most 500 subscriptions in total (beyond that, subscribe → 503); bounds abuse of the
  unauthenticated endpoint.

### Reminder schedule (pure logic in `src/schedule.js`)

- `localSlot(date, timeZone) → { key: 'YYYY-MM-DD HH', hour: number }` using
  `Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', … })`.
- `isDue(sub, date)` → `true` when `localSlot.hour` is 10 or 22 **and** `sub.last_sent !== key`.
  A late cron run still sends within the same local hour; the slot key prevents duplicates.

### Sending (`src/push.js`)

- `vapidAuthorization(endpoint, env, now)` → `vapid t=<JWT>, k=<public key>`; JWT is ES256
  (WebCrypto ECDSA P-256 / SHA-256, raw r‖s signature, base64url), claims
  `{ aud: <origin of endpoint>, exp: now + 12h, sub: VAPID_SUBJECT }`.
- `sendPush(subscription, env, now)` → `fetch(endpoint, { method: 'POST', headers:
  { Authorization, TTL: '14400', Urgency: 'high', 'Content-Length': '0' } })`, returns the
  status. Empty body: the notification text is fixed and lives in the service worker.
- Cron handler `scheduled(controller, env, ctx)` → `sendDueReminders(env, new Date(controller.scheduledTime))`:
  loads all subscriptions, sends to the due ones concurrently (`Promise.allSettled`), then
  - 2xx → set `last_sent = key`;
  - 404 / 410 → delete the subscription;
  - anything else / network error → log, leave `last_sent` (retried on the next run in the same hour).

**Known risk:** if Apple rejects payload-less pushes, add RFC 8291 `aes128gcm` payload
encryption (WebCrypto only) as a follow-up. First thing to verify after deploy.

## Service worker (`public/sw.js`)

- `push` → `showNotification('سوال روز', { body: 'سوال امروز رو پاسخ دادی؟', icon:
  '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'qotd-reminder', lang: 'fa', dir:
  'rtl', data: { url: '/?new=1' } })` inside `event.waitUntil`.
- `notificationclick` → close it; focus an existing window client and `postMessage({ type:
  'new-question' })`, otherwise `clients.openWindow('/?new=1')`.
- `CACHE` bumped to `qotd-v3`.

## User app (`public/app.js`, plus a small `public/reminders.js`)

`public/reminders.js` (browser-only module) owns the push plumbing:
`reminderSupport() → 'supported' | 'ios-needs-install' | 'unsupported'`,
`isSubscribed()`, `enableReminders(deviceId)`, `disableReminders()`, `refreshSubscription(deviceId)`.
- Support: `'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window`
  → supported; else iOS (iPhone/iPad UA or iPadOS touch Mac) not running standalone →
  `ios-needs-install`; else unsupported.
- Enable (from a tap only): `Notification.requestPermission()` → `pushManager.subscribe({
  userVisibleOnly: true, applicationServerKey })` (key from `/api/push/config`) → POST subscribe
  with `Intl.DateTimeFormat().resolvedOptions().timeZone`.
- Disable: `subscription.unsubscribe()` + POST unsubscribe.
- On every app start, if permission is granted and a subscription exists, re-POST it (keeps the
  timezone current after travel; cheap).

Screens:
- **Done screen after the first answer**: if support is `supported`, permission is `default` and
  `qotd.reminderAsked` is unset → a card «یادآوری روزانه بفرستم؟ (۱۰ صبح و ۱۰ شب)» with «آره»
  and «نه، ممنون». Either choice sets `qotd.reminderAsked`. If support is `ios-needs-install`,
  the card instead says «برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن» (shown once, same flag).
- **Settings**: a «یادآوری روزانه (۱۰ صبح و ۱۰ شب)» switch reflecting `isSubscribed()`; for
  `ios-needs-install` the install hint instead; nothing for `unsupported`. If permission is
  `denied`, the switch is disabled with «اجازه‌ی اعلان رو از تنظیمات گوشی بده».
- Errors (permission refused, server error) show a Persian message; never block the app.

Fresh question:
- `visibilitychange` → visible, after being hidden **≥ 60 seconds**: if the current screen is the
  question screen with any typed text (main or follow-up), keep it; if it is setup or settings,
  keep it; otherwise load a new question.
- Message `{ type: 'new-question' }` from the service worker → load a new question (discarding
  any draft — the user tapped the reminder).
- Start-up with `?new=1` → normal start (it already loads a new question), then
  `history.replaceState(null, '', '/')`.

## Admin panel

A «یادآوری آزمایشی برای این گوشی» button (questions tab header) calls
`POST /api/admin/push/test` with the `deviceId` from `localStorage['qotd.profile']` (same
origin); shows the result («فرستاده شد: n») or «این گوشی هنوز یادآوری رو روشن نکرده».

## Testing

- `test/schedule.test.js` (pure): Asia/Tehran (+03:30) 06:30Z → '… 10' due; 06:15Z → not due;
  a DST zone (Europe/London) both sides of the change; `last_sent` equal to the key → not due;
  hour 22 due; date rollover keys.
- `test/push.test.js`:
  - JWT verifies with the public key (`crypto.subtle.verify`), header/claims correct (`aud` is
    the endpoint origin, `exp` ≈ now + 12h, `sub`).
  - subscribe: valid → 201 and row; upsert keeps `last_sent`; rejects bad timezone, non-https,
    unknown host, missing keys, long device id; 503 when VAPID not configured.
  - unsubscribe removes the row.
  - `sendDueReminders` with `fetch` stubbed (`vi.spyOn(globalThis, 'fetch')`): sends only to due
    subscriptions with correct headers and empty body; sets `last_sent`; a second run in the same
    hour sends nothing; 410 deletes; 500 keeps `last_sent` unchanged.
  - admin test route: 401 without session; sends to that device only.
- Test VAPID keys are generated in `vitest.config.js` (Node WebCrypto) and passed as bindings.
- Manual (after deploy, on real phones): iPhone from Home Screen enables reminders, admin test
  reminder arrives, tapping opens a new question; same on Android; 10:00 reminder arrives.

## Deployment (owner runs the secret step)

1. `node scripts/make-vapid.mjs` → put the public key in `wrangler.toml` `[vars]`; run
   `npx wrangler secret put VAPID_PRIVATE_KEY` and paste the private JWK.
2. `npm run db:migrate:remote` (applies 0002).
3. `npm run deploy` (also registers the cron trigger).

## Out of scope

Per-user reminder times, skipping reminders when already answered, payload encryption (unless
iOS requires it), notification actions/buttons.
