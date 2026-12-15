/**
 * Background alarms for the web build, through Web Push.
 *
 * A web page can't keep a timer running once it is closed, or once the phone locks (iOS suspends a Home
 * Screen app almost at once). So when a timer runs, the page tells the Promodoro Worker *when* it should
 * ring, and the Worker sends an empty push to this browser at that moment. The push wakes our service
 * worker, which reads the alarm's words from this device (webStore) and shows the notification.
 *
 * What the server sees: the browser's push address and a list of times. No titles, subjects or sessions:
 * the push carries no payload at all. Turning "Ring when Promodoro is closed" off deletes it there.
 * Without a configured server (config/api.ts) none of this runs and alarms ring only while the app is open.
 */
import { API_BASE } from '@/config/api';
import { kvDel, kvGet, kvSet } from './webStore';

interface PushRecord {
  /** Random id naming this browser's schedule on the server. Unguessable: it is the only key to it. */
  id: string;
  endpoint: string;
  /** The server key this subscription was made with; a new server key means subscribing again. */
  vapid: string;
}

const SUB_KEY = 'push-sub';
const VAPID_KEY = 'push-vapid';
let lastSent = '';

export const pushSupported = (): boolean =>
  !!API_BASE && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const b64urlToBytes = (s: string): Uint8Array => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    // keepalive: the schedule is often sent just as the app is put away, and iOS suspends it right after.
    return await fetch(`${API_BASE}${path}`, { ...init, keepalive: true, signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } finally {
    clearTimeout(t);
  }
}

/** The server's public VAPID key (cached; refreshed when a subscription needs making). */
async function serverKey(refresh = false): Promise<string | null> {
  if (!refresh) {
    const cached = await kvGet<string>(VAPID_KEY);
    if (cached) return cached;
  }
  try {
    const res = await call('/push/key');
    if (!res.ok) return null;
    const { key } = (await res.json()) as { key?: string };
    if (typeof key !== 'string' || key.length < 80) return null;
    await kvSet(VAPID_KEY, key);
    return key;
  } catch {
    return null;
  }
}

/** This browser's push subscription, made (or re-made) as needed. Null when push can't be used. */
async function subscription(reg: ServiceWorkerRegistration): Promise<{ rec: PushRecord; sub: PushSubscription } | null> {
  if (!pushSupported() || Notification.permission !== 'granted') return null;
  const key = await serverKey();
  if (!key) return null;
  let rec = await kvGet<PushRecord>(SUB_KEY);
  let sub = await reg.pushManager.getSubscription();
  if (sub && rec && rec.vapid !== key) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64urlToBytes(key) as BufferSource });
    } catch (err) {
      console.warn('[push] subscribe failed', err);
      return null;
    }
  }
  if (!rec || rec.endpoint !== sub.endpoint || rec.vapid !== key) {
    rec = { id: rec?.id ?? randomId(), endpoint: sub.endpoint, vapid: key };
    await kvSet(SUB_KEY, rec);
    lastSent = '';
  }
  return { rec, sub };
}

/**
 * Hand the server the full list of moments this browser should be woken up at. An empty list clears it.
 * Only sends when the list changed.
 */
export async function schedulePushes(reg: ServiceWorkerRegistration, times: number[]): Promise<void> {
  const s = await subscription(reg);
  if (!s) return;
  const sorted = [...new Set(times.map((t) => Math.round(t)))].sort((a, b) => a - b).slice(0, 20);
  const key = `${s.rec.id}|${s.rec.endpoint}|${sorted.join(',')}`;
  if (key === lastSent) return;
  const res = await call(`/push/${s.rec.id}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: s.rec.endpoint, times: sorted }),
  });
  if (res.status === 400) {
    // The server didn't like the address (say, the server key rotated): start over next time.
    await kvDel(SUB_KEY);
    await kvDel(VAPID_KEY);
  }
  if (!res.ok) throw new Error(`push schedule: ${res.status}`);
  lastSent = key;
}

/** Forget this browser on the server and drop the subscription. */
export async function stopPushes(reg: ServiceWorkerRegistration | null): Promise<void> {
  const rec = await kvGet<PushRecord>(SUB_KEY);
  lastSent = '';
  if (rec && API_BASE) await call(`/push/${rec.id}`, { method: 'DELETE' }).catch(() => undefined);
  await kvDel(SUB_KEY);
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  await sub?.unsubscribe().catch(() => undefined);
}
