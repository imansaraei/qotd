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

// Parses and imports the private key once per run. Returns null (logging only a fixed message: the parse error
// can quote part of the secret) when it is not a usable JWK.
export async function importVapidKey(env) {
  try {
    return await crypto.subtle.importKey(
      'jwk', JSON.parse(env.VAPID_PRIVATE_KEY), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  } catch {
    console.error('push: VAPID_PRIVATE_KEY is not a valid JWK');
    return null;
  }
}

// `vapid t=<ES256 JWT>, k=<public key>`. WebCrypto's ECDSA signature is already the raw r‖s (64 bytes) that JWS wants.
// Pass an already imported `key` to avoid importing it again.
export async function vapidAuthorization(endpoint, env, now = Date.now(), key = null) {
  const unsigned = `${encodeJson({ typ: 'JWT', alg: 'ES256' })}.${encodeJson({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + JWT_LIFETIME,
    sub: env.VAPID_SUBJECT,
  })}`;
  const signingKey = key ?? await importVapidKey(env);
  if (!signingKey) throw new Error('VAPID key unavailable');
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, signingKey, encoder.encode(unsigned));
  return `vapid t=${unsigned}.${base64url(signature)}, k=${env.VAPID_PUBLIC_KEY}`;
}

// Returns the push service's HTTP status. Redirects are not followed, so a push only ever reaches an allowed host.
export async function sendPush(subscription, env, now = Date.now(), authorization = null) {
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      Authorization: authorization ?? await vapidAuthorization(subscription.endpoint, env, now),
      TTL: PUSH_TTL,
      Urgency: 'high',
      'Content-Length': '0',
    },
    body: '',
  });
  await response.body?.cancel();
  return response.status;
}

// Sends to every item concurrently. 2xx records the slot (when there is one), 404/410 means the
// subscription is gone, anything else is logged and retried by the next cron run in the same hour.
async function deliver(env, items, now) {
  const tally = { sent: 0, failed: 0, removed: 0 };
  if (items.length === 0) return tally;
  const key = await importVapidKey(env);
  if (!key) return { ...tally, failed: items.length };
  // One signed JWT per push service (origin) per run, not one per device.
  const authorizations = new Map();
  const authorizationFor = (endpoint) => {
    const { origin } = new URL(endpoint);
    if (!authorizations.has(origin)) authorizations.set(origin, vapidAuthorization(endpoint, env, now, key));
    return authorizations.get(origin);
  };
  const results = await Promise.allSettled(items.map(async ({ sub }) => sendPush(sub, env, now, await authorizationFor(sub.endpoint))));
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
  for (const write of await Promise.allSettled(writes)) {
    if (write.status === 'rejected') console.error('push: database write failed');
  }
  return tally;
}

// The admin's "test reminder": one push to each of the device's subscriptions now. last_sent is not touched,
// so the scheduled reminders still go out.
export async function sendTestReminder(env, deviceId, now = Date.now()) {
  const subs = await listSubscriptions(env.DB, { deviceId });
  return deliver(env, subs.map((sub) => ({ sub, slot: null })), now);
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
