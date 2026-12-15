import { Capacitor } from '@capacitor/core';
import type { Platform } from './types';

export type { Platform } from './types';

let current: Platform | null = null;

export const isTauri = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
export const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

/** Resolve the native bridge once. Each shell's module is code-split so the other isn't loaded. */
export async function loadPlatform(): Promise<Platform> {
  if (current) return current;
  if (isTauri()) current = (await import('./desktop')).desktop;
  else if (isAndroid()) current = (await import('./android')).android;
  // Everything else is a browser: the installable PWA (iPhone, iPad, Android, ChromeOS, any computer).
  // `npm run dev` uses it too; the old dev-only stand-in stays available with ?platform=dev.
  else if (import.meta.env.DEV && new URLSearchParams(location.search).get('platform') === 'dev') current = (await import('./dev')).dev;
  else current = (await import('./web')).web;
  return current;
}

/** Synchronous access after `loadPlatform()` has resolved (App waits for it before rendering). */
export function platform(): Platform {
  if (!current) throw new Error('platform not loaded');
  return current;
}

/** Open a link outside the app (system browser or mail app). */
export async function openLink(url: string): Promise<void> {
  try {
    if (current?.openExternal) return await current.openExternal(url);
  } catch {
    /* fall through to the browser route */
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Test hook: inject a fake bridge. */
export function __setPlatform(p: Platform) {
  current = p;
}
