// Single shared admin password plus HMAC-signed session and user cookies.

export const SESSION_COOKIE = 'qotd_admin';
export const USER_COOKIE = 'qotd_user';
const MAX_AGE = 30 * 24 * 3600;
const ATTRIBUTES = 'Path=/; HttpOnly; Secure; SameSite=Strict';
const INVITE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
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

export async function hashPassword(password, salt = crypto.randomUUID().replace(/-/g, '')) {
  const data = encoder.encode(`${salt}:${password}`);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hash = btoa(String.fromCharCode(...new Uint8Array(hashBuffer)));
  return `${salt}:${hash}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || !storedHash || !storedHash.includes(':')) return false;
  const [salt] = storedHash.split(':');
  const computed = await hashPassword(password, salt);
  return sameString(computed, storedHash);
}

export async function createSessionCookie(secret, userIdOrNow = 1, now = Date.now()) {
  let userId = 1;
  let currentNow = now;
  if (typeof userIdOrNow === 'number' && userIdOrNow > 1000000000) {
    currentNow = userIdOrNow;
    userId = 1;
  } else if (typeof userIdOrNow === 'number') {
    userId = userIdOrNow;
  }
  const expires = String(Math.floor(currentNow / 1000) + MAX_AGE);
  if (userId === 1) {
    return `${SESSION_COOKIE}=${expires}.${await sign(secret, expires)}; ${ATTRIBUTES}; Max-Age=${MAX_AGE}`;
  }
  const payload = `${userId}.${expires}`;
  return `${SESSION_COOKIE}=${payload}.${await sign(secret, payload)}; ${ATTRIBUTES}; Max-Age=${MAX_AGE}`;
}

export const clearSessionCookie = `${SESSION_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;

export async function getAdminSession(request, secret, now = Date.now()) {
  if (!secret) return null;
  const cookieHeader = request.headers.get('cookie') ?? '';
  const threePartMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=(\\d+)\\.(\\d+)\\.([\\w-]+)`));
  if (threePartMatch) {
    const [, userIdStr, expires, signature] = threePartMatch;
    if (Number(expires) * 1000 < now) return null;
    const expectedSig = await sign(secret, `${userIdStr}.${expires}`);
    if (!sameString(expectedSig, signature)) return null;
    return { userId: Number(userIdStr) };
  }
  const twoPartMatch = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=(\\d+)\\.([\\w-]+)`));
  if (twoPartMatch) {
    const [, expires, signature] = twoPartMatch;
    if (Number(expires) * 1000 < now) return null;
    const expectedSig = await sign(secret, expires);
    if (!sameString(expectedSig, signature)) return null;
    return { userId: 1 };
  }
  return null;
}

export async function isAdmin(request, secret, now = Date.now()) {
  const session = await getAdminSession(request, secret, now);
  return session !== null;
}

export async function createUserToken(personId, secret, now = Date.now()) {
  const expires = String(Math.floor(now / 1000) + MAX_AGE);
  const payload = `${personId}.${expires}`;
  return `${payload}.${await sign(secret, payload)}`;
}

export function createUserCookie(token) {
  return `${USER_COOKIE}=${token}; ${ATTRIBUTES}; Max-Age=${MAX_AGE}`;
}

export const clearUserCookie = `${USER_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`;

export async function verifyUserRequest(request, secret, now = Date.now()) {
  if (!secret) return null;
  let rawToken = null;
  const authHeader = request.headers.get('authorization') ?? '';
  const bearerMatch = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  if (bearerMatch) {
    rawToken = bearerMatch[1];
  } else {
    const cookieMatch = (request.headers.get('cookie') ?? '').match(new RegExp(`(?:^|;\\s*)${USER_COOKIE}=([^;\\s]+)`));
    if (cookieMatch) rawToken = cookieMatch[1];
  }
  if (!rawToken) return null;

  const match = rawToken.match(/^(\d+)\.(\d+)\.([\w-]+)$/);
  if (!match) return null;
  const [, personIdStr, expires, signature] = match;
  const personId = Number(personIdStr);
  if (!Number.isInteger(personId) || personId <= 0) return null;
  if (Number(expires) * 1000 < now) return null;
  const expectedSig = await sign(secret, `${personIdStr}.${expires}`);
  if (!sameString(expectedSig, signature)) return null;
  return personId;
}

export function generateInviteCode(displayName = '', rng = (buf) => crypto.getRandomValues(buf)) {
  const bytes = new Uint8Array(8);
  rng(bytes);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += INVITE_CHARS[bytes[i] % INVITE_CHARS.length];
    part2 += INVITE_CHARS[bytes[i + 4] % INVITE_CHARS.length];
  }
  return `${part1}-${part2}`;
}
