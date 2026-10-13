# Daily Reminders and Fresh Questions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every subscribed phone gets «سوال روز / سوال امروز رو پاسخ دادی؟» at 10:00 and 22:00 device-local time. Tapping it opens a new question. Coming back to the app after a minute or more shows a new question unless the user has a draft.

**Architecture:** A Cloudflare Cron Trigger runs every 15 minutes. For each stored push subscription it works out the device-local hour (`src/schedule.js`, pure). When the hour is 10 or 22 and that slot hasn't been sent yet, it sends a payload-less Web Push signed with a VAPID ES256 JWT (`src/push.js`, WebCrypto only). The service worker shows the fixed Persian notification and opens or focuses the app with a new question. `public/reminders.js` handles the browser side of subscribing. `public/app.js` adds the opt-in card, the settings switch and the refresh on returning to the app.

**Tech Stack:** JavaScript (ES modules), Cloudflare Workers + D1 + Cron Triggers, Web Push (RFC 8030/8292), WebCrypto, Wrangler 4, Vitest 4 + `@cloudflare/vitest-plugin` 1.4. No runtime dependencies and no build step.

**Spec:** `docs/superpowers/specs/2026-10-13-push-reminders-design.md` is the binding authority. It extends `docs/superpowers/specs/2026-10-12-qotd-design.md`, whose global rules still apply. Read both before starting any task.

## Global Constraints

- **Repo and branch:** `/Users/imansaraei/code/qotd`, branch `feat/push-reminders` (already checked out). Stay on it. Never push and never touch `main`. Paths below are relative to the repo root. Run commands as `cd /Users/imansaraei/code/qotd && …`.
- **Original rules still apply:** zero runtime dependencies (dev dependencies stay `wrangler`, `vitest`, `@cloudflare/vitest-plugin`). No framework, no bundler, no build step, and browser code is native ES modules. All user-facing text, including API errors, is Persian in the informal register. `<html lang="fa" dir="rtl">` and CSS logical properties (`inline-start`, never `left`). Build DOM with `h()` / `textContent` only, never `innerHTML` with data. Names never appear in user-app URLs.
- **Reminder times:** **10** and **22**, device-local, every day. Both are always sent, with no skipping when the user has already answered.
- **Cron:** `[triggers] crons = ["*/15 * * * *"]`. 15 minutes, so that :30 and :45 offsets such as Asia/Tehran +03:30 are hit.
- **Notification (in `public/sw.js`, verbatim):** title «سوال روز», body «سوال امروز رو پاسخ دادی؟», `icon: '/icons/icon-192.png'`, `badge: '/icons/icon-192.png'`, `tag: 'qotd-reminder'`, `lang: 'fa'`, `dir: 'rtl'`, `data: { url: '/?new=1' }`. Click: focus an existing window and `postMessage({ type: 'new-question' })`, otherwise `clients.openWindow('/?new=1')`.
- **Service worker cache:** `CACHE = 'qotd-v3'`.
- **Fresh question on return:** after being hidden for **≥ 60 seconds** (`60 * 1000` ms).
- **Push request:** `POST` to the endpoint with an empty body and headers `Authorization: vapid t=<JWT>, k=<public key>`, `TTL: '14400'`, `Urgency: 'high'`, `'Content-Length': '0'`.
- **VAPID JWT:** header `{ typ: 'JWT', alg: 'ES256' }`. Claims `{ aud: <origin of endpoint>, exp: now + 12h (43200 s), sub: VAPID_SUBJECT }`. Signed with `crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])` and `crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, …)`. The Workers signature is already the raw 64-byte r‖s that JWS needs. Every part is base64url without padding.
- **Configuration:**
  - `VAPID_PUBLIC_KEY` goes in `wrangler.toml` `[vars]`. It is base64url of the 65-byte uncompressed P-256 point (87 chars, starts with `B`).
  - `VAPID_PRIVATE_KEY` is a Worker secret holding a JWK JSON string.
  - `VAPID_SUBJECT` goes in `[vars]` as `https://relosdraft.imansaraei.com`.
  - If any of the three is missing, `GET /api/push/config`, `POST /api/push/subscribe` and `POST /api/admin/push/test` answer 503, and the cron sends nothing and logs once.
- **Validation (400 with a Persian `{error}`):**
  - `device_id` is 1–64 chars after trimming.
  - `timezone` is accepted by `Intl.DateTimeFormat` and is ≤ 64 chars.
  - `endpoint` is an `https:` URL with no explicit port or userinfo, ≤ 1000 chars, whose host is `fcm.googleapis.com`, `*.push.apple.com`, `updates.push.services.mozilla.com` or `*.notify.windows.com`.
  - `p256dh` and `auth` are non-empty base64url strings of ≤ 200 chars.
  - At most **500** subscriptions in total. A new endpoint beyond that gets 503.
- **Outcomes:** 2xx sets `last_sent = slot key`. 404 or 410 deletes the subscription. Anything else, including a network error, is logged and `last_sent` stays unchanged, so the next run in the same hour retries.
- **localStorage keys:** the new key is `qotd.reminderAsked` (JSON `true`). The existing keys are `qotd.profile` = `{ deviceId, name, partner }` and `qotd.lastQuestion`.
- **Persian copy (verbatim):**
  - Opt-in card: «یادآوری روزانه بفرستم؟ (۱۰ صبح و ۱۰ شب)», with the buttons «آره» and «نه، ممنون».
  - iOS hint: «برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن».
  - Settings switch: «یادآوری روزانه (۱۰ صبح و ۱۰ شب)». When permission is denied: «اجازه‌ی اعلان رو از تنظیمات گوشی بده».
  - Admin: the button «یادآوری آزمایشی برای این گوشی», the result «فرستاده شد: n», and «این گوشی هنوز یادآوری رو روشن نکرده».
- **Commits:** one commit per task, conventional style. Every message ends with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Deployment is not a task.** The controller deploys after review. Task 6 documents the steps in the README.

## Decisions this plan makes where the spec is silent

1. **Unsubscribe while unconfigured.** `POST /api/push/unsubscribe` keeps working when the VAPID keys are missing, because it only deletes. Config, subscribe and the admin test route answer 503.
2. **Cap.** Re-subscribing an endpoint that is already stored is always allowed. Only a *new* endpoint beyond 500 rows gets 503.
3. **Key format.** `p256dh` and `auth` match `/^[\w-]+={0,2}$/`, so optional `=` padding is tolerated. Endpoints are capped at 1000 chars.
4. **Redirects.** Push `fetch` uses `redirect: 'manual'`, so a redirect can never take a push to a host outside the allowlist. A 3xx counts as a failure.
5. **Admin test.** `sendTestReminder` does not touch `last_sent`. A device with no subscriptions returns `200 { sent: 0, failed: 0, removed: 0 }`. The admin UI shows «این گوشی هنوز یادآوری رو روشن نکرده» when `sent === 0 && failed === 0`. Otherwise it shows «فرستاده شد: n», plus ` · ناموفق: m` when m > 0.
6. **Draft on return.** A selected scale score counts as a draft, just like typed text, so it is kept on return.
7. **Service-worker message.** `{ type: 'new-question' }` is ignored while an answer is being submitted or before setup is done. Admin windows (`/admin…`) are never reused by `notificationclick`.
8. **`schedule.js` exports.** Besides `localSlot` and `isDue`, it exports `dueSlot(sub, date) → key | null`, which the sender uses so it doesn't compute the slot twice, and `isValidTimeZone`. An unknown zone in the database is never due and never throws.
9. **Hung service worker.** `enableReminders` gives up after 10 s if `navigator.serviceWorker.ready` never settles, which happens when the service worker failed to install. It shows «روشن کردن یادآوری نشد. دوباره امتحان کن.».
10. **Committed public key.** `wrangler.toml` ships `VAPID_PUBLIC_KEY = ""`, so reminders are off until the owner runs `make-vapid`. Tests override all three VAPID values with miniflare bindings. Those bindings take precedence over both `[vars]` and `.dev.vars` (checked with plugin 1.4).
11. **iPhone and the admin test button.** On iPhone the Home Screen app has storage separate from Safari, so the admin test button opened in Safari can't see the Home Screen app's device id. The README says so. On iPhone, the owner verifies with the next 10:00/22:00 reminder, or tests the button on Android or desktop Chrome.

## File Map

```
migrations/0002_push.sql      NEW   push_subscriptions table + device index
src/schedule.js               NEW   REMINDER_HOURS, localSlot(), dueSlot(), isDue(), isValidTimeZone()
src/push.js                   NEW   base64url helpers, pushConfigured(), vapidAuthorization(), sendPush(),
                                    sendDueReminders(), sendTestReminder() (Task 3), PUSH_UNAVAILABLE
src/routes/push.js            NEW   GET /api/push/config, POST /api/push/subscribe, POST /api/push/unsubscribe
src/db.js                     MOD   listSubscriptions, markSubscriptionSent, deleteSubscription (T2);
                                    upsertSubscription, subscriptionExists, countSubscriptions (T3)
src/validate.js               MOD   isPushEndpoint(), parseSubscription() (T3)
src/routes/admin.js           MOD   POST /api/admin/push/test (T3)
src/worker.js                 MOD   scheduled() handler (T2), pushRoutes (T3)
scripts/make-vapid.mjs        NEW   zero-dependency VAPID key generator (prints only)
wrangler.toml                 MOD   [vars] VAPID_PUBLIC_KEY / VAPID_SUBJECT, [triggers] crons (T2)
vitest.config.js              MOD   generates a test VAPID key pair, passes three bindings (T1)
.dev.vars.example             MOD   commented VAPID lines (T1)
public/sw.js                  MOD   push + notificationclick, CACHE qotd-v3 (T4); '/reminders.js' in SHELL (T5)
public/reminders.js           NEW   reminderSupport, notificationPermission, isSubscribed, enableReminders,
                                    disableReminders, refreshSubscription (T5)
public/app.js                 MOD   opt-in card, settings switch, fresh question on return, SW message, ?new=1 (T5)
public/styles.css             MOD   switch styling (T5)
public/admin.js               MOD   test reminder button (T6)
README.md                     MOD   VAPID setup, cron, reminders section, iPhone requirement (T6)
test/schedule.test.js         NEW   (T1)
test/push.test.js             NEW   (T2, extended in T3)
test/setup.js, test/helpers.js, test/smoke.test.js, test/admin.test.js   MOD
```

---

### Task 1: Subscription table, reminder schedule, test VAPID keys and key script

**Files:**
- Create: `migrations/0002_push.sql`, `src/schedule.js`, `scripts/make-vapid.mjs`
- Modify: `vitest.config.js` (replace the whole file), `test/setup.js`, `test/smoke.test.js`, `.dev.vars.example`
- Test: `test/schedule.test.js`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - Table `push_subscriptions(endpoint TEXT PK, device_id, p256dh, auth, timezone, last_sent TEXT NULL, created_at)` and index `push_subscriptions_device(device_id)`.
  - `src/schedule.js`:
    - `REMINDER_HOURS: number[]` = `[10, 22]`
    - `localSlot(date: Date, timeZone: string) → { key: 'YYYY-MM-DD HH', hour: number }`. It throws `RangeError` for an unknown zone.
    - `dueSlot(sub: { timezone, last_sent }, date: Date) → string | null`. It never throws.
    - `isDue(sub, date) → boolean`
    - `isValidTimeZone(value: unknown) → boolean`
  - Test bindings: `VAPID_PUBLIC_KEY` (base64url raw point), `VAPID_PRIVATE_KEY` (JWK JSON string `{kty,crv,x,y,d}`), `VAPID_SUBJECT = 'https://relosdraft.imansaraei.com'`, regenerated on every test run.
  - `node scripts/make-vapid.mjs` prints the public key, then the private JWK, then two `.dev.vars` lines (the last two lines of output).

- [ ] **Step 1: Write the failing tests**

Create `test/schedule.test.js`:

```js
import { describe, it, expect } from 'vitest';
import { localSlot, dueSlot, isDue, isValidTimeZone, REMINDER_HOURS } from '../src/schedule.js';

const at = (iso) => new Date(iso);
const sub = (timezone, last_sent = null) => ({ timezone, last_sent });

describe('localSlot', () => {
  it('uses half-hour offsets (Asia/Tehran is +03:30)', () => {
    expect(localSlot(at('2026-10-13T06:30:00Z'), 'Asia/Tehran')).toEqual({ key: '2026-10-13 10', hour: 10 });
    expect(localSlot(at('2026-10-13T06:15:00Z'), 'Asia/Tehran')).toEqual({ key: '2026-10-13 09', hour: 9 });
  });

  it('uses 45-minute offsets (Asia/Kathmandu is +05:45)', () => {
    expect(localSlot(at('2026-10-13T04:15:00Z'), 'Asia/Kathmandu')).toEqual({ key: '2026-10-13 10', hour: 10 });
  });

  it('writes midnight as 00, not 24', () => {
    expect(localSlot(at('2026-10-13T00:00:00Z'), 'UTC')).toEqual({ key: '2026-10-13 00', hour: 0 });
  });

  it('rolls the date over in both directions', () => {
    // 00:30 the next day in Tehran.
    expect(localSlot(at('2026-10-13T21:00:00Z'), 'Asia/Tehran').key).toBe('2026-10-14 00');
    // 22:00 the previous day in Los Angeles (PDT, -07:00).
    expect(localSlot(at('2026-10-14T05:00:00Z'), 'America/Los_Angeles')).toEqual({ key: '2026-10-13 22', hour: 22 });
  });

  it('follows DST on both sides of the change (Europe/London)', () => {
    // Spring forward on 2026-03-29 at 01:00 UTC.
    expect(localSlot(at('2026-03-28T10:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-03-29T09:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-03-29T10:00:00Z'), 'Europe/London').hour).toBe(11);
    // Fall back on 2026-10-25 at 01:00 UTC.
    expect(localSlot(at('2026-10-24T09:00:00Z'), 'Europe/London').hour).toBe(10);
    expect(localSlot(at('2026-10-25T09:00:00Z'), 'Europe/London').hour).toBe(9);
    expect(localSlot(at('2026-10-25T10:00:00Z'), 'Europe/London')).toEqual({ key: '2026-10-25 10', hour: 10 });
  });
});

describe('isDue / dueSlot', () => {
  it('sends at 10:00 and 22:00 local time only', () => {
    expect(REMINDER_HOURS).toEqual([10, 22]);
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T06:30:00Z'))).toBe('2026-10-13 10');
    expect(isDue(sub('Asia/Tehran'), at('2026-10-13T06:15:00Z'))).toBe(false);
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T18:30:00Z'))).toBe('2026-10-13 22');
    expect(isDue(sub('Asia/Tehran'), at('2026-10-13T12:00:00Z'))).toBe(false);
  });

  it('still sends from a late run within the same local hour', () => {
    expect(dueSlot(sub('Asia/Tehran'), at('2026-10-13T07:15:00Z'))).toBe('2026-10-13 10');
  });

  it('does not send twice for the same slot', () => {
    expect(isDue(sub('Asia/Tehran', '2026-10-13 10'), at('2026-10-13T06:45:00Z'))).toBe(false);
    expect(dueSlot(sub('Asia/Tehran', '2026-10-12 22'), at('2026-10-13T06:45:00Z'))).toBe('2026-10-13 10');
  });

  it('is due at 10:00 local on both sides of a DST change', () => {
    expect(dueSlot(sub('Europe/London'), at('2026-03-28T10:00:00Z'))).toBe('2026-03-28 10');
    expect(dueSlot(sub('Europe/London'), at('2026-03-29T09:00:00Z'))).toBe('2026-03-29 10');
    expect(isDue(sub('Europe/London'), at('2026-03-29T10:00:00Z'))).toBe(false);
  });

  it('is never due for an unknown time zone', () => {
    expect(isDue(sub('Mars/Olympus'), at('2026-10-13T10:00:00Z'))).toBe(false);
  });
});

describe('isValidTimeZone', () => {
  it('accepts IANA names and rejects everything else', () => {
    expect(isValidTimeZone('Asia/Tehran')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
    expect(isValidTimeZone(`Asia/${'x'.repeat(60)}`)).toBe(false);
  });
});
```

In `test/smoke.test.js`, replace

```js
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(['questions', 'follow_ups', 'answers']));
```

with

```js
    expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(['questions', 'follow_ups', 'answers', 'push_subscriptions']));
```

- [ ] **Step 2: Run the tests to check they fail**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: FAIL. `test/schedule.test.js` fails to load `../src/schedule.js`, and `smoke.test.js > has the schema applied` fails because `push_subscriptions` is missing. The other 33 tests pass.

- [ ] **Step 3: Create `migrations/0002_push.sql`**

```sql
-- One row per browser push subscription (a device can have more than one, e.g. Safari and the Home Screen app).
CREATE TABLE push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  device_id  TEXT NOT NULL,
  -- Stored for future payload encryption; the first version sends payload-less pushes.
  p256dh     TEXT NOT NULL,
  auth       TEXT NOT NULL,
  timezone   TEXT NOT NULL,          -- IANA name, e.g. Asia/Tehran
  last_sent  TEXT,                   -- slot key of the last reminder sent, e.g. '2026-10-13 10'
  created_at TEXT NOT NULL
);

CREATE INDEX push_subscriptions_device ON push_subscriptions(device_id);
```

- [ ] **Step 4: Clear the new table between tests in `test/setup.js`**

Replace

```js
    env.DB.prepare('DELETE FROM questions'),
```

with

```js
    env.DB.prepare('DELETE FROM questions'),
    env.DB.prepare('DELETE FROM push_subscriptions'),
```

- [ ] **Step 5: Create `src/schedule.js`**

```js
// When to send the daily reminders. Pure functions: the cron handler passes in the current time.

export const REMINDER_HOURS = [10, 22];
const MAX_TIMEZONE = 64;

const formatters = new Map();

function formatter(timeZone) {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timeZone, format);
  }
  return format;
}

// The local hour `date` falls in, as a key such as '2026-10-13 10'. Intl handles half-hour offsets and DST.
export function localSlot(date, timeZone) {
  const parts = Object.fromEntries(formatter(timeZone).formatToParts(date).map((p) => [p.type, p.value]));
  return { key: `${parts.year}-${parts.month}-${parts.day} ${parts.hour}`, hour: Number(parts.hour) };
}

// The slot key to send now, or null when this subscription is not due (wrong hour, already sent, bad zone).
export function dueSlot(sub, date) {
  let slot;
  try {
    slot = localSlot(date, sub.timezone);
  } catch {
    return null; // a zone the runtime no longer knows; never let one row stop the others
  }
  return REMINDER_HOURS.includes(slot.hour) && sub.last_sent !== slot.key ? slot.key : null;
}

export const isDue = (sub, date) => dueSlot(sub, date) !== null;

export function isValidTimeZone(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_TIMEZONE) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
```

- [ ] **Step 6: Generate test VAPID keys in `vitest.config.js` (replace the whole file)**

```js
import { webcrypto } from 'node:crypto';
import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// A fresh VAPID key pair per test run, in the same formats the real secrets use:
// the public key as base64url of the raw 65-byte point, the private key as a JWK JSON string.
async function testVapidKeys() {
  const { publicKey, privateKey } = await webcrypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = Buffer.from(await webcrypto.subtle.exportKey('raw', publicKey));
  const { kty, crv, x, y, d } = await webcrypto.subtle.exportKey('jwk', privateKey);
  return { publicKey: raw.toString('base64url'), privateJwk: JSON.stringify({ kty, crv, x, y, d }) };
}

export default defineConfig(async () => {
  const migrations = await readD1Migrations('./migrations');
  const vapid = await testVapidKeys();
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: './wrangler.toml' },
        miniflare: {
          // These override wrangler.toml [vars] and .dev.vars, so tests never use real keys.
          bindings: {
            TEST_MIGRATIONS: migrations,
            ADMIN_PASSWORD: 'test-password',
            SESSION_SECRET: 'test-session-secret',
            VAPID_PUBLIC_KEY: vapid.publicKey,
            VAPID_PRIVATE_KEY: vapid.privateJwk,
            VAPID_SUBJECT: 'https://relosdraft.imansaraei.com',
          },
        },
      }),
    ],
    test: { setupFiles: ['./test/setup.js'] },
  };
});
```

- [ ] **Step 7: Create `scripts/make-vapid.mjs`**

```js
// Generates a VAPID key pair for Web Push using only Node built-ins. Prints the keys; writes nothing to disk.
import { webcrypto } from 'node:crypto';

const { subtle } = webcrypto;
const { publicKey, privateKey } = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
// Public key: base64url of the raw 65-byte uncompressed point (the browser's applicationServerKey).
const publicRaw = Buffer.from(await subtle.exportKey('raw', publicKey)).toString('base64url');
// Private key: a JWK JSON string, which the Worker imports with crypto.subtle.importKey('jwk', …).
const { kty, crv, x, y, d } = await subtle.exportKey('jwk', privateKey);
const privateJwk = JSON.stringify({ kty, crv, x, y, d });

console.log(`VAPID_PUBLIC_KEY (goes in wrangler.toml [vars]; it is public):
${publicRaw}

VAPID_PRIVATE_KEY (paste when \`npx wrangler secret put VAPID_PRIVATE_KEY\` asks; never commit it):
${privateJwk}

For local development, add both to .dev.vars:
VAPID_PUBLIC_KEY=${publicRaw}
VAPID_PRIVATE_KEY='${privateJwk}'`);
```

- [ ] **Step 8: Document the optional local keys in `.dev.vars.example`**

Append to the end of `.dev.vars.example`:

```
# Optional: daily reminders. Run `node scripts/make-vapid.mjs` and replace these two lines
# with the two .dev.vars lines it prints (keep the single quotes around the JSON).
# VAPID_PUBLIC_KEY=
# VAPID_PRIVATE_KEY='{"kty":"EC","crv":"P-256","x":"…","y":"…","d":"…"}'
```

- [ ] **Step 9: Run the tests and the key script**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: **45 passed** (34 existing + 11 in `schedule.test.js`), 0 failed.

Run: `cd /Users/imansaraei/code/qotd && node scripts/make-vapid.mjs | sed -n 2p | awk '{ print length($0), substr($0, 1, 1) }'`
Expected: `87 B`.

Run: `cd /Users/imansaraei/code/qotd && node scripts/make-vapid.mjs | tail -2 | cut -c1-30`
Expected: two lines starting `VAPID_PUBLIC_KEY=B` and `VAPID_PRIVATE_KEY='{"kty":"EC"`. Do not paste real keys anywhere in the repo.

- [ ] **Step 10: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add migrations/0002_push.sql src/schedule.js scripts/make-vapid.mjs vitest.config.js .dev.vars.example test/schedule.test.js test/setup.js test/smoke.test.js
git commit -m "feat: push subscription table, reminder schedule and VAPID key script

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: VAPID signing, sending pushes and the cron handler

**Files:**
- Create: `src/push.js`
- Modify: `src/db.js` (append), `src/worker.js`, `wrangler.toml` (append), `test/helpers.js` (append)
- Test: `test/push.test.js`

**Interfaces:**
- Consumes: `dueSlot` (Task 1); the `push_subscriptions` table (Task 1); the test VAPID bindings (Task 1).
- Produces:
  - `src/db.js`:
    - `listSubscriptions(db, { deviceId }?) → Promise<Subscription[]>`, where a Subscription is `{ endpoint, device_id, p256dh, auth, timezone, last_sent, created_at }`, ordered by `created_at, endpoint`.
    - `markSubscriptionSent(db, endpoint, slotKey) → Promise<void>`
    - `deleteSubscription(db, endpoint) → Promise<boolean>` (true when a row was deleted)
  - `src/push.js`:
    - `PUSH_TTL = '14400'`
    - `PUSH_UNAVAILABLE` (Persian 503 message)
    - `base64url(bytes: ArrayBuffer|Uint8Array) → string`
    - `fromBase64url(text) → Uint8Array`
    - `pushConfigured(env) → boolean`
    - `vapidAuthorization(endpoint, env, now = Date.now()) → Promise<'vapid t=…, k=…'>` (`now` in ms)
    - `sendPush(subscription, env, now = Date.now()) → Promise<number>` (HTTP status; it rejects on a network error)
    - `sendDueReminders(env, date: Date) → Promise<{ sent, failed, removed }>`
    - module-internal `deliver(env, items: { sub, slot: string|null }[], now) → Promise<{ sent, failed, removed }>`, which Task 3 reuses inside the same file
  - `src/worker.js` default export gains `scheduled(controller, env, ctx)`.
  - `test/helpers.js`: `addSubscription({ endpoint, device_id = 'device-1', timezone = 'Asia/Tehran', last_sent = null, p256dh, auth, created_at })`, `getSubscription(endpoint) → row | null`.

- [ ] **Step 1: Add test helpers**

Append to `test/helpers.js`:

```js

export async function addSubscription({
  endpoint, device_id = 'device-1', timezone = 'Asia/Tehran', last_sent = null,
  p256dh = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth = 'tBHItJI5svbpez7KI4CCXg',
  created_at = new Date().toISOString(),
}) {
  await testEnv.DB
    .prepare(`INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, timezone, last_sent, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(endpoint, device_id, p256dh, auth, timezone, last_sent, created_at)
    .run();
}

export async function getSubscription(endpoint) {
  return testEnv.DB.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first();
}
```

- [ ] **Step 2: Write the failing tests `test/push.test.js`**

```js
import { env, createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { addSubscription, getSubscription } from './helpers.js';
import worker from '../src/worker.js';
import { vapidAuthorization, sendDueReminders, fromBase64url } from '../src/push.js';

const FCM = 'https://fcm.googleapis.com/fcm/send/device-a';
const APPLE = 'https://web.push.apple.com/QGxkZXZpY2UtYg';
const MOZILLA = 'https://updates.push.services.mozilla.com/wpush/v2/device-c';
// 10:00 in Asia/Tehran (+03:30); 07:30 in Europe/London (BST).
const TEHRAN_10 = new Date('2026-10-13T06:30:00Z');

const decodeJson = (part) => JSON.parse(new TextDecoder().decode(fromBase64url(part)));

function parseAuthorization(header) {
  const [, token, key] = header.match(/^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/);
  const [head, claims, signature] = token.split('.');
  return { head, claims, signature, key };
}

describe('vapidAuthorization', () => {
  it('signs an ES256 JWT that verifies with the public key', async () => {
    const now = Date.UTC(2026, 9, 13, 6, 30);
    const { head, claims, signature, key } = parseAuthorization(await vapidAuthorization(FCM, env, now));

    expect(key).toBe(env.VAPID_PUBLIC_KEY);
    expect(decodeJson(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decodeJson(claims)).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: Math.floor(now / 1000) + 12 * 3600,
      sub: 'https://relosdraft.imansaraei.com',
    });

    const publicKey = await crypto.subtle.importKey(
      'raw', fromBase64url(env.VAPID_PUBLIC_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const bytes = fromBase64url(signature);
    expect(bytes.length).toBe(64); // raw r‖s, not DER
    const verify = (data) => crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, publicKey, bytes, new TextEncoder().encode(data));
    expect(await verify(`${head}.${claims}`)).toBe(true);
    expect(await verify(`${head}.${claims}x`)).toBe(false);
  });

  it('uses the origin of the endpoint as the audience', async () => {
    const { claims } = parseAuthorization(await vapidAuthorization(APPLE, env));
    expect(decodeJson(claims).aud).toBe('https://web.push.apple.com');
  });
});

describe('sendDueReminders', () => {
  let fetchSpy;
  // Each test sets the status per endpoint; returning an Error simulates a network failure.
  let statusFor;

  beforeEach(() => {
    statusFor = () => 201;
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const status = statusFor(String(input));
      if (status instanceof Error) throw status;
      return new Response(null, { status });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends only to due subscriptions, with VAPID headers and an empty body', async () => {
    await addSubscription({ endpoint: FCM, timezone: 'Asia/Tehran' });
    await addSubscription({ endpoint: APPLE, timezone: 'Europe/London' });
    await addSubscription({ endpoint: MOZILLA, timezone: 'Asia/Tehran', last_sent: '2026-10-13 10' });

    expect(await sendDueReminders(env, TEHRAN_10)).toEqual({ sent: 1, failed: 0, removed: 0 });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(FCM);
    expect(init.method).toBe('POST');
    expect(init.body).toBeUndefined();
    expect(init.headers).toMatchObject({ TTL: '14400', Urgency: 'high', 'Content-Length': '0' });
    expect(decodeJson(parseAuthorization(init.headers.Authorization).claims).aud).toBe('https://fcm.googleapis.com');

    expect((await getSubscription(FCM)).last_sent).toBe('2026-10-13 10');
    expect((await getSubscription(APPLE)).last_sent).toBeNull();
  });

  it('sends nothing on a second run in the same local hour', async () => {
    await addSubscription({ endpoint: FCM });
    await sendDueReminders(env, TEHRAN_10);
    expect(await sendDueReminders(env, new Date('2026-10-13T06:45:00Z'))).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('deletes subscriptions the push service says are gone and keeps failed ones for a retry', async () => {
    await addSubscription({ endpoint: FCM });
    await addSubscription({ endpoint: APPLE });
    await addSubscription({ endpoint: MOZILLA });
    await addSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/offline' });
    statusFor = (url) => ({ [FCM]: 410, [APPLE]: 404, [MOZILLA]: 500 })[url] ?? new TypeError('network down');

    expect(await sendDueReminders(env, TEHRAN_10)).toEqual({ sent: 0, failed: 2, removed: 2 });

    expect(await getSubscription(FCM)).toBeNull();
    expect(await getSubscription(APPLE)).toBeNull();
    expect((await getSubscription(MOZILLA)).last_sent).toBeNull();
    expect((await getSubscription('https://fcm.googleapis.com/fcm/send/offline')).last_sent).toBeNull();

    // The next run in the same hour retries the failed ones.
    statusFor = () => 201;
    expect(await sendDueReminders(env, new Date('2026-10-13T06:45:00Z'))).toEqual({ sent: 2, failed: 0, removed: 0 });
  });

  it('does nothing when the VAPID keys are not configured', async () => {
    await addSubscription({ endpoint: FCM });
    const unconfigured = { ...env, VAPID_PRIVATE_KEY: undefined, DB: env.DB };
    expect(await sendDueReminders(unconfigured, TEHRAN_10)).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('runs from the cron trigger at the scheduled time', async () => {
    await addSubscription({ endpoint: FCM });
    const controller = createScheduledController({ scheduledTime: TEHRAN_10, cron: '*/15 * * * *' });
    const ctx = createExecutionContext();
    worker.scheduled(controller, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect((await getSubscription(FCM)).last_sent).toBe('2026-10-13 10');
  });
});
```

- [ ] **Step 3: Run the tests to check they fail**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: FAIL. `test/push.test.js` fails to load `../src/push.js`, and the other 45 tests pass.

- [ ] **Step 4: Add the subscription queries to `src/db.js`**

Append to the end of `src/db.js`:

```js

const SUBSCRIPTION_COLUMNS = 'endpoint, device_id, p256dh, auth, timezone, last_sent, created_at';

export async function listSubscriptions(db, { deviceId } = {}) {
  const statement = deviceId
    ? db.prepare(`SELECT ${SUBSCRIPTION_COLUMNS} FROM push_subscriptions WHERE device_id = ? ORDER BY created_at, endpoint`).bind(deviceId)
    : db.prepare(`SELECT ${SUBSCRIPTION_COLUMNS} FROM push_subscriptions ORDER BY created_at, endpoint`);
  return (await statement.all()).results;
}

export async function markSubscriptionSent(db, endpoint, slotKey) {
  await db.prepare('UPDATE push_subscriptions SET last_sent = ? WHERE endpoint = ?').bind(slotKey, endpoint).run();
}

export async function deleteSubscription(db, endpoint) {
  const { meta } = await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return meta.changes > 0;
}
```

- [ ] **Step 5: Create `src/push.js`**

```js
// Web Push with VAPID (RFC 8292). Pushes carry no payload: the reminder text is fixed and lives in the service worker.
import { listSubscriptions, markSubscriptionSent, deleteSubscription } from './db.js';
import { dueSlot } from './schedule.js';

export const PUSH_TTL = '14400'; // seconds a push service keeps an undelivered reminder (4 hours)
const JWT_LIFETIME = 12 * 3600;
const encoder = new TextEncoder();

export const PUSH_UNAVAILABLE = 'یادآوری هنوز روی سرور راه نیفتاده.';

export function base64url(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const encodeJson = (value) => base64url(encoder.encode(JSON.stringify(value)));

export const pushConfigured = (env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);

// `vapid t=<ES256 JWT>, k=<public key>`. WebCrypto's ECDSA signature is already the raw r‖s (64 bytes) that JWS wants.
export async function vapidAuthorization(endpoint, env, now = Date.now()) {
  const unsigned = `${encodeJson({ typ: 'JWT', alg: 'ES256' })}.${encodeJson({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + JWT_LIFETIME,
    sub: env.VAPID_SUBJECT,
  })}`;
  const key = await crypto.subtle.importKey(
    'jwk', JSON.parse(env.VAPID_PRIVATE_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
  return `vapid t=${unsigned}.${base64url(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
}

// Returns the push service's HTTP status. Redirects are not followed, so a push only ever reaches an allowed host.
export async function sendPush(subscription, env, now = Date.now()) {
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, env, now),
      TTL: PUSH_TTL,
      Urgency: 'high',
      'Content-Length': '0',
    },
  });
  await response.body?.cancel();
  return response.status;
}

// Sends to every item concurrently. 2xx records the slot (when there is one), 404/410 means the
// subscription is gone, anything else is logged and retried by the next cron run in the same hour.
async function deliver(env, items, now) {
  const results = await Promise.allSettled(items.map(({ sub }) => sendPush(sub, env, now)));
  const tally = { sent: 0, failed: 0, removed: 0 };
  const writes = [];
  results.forEach((result, i) => {
    const { sub, slot } = items[i];
    const status = result.status === 'fulfilled' ? result.value : 0;
    if (status >= 200 && status < 300) {
      tally.sent++;
      if (slot) writes.push(markSubscriptionSent(env.DB, sub.endpoint, slot));
    } else if (status === 404 || status === 410) {
      tally.removed++;
      writes.push(deleteSubscription(env.DB, sub.endpoint));
    } else {
      tally.failed++;
      console.error('push failed', new URL(sub.endpoint).host, status || result.reason);
    }
  });
  await Promise.all(writes);
  return tally;
}

let warnedUnconfigured = false;

export async function sendDueReminders(env, date) {
  if (!pushConfigured(env)) {
    if (!warnedUnconfigured) console.warn('push: VAPID keys are not configured, so no reminders are sent');
    warnedUnconfigured = true;
    return { sent: 0, failed: 0, removed: 0 };
  }
  const due = [];
  for (const sub of await listSubscriptions(env.DB)) {
    const slot = dueSlot(sub, date);
    if (slot) due.push({ sub, slot });
  }
  return deliver(env, due, date.getTime());
}
```

- [ ] **Step 6: Add the cron handler to `src/worker.js`**

Replace

```js
import { adminRoutes } from './routes/admin.js';
```

with

```js
import { adminRoutes } from './routes/admin.js';
import { sendDueReminders } from './push.js';
```

and replace the end of the file

```js
    return fail(404, 'پیدا نشد.');
  },
};
```

with

```js
    return fail(404, 'پیدا نشد.');
  },

  // Cron trigger (wrangler.toml [triggers]): every 15 minutes, send the reminders that are due.
  scheduled(controller, env, ctx) {
    ctx.waitUntil(sendDueReminders(env, new Date(controller.scheduledTime)));
  },
};
```

- [ ] **Step 7: Add the vars and the cron trigger to `wrangler.toml`**

Append to the end of `wrangler.toml`:

```toml

[vars]
# Web Push (VAPID) public key from `node scripts/make-vapid.mjs`. Empty = reminders off (push routes answer 503).
VAPID_PUBLIC_KEY = ""
VAPID_SUBJECT = "https://relosdraft.imansaraei.com"

[triggers]
# Every 15 minutes, so zones with :30 and :45 offsets (Asia/Tehran is +03:30) hit 10:00 and 22:00 exactly.
crons = ["*/15 * * * *"]
```

- [ ] **Step 8: Run the tests**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: **52 passed**, 0 failed. The `push failed …` lines printed by the 500 and network-error cases are expected.

- [ ] **Step 9: Smoke-test the cron locally**

```bash
cd /Users/imansaraei/code/qotd
npm run db:migrate:local          # applies 0002_push.sql to the local D1
```

Expected: `0002_push.sql │ ✅`. Then start `npx wrangler dev --test-scheduled` in the background (Bash `run_in_background`) and run:

```bash
curl -s "http://localhost:8787/__scheduled?cron=*/15+*+*+*+*"
```

Expected: `Ran scheduled event`. The dev log shows `push: VAPID keys are not configured…` if `.dev.vars` has no VAPID keys, which is fine. Stop the dev server afterwards.

- [ ] **Step 10: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add src/push.js src/db.js src/worker.js wrangler.toml test/helpers.js test/push.test.js
git commit -m "feat: send due reminders over Web Push from a 15-minute cron

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Push API (config, subscribe, unsubscribe) and the admin test reminder

**Files:**
- Create: `src/routes/push.js`
- Modify: `src/db.js` (append), `src/validate.js`, `src/push.js`, `src/routes/admin.js`, `src/worker.js`, `test/admin.test.js`
- Test: `test/push.test.js` (append)

**Interfaces:**
- Consumes: `isValidTimeZone` (Task 1); `pushConfigured`, `PUSH_UNAVAILABLE`, `deliver`, `listSubscriptions`, `deleteSubscription` (Task 2); `json`, `fail`, `readJson` (`src/http.js`); `requireAdmin` (existing, in `src/routes/admin.js`).
- Produces:
  - `src/db.js`:
    - `upsertSubscription(db, { endpoint, device_id, p256dh, auth, timezone }) → Promise<void>`. It keeps `last_sent` and `created_at`.
    - `subscriptionExists(db, endpoint) → Promise<boolean>`
    - `countSubscriptions(db) → Promise<number>`
  - `src/validate.js`:
    - `isPushEndpoint(value) → boolean`
    - `parseSubscription(body) → { error: string } | { value: { endpoint, device_id, timezone, p256dh, auth } }`
  - `src/push.js`: `sendTestReminder(env, deviceId, now = Date.now()) → Promise<{ sent, failed, removed }>`
  - `src/routes/push.js`: `pushRoutes` (array), `MAX_SUBSCRIPTIONS = 500`
  - HTTP:
    - `GET /api/push/config` → `200 { publicKey }` or `503 { error }`
    - `POST /api/push/subscribe` takes `{ device_id, timezone, subscription: { endpoint, keys: { p256dh, auth } } }`. It returns `201 { ok: true }`, `400 { error }`, or `503 { error }` (when unconfigured, or at the cap for a new endpoint).
    - `POST /api/push/unsubscribe` takes `{ endpoint }`. It returns `200 { ok: true }` whether or not the endpoint was known, or `400` when `endpoint` is missing.
    - `POST /api/admin/push/test` takes `{ device_id }`. It returns `200 { sent, failed, removed }`, `401` without a session, `400` for a bad id, or `503` when unconfigured.

- [ ] **Step 1: Write the failing tests**

In `test/push.test.js`, replace the import line

```js
import { addSubscription, getSubscription } from './helpers.js';
```

with

```js
import { call, loginCookie, addSubscription, getSubscription } from './helpers.js';
```

and append to the end of `test/push.test.js`:

```js

const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const subscribeBody = (overrides = {}) => ({
  device_id: 'device-1',
  timezone: 'Asia/Tehran',
  subscription: { endpoint: FCM, keys: KEYS },
  ...overrides,
});
const unconfiguredEnv = () => ({ ...env, VAPID_PUBLIC_KEY: '', DB: env.DB });
const countRows = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n;

describe('GET /api/push/config', () => {
  it('returns the public key', async () => {
    const r = await call('/api/push/config');
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ publicKey: env.VAPID_PUBLIC_KEY });
  });

  it('answers 503 when push is not configured', async () => {
    const r = await call('/api/push/config', { env: unconfiguredEnv() });
    expect(r.status).toBe(503);
    expect(r.data.error).toBeTypeOf('string');
  });
});

describe('POST /api/push/subscribe', () => {
  it('stores a new subscription', async () => {
    const r = await call('/api/push/subscribe', { method: 'POST', body: subscribeBody({ device_id: ' device-1 ' }) });
    expect(r.status).toBe(201);
    expect(await getSubscription(FCM)).toMatchObject({
      endpoint: FCM, device_id: 'device-1', timezone: 'Asia/Tehran', p256dh: KEYS.p256dh, auth: KEYS.auth, last_sent: null,
    });
  });

  it('updates a known endpoint and keeps last_sent', async () => {
    await addSubscription({ endpoint: FCM, device_id: 'old-device', timezone: 'Europe/London', last_sent: '2026-10-13 10' });
    const r = await call('/api/push/subscribe', { method: 'POST', body: subscribeBody() });
    expect(r.status).toBe(201);
    expect(await getSubscription(FCM)).toMatchObject({ device_id: 'device-1', timezone: 'Asia/Tehran', last_sent: '2026-10-13 10' });
    expect(await countRows()).toBe(1);
  });

  it('accepts every known push service', async () => {
    for (const endpoint of [APPLE, MOZILLA, 'https://wns2-par02p.notify.windows.com/w/?token=abc']) {
      const r = await call('/api/push/subscribe', { method: 'POST', body: subscribeBody({ subscription: { endpoint, keys: KEYS } }) });
      expect(r.status, endpoint).toBe(201);
    }
    expect(await countRows()).toBe(3);
  });

  it('rejects invalid input', async () => {
    const withEndpoint = (endpoint) => ({ subscription: { endpoint, keys: KEYS } });
    const cases = [
      { timezone: 'Mars/Olympus' },
      { timezone: undefined },
      { device_id: '' },
      { device_id: 'x'.repeat(65) },
      withEndpoint('http://fcm.googleapis.com/fcm/send/a'),
      withEndpoint('https://evil.example/fcm/send/a'),
      withEndpoint('https://fcm.googleapis.com.evil.example/a'),
      withEndpoint('https://push.apple.com.evil.example/a'),
      withEndpoint('https://fcm.googleapis.com:8443/a'),
      withEndpoint('not a url'),
      { subscription: { endpoint: FCM } },
      { subscription: { endpoint: FCM, keys: { p256dh: KEYS.p256dh, auth: '' } } },
      { subscription: { endpoint: FCM, keys: { p256dh: 'a+b/c', auth: KEYS.auth } } },
      { subscription: { endpoint: FCM, keys: { p256dh: 'x'.repeat(201), auth: KEYS.auth } } },
    ];
    for (const override of cases) {
      const r = await call('/api/push/subscribe', { method: 'POST', body: subscribeBody(override) });
      expect(r.status, JSON.stringify(override)).toBe(400);
      expect(r.data.error).toBeTypeOf('string');
    }
    expect((await call('/api/push/subscribe', { method: 'POST', raw: 'nope' })).status).toBe(400);
    expect(await countRows()).toBe(0);
  });

  it('answers 503 when push is not configured', async () => {
    const r = await call('/api/push/subscribe', { method: 'POST', body: subscribeBody(), env: unconfiguredEnv() });
    expect(r.status).toBe(503);
    expect(await countRows()).toBe(0);
  });

  it('refuses new endpoints beyond 500 subscriptions but still updates known ones', async () => {
    await env.DB.prepare(`
      WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 500)
      INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, timezone, last_sent, created_at)
      SELECT 'https://fcm.googleapis.com/fcm/send/filler-' || i, 'filler', 'k', 'a', 'UTC', NULL, '2026-10-01T00:00:00.000Z' FROM n`).run();
    expect(await countRows()).toBe(500);

    expect((await call('/api/push/subscribe', { method: 'POST', body: subscribeBody() })).status).toBe(503);
    const known = subscribeBody({ subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/filler-7', keys: KEYS } });
    expect((await call('/api/push/subscribe', { method: 'POST', body: known })).status).toBe(201);
    expect(await countRows()).toBe(500);
  });
});

describe('POST /api/push/unsubscribe', () => {
  it('removes the subscription, and succeeds for unknown endpoints too', async () => {
    await addSubscription({ endpoint: FCM });
    expect((await call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: FCM } })).status).toBe(200);
    expect(await getSubscription(FCM)).toBeNull();
    expect((await call('/api/push/unsubscribe', { method: 'POST', body: { endpoint: FCM } })).status).toBe(200);
  });

  it('rejects a missing endpoint', async () => {
    expect((await call('/api/push/unsubscribe', { method: 'POST', body: {} })).status).toBe(400);
  });
});

describe('POST /api/admin/push/test', () => {
  let fetchSpy;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 201 }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('needs an admin session', async () => {
    const r = await call('/api/admin/push/test', { method: 'POST', body: { device_id: 'device-1' } });
    expect(r.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends one reminder to each of that device's subscriptions only, without touching last_sent", async () => {
    await addSubscription({ endpoint: FCM, device_id: 'device-1' });
    await addSubscription({ endpoint: APPLE, device_id: 'device-1', last_sent: '2026-10-13 10' });
    await addSubscription({ endpoint: MOZILLA, device_id: 'device-2' });
    const cookie = await loginCookie();

    const r = await call('/api/admin/push/test', { method: 'POST', cookie, body: { device_id: 'device-1' } });
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ sent: 2, failed: 0, removed: 0 });
    expect(fetchSpy.mock.calls.map(([url]) => url).sort()).toEqual([APPLE, FCM].sort());
    expect((await getSubscription(FCM)).last_sent).toBeNull();
    expect((await getSubscription(APPLE)).last_sent).toBe('2026-10-13 10');
  });

  it('reports zero for a device without reminders and validates the device id', async () => {
    const cookie = await loginCookie();
    expect((await call('/api/admin/push/test', { method: 'POST', cookie, body: { device_id: 'nobody' } })).data)
      .toEqual({ sent: 0, failed: 0, removed: 0 });
    expect((await call('/api/admin/push/test', { method: 'POST', cookie, body: {} })).status).toBe(400);
    expect((await call('/api/admin/push/test', { method: 'POST', cookie, body: { device_id: 'x' }, env: unconfiguredEnv() })).status).toBe(503);
  });
});
```

In `test/admin.test.js`, replace

```js
  ['GET', '/api/admin/answers'],
];
```

with

```js
  ['GET', '/api/admin/answers'],
  ['POST', '/api/admin/push/test'],
];
```

- [ ] **Step 2: Run the tests to check they fail**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: FAIL. The new route tests get `404` where they expect 200/201/400/401/503, and `admin auth > rejects every admin route without a session` reports `POST /api/admin/push/test` as 404. The 52 tests from before still pass.

- [ ] **Step 3: Add the subscribe queries to `src/db.js`**

Append to the end of `src/db.js`:

```js

// Insert, or update an endpoint seen before. last_sent and created_at are kept, so a re-subscribe never repeats a reminder.
export async function upsertSubscription(db, s) {
  await db
    .prepare(`INSERT INTO push_subscriptions (endpoint, device_id, p256dh, auth, timezone, last_sent, created_at)
              VALUES (?, ?, ?, ?, ?, NULL, ?)
              ON CONFLICT (endpoint) DO UPDATE SET
                device_id = excluded.device_id, p256dh = excluded.p256dh, auth = excluded.auth, timezone = excluded.timezone`)
    .bind(s.endpoint, s.device_id, s.p256dh, s.auth, s.timezone, new Date().toISOString())
    .run();
}

export async function subscriptionExists(db, endpoint) {
  return (await db.prepare('SELECT 1 FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first()) !== null;
}

export async function countSubscriptions(db) {
  return (await db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n;
}
```

- [ ] **Step 4: Add subscription validation to `src/validate.js`**

Replace the first line

```js
import { fill, visibleFollowUps } from '../public/shared/questions.js';
```

with

```js
import { fill, visibleFollowUps } from '../public/shared/questions.js';
import { isValidTimeZone } from './schedule.js';
```

and append to the end of `src/validate.js`:

```js

// The cron POSTs to every stored endpoint, so only the browsers' real push services are accepted.
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'];
const PUSH_HOST_SUFFIXES = ['.push.apple.com', '.notify.windows.com'];
const MAX_ENDPOINT = 1000;
const MAX_KEY = 200;

export function isPushEndpoint(value) {
  if (typeof value !== 'string' || value.length > MAX_ENDPOINT) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return PUSH_HOSTS.includes(url.hostname) || PUSH_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
}

const isKey = (value) => typeof value === 'string' && value.length <= MAX_KEY && /^[\w-]+={0,2}$/.test(value);

// Validates POST /api/push/subscribe: { device_id, timezone, subscription: { endpoint, keys: { p256dh, auth } } }.
export function parseSubscription(body) {
  if (!body) return { error: 'درخواست نامعتبره.' };
  const deviceId = clean(body.device_id);
  if (!deviceId || deviceId.length > 64) return { error: 'شناسه دستگاه نامعتبره.' };
  if (!isValidTimeZone(body.timezone)) return { error: 'منطقه‌ی زمانی نامعتبره.' };
  const subscription = body.subscription;
  if (!isPushEndpoint(subscription?.endpoint)) return { error: 'آدرس اعلان نامعتبره.' };
  const { p256dh, auth } = subscription.keys ?? {};
  if (!isKey(p256dh) || !isKey(auth)) return { error: 'کلیدهای اعلان نامعتبرن.' };
  return { value: { endpoint: subscription.endpoint, device_id: deviceId, timezone: body.timezone, p256dh, auth } };
}
```

- [ ] **Step 5: Add `sendTestReminder` to `src/push.js`**

Replace

```js
let warnedUnconfigured = false;
```

with

```js
// The admin's "test reminder": one push to each of the device's subscriptions now. last_sent is not touched,
// so the scheduled reminders still go out.
export async function sendTestReminder(env, deviceId, now = Date.now()) {
  const subs = await listSubscriptions(env.DB, { deviceId });
  return deliver(env, subs.map((sub) => ({ sub, slot: null })), now);
}

let warnedUnconfigured = false;
```

- [ ] **Step 6: Create `src/routes/push.js`**

```js
import { json, fail, readJson } from '../http.js';
import { parseSubscription } from '../validate.js';
import { upsertSubscription, subscriptionExists, countSubscriptions, deleteSubscription } from '../db.js';
import { pushConfigured, PUSH_UNAVAILABLE } from '../push.js';

// Subscribing is unauthenticated, so the table is capped to bound abuse. Updating a known endpoint is always allowed.
export const MAX_SUBSCRIPTIONS = 500;

const requireConfigured = async ({ env }) => (pushConfigured(env) ? null : fail(503, PUSH_UNAVAILABLE));

export const pushRoutes = [
  { method: 'GET', pattern: /^\/api\/push\/config$/, guard: requireConfigured, handler: config },
  { method: 'POST', pattern: /^\/api\/push\/subscribe$/, guard: requireConfigured, handler: subscribe },
  // Unsubscribing only deletes, so it works even while push is not configured.
  { method: 'POST', pattern: /^\/api\/push\/unsubscribe$/, handler: unsubscribe },
];

async function config({ env }) {
  return json({ publicKey: env.VAPID_PUBLIC_KEY });
}

async function subscribe({ request, env }) {
  const input = parseSubscription(await readJson(request));
  if (input.error) return fail(400, input.error);
  const known = await subscriptionExists(env.DB, input.value.endpoint);
  if (!known && (await countSubscriptions(env.DB)) >= MAX_SUBSCRIPTIONS) {
    return fail(503, 'الان نمی‌شه یادآوری جدید روشن کرد. بعداً دوباره امتحان کن.');
  }
  await upsertSubscription(env.DB, input.value);
  return json({ ok: true }, 201);
}

async function unsubscribe({ request, env }) {
  const body = await readJson(request);
  if (typeof body?.endpoint !== 'string' || !body.endpoint) return fail(400, 'آدرس اعلان نامعتبره.');
  await deleteSubscription(env.DB, body.endpoint);
  return json({ ok: true });
}
```

- [ ] **Step 7: Register the routes in `src/worker.js`**

Replace

```js
import { adminRoutes } from './routes/admin.js';
```

with

```js
import { pushRoutes } from './routes/push.js';
import { adminRoutes } from './routes/admin.js';
```

and replace

```js
const routes = [...publicRoutes, ...adminRoutes];
```

with

```js
const routes = [...publicRoutes, ...pushRoutes, ...adminRoutes];
```

- [ ] **Step 8: Add the admin test route to `src/routes/admin.js`**

Replace

```js
import { listQuestions, createQuestion, updateQuestion, deleteQuestion, listAnswers, listPeople } from '../db.js';
```

with

```js
import { listQuestions, createQuestion, updateQuestion, deleteQuestion, listAnswers, listPeople } from '../db.js';
import { pushConfigured, sendTestReminder, PUSH_UNAVAILABLE } from '../push.js';
```

replace

```js
  { method: 'GET', pattern: /^\/api\/admin\/answers$/, guard: requireAdmin, handler: getAnswers },
];
```

with

```js
  { method: 'GET', pattern: /^\/api\/admin\/answers$/, guard: requireAdmin, handler: getAnswers },
  { method: 'POST', pattern: /^\/api\/admin\/push\/test$/, guard: requireAdmin, handler: testPush },
];
```

and append to the end of `src/routes/admin.js`:

```js

async function testPush({ request, env }) {
  if (!pushConfigured(env)) return fail(503, PUSH_UNAVAILABLE);
  const body = await readJson(request);
  const deviceId = typeof body?.device_id === 'string' ? body.device_id.trim() : '';
  if (!deviceId || deviceId.length > 64) return fail(400, 'شناسه دستگاه نامعتبره.');
  return json(await sendTestReminder(env, deviceId));
}
```

- [ ] **Step 9: Run the tests**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: **65 passed**, 0 failed.

- [ ] **Step 10: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add src/routes/push.js src/db.js src/validate.js src/push.js src/routes/admin.js src/worker.js test/push.test.js test/admin.test.js
git commit -m "feat: push subscribe and unsubscribe API and admin test reminder

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Service worker shows the reminder and opens a new question

**Files:**
- Modify: `public/sw.js`

**Interfaces:**
- Consumes: payload-less pushes from Task 2.
- Produces: a notification with the exact options from Global Constraints. On click it sends the window message `{ type: 'new-question' }` (consumed by Task 5) or opens `/?new=1`. `CACHE = 'qotd-v3'`.

Service workers and push can't be exercised in the in-app browser, so this task is verified with a Node harness that loads `public/sw.js` against stubbed `self`/`clients`. The real push is tested on the owner's phones after deploy.

- [ ] **Step 1: Bump the cache name**

In `public/sw.js`, replace

```js
const CACHE = 'qotd-v2';
```

with

```js
const CACHE = 'qotd-v3';
```

- [ ] **Step 2: Add the push and click handlers**

Append to the end of `public/sw.js`:

```js

// Daily reminder. The push carries no payload; the text is fixed here.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('سوال روز', {
    body: 'سوال امروز رو پاسخ دادی؟',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: 'qotd-reminder',
    lang: 'fa',
    dir: 'rtl',
    data: { url: '/?new=1' },
  }));
});

// Tapping the reminder brings the app forward with a new question: reuse an open app window, else open one.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = windows.find((client) => {
      const url = new URL(client.url);
      return url.origin === location.origin && !url.pathname.startsWith('/admin');
    });
    if (app) {
      app.postMessage({ type: 'new-question' });
      await app.focus();
      return;
    }
    await self.clients.openWindow(event.notification.data?.url ?? '/?new=1');
  })());
});
```

- [ ] **Step 3: Check the handlers with a Node harness**

```bash
cd /Users/imansaraei/code/qotd && node --check public/sw.js && node --input-type=module <<'EOF'
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const listeners = {};
const shown = [];
const log = [];
const windows = [];
const self = {
  addEventListener: (type, fn) => { listeners[type] = fn; },
  registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
  clients: { matchAll: async () => windows, openWindow: async (url) => { log.push(['open', url]); }, claim: async () => {} },
  skipWaiting: () => {},
};
const origin = 'https://relosdraft.imansaraei.com';
vm.runInContext(readFileSync('public/sw.js', 'utf8'), vm.createContext({ self, location: new URL(`${origin}/`), caches: {}, fetch, URL, console }));

async function dispatch(type, event) {
  let pending;
  listeners[type]({ ...event, waitUntil: (promise) => { pending = promise; } });
  await pending;
}

const notification = { data: { url: '/?new=1' }, close: () => log.push(['close']) };
await dispatch('push', {});
await dispatch('notificationclick', { notification });
windows.push({ url: `${origin}/admin`, focus: async () => log.push(['focus admin']), postMessage: () => log.push(['message admin']) });
windows.push({ url: `${origin}/`, focus: async () => log.push(['focus']), postMessage: (m) => log.push(['message', m]) });
await dispatch('notificationclick', { notification });
console.log(JSON.stringify(shown));
console.log(JSON.stringify(log));
EOF
```

Expected output (exactly two lines):

```
[{"title":"سوال روز","options":{"body":"سوال امروز رو پاسخ دادی؟","icon":"/icons/icon-192.png","badge":"/icons/icon-192.png","tag":"qotd-reminder","lang":"fa","dir":"rtl","data":{"url":"/?new=1"}}}]
[["close"],["open","/?new=1"],["close"],["message",{"type":"new-question"}],["focus"]]
```

So: with no window it opens `/?new=1`, the admin window is skipped, and the app window gets the message and is focused.

- [ ] **Step 4: Run the tests (unchanged, as a guard)**

Run: `cd /Users/imansaraei/code/qotd && npm test`
Expected: 65 passed.

- [ ] **Step 5: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add public/sw.js
git commit -m "feat: service worker shows the daily reminder and opens a new question

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: User app: reminder opt-in, settings switch, fresh question on return

**Files:**
- Create: `public/reminders.js`
- Modify: `public/app.js` (replace the whole file), `public/sw.js` (SHELL), `public/styles.css` (append)

**Interfaces:**
- Consumes: `GET /api/push/config`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe` (Task 3); the `{ type: 'new-question' }` message and `/?new=1` (Task 4); `h`, `api`, `OfflineError` (`public/ui.js`).
- Produces: `public/reminders.js` exports:
  - `reminderSupport() → 'supported' | 'ios-needs-install' | 'unsupported'`
  - `notificationPermission() → 'default' | 'granted' | 'denied'`
  - `isSubscribed() → Promise<boolean>`
  - `enableReminders(deviceId) → Promise<void>`, which throws `Error` with a Persian message. Call it only from a tap.
  - `disableReminders() → Promise<void>`
  - `refreshSubscription(deviceId) → Promise<void>`
  
  It also adds the localStorage key `qotd.reminderAsked`.

- [ ] **Step 1: Create `public/reminders.js`**

```js
// Web Push plumbing for the daily reminders (browser only). The server decides when to send; see src/push.js.
import { api } from './ui.js';

// iPhone/iPad Safari has no PushManager outside a Home Screen app, so those users are told to install first.
export function reminderSupport() {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'supported';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return ios && !standalone ? 'ios-needs-install' : 'unsupported';
}

export const notificationPermission = () => ('Notification' in window ? Notification.permission : 'default');

function fromBase64url(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

const ENABLE_FAILED = 'روشن کردن یادآوری نشد. دوباره امتحان کن.';
const READY_TIMEOUT_MS = 10 * 1000;

// navigator.serviceWorker.ready never settles if the service worker failed to install, so give up after a while.
function readyRegistration() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error(ENABLE_FAILED)), READY_TIMEOUT_MS)),
  ]);
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function saveSubscription(deviceId, subscription) {
  return api('/api/push/subscribe', {
    method: 'POST',
    body: { device_id: deviceId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, subscription: subscription.toJSON() },
  });
}

export async function isSubscribed() {
  if (reminderSupport() !== 'supported') return false;
  return (await currentSubscription()) !== null;
}

// Call straight from a tap: iOS shows the permission prompt only for a user gesture, so nothing is awaited before it.
export async function enableReminders(deviceId) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('بدون اجازه‌ی اعلان نمی‌شه یادآوری فرستاد.');
  const { publicKey } = await api('/api/push/config');
  const registration = await readyRegistration();
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    try {
      subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64url(publicKey) });
    } catch {
      throw new Error(ENABLE_FAILED);
    }
  }
  await saveSubscription(deviceId, subscription);
}

// The browser subscription goes first; if telling the server fails, its next push gets 410 and the row is deleted then.
export async function disableReminders() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint } }).catch(() => {});
}

// Re-sends an existing subscription on start-up so the server has this device's current time zone.
export async function refreshSubscription(deviceId) {
  if (reminderSupport() !== 'supported' || notificationPermission() !== 'granted') return;
  const subscription = await currentSubscription();
  if (subscription) await saveSubscription(deviceId, subscription);
}
```

- [ ] **Step 2: Replace `public/app.js` with the full new version**

The changes compared with the current file:
- Import `reminders.js`. Add `REMINDER_ASKED_KEY`, `RESUME_AFTER_MS`, `hasProfile()` and `view`.
- Set `view` in every screen function.
- Add `reminderCard()` to the done screen and `reminderSettings()` to the settings screen.
- Add `hasDraft()` / `mayReplaceOnResume()`, the `visibilitychange` and service-worker `message` listeners, a `refreshSubscription` call after the service worker registers, and the `?new=1` clean-up.
- Everything else is unchanged.

```js
import { h, api, faDigits, faDate, OfflineError } from './ui.js';
import { fill, visibleFollowUps } from './shared/questions.js';
import { reminderSupport, notificationPermission, isSubscribed, enableReminders, disableReminders, refreshSubscription } from './reminders.js';

const root = document.getElementById('app');
const PROFILE_KEY = 'qotd.profile';
const LAST_QUESTION_KEY = 'qotd.lastQuestion';
const REMINDER_ASKED_KEY = 'qotd.reminderAsked';
// Coming back to the app after at least this long shows a new question.
const RESUME_AFTER_MS = 60 * 1000;

// localStorage can throw (private mode, blocked storage); the app still works for this visit.
const storage = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* keep going in memory */ }
  },
};

let profile = storage.get(PROFILE_KEY);
const hasProfile = () => Boolean(profile?.deviceId && profile.name && profile.partner);

// Incremented on every screen change; async loaders ignore their result if the user has moved on.
let navigation = 0;

// True while an answer is being sent; every button on the screen is disabled so navigation can't drop the result.
let submitting = false;

// What is on screen ('setup' | 'loading' | 'question' | 'done' | 'history' | 'error'); 'question' also holds its state.
let view = { name: 'setup' };

function header() {
  return h('header', { class: 'bar' },
    h('h1', {}, 'سوال روز'),
    profile && h('nav', {},
      h('button', { class: 'icon', 'aria-label': 'جواب‌های من', onclick: showHistory }, '🗂'),
      h('button', { class: 'icon', 'aria-label': 'تنظیمات', onclick: () => showSetup(true) }, '⚙︎')));
}

function screen(...children) {
  navigation++;
  root.replaceChildren(header(), h('main', { class: 'screen' }, ...children));
  // replaceChildren drops focus to <body>; move it to the first focus target of the new screen.
  document.querySelector('[data-focus]')?.focus();
}

function showError(err, retry) {
  view = { name: 'error' };
  screen(h('div', { class: 'card' },
    h('p', { tabindex: '-1', 'data-focus': true }, err instanceof OfflineError ? 'اینترنت وصل نیست. وقتی وصل شدی دوباره امتحان کن.' : err.message),
    h('button', { class: 'primary', onclick: retry }, 'دوباره')));
}

function showSetup(editing = false) {
  const name = h('input', { id: 'name', required: true, maxlength: 40, autocomplete: 'given-name', value: profile?.name ?? '' });
  const partner = h('input', { id: 'partner', required: true, maxlength: 40, value: profile?.partner ?? '' });
  const error = h('p', { class: 'error', role: 'alert' });
  view = { name: 'setup' };
  screen(h('form', {
    class: 'card',
    onsubmit: (event) => {
      event.preventDefault();
      const next = { deviceId: profile?.deviceId ?? crypto.randomUUID(), name: name.value.trim(), partner: partner.value.trim() };
      if (!next.name || !next.partner) {
        error.textContent = 'هر دو اسم لازمه.';
        return;
      }
      profile = next;
      storage.set(PROFILE_KEY, profile);
      showQuestion();
    },
  },
    h('p', { class: 'lead', tabindex: '-1', 'data-focus': true }, editing ? 'اسم‌ها رو عوض کن' : 'سلام! قبل از شروع بگو:'),
    h('label', { for: 'name' }, 'اسم تو'), name,
    h('label', { for: 'partner' }, 'اسم پارتنرت'), partner,
    error,
    h('button', { class: 'primary', type: 'submit' }, editing ? 'ذخیره' : 'شروع'),
    editing && h('button', { class: 'ghost', type: 'button', onclick: showQuestion }, 'انصراف')),
  editing && reminderSettings());
}

async function showQuestion() {
  view = { name: 'loading' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال آوردن سوال…'));
  const token = navigation;
  try {
    const last = storage.get(LAST_QUESTION_KEY);
    const { question } = await api(`/api/question${last ? `?exclude=${last}` : ''}`);
    if (token !== navigation) return;
    storage.set(LAST_QUESTION_KEY, question.id);
    ask({ question, step: 0, main: '', followUps: {} });
  } catch (err) {
    if (token === navigation) showError(err, showQuestion);
  }
}

// Step 0 is the main question; later steps are the follow-ups visible for the current main answer.
// Before a scale question is answered, '0' makes every follow-up count, so the dots show the maximum.
function steps(state) {
  const followUps = visibleFollowUps(state.question.follow_ups, state.main || '0');
  return [
    { text: state.question.text, scale: state.question.answer_type === 'scale' },
    ...followUps.map((f) => ({ id: f.id, text: f.text, scale: false })),
  ];
}

function ask(state) {
  const all = steps(state);
  const step = all[state.step];
  const isLast = state.step === all.length - 1;
  const value = () => (state.step === 0 ? state.main : state.followUps[step.id] ?? '');
  const setValue = (v) => { if (state.step === 0) state.main = v; else state.followUps[step.id] = v; };
  const error = h('p', { class: 'error', role: 'alert' });

  const input = step.scale
    ? h('div', { class: 'scale', role: 'group', 'aria-label': 'امتیاز' },
      [1, 2, 3, 4, 5].map((n) => {
        const selected = value() === String(n);
        return h('button', {
          type: 'button', 'aria-pressed': String(selected), class: selected ? 'selected' : null,
          onclick: () => { setValue(String(n)); ask(state); document.querySelector('.scale .selected')?.focus(); },
        }, faDigits(n));
      }))
    : h('textarea', {
      rows: 5, maxlength: 2000, placeholder: 'جوابت رو اینجا بنویس…', 'aria-label': 'جواب', value: value(),
      oninput: (event) => setValue(event.target.value),
    });

  const next = h('button', {
    class: 'primary',
    onclick: () => {
      if (!value().trim()) {
        error.textContent = 'اول جواب بده 🙂';
        return;
      }
      if (isLast) submit(state, next, error);
      else ask({ ...state, step: state.step + 1 });
    },
  }, isLast ? 'ثبت' : 'بعدی');

  view = { name: 'question', state };
  screen(h('section', { class: 'card' },
    all.length > 1 && h('div', { class: 'dots', 'aria-hidden': 'true' }, all.map((_, i) => h('span', { class: i <= state.step ? 'on' : null }))),
    h('p', { class: 'question', tabindex: '-1', 'data-focus': !!step.scale || null }, fill(step.text, profile)),
    input,
    error,
    h('div', { class: 'actions' },
      next,
      state.step > 0 && h('button', { class: 'ghost', onclick: () => ask({ ...state, step: state.step - 1 }) }, 'قبلی'),
      state.step === 0 && h('button', { class: 'ghost', onclick: showQuestion }, 'یه سوال دیگه'))));
  if (!step.scale) input.focus();
}

function setBusy(busy) {
  submitting = busy;
  for (const button of root.querySelectorAll('button')) button.disabled = busy;
}

async function submit(state, button, error) {
  setBusy(true);
  const token = navigation;
  try {
    await api('/api/answers', {
      method: 'POST',
      body: {
        device_id: profile.deviceId,
        user_name: profile.name,
        partner_name: profile.partner,
        question_id: state.question.id,
        answer: state.main.trim(),
        follow_ups: steps(state).slice(1).map((s) => ({ id: s.id, answer: (state.followUps[s.id] ?? '').trim() })),
      },
    });
    submitting = false;
    if (token === navigation) showDone();
  } catch (err) {
    if (token !== navigation) return;
    setBusy(false);
    if (err.status === 409) {
      error.replaceChildren(err.message, ' ', h('button', { class: 'primary', type: 'button', onclick: showQuestion }, 'یه سوال دیگه'));
    } else {
      error.textContent = err instanceof OfflineError ? 'اینترنت وصل نیست. جوابت پاک نشده، دوباره بزن.' : err.message;
    }
  }
}

function showDone() {
  view = { name: 'done' };
  screen(h('section', { class: 'card center' },
    h('p', { class: 'question', tabindex: '-1', 'data-focus': true }, 'ممنون! جوابت ثبت شد 💛'),
    h('div', { class: 'actions' },
      h('button', { class: 'primary', onclick: showQuestion }, 'یه سوال دیگه'),
      h('button', { onclick: showHistory }, 'جواب‌های من'))),
  reminderCard());
}

const INSTALL_HINT = 'برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن';

// Asked once, on the done screen: either answer (or seeing the install hint) sets qotd.reminderAsked.
function reminderCard() {
  if (storage.get(REMINDER_ASKED_KEY)) return null;
  const support = reminderSupport();
  if (support === 'ios-needs-install') {
    storage.set(REMINDER_ASKED_KEY, true);
    return h('section', { class: 'card' }, h('p', { class: 'lead' }, INSTALL_HINT));
  }
  if (support !== 'supported' || notificationPermission() !== 'default') return null;

  const message = h('p', { class: 'error', role: 'alert' });
  const yes = h('button', {
    class: 'primary',
    onclick: async () => {
      storage.set(REMINDER_ASKED_KEY, true);
      yes.disabled = no.disabled = true;
      message.textContent = '';
      try {
        await enableReminders(profile.deviceId);
        card.replaceChildren(h('p', { class: 'lead', role: 'status' }, 'یادآوری روشن شد ✓ هر روز ساعت ۱۰ صبح و ۱۰ شب.'));
      } catch (err) {
        message.textContent = err.message;
        yes.disabled = no.disabled = false;
      }
    },
  }, 'آره');
  const no = h('button', { class: 'ghost', onclick: () => { storage.set(REMINDER_ASKED_KEY, true); card.remove(); } }, 'نه، ممنون');
  const card = h('section', { class: 'card' },
    h('p', { class: 'lead' }, 'یادآوری روزانه بفرستم؟ (۱۰ صبح و ۱۰ شب)'),
    message,
    h('div', { class: 'actions' }, yes, no));
  return card;
}

// The reminder switch on the settings screen.
function reminderSettings() {
  const support = reminderSupport();
  if (support === 'unsupported') return null;
  if (support === 'ios-needs-install') return h('section', { class: 'card' }, h('p', { class: 'muted' }, INSTALL_HINT));

  const toggle = h('input', { type: 'checkbox', role: 'switch', id: 'reminders', disabled: true });
  const hint = h('p', { class: 'hint' });
  const message = h('p', { class: 'error', role: 'alert' });
  const blocked = () => {
    if (notificationPermission() !== 'denied') return false;
    toggle.checked = false;
    toggle.disabled = true;
    hint.textContent = 'اجازه‌ی اعلان رو از تنظیمات گوشی بده';
    return true;
  };

  toggle.addEventListener('change', async () => {
    const on = toggle.checked;
    toggle.disabled = true;
    message.textContent = '';
    try {
      if (on) await enableReminders(profile.deviceId);
      else await disableReminders();
    } catch (err) {
      toggle.checked = !on;
      message.textContent = err.message;
    }
    if (!blocked()) toggle.disabled = false;
  });

  if (!blocked()) {
    isSubscribed()
      .then((on) => { toggle.checked = on; })
      .catch(() => {})
      .finally(() => { toggle.disabled = false; });
  }

  return h('section', { class: 'card' },
    h('label', { class: 'check', for: 'reminders' }, toggle, 'یادآوری روزانه (۱۰ صبح و ۱۰ شب)'),
    hint,
    message);
}

async function showHistory() {
  view = { name: 'history' };
  screen(h('p', { class: 'muted', tabindex: '-1', 'data-focus': true }, 'در حال بارگذاری…'));
  const token = navigation;
  try {
    const { answers } = await api(`/api/answers/mine?device=${encodeURIComponent(profile.deviceId)}`);
    if (token !== navigation) return;
    screen(
      h('div', { class: 'row' }, h('h2', { tabindex: '-1', 'data-focus': true }, 'جواب‌های من'), h('button', { class: 'ghost', onclick: showQuestion }, 'برگشت')),
      answers.length === 0
        ? h('p', { class: 'muted' }, 'هنوز جوابی ثبت نکردی.')
        : answers.map((a) => h('article', { class: 'card answer' },
          h('time', { datetime: a.created_at }, faDate(a.created_at)),
          h('h3', {}, a.question_text),
          h('p', {}, faDigits(a.answer)),
          a.follow_ups.map((f) => h('div', { class: 'follow' }, h('h4', {}, f.question), h('p', {}, f.answer))))));
  } catch (err) {
    if (token === navigation) showError(err, showHistory);
  }
}

function hasDraft(state) {
  return state.main.trim() !== '' || Object.values(state.followUps).some((answer) => answer.trim() !== '');
}

// Coming back to the app shows a new question, unless that would throw away something typed or being edited.
function mayReplaceOnResume() {
  if (!hasProfile() || submitting || view.name === 'setup') return false;
  return !(view.name === 'question' && hasDraft(view.state));
}

let hiddenAt = null;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    hiddenAt = Date.now();
    return;
  }
  const away = hiddenAt === null ? 0 : Date.now() - hiddenAt;
  hiddenAt = null;
  if (away >= RESUME_AFTER_MS && mayReplaceOnResume()) showQuestion();
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js')
    .then(() => (hasProfile() ? refreshSubscription(profile.deviceId) : null))
    .catch(() => {});
  // The reminder was tapped while the app was open: the user asked for a new question, so any draft goes.
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'new-question' && hasProfile() && !submitting) showQuestion();
  });
}

if (hasProfile()) showQuestion();
else showSetup();

// Opened from a reminder: the start above already loads a new question; drop ?new=1 so a reload stays clean.
if (new URLSearchParams(location.search).has('new')) history.replaceState(null, '', '/');
```

- [ ] **Step 3: Cache `reminders.js` in the service worker shell**

In `public/sw.js`, replace

```js
  '/', '/app.js', '/ui.js', '/shared/questions.js', '/styles.css', '/manifest.webmanifest',
```

with

```js
  '/', '/app.js', '/ui.js', '/reminders.js', '/shared/questions.js', '/styles.css', '/manifest.webmanifest',
```

(`CACHE` is already `qotd-v3` from Task 4, and neither version has been deployed, so it stays `qotd-v3`.)

- [ ] **Step 4: Style the switch**

Append to the end of `public/styles.css`. It comes after `.check input { width: auto; }`, so it wins at equal specificity:

```css

/* Reminder switch (settings) */
input[role='switch'] {
  appearance: none;
  flex: none;
  position: relative;
  width: 52px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: var(--border);
  cursor: pointer;
  transition: background 0.2s;
}
input[role='switch']::before {
  content: '';
  position: absolute;
  inset-block-start: 3px;
  inset-inline-start: 3px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--card);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
  transition: inset-inline-start 0.2s;
}
input[role='switch']:checked { background: var(--accent); }
input[role='switch']:checked::before { inset-inline-start: 23px; }
input[role='switch']:disabled { opacity: 0.5; cursor: default; }
```

- [ ] **Step 5: Static checks and tests**

```bash
cd /Users/imansaraei/code/qotd
node --check public/reminders.js && node --check public/app.js && node --check public/sw.js && echo syntax-ok
npm test
```

Expected: `syntax-ok`, then 65 passed.

- [ ] **Step 6: Run the app locally with VAPID keys**

```bash
cd /Users/imansaraei/code/qotd
grep -q '^VAPID_PRIVATE_KEY=' .dev.vars || node scripts/make-vapid.mjs | tail -2 >> .dev.vars
npm run db:migrate:local
```

Start `npm run dev` in the background (Bash `run_in_background`). Then confirm with `curl -s http://localhost:8787/api/push/config` that it returns `{"publicKey":"B…"}`, and with `curl -s -o /dev/null -w '%{http_code}\n' http://localhost:8787/reminders.js` that it returns `200`.

- [ ] **Step 7: Verify the UI states in the built-in browser by stubbing**

The in-app browser registers no service worker (`navigator.serviceWorker.getRegistration()` resolves to `undefined`) and reports `Notification.permission === 'denied'`, so real push can't be exercised here. Each check below stubs the browser APIs from page JS (javascript tool) and then drives the UI. Real push is the owner's phone test after deploy.

1. **`?new=1` and start-up.** Run `localStorage.clear(); localStorage.setItem('qotd.profile', JSON.stringify({ deviceId: 'dev-test-1', name: 'مریم', partner: 'علی' })); location.href = '/?new=1';`. After it loads, `location.href` is `http://localhost:8787/` and a question is shown.
2. **Fresh question on return.** Run this, waiting for the question to load first:

   ```js
   const wait = (ms) => new Promise((r) => setTimeout(r, ms));
   const setVis = (s) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s }); document.dispatchEvent(new Event('visibilitychange')); };
   const realNow = Date.now;
   async function away(ms) { setVis('hidden'); const t = realNow(); Date.now = () => t + ms; setVis('visible'); Date.now = realNow; await wait(500); }
   const out = { start: localStorage.getItem('qotd.lastQuestion') };
   await away(30000); out.after30s = localStorage.getItem('qotd.lastQuestion');
   await away(61000); out.after61s = localStorage.getItem('qotd.lastQuestion');
   const ta = document.querySelector('textarea'); if (ta) { ta.value = 'پیش‌نویس'; ta.dispatchEvent(new Event('input')); }
   await away(61000); out.withDraft = localStorage.getItem('qotd.lastQuestion'); out.draft = document.querySelector('textarea')?.value;
   navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'new-question' } })); await wait(500);
   out.afterMessage = localStorage.getItem('qotd.lastQuestion'); out.textareaAfterMessage = document.querySelector('textarea')?.value;
   out
   ```

   Expected:
   - `after30s === start` (under 60 s, so the question stays).
   - `after61s !== start`.
   - `withDraft === after61s` and `draft === 'پیش‌نویس'`. This needs a text question; if a scale question is showing, tap a score instead of typing, and the same holds.
   - `afterMessage !== withDraft` and `textareaAfterMessage` is `''` or `undefined`.
   - Also open ⚙︎ and repeat `await away(61000)`: the settings form stays.
3. **Opt-in card, "yes" path.** Install the stubs, then answer the current question through to the done screen and tap «آره»:

   ```js
   const out = {};
   localStorage.removeItem('qotd.reminderAsked');
   let permission = 'default';
   Object.defineProperty(Notification, 'permission', { configurable: true, get: () => permission });
   Notification.requestPermission = async () => (permission = 'granted');
   let subscription = null;
   const fakeSubscription = {
     endpoint: 'https://fcm.googleapis.com/fcm/send/browser-check',
     unsubscribe: async () => { subscription = null; return true; },
     toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/browser-check', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } }),
   };
   const registration = { pushManager: {
     getSubscription: async () => subscription,
     subscribe: async (options) => { out.keyBytes = options.applicationServerKey.length; return (subscription = fakeSubscription); },
   } };
   Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve(registration) });
   navigator.serviceWorker.getRegistration = async () => registration;
   window.__qotdCheck = { out, get subscription() { return subscription; } };
   'stubbed'
   ```

   Expected:
   - The done screen shows a second card «یادآوری روزانه بفرستم؟ (۱۰ صبح و ۱۰ شب)» with «آره» and «نه، ممنون».
   - After «آره», the card reads «یادآوری روشن شد ✓ هر روز ساعت ۱۰ صبح و ۱۰ شب.».
   - `__qotdCheck.out.keyBytes === 65`.
   - `localStorage.getItem('qotd.reminderAsked') === 'true'`.
   - `npx wrangler d1 execute qotd --local --command "SELECT endpoint, device_id, timezone FROM push_subscriptions"` shows the `browser-check` row for `dev-test-1` with the browser's time zone.
   - Answering another question shows no card.
4. **Opt-in card, "no" path.** Run `localStorage.removeItem('qotd.reminderAsked')` and set the permission stub back to `'default'`. Answer a question, then tap «نه، ممنون». The card disappears and the flag is `'true'`.
5. **Settings switch.**
   - With the stubs from check 3 still installed (subscribed), open ⚙︎. A second card shows the switch «یادآوری روزانه (۱۰ صبح و ۱۰ شب)»: checked and enabled.
   - Click it. It turns unchecked, `__qotdCheck.subscription === null`, and the local D1 row is gone.
   - Click again. It turns checked and the row is back.
   - Take a screenshot at 375×812 in both light and dark mode and check the knob sits at the inline-start side when off and moves across when on. RTL: on means the knob is on the left.
6. **Permission denied.** Run `Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' })` and reopen ⚙︎. The switch is unchecked and disabled, with the hint «اجازه‌ی اعلان رو از تنظیمات گوشی بده».
7. **iPhone in Safari (not installed).** Run `delete window.PushManager; Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1' });` and reopen ⚙︎. The second card reads «برای یادآوری، اول برنامه رو به صفحه اصلی اضافه کن» and there is no switch. Then run `localStorage.removeItem('qotd.reminderAsked')` and answer a question: the done screen shows the same hint once, and the flag is set.
8. **Unsupported.** Reload, then run `delete window.PushManager` with the normal desktop user agent and open ⚙︎. There is no reminder card at all.
9. Check at 320 px width that nothing scrolls horizontally.

Reload the page between checks if the stubs get in each other's way. Fix anything that fails, then stop the dev server.

- [ ] **Step 8: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add public/reminders.js public/app.js public/sw.js public/styles.css
git commit -m "feat: reminder opt-in, settings switch and a fresh question on return

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Admin test reminder button and README

**Files:**
- Modify: `public/admin.js`, `README.md`

**Interfaces:**
- Consumes: `POST /api/admin/push/test` (Task 3); `localStorage['qotd.profile'].deviceId`, written by the user app on the same origin; `h`, `api`, `faDigits` (`public/ui.js`); `showLogin` (existing in `admin.js`).
- Produces: the «یادآوری آزمایشی برای این گوشی» button in the questions tab header, with a `role="status"` line below the header row.

- [ ] **Step 1: Add the button to `showQuestions` in `public/admin.js`**

Replace

```js
  const { questions } = await api('/api/admin/questions');
  if (token !== navigation) return;
  layout(
    h('div', { class: 'row' },
      h('h2', { tabindex: '-1', 'data-focus': true }, `سوال‌ها (${faDigits(questions.length)})`),
      h('button', { class: 'primary', onclick: () => editQuestion(null) }, 'سوال جدید')),
```

with

```js
  const { questions } = await api('/api/admin/questions');
  if (token !== navigation) return;
  const reminderStatus = h('p', { class: 'muted', role: 'status' });
  const reminderButton = h('button', { onclick: () => sendTestReminder(reminderButton, reminderStatus) }, 'یادآوری آزمایشی برای این گوشی');
  layout(
    h('div', { class: 'row' },
      h('h2', { tabindex: '-1', 'data-focus': true }, `سوال‌ها (${faDigits(questions.length)})`),
      h('div', { class: 'actions' },
        reminderButton,
        h('button', { class: 'primary', onclick: () => editQuestion(null) }, 'سوال جدید'))),
    reminderStatus,
```

- [ ] **Step 2: Add `sendTestReminder` to `public/admin.js`**

Replace

```js
function removeQuestion(q) {
```

with

```js
const NO_REMINDERS = 'این گوشی هنوز یادآوری رو روشن نکرده';

// Sends one reminder now to the user app on this same phone and browser (same origin, so its device id is readable here).
async function sendTestReminder(button, status) {
  let deviceId = null;
  try {
    deviceId = JSON.parse(localStorage.getItem('qotd.profile'))?.deviceId ?? null;
  } catch { /* storage blocked: treat as no profile */ }
  if (!deviceId) {
    status.textContent = NO_REMINDERS;
    return;
  }
  button.disabled = true;
  status.textContent = '';
  try {
    const { sent, failed } = await api('/api/admin/push/test', { method: 'POST', body: { device_id: deviceId } });
    if (sent === 0 && failed === 0) status.textContent = NO_REMINDERS;
    else status.textContent = `فرستاده شد: ${faDigits(sent)}${failed ? ` · ناموفق: ${faDigits(failed)}` : ''}`;
  } catch (err) {
    if (err.status === 401) showLogin('نشستت تموم شده، دوباره وارد شو.');
    else status.textContent = err.message;
  } finally {
    button.disabled = false;
  }
}

function removeQuestion(q) {
```

- [ ] **Step 3: Verify the admin button in the browser**

Run `node --check public/admin.js`, then start `npm run dev` in the background. Open `http://localhost:8787/admin` in the in-app browser and log in with `ADMIN_PASSWORD` from `.dev.vars`. On the questions tab:

1. Check the button appears next to «سوال جدید», and that the row wraps cleanly at 375 px.
2. Run `localStorage.removeItem('qotd.profile')` and click the button. The status reads «این گوشی هنوز یادآوری رو روشن نکرده», and no request is made (check the network panel).
3. Run this, then click the button. The status reads «فرستاده شد: ۲ · ناموفق: ۱», and `__sent` is `{"device_id":"dev-test-1"}`.

   ```js
   localStorage.setItem('qotd.profile', JSON.stringify({ deviceId: 'dev-test-1', name: 'مریم', partner: 'علی' }));
   const realFetch = window.fetch;
   window.fetch = async (url, init) => {
     if (url === '/api/admin/push/test') { window.__sent = init.body; return new Response(JSON.stringify(window.__reply), { status: 200, headers: { 'content-type': 'application/json' } }); }
     return realFetch(url, init);
   };
   window.__reply = { sent: 2, failed: 1, removed: 0 };
   ```

4. Set `window.__reply = { sent: 0, failed: 0, removed: 1 }` and click. The status reads «این گوشی هنوز یادآوری رو روشن نکرده».
5. Set `window.__reply = { sent: 1, failed: 0, removed: 0 }` and click. The status reads «فرستاده شد: ۱».
6. Reload so the real `fetch` is back and click. This is a real call to the local server: it returns a status line and never an uncaught error. If the `browser-check` row from Task 5 still exists, FCM answers 404/410 for the fake endpoint, the row is removed, and the status reads «این گوشی هنوز یادآوری رو روشن نکرده».

Stop the dev server.

- [ ] **Step 4: Update `README.md`**

Make these exact edits.

(a) Replace

```
- No runtime dependencies and no build step: plain HTML, CSS and JavaScript.
```

with

```
- No runtime dependencies and no build step: plain HTML, CSS and JavaScript.
- Optional daily reminders at 10:00 and 22:00 on each phone (Web Push).
```

(b) Replace

```
Run the tests with `npm test`. They run inside the Workers runtime against a
throwaway local D1.
```

with

```
Run the tests with `npm test`. They run inside the Workers runtime against a
throwaway local D1, with a fresh VAPID key pair generated for every run.

Daily reminders stay off locally until you add VAPID keys: run
`node scripts/make-vapid.mjs`, copy the two `.dev.vars` lines it prints to the
end of `.dev.vars`, and restart `npm run dev`. To run the reminder cron by hand,
start `npx wrangler dev --test-scheduled` and open
<http://localhost:8787/__scheduled>. It sends to every subscription whose local
time is 10:xx or 22:xx right now and that hasn't had that reminder yet.
```

(c) Replace

````
5. Deploy:
   ```bash
   npm run deploy
   ```
   The app is live at `https://qotd.<your-subdomain>.workers.dev`. To use your
   own domain, add a custom domain to the Worker in the Cloudflare dashboard.
````

with

````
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
````

(d) Replace

```
`migrations/`, run `npm run db:migrate:remote` first. When you change files in `public/`, bump the `CACHE` name in `public/sw.js` (e.g. `qotd-v2`) so installed apps pick up the new version.

Changing `SESSION_SECRET` logs the admin out everywhere.
```

with

````
`migrations/`, run `npm run db:migrate:remote` first. When you change files in `public/`, bump the `CACHE` name in `public/sw.js` (e.g. `qotd-v3` → `qotd-v4`) so installed apps pick up the new version.

Changing `SESSION_SECRET` logs the admin out everywhere. Changing the VAPID
keys turns everyone's reminders off; each person has to switch them on again in
settings.

### Adding daily reminders to an existing deployment

1. Run `node scripts/make-vapid.mjs`. Put the public key in `wrangler.toml`
   `[vars]` as `VAPID_PUBLIC_KEY`, then run
   `npx wrangler secret put VAPID_PRIVATE_KEY` and paste the private JWK.
2. `npm run db:migrate:remote` (applies `migrations/0002_push.sql`).
3. `npm run deploy` (also registers the 15-minute cron trigger).
````

(e) Replace

```
## Installing on a phone
```

with

```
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
  the Home Screen app keeps its own storage, separate from Safari, so the button
  in Safari can't find it. There, wait for the next 10:00 or 22:00 reminder.
- **How it works:** a Cloudflare cron runs every 15 minutes and sends a
  content-free Web Push through Apple's, Google's or Mozilla's push service
  (all free). The notification text lives in `public/sw.js`. At most 500 phones
  can subscribe.
- **If iPhones get nothing but Android does:** run `npx wrangler tail` around
  10:00 or 22:00 and look for `push failed web.push.apple.com …`. Apple may
  require encrypted payloads, which is a known follow-up.

## Installing on a phone
```

(f) Replace

```
- **Android (Chrome):** ⋮ menu → «Install app» / «Add to Home screen».
```

with

```
- **Android (Chrome):** ⋮ menu → «Install app» / «Add to Home screen».
- Daily reminders on iPhone only work in the Home Screen app (iOS 16.4+).
```

- [ ] **Step 5: Final verification**

```bash
cd /Users/imansaraei/code/qotd
npm test
grep -n "make-vapid\|VAPID_PRIVATE_KEY\|0002_push\|16.4\|__scheduled" README.md
git status --short
git diff main --stat
git grep -nE '"d":"[A-Za-z0-9_-]{20,}' -- ':!docs' || echo no-private-key
```

Expected:
- 65 passed.
- The grep shows the new README lines.
- `git status` shows only `public/admin.js` and `README.md` modified. There is no `.dev.vars`, `.wrangler/` or key material.
- `git diff main --stat` lists only the files in the File Map, plus this plan.
- The last command prints `no-private-key`, so no private JWK is in the tree.

- [ ] **Step 6: Commit**

```bash
cd /Users/imansaraei/code/qotd
git add public/admin.js README.md
git commit -m "feat: admin test reminder button; README for daily reminders

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Deployment needs the owner's Cloudflare login and secret, so it is not part of this plan. Hand over with the README's "Adding daily reminders to an existing deployment" section. After deploy, check first that a reminder reaches an iPhone running the Home Screen app (the spec's known risk), then Android, then the 10:00 reminder.
