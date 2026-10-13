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
