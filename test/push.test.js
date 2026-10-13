import { env, createExecutionContext, createScheduledController, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { call, loginCookie, addSubscription, getSubscription } from './helpers.js';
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
    expect(init.body).toBe('');
    expect(init.headers).toMatchObject({ TTL: '14400', Urgency: 'high', 'Content-Length': '0' });
    expect(decodeJson(parseAuthorization(init.headers.Authorization).claims).aud).toBe('https://fcm.googleapis.com');

    expect((await getSubscription(FCM)).last_sent).toBe('2026-10-13 10');
    expect((await getSubscription(APPLE)).last_sent).toBeNull();
  });

  it('sends nothing, and never logs the secret, when the VAPID private key is malformed', async () => {
    await addSubscription({ endpoint: FCM, timezone: 'Asia/Tehran' });
    const logged = [];
    const record = (...args) => logged.push(args.map(String).join(' '));
    vi.spyOn(console, 'error').mockImplementation(record);
    vi.spyOn(console, 'warn').mockImplementation(record);

    const result = await sendDueReminders({ ...env, VAPID_PRIVATE_KEY: 'MHcCAQEEIBnotjson' }, TEHRAN_10);

    expect(result.sent).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(logged.join('\n')).toContain('VAPID_PRIVATE_KEY is not a valid JWK');
    expect(logged.join('\n')).not.toContain('MHcCAQ');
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
