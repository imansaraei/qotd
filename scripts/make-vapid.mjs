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
