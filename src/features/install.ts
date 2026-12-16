/**
 * "Install Promodoro" for the web build. Chromium browsers (Android, ChromeOS, Windows, Mac, Linux) offer a
 * real install prompt we can trigger from a button; Safari on iPhone / iPad doesn't, so there we explain
 * Share → Add to Home Screen. Installing matters most on iOS: only Home Screen apps get notifications, and
 * Safari may clear a website's data after weeks without a visit, but never an installed app's.
 */
import { useSyncExternalStore } from 'react';

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const isStandalone = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export const isIOS = (): boolean =>
  typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Start listening as early as possible: the browser fires this once, shortly after load. */
export function listenForInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    emit();
  });
}

export type InstallState = 'installed' | 'prompt' | 'ios' | 'unavailable';

function current(): InstallState {
  if (installed || isStandalone()) return 'installed';
  if (deferred) return 'prompt';
  if (isIOS()) return 'ios';
  return 'unavailable';
}

export function useInstallState(): InstallState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    current,
  );
}

/** Show the browser's own install dialog. True when the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null;
  emit();
  await e.prompt();
  return (await e.userChoice).outcome === 'accepted';
}

/* ---------------- the "Add to Home Screen" guide ---------------- */

/** Which set of steps fits this browser. Null: this browser can't install web apps (say, Firefox on a computer). */
export type InstallTarget = 'ios-safari' | 'ios-other' | 'in-app' | 'android' | 'desktop';

const IN_APP = /FBAN|FBAV|Instagram|Line\/|TikTok|musical_ly|Snapchat|Twitter|LinkedInApp|Pinterest|GSA\//;

function detectTarget(): InstallTarget | null {
  const ua = navigator.userAgent;
  if (IN_APP.test(ua)) return 'in-app';
  if (isIOS()) return /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua) ? 'ios-other' : 'ios-safari';
  if (/Android/.test(ua)) return 'android';
  // Computers: Chromium browsers can install; Firefox and desktop Safari (before Sonoma's "Add to Dock") mostly can't.
  if (deferred || /Chrome|Edg\//.test(ua)) return 'desktop';
  return null;
}

/** Development only: ?installGuide=ios|ios-other|in-app|android|desktop shows that version of the guide. */
function forcedTarget(): InstallTarget | null {
  if (!import.meta.env.DEV) return null;
  const v = new URLSearchParams(location.search).get('installGuide');
  return v === 'ios' ? 'ios-safari' : v === 'ios-other' || v === 'in-app' || v === 'android' || v === 'desktop' ? v : null;
}

export const installTarget = (): InstallTarget | null => forcedTarget() ?? detectTarget();

/** Phones and tablets get the guide on their own; computers only when asked (from Settings). */
export const isTouchDevice = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;

let guideOpen = false;
const guideSubs = new Set<() => void>();
const setGuide = (v: boolean) => {
  guideOpen = v;
  guideSubs.forEach((f) => f());
};
export const openInstallGuide = () => setGuide(true);
export const closeInstallGuide = () => setGuide(false);
export function useInstallGuideOpen(): boolean {
  return useSyncExternalStore(
    (f) => {
      guideSubs.add(f);
      return () => void guideSubs.delete(f);
    },
    () => guideOpen,
  );
}

/** "Maybe later" brings the guide back after this long, at most `MAX_SHOWS` times in all. */
export const GUIDE_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;
export const GUIDE_MAX_SHOWS = 3;
