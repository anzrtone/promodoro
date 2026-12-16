import { beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module, deployed as-is
import worker, { CircleRoom } from '../worker/index.js';
// @ts-expect-error plain JS module, deployed as-is
import { IDLE_MS, MAX_MEMBERS } from '../worker/circles.js';

/** A Durable Object namespace that runs the real CircleRoom against in-memory storage. */
function makeNamespace(env: Record<string, unknown>) {
  const objects = new Map<string, { room: InstanceType<typeof CircleRoom>; data: Map<string, unknown>; alarm: number | null }>();
  const get = (name: string) => {
    let o = objects.get(name);
    if (!o) {
      const data = new Map<string, unknown>();
      const rec = { data, alarm: null as number | null, room: null as unknown as InstanceType<typeof CircleRoom> };
      const storage = {
        get: async (k: string) => structuredClone(data.get(k)),
        put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
        delete: async (k: string) => data.delete(k),
        list: async ({ prefix, limit }: { prefix: string; limit?: number }) =>
          new Map([...data].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, limit ?? Infinity)),
        deleteAll: async () => data.clear(),
        setAlarm: async (t: number) => void (rec.alarm = t),
        deleteAlarm: async () => void (rec.alarm = null),
      };
      rec.room = new CircleRoom({ storage }, env);
      objects.set(name, rec);
      o = rec;
    }
    return o;
  };
  return {
    objects,
    get,
    ns: {
      idFromName: (name: string) => name,
      get: (name: string) => ({ fetch: (url: string, init?: RequestInit) => get(name).room.fetch(new Request(url, init)) }),
    },
  };
}

const CIRCLE = 'c'.repeat(32);
const TOKEN = 'ab'.repeat(32);
const ME = '1'.repeat(32);
const MY_TOKEN = '12'.repeat(32);
const BLOB = 'AQID'.repeat(10);

let env: Record<string, unknown>;
let ns: ReturnType<typeof makeNamespace>;
beforeEach(() => {
  env = {};
  ns = makeNamespace(env);
  env.CIRCLES = ns.ns;
});

const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://api.test${path}`, init), env) as Promise<Response>;
const headers = (member = MY_TOKEN, circle = TOKEN) => ({ 'x-circle-token': circle, 'x-member-token': member, 'content-type': 'application/json' });
const putEntry = (member = ME, token = MY_TOKEN, blob = BLOB, circle = TOKEN) =>
  call(`/circle/${CIRCLE}/m/${member}`, { method: 'PUT', headers: headers(token, circle), body: JSON.stringify({ blob }) });
const read = (circle = TOKEN) => call(`/circle/${CIRCLE}`, { headers: { 'x-circle-token': circle } });

describe('worker: /circle', () => {
  it('answers 404 when the Worker has no CIRCLES binding', async () => {
    delete env.CIRCLES;
    expect((await read()).status).toBe(404);
  });

  it('claims a circle with the first write, then lists the encrypted entries', async () => {
    expect((await read()).status).toBe(404);
    expect((await putEntry()).status).toBe(204);
    const res = await read();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.meta).toBeNull();
    expect(body.members).toEqual([{ id: ME, blob: BLOB, at: expect.any(Number) }]);
  });

  it('stores only hashes of the tokens', async () => {
    await putEntry();
    const dump = JSON.stringify([...ns.get(CIRCLE).data]);
    expect(dump).not.toContain(TOKEN);
    expect(dump).not.toContain(MY_TOKEN);
  });

  it('refuses a wrong circle token for reads and writes', async () => {
    await putEntry();
    const other = 'ff'.repeat(32);
    expect((await read(other)).status).toBe(404);
    expect((await putEntry('2'.repeat(32), MY_TOKEN, BLOB, other)).status).toBe(403);
    expect((await call(`/circle/${CIRCLE}`)).status).toBe(403);
  });

  it("lets only the member's own token change or delete their entry", async () => {
    await putEntry();
    expect((await putEntry(ME, '99'.repeat(32), 'Zm9v'.repeat(10))).status).toBe(403);
    expect((await call(`/circle/${CIRCLE}/m/${ME}`, { method: 'DELETE', headers: headers('99'.repeat(32)) })).status).toBe(403);
    expect((await (await read()).json()).members[0].blob).toBe(BLOB);
  });

  it('caps a circle at 12 members', async () => {
    for (let i = 0; i < MAX_MEMBERS; i++) expect((await putEntry(i.toString(16).padStart(32, '0'), MY_TOKEN)).status).toBe(204);
    expect((await putEntry('f'.repeat(32), MY_TOKEN)).status).toBe(409);
    // An existing member can still update.
    expect((await putEntry('0'.repeat(32), MY_TOKEN)).status).toBe(204);
  });

  it('rejects oversized or malformed blobs', async () => {
    expect((await putEntry(ME, MY_TOKEN, 'A'.repeat(3000))).status).toBe(400);
    expect((await putEntry(ME, MY_TOKEN, 'not base64!!'.repeat(3))).status).toBe(400);
    expect((await call(`/circle/${CIRCLE}/meta`, { method: 'PUT', headers: headers(), body: JSON.stringify({ blob: 'A'.repeat(600) }) })).status).toBe(400);
  });

  it('keeps shared circle settings', async () => {
    await putEntry();
    expect((await call(`/circle/${CIRCLE}/meta`, { method: 'PUT', headers: headers(), body: JSON.stringify({ blob: BLOB }) })).status).toBe(204);
    expect((await (await read()).json()).meta).toBe(BLOB);
  });

  it('deletes an entry at once on leave, and the whole circle with the last member', async () => {
    const other = '2'.repeat(32);
    await putEntry();
    await putEntry(other, '34'.repeat(32));
    expect((await call(`/circle/${CIRCLE}/m/${ME}`, { method: 'DELETE', headers: headers() })).status).toBe(204);
    expect((await (await read()).json()).members.map((m: { id: string }) => m.id)).toEqual([other]);
    await call(`/circle/${CIRCLE}/m/${other}`, { method: 'DELETE', headers: headers('34'.repeat(32)) });
    expect(ns.get(CIRCLE).data.size).toBe(0);
    expect((await read()).status).toBe(404);
  });

  it('moves the idle alarm on each write and erases everything when it fires', async () => {
    const before = Date.now();
    await putEntry();
    const o = ns.get(CIRCLE);
    expect(o.alarm).toBeGreaterThanOrEqual(before + IDLE_MS);
    await o.room.alarm();
    expect(o.data.size).toBe(0);
    expect(o.alarm).toBeNull();
  });

  it("drops a member who hasn't written for 14 days, even while others keep the circle busy", async () => {
    const other = '2'.repeat(32);
    await putEntry();
    await putEntry(other, '34'.repeat(32));
    const o = ns.get(CIRCLE);
    const row = o.data.get(`m:${ME}`) as { at: number };
    o.data.set(`m:${ME}`, { ...row, at: Date.now() - IDLE_MS - 1000 });
    await putEntry(other, '34'.repeat(32));
    expect((await (await read()).json()).members.map((m: { id: string }) => m.id)).toEqual([other]);
    expect(o.data.has(`m:${ME}`)).toBe(false);
  });

  it('only allows the documented methods', async () => {
    expect((await call(`/circle/${CIRCLE}`, { method: 'POST', headers: headers() })).status).toBe(405);
    expect((await call(`/circle/${CIRCLE}/meta`, { method: 'GET', headers: headers() })).status).toBe(405);
    expect((await call(`/circle/nothex/m/${ME}`, { method: 'PUT', headers: headers() })).status).toBe(404);
  });
});
