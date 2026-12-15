// Makes a VAPID key pair for the web app's background alarms (worker/push.js). Run once:
//   node worker/vapid-keys.mjs
// then put the public key in wrangler.toml ([vars] VAPID_PUBLIC_KEY) and store the private key as a secret:
//   npx wrangler secret put VAPID_PRIVATE_KEY
// Changing the keys later makes every browser subscribe again on its next launch (the app handles that).
const { subtle } = globalThis.crypto;
const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await subtle.exportKey('jwk', pair.privateKey);
const raw = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
const b64url = (b) => Buffer.from(b).toString('base64url');
console.log(`VAPID_PUBLIC_KEY  = ${b64url(raw)}`);
console.log(`VAPID_PRIVATE_KEY = ${jwk.d}   (secret: npx wrangler secret put VAPID_PRIVATE_KEY)`);
