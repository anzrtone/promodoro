/// <reference lib="webworker" />
/**
 * Promodoro's service worker (web build only).
 *
 *  - Offline: the whole app (code, fonts, stickers, icons) is precached, so it opens with no connection.
 *  - Alarms while closed: the Promodoro Worker sends an empty push at each alarm time (see platform/webPush.ts).
 *    The push carries nothing; the words come from this device (platform/webStore.ts).
 *  - Notification taps and the Take a break / Done buttons are passed to the app, opening it if needed.
 */
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { ALARMS_KEY, kvGet, markShown, notificationOptions, wasShown, type WebAlarm } from './platform/webStore';

declare let self: ServiceWorkerGlobalScope;

precacheAndRoute(self.__WB_MANIFEST, {
  // A tapped notification opens ./?action=… — still the precached app.
  ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^action$/, /^timer$/],
});
cleanupOutdatedCaches();

self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

/** How early a push may arrive (device and server clocks differ a little) and how late it still counts. */
const EARLY_MS = 90_000;
const LATE_MS = 30 * 60_000;

async function windows(): Promise<readonly WindowClient[]> {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true });
}

async function onPush(): Promise<void> {
  const now = Date.now();
  const list = (await kvGet<WebAlarm[]>(ALARMS_KEY)) ?? [];
  const due = list.filter((a) => a.at <= now + EARLY_MS && a.at >= now - LATE_MS);
  const open = (await windows()).filter((c) => c.visibilityState === 'visible');
  for (const a of due) {
    const again = await wasShown(a);
    await markShown(a);
    // With the app on screen it rings by itself, so the notification stays quiet. One already shown (by the
    // page's own timer) is shown again under the same tag: that replaces it without a second alert, and
    // still answers the push with a notification, which Safari and Chrome both insist on.
    const opts = notificationOptions(a, self.registration.scope);
    if (open.length || again) opts.silent = true;
    await self.registration.showNotification(a.title, opts);
    if (a.kind === 'alarm') for (const c of open) c.postMessage({ type: 'alarm', id: a.id });
  }
}

self.addEventListener('push', (e) => e.waitUntil(onPush()));

async function openApp(msg: { type: 'action'; action: string } | { type: 'alarm'; id: string }): Promise<void> {
  const all = await windows();
  const target = all.find((c) => c.visibilityState === 'visible') ?? all[0];
  if (target) {
    await target.focus().catch(() => undefined);
    target.postMessage(msg);
    return;
  }
  const url = new URL(self.registration.scope);
  if (msg.type === 'action') url.searchParams.set('action', msg.action);
  else url.searchParams.set('timer', msg.id);
  await self.clients.openWindow(url.href);
}

self.addEventListener('notificationclick', (e) => {
  const n = e.notification;
  n.close();
  const data = (n.data ?? {}) as { id?: string; kind?: string };
  const action = e.action || (data.kind === 'report' ? 'open-stats' : '');
  e.waitUntil(openApp(action ? { type: 'action', action } : { type: 'alarm', id: data.id ?? '' }));
});
