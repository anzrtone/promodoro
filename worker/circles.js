/**
 * Study circles (opt-in, see docs/study-with-friends.md). A circle is a handful of friends who see each other's
 * weekly focus time. Everything a member writes is encrypted on their device with a key from the invite code, so
 * this server stores opaque blobs: it can't read names or numbers, and all ranking happens on the phones.
 *
 *   GET    /circle/:id              the circle settings blob and every member's blob   (x-circle-token)
 *   PUT    /circle/:id/meta         { blob }  replace the circle settings               (x-circle-token)
 *   PUT    /circle/:id/m/:member    { blob }  write my entry                            (x-circle-token, x-member-token)
 *   DELETE /circle/:id/m/:member    leave: my entry is deleted at once                  (x-circle-token, x-member-token)
 *
 * One Durable Object per circle holds: `auth` (hash of the circle token), `meta` (blob) and one `m:<member>` row
 * per member (hash of the member token, blob, time written). Only hashes of tokens are kept. The first write
 * claims the circle and each member slot. Every write moves the object's alarm 14 days ahead; when it fires the
 * object deletes everything, so a circle nobody uses disappears on its own. No history is kept.
 */

export const MAX_MEMBERS = 12;
/** Base64 characters. A typical entry is ~300 bytes before encryption; waves to 11 friends push it toward 900. */
export const MAX_ENTRY = 2048;
export const MAX_META = 512;
export const IDLE_MS = 14 * 24 * 60 * 60 * 1000;

const HEX32 = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/i;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

const sha256Hex = async (s) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s.toLowerCase()))), (b) => b.toString(16).padStart(2, '0')).join('');

export const circlesConfigured = (env) => !!env.CIRCLES;

async function readBlob(req, max) {
  const raw = await req.text();
  if (raw.length > max + 64) return null;
  try {
    const { blob } = JSON.parse(raw);
    return typeof blob === 'string' && blob.length >= 20 && blob.length <= max && B64.test(blob) ? blob : null;
  } catch {
    return null;
  }
}

export async function circleRoute(req, env, pathname, reply) {
  if (!circlesConfigured(env)) return reply(404);
  const m = pathname.match(/^\/circle\/([0-9a-f]{32})(?:\/(meta|m\/([0-9a-f]{32})))?$/);
  if (!m) return reply(404);
  const [, id, sub, member] = m;
  const token = req.headers.get('x-circle-token');
  if (!token || !HEX64.test(token)) return reply(403);
  const auth = await sha256Hex(token);
  const room = env.CIRCLES.get(env.CIRCLES.idFromName(id));
  const ask = (op, body) => room.fetch(`https://circle/${op}`, { method: 'POST', body: JSON.stringify({ auth, ...body }) });

  if (!sub) {
    if (req.method !== 'GET') return reply(405);
    const res = await ask('get', {});
    return reply(res.status, res.status === 200 ? await res.text() : null, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  }
  if (sub === 'meta') {
    if (req.method !== 'PUT') return reply(405);
    const blob = await readBlob(req, MAX_META);
    if (!blob) return reply(400);
    return reply((await ask('meta', { blob })).status);
  }
  const memberToken = req.headers.get('x-member-token');
  if (!memberToken || !HEX64.test(memberToken) || !HEX32.test(member)) return reply(403);
  const memberAuth = await sha256Hex(memberToken);
  if (req.method === 'DELETE') return reply((await ask('leave', { member, memberAuth })).status);
  if (req.method !== 'PUT') return reply(405);
  const blob = await readBlob(req, MAX_ENTRY);
  if (!blob) return reply(400);
  return reply((await ask('put', { member, memberAuth, blob })).status);
}

const status = (n) => new Response(null, { status: n });

/** One per circle. Requests come only from circleRoute, already checked for shape. */
export class CircleRoom {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async touch() {
    await this.state.storage.setAlarm(Date.now() + IDLE_MS);
  }

  async erase() {
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
  }

  /** The stored circle hash must match; a circle with none yet is claimed by the first write (`claim`). */
  async allowed(auth, claim) {
    const stored = await this.state.storage.get('auth');
    if (stored) return stored === auth;
    if (!claim) return false;
    await this.state.storage.put('auth', auth);
    return true;
  }

  async fetch(req) {
    const op = new URL(req.url).pathname.slice(1);
    const b = await req.json();
    const storage = this.state.storage;

    if (op === 'get') {
      if (!(await this.allowed(b.auth, false))) return status(404);
      const rows = await this.freshMembers();
      const members = [...rows].map(([k, v]) => ({ id: k.slice(2), blob: v.blob, at: v.at }));
      const meta = (await storage.get('meta')) ?? null;
      return new Response(JSON.stringify({ meta: meta?.blob ?? null, members }), { status: 200 });
    }

    if (op === 'meta') {
      if (!(await this.allowed(b.auth, true))) return status(403);
      await storage.put('meta', { blob: b.blob, at: Date.now() });
      await this.touch();
      return status(204);
    }

    const key = `m:${b.member}`;
    const row = await storage.get(key);
    if (op === 'leave') {
      if (!(await this.allowed(b.auth, false))) return status(404);
      if (!row) return status(204);
      if (row.hash !== b.memberAuth) return status(403);
      await storage.delete(key);
      const left = await storage.list({ prefix: 'm:', limit: 1 });
      if (left.size === 0) await this.erase();
      return status(204);
    }

    if (op === 'put') {
      if (!(await this.allowed(b.auth, true))) return status(403);
      if (row && row.hash !== b.memberAuth) return status(403);
      if (!row && (await this.freshMembers()).size >= MAX_MEMBERS) return status(409);
      await storage.put(key, { hash: b.memberAuth, blob: b.blob, at: Date.now() });
      await this.touch();
      return status(204);
    }
    return status(404);
  }

  /**
   * Members whose entry hasn't been written for IDLE_MS are deleted here. The circle-wide alarm alone isn't
   * enough: in an active circle the others keep pushing it back, and an entry whose device can't leave anymore
   * (offline when it left, data erased) must still go.
   */
  async freshMembers() {
    const rows = await this.state.storage.list({ prefix: 'm:' });
    const cutoff = Date.now() - IDLE_MS;
    for (const [k, v] of rows) {
      if ((v.at ?? 0) < cutoff) {
        await this.state.storage.delete(k);
        rows.delete(k);
      }
    }
    return rows;
  }

  /** Nobody wrote for IDLE_MS (each write moves the alarm), so the circle goes. */
  async alarm() {
    await this.erase();
  }
}
