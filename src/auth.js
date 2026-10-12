// Single shared admin password plus an HMAC-signed session cookie
// whose value is "<expiry-unix-seconds>.<signature>".

export const SESSION_COOKIE = 'qotd_admin';
const MAX_AGE = 30 * 24 * 3600;
const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const encoder = new TextEncoder();

async function sign(secret, data) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data)));
  return btoa(String.fromCharCode(...signature)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function sameString(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function checkPassword(given, expected, secret) {
  if (typeof given !== 'string' || !expected || !secret) return false;
  // Compare signatures rather than the raw strings so length and timing reveal nothing.
  return sameString(await sign(secret, given), await sign(secret, expected));
}

export async function createSessionCookie(secret, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + MAX_AGE);
  return `${SESSION_COOKIE}=${expires}.${await sign(secret, expires)}; ${ATTRIBUTES}; Max-Age=${MAX_AGE}`;
}

export const clearSessionCookie = `${SESSION_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;

export async function isAdmin(request, secret, now = Date.now()) {
  if (!secret) return false;
  const match = (request.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=(\\d+)\\.([\\w-]+)`));
  if (!match) return false;
  const [, expires, signature] = match;
  if (Number(expires) * 1000 < now) return false;
  return sameString(await sign(secret, expires), signature);
}
