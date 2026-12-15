/**
 * A tiny key-value store in its own IndexedDB, shared by the page (platform/web.ts) and the service worker
 * (src/sw.ts). The service worker can't reach the Dexie database or the page's memory, so anything it needs
 * when it wakes for a push (which alarms are due, what the notification should say) is written here.
 * It also keeps the folder handles the File System Access API hands out (they survive a reload only here).
 */
const DB_NAME = 'promodoro-web';
const STORE = 'kv';

/** One notification the service worker may have to show on its own (the page is closed or asleep). */
export interface WebAlarm {
  /** Timer id, or 'report' for the daily report. */
  id: string;
  at: number;
  title: string;
  body: string;
  /** What a tap opens: the timer's alarm, or the Stats screen for the report. */
  kind: 'alarm' | 'report';
  /** Show without sound (Silent + vibrate). */
  silent: boolean;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      // Another context upgraded the database: let it, and reopen next time.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      opening = null;
      reject(req.error);
    };
  });
  return opening;
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      }),
  );
}

export const kvGet = <T>(key: string): Promise<T | undefined> => run<T | undefined>('readonly', (s) => s.get(key));
export const kvSet = (key: string, value: unknown): Promise<void> => run<void>('readwrite', (s) => s.put(value, key)).then(() => undefined);
export const kvDel = (key: string): Promise<void> => run<void>('readwrite', (s) => s.delete(key)).then(() => undefined);
export const kvKeys = (): Promise<string[]> => run<IDBValidKey[]>('readonly', (s) => s.getAllKeys()).then((k) => k.map(String));

/* ---- keys shared with the service worker ---- */

/** WebAlarm[]: everything due soon that the service worker may need to announce. */
export const ALARMS_KEY = 'alarms';
/** string[]: `${id}@${at}` of alarms already shown, so a push and a local timer never show one twice. */
export const SHOWN_KEY = 'shown';
/** Notification tag for an alarm, shared by every path that shows it (same tag = replaced, not doubled). */
export const alarmTag = (a: Pick<WebAlarm, 'id' | 'at'>) => `pm:${a.id}@${a.at}`;

/** Notification options shared by the page and the service worker. Paths are relative to the app's scope. */
export function notificationOptions(a: WebAlarm, base: string): NotificationOptions & Record<string, unknown> {
  const alarm = a.kind === 'alarm';
  return {
    body: a.body,
    tag: alarmTag(a),
    icon: `${base}icons/icon-192.png`,
    badge: `${base}icons/badge-96.png`,
    silent: a.silent,
    requireInteraction: alarm,
    vibrate: a.silent || !alarm ? undefined : [400, 200, 400, 200, 400],
    timestamp: a.at,
    data: { id: a.id, kind: a.kind },
    actions: alarm
      ? [
          { action: 'start-break', title: 'Take a break' },
          { action: 'done', title: 'Done' },
        ]
      : [],
  };
}

/** Remember that an alarm was shown; keeps the list short. */
export async function markShown(a: Pick<WebAlarm, 'id' | 'at'>): Promise<void> {
  const shown = (await kvGet<string[]>(SHOWN_KEY)) ?? [];
  const tag = alarmTag(a);
  if (shown.includes(tag)) return;
  await kvSet(SHOWN_KEY, [...shown, tag].slice(-50));
}

export async function wasShown(a: Pick<WebAlarm, 'id' | 'at'>): Promise<boolean> {
  return ((await kvGet<string[]>(SHOWN_KEY)) ?? []).includes(alarmTag(a));
}
