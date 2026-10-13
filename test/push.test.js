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
