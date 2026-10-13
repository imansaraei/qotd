import { env as testEnv, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import worker from '../src/worker.js';

// Calls the worker directly. `body` is sent as JSON; `raw` is sent as-is.
export async function call(path, { method = 'GET', body, raw, cookie, env = testEnv } = {}) {
  const headers = {};
  if (body !== undefined || raw !== undefined) headers['content-type'] = 'application/json';
  if (cookie) headers.cookie = cookie;
  const request = new Request(`https://qotd.test${path}`, {
    method,
    headers,
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const ctx = createExecutionContext();
  const response = await worker.fetch(request, env, ctx);
  await waitOnExecutionContext(ctx);
  return { status: response.status, headers: response.headers, data: await response.json() };
}

export async function addQuestion({ text, answer_type = 'text', active = 1, follow_ups = [] }) {
  const { id } = await testEnv.DB
    .prepare('INSERT INTO questions (text, answer_type, active, created_at) VALUES (?, ?, ?, ?) RETURNING id')
    .bind(text, answer_type, active, new Date().toISOString())
    .first();
  for (const [position, f] of follow_ups.entries()) {
    await testEnv.DB
      .prepare('INSERT INTO follow_ups (question_id, text, position, max_score) VALUES (?, ?, ?, ?)')
      .bind(id, f.text, position, f.max_score ?? null)
      .run();
  }
  return id;
}

export async function addAnswer({
  device_id = 'device-1', user_name, partner_name, question_text = 'سوال', answer = 'جواب',
  follow_ups = [], created_at = new Date().toISOString(),
}) {
  await testEnv.DB
    .prepare(`INSERT INTO answers (device_id, user_name, partner_name, question_id, question_text, answer, follow_ups, created_at)
              VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`)
    .bind(device_id, user_name, partner_name, question_text, answer, JSON.stringify(follow_ups), created_at)
    .run();
}

export async function loginCookie() {
  const r = await call('/api/admin/login', { method: 'POST', body: { password: 'test-password' } });
  return r.headers.get('set-cookie').split(';')[0];
}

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
