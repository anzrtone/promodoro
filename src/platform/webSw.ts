/**
 * Registers the service worker (src/sw.ts, built by vite-plugin-pwa) and offers a reload when a new
 * version of the app has been downloaded. Reloading is always safe: timers live in IndexedDB as timestamps.
 */
import { registerSW } from 'virtual:pwa-register';
import { toast } from '@/features/toasts';

let ready: Promise<ServiceWorkerRegistration | null> | null = null;

export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (ready) return ready;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return (ready = Promise.resolve(null));
  ready = new Promise((resolve) => {
    let settled = false;
    const done = (r: ServiceWorkerRegistration | null) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };
    const update = registerSW({
      immediate: true,
      onRegisteredSW(_url, registration) {
        done(registration ?? null);
        // Look for a new version every hour while the app stays open (phones keep PWAs open for days).
        if (registration) setInterval(() => void registration.update().catch(() => undefined), 60 * 60 * 1000);
      },
      onRegisterError(err) {
        console.warn('[sw] registration failed', err);
        done(null);
      },
      onNeedRefresh() {
        toast({ text: 'A new version of Promodoro is ready.', tone: 'info', ttl: 60_000, action: { label: 'Update now', run: () => void update(true) } });
      },
      onOfflineReady() {
        toast({ text: 'Promodoro now works offline.', tone: 'success' });
      },
    });
    // In development there is no service worker; don't hold the app up waiting for one.
    if (import.meta.env.DEV) done(null);
    setTimeout(() => void navigator.serviceWorker.getRegistration().then((r) => done(r ?? null), () => done(null)), 4000);
  });
  return ready;
}
