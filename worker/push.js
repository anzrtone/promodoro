/**
 * Background alarms for the web app (Web Push). A browser can't run a timer while the app is closed, and
 * iPhones suspend Home Screen apps almost at once, so the app hands this Worker the *times* its alarms are
 * due and we wake the browser with an empty push at each one. The push carries no payload at all: the app's
 * service worker reads what to show from the device itself.
 *
 *   GET    /push/key    the public VAPID key browsers subscribe with
 *   PUT    /push/:id    { endpoint, times: [epoch ms…] } replaces this browser's schedule (empty list = clear)
 *   DELETE /push/:id    forget this browser
 *
 * `:id` is 128 random bits the app made up; knowing it is the only way to change its schedule. Each id gets a
 * Durable Object that holds the push address and the times, sleeps until the next one, sends the push and
 * forgets everything once no times are left. Nothing else is stored, and nothing about the person.
 *
 * Needs (see README.md): the PUSH Durable Object binding, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (secret) and
 * VAPID_SUBJECT (mailto: or https: contact for the push services).
 */

/** Push services we deliver to. Anything else is refused, so the Worker can't be used to POST to arbitrary sites. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^([a-z0-9-]+\.)*push\.apple\.com$/, /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/, /^([a-z0-9-]+\.)*notify\.windows\.com$/];
const MAX_TIMES = 20;
const MAX_AHEAD_MS = 8 * 24 * 60 * 60 * 1000;
/** A push this late is pointless (the app catches up on its own when opened). */
const STALE_MS = 10 * 60 * 1000;

export function validEndpoint(v) {
  if (typeof v !== 'string' || v.length > 1024) return false;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export function cleanTimes(v, now = Date.now()) {
  if (!Array.isArray(v) || v.length > MAX_TIMES) return null;
  const out = [];
  for (const t of v) {
    if (typeof t !== 'number' || !Number.isFinite(t)) return null;
    if (t > now + MAX_AHEAD_MS) return null;
    if (t > now - 60_000) out.push(Math.round(t));
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/* ---------------- VAPID (RFC 8292) ---------------- */

const enc = new TextEncoder();
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

let keyCache = null;
async function signingKey(env) {
  if (keyCache && keyCache.pub === env.VAPID_PUBLIC_KEY) return keyCache.key;
  const pub = fromB64url(env.VAPID_PUBLIC_KEY);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('VAPID_PUBLIC_KEY must be an uncompressed P-256 point (65 bytes, base64url)');
  const jwk = { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY, x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  keyCache = { pub: env.VAPID_PUBLIC_KEY, key };
  return key;
}

/** The Authorization header for one push service (the JWT's audience is the service's origin). */
export async function vapidAuth(env, endpoint, now = Date.now()) {
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64url(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })));
  const unsigned = `${header}.${claims}`;
  // WebCrypto's ECDSA signature is already the raw r||s form JWS wants.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(env), enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

export async function sendPush(env, endpoint) {
  return fetch(endpoint, {
    method: 'POST',
    headers: { authorization: await vapidAuth(env, endpoint), ttl: '600', urgency: 'high' },
    body: new Uint8Array(0),
  });
}

/* ---------------- routes ---------------- */

export const pushConfigured = (env) => !!(env.PUSH && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT);

export async function pushRoute(req, env, pathname, reply) {
  if (!pushConfigured(env)) return reply(404);
  if (pathname === '/push/key') {
    if (req.method !== 'GET') return reply(405);
    return reply(200, JSON.stringify({ key: env.VAPID_PUBLIC_KEY }), { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' });
  }
  const m = pathname.match(/^\/push\/([0-9a-f]{32})$/);
  if (!m) return reply(404);
  const stub = env.PUSH.get(env.PUSH.idFromName(m[1]));
  if (req.method === 'DELETE') {
    await stub.fetch('https://push/clear', { method: 'POST' });
    return reply(204);
  }
  if (req.method !== 'PUT') return reply(405);
  const raw = await req.text();
  if (raw.length > 4096) return reply(413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400);
  }
  const times = cleanTimes(body?.times);
  if (!validEndpoint(body?.endpoint) || !times) return reply(400);
  await stub.fetch('https://push/set', { method: 'POST', body: JSON.stringify({ endpoint: body.endpoint, times }) });
  return reply(204);
}

/** One per browser: the push address, the times still to come, and an alarm set for the next one. */
export class PushSchedule {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async clear() {
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
  }

  async fetch(req) {
    const { pathname } = new URL(req.url);
    if (pathname === '/clear') {
      await this.clear();
      return new Response(null, { status: 204 });
    }
    const { endpoint, times } = await req.json();
    const now = Date.now();
    const future = times.filter((t) => t > now - 60_000);
    if (!future.length) {
      await this.clear();
      return new Response(null, { status: 204 });
    }
    await this.state.storage.put({ endpoint, times: future });
    await this.state.storage.setAlarm(Math.max(future[0], now));
    return new Response(null, { status: 204 });
  }

  async alarm() {
    const endpoint = await this.state.storage.get('endpoint');
    const times = (await this.state.storage.get('times')) ?? [];
    const now = Date.now();
    const due = times.filter((t) => t <= now + 1000);
    const later = times.filter((t) => t > now + 1000);
    if (endpoint && due.length && due[due.length - 1] > now - STALE_MS) {
      const res = await sendPush(this.env, endpoint);
      // The browser unsubscribed (or the app was removed): forget it.
      if (res.status === 404 || res.status === 410) return this.clear();
      // Throttled or a hiccup at the push service: throwing makes Cloudflare retry the alarm shortly.
      if (res.status === 429 || res.status >= 500) throw new Error(`push service ${res.status}`);
    }
    if (!later.length) return this.clear();
    await this.state.storage.put('times', later);
    await this.state.storage.setAlarm(later[0]);
  }
}
