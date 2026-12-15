import { createPublicKey, verify } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain JS module, deployed as-is
import worker, { PushSchedule } from '../worker/index.js';
// @ts-expect-error plain JS module, deployed as-is
import { cleanTimes, validEndpoint } from '../worker/push.js';
import { alarmTag, kvGet, kvSet, markShown, notificationOptions, wasShown, type WebAlarm } from '@/platform/webStore';

/** A Durable Object namespace that runs the real PushSchedule class against in-memory storage. */
function makePushNamespace(env: Record<string, unknown>) {
  const objects = new Map<string, { schedule: InstanceType<typeof PushSchedule>; data: Map<string, unknown>; alarm: number | null }>();
  const get = (name: string) => {
    let o = objects.get(name);
    if (!o) {
      const data = new Map<string, unknown>();
      const rec = { data, alarm: null as number | null, schedule: null as unknown as InstanceType<typeof PushSchedule> };
      const storage = {
        get: async (k: string) => data.get(k),
        put: async (k: string | Record<string, unknown>, v?: unknown) => {
          if (typeof k === 'string') data.set(k, v);
          else for (const [kk, vv] of Object.entries(k)) data.set(kk, vv);
        },
        deleteAll: async () => data.clear(),
        setAlarm: async (t: number) => void (rec.alarm = t),
        deleteAlarm: async () => void (rec.alarm = null),
      };
      rec.schedule = new PushSchedule({ storage }, env);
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
      get: (name: string) => ({ fetch: (url: string, init?: RequestInit) => get(name).schedule.fetch(new Request(url, init)) }),
    },
  };
}

let keys: { pub: string; d: string; x: string; y: string };
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  keys = { pub: Buffer.from(raw).toString('base64url'), d: jwk.d!, x: jwk.x!, y: jwk.y! };
});

const ID = '0123456789abcdef0123456789abcdef';
const APPLE = 'https://web.push.apple.com/QGuQyavXutnMH_some_token';

function setup(configured = true) {
  const env: Record<string, unknown> = configured ? { VAPID_PUBLIC_KEY: keys.pub, VAPID_PRIVATE_KEY: keys.d, VAPID_SUBJECT: 'mailto:dev@example.com' } : {};
  const push = makePushNamespace(env);
  if (configured) env.PUSH = push.ns;
  const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://api.test${path}`, init), env) as Promise<Response>;
  return { env, push, call };
}

const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

afterEach(() => vi.unstubAllGlobals());

describe('worker: /push', () => {
  it('is off (404) until the VAPID keys and the PUSH binding are set', async () => {
    const { call } = setup(false);
    expect((await call('/push/key')).status).toBe(404);
    expect((await call(`/push/${ID}`, put({ endpoint: APPLE, times: [Date.now() + 60_000] }))).status).toBe(404);
  });

  it('hands out the public key, with CORS for the web app', async () => {
    const res = await setup().call('/push/key');
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(await res.json()).toEqual({ key: keys.pub });
  });

  it('refuses addresses that are not push services, and bad time lists', async () => {
    const { call } = setup();
    const soon = Date.now() + 60_000;
    expect((await call(`/push/${ID}`, put({ endpoint: 'https://example.com/hook', times: [soon] }))).status).toBe(400);
    expect((await call(`/push/${ID}`, put({ endpoint: APPLE, times: ['soon'] }))).status).toBe(400);
    expect((await call(`/push/${ID}`, put({ endpoint: APPLE, times: Array.from({ length: 21 }, (_, i) => soon + i) }))).status).toBe(400);
    expect((await call('/push/not-an-id', put({ endpoint: APPLE, times: [soon] }))).status).toBe(404);
    expect(validEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(validEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(validEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(cleanTimes([Date.now() + 9 * 86_400_000])).toBeNull();
  });

  it('sleeps until the next time, sends one signed empty push, then moves on to the next', async () => {
    const { call, push } = setup();
    const now = Date.now();
    expect((await call(`/push/${ID}`, put({ endpoint: APPLE, times: [now + 120_000, now + 60_000, now - 5 * 60_000] }))).status).toBe(204);
    const o = push.get(ID);
    expect(o.alarm).toBe(now + 60_000); // the stale time was dropped, the earliest is next
    expect(o.data.get('times')).toEqual([now + 60_000, now + 120_000]);

    const sent: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return new Response(null, { status: 201 });
    });
    vi.useFakeTimers({ now: now + 60_000, toFake: ['Date'] });
    try {
      await o.schedule.alarm();
    } finally {
      vi.useRealTimers();
    }
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(APPLE);
    expect((sent[0].init.body as Uint8Array).byteLength).toBe(0); // no payload, ever
    const headers = sent[0].init.headers as Record<string, string>;
    expect(headers.ttl).toBeDefined();
    const m = headers.authorization.match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/)!;
    expect(m[4]).toBe(keys.pub);
    expect(JSON.parse(Buffer.from(m[2], 'base64url').toString())).toMatchObject({ aud: 'https://web.push.apple.com', sub: 'mailto:dev@example.com' });
    const pub = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: keys.x, y: keys.y }, format: 'jwk' });
    expect(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url'))).toBe(true);

    expect(o.alarm).toBe(now + 120_000);
    expect(o.data.get('times')).toEqual([now + 120_000]);
  });

  it('forgets a browser the push service says is gone, and on DELETE', async () => {
    const { call, push } = setup();
    const now = Date.now();
    await call(`/push/${ID}`, put({ endpoint: APPLE, times: [now + 1000, now + 60_000] }));
    vi.stubGlobal('fetch', async () => new Response(null, { status: 410 }));
    vi.useFakeTimers({ now: now + 1000, toFake: ['Date'] });
    try {
      await push.get(ID).schedule.alarm();
    } finally {
      vi.useRealTimers();
    }
    expect(push.get(ID).data.size).toBe(0);
    expect(push.get(ID).alarm).toBeNull();

    await call(`/push/${ID}`, put({ endpoint: APPLE, times: [now + 60_000] }));
    expect(push.get(ID).data.size).toBeGreaterThan(0);
    expect((await call(`/push/${ID}`, { method: 'DELETE' })).status).toBe(204);
    expect(push.get(ID).data.size).toBe(0);
  });

  it('an empty list clears the schedule', async () => {
    const { call, push } = setup();
    await call(`/push/${ID}`, put({ endpoint: APPLE, times: [Date.now() + 60_000] }));
    await call(`/push/${ID}`, put({ endpoint: APPLE, times: [] }));
    expect(push.get(ID).data.size).toBe(0);
    expect(push.get(ID).alarm).toBeNull();
  });

  it('retries later when the push service hiccups', async () => {
    const { call, push } = setup();
    const now = Date.now();
    await call(`/push/${ID}`, put({ endpoint: APPLE, times: [now + 1000] }));
    vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
    vi.useFakeTimers({ now: now + 1000, toFake: ['Date'] });
    try {
      await expect(push.get(ID).schedule.alarm()).rejects.toThrow();
    } finally {
      vi.useRealTimers();
    }
    expect(push.get(ID).data.get('times')).toEqual([now + 1000]); // kept for the retry
  });
});

describe('web store shared with the service worker', () => {
  const alarm: WebAlarm = { id: 't_1', at: 1_700_000_000_000, title: '🍅 Focus', body: 'Done', kind: 'alarm', silent: false };

  beforeEach(async () => {
    await kvSet('shown', []);
  });

  it('round-trips values', async () => {
    await kvSet('alarms', [alarm]);
    expect(await kvGet('alarms')).toEqual([alarm]);
  });

  it('remembers what was shown, so a push and a local timer never show one alarm twice', async () => {
    expect(await wasShown(alarm)).toBe(false);
    await markShown(alarm);
    await markShown(alarm);
    expect(await wasShown(alarm)).toBe(true);
    expect(await kvGet<string[]>('shown')).toEqual([alarmTag(alarm)]);
    expect(await wasShown({ ...alarm, at: alarm.at + 1 })).toBe(false);
  });

  it('builds the same notification on the page and in the service worker', () => {
    const a = notificationOptions(alarm, 'https://app.test/promodoro/');
    expect(a.tag).toBe(alarmTag(alarm));
    expect(a.icon).toBe('https://app.test/promodoro/icons/icon-192.png');
    expect(a.requireInteraction).toBe(true);
    expect((a.actions as unknown[]).length).toBe(2);
    const r = notificationOptions({ ...alarm, id: 'report', kind: 'report' }, './');
    expect(r.requireInteraction).toBe(false);
    expect(r.actions).toEqual([]);
    expect(r.data).toEqual({ id: 'report', kind: 'report' });
  });
});
