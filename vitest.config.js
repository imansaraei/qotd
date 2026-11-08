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
            GEMINI_API_KEY: 'test-gemini-key',
            GEMINI_MODEL: 'gemini-3.5-flash-lite',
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
