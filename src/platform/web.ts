/**
 * Web shell: the installable PWA that runs on iPhone, iPad, Android, ChromeOS, Mac, Windows and Linux.
 *
 * What stands in for the native bits:
 *  - Alarms: while the app is open the in-page engine rings them (Web Audio), exactly like the other shells.
 *    For when it is closed or the phone is locked, each alarm is handed to the service worker two ways:
 *    a local timer (works while the browser keeps the page alive) and a Web Push wake-up from the Promodoro
 *    Worker (works even when it doesn't: iOS suspends Home Screen apps right away). Both show the same
 *    notification with the same tag, so it never shows twice. See webPush.ts.
 *  - Running-timer status: the tab title.
 *  - Exports: the share sheet on phones (Save to Files, AirDrop, Drive…), a download on computers.
 *  - Backups and folder sync: a real folder where the browser can pick one, otherwise the browser's own
 *    private storage. See webFiles.ts.
 *  - Android back gesture in the installed app: a history entry the UI can consume to close sheets.
 */
import { getSettings } from '@/db/settings';
import { isIOS, isStandalone, listenForInstall } from '@/features/install';
import { canPickFolders, folderFor, hasPrivateStorage, newestBackup, pickFolder, readSyncFiles, writeBackupFile, writeText } from './webFiles';
import { pushSupported, schedulePushes, stopPushes } from './webPush';
import { ALARMS_KEY, kvSet, markShown, notificationOptions, wasShown, type WebAlarm } from './webStore';
import { registerServiceWorker } from './webSw';
import type { AlarmSpec, NativeAction, Platform, PlatformHandlers, ReportSpec, StatusSpec } from './types';

// Chromium fires its install offer once, early: catch it as soon as this module loads (first thing at boot).
listenForInstall();

const BACKUP_DIR = 'backups';
/** The scope the app is served from (the build uses relative paths, so it works under any sub-path). */
const BASE = new URL('./', document.baseURI).href;
/** Longest delay setTimeout accepts. */
const MAX_DELAY = 2 ** 31 - 1;

let handlers: PlatformHandlers | null = null;
let reg: ServiceWorkerRegistration | null = null;
let alarms: WebAlarm[] = [];
let report: WebAlarm | null = null;
const localTimers = new Map<string, number>();
let lastTitle = '';
let askedThisVisit = false;
let pushOn: boolean | null = null;

const ACTIONS: NativeAction[] = ['toggle', 'done', 'show', 'mini', 'start-focus', 'start-break', 'open-stats'];
const isAction = (v: unknown): v is NativeAction => typeof v === 'string' && (ACTIONS as string[]).includes(v);

const notificationsAllowed = () => 'Notification' in window && Notification.permission === 'granted';

async function showNow(a: WebAlarm): Promise<void> {
  if (!notificationsAllowed() || (await wasShown(a))) return;
  await markShown(a);
  const opts = notificationOptions(a, BASE);
  try {
    const r = reg ?? (await navigator.serviceWorker?.getRegistration());
    if (r) return await r.showNotification(a.title, opts);
    new Notification(a.title, opts);
  } catch (err) {
    console.warn('[web] notification failed', err);
  }
}

/** Everything the service worker (and the push server) should know about. */
const pending = () => [...alarms, ...(report ? [report] : [])].filter((a) => a.at > Date.now() - 60_000);

/** Local timers: ring the notification when the page is hidden, and nudge the engine either way. */
function armLocalTimers() {
  for (const t of localTimers.values()) clearTimeout(t);
  localTimers.clear();
  const now = Date.now();
  for (const a of pending()) {
    const delay = Math.min(MAX_DELAY, Math.max(0, a.at - now));
    localTimers.set(
      `${a.id}@${a.at}`,
      window.setTimeout(() => {
        // While the page is on screen the engine plays the alarm itself; a notification would be noise.
        if (document.hidden) void showNow(a);
        if (a.kind === 'alarm') handlers?.onAlarm(a.id);
      }, delay),
    );
  }
}

/** Write the list for the service worker, re-arm local timers, and update the push server. */
async function publish(): Promise<void> {
  const list = pending();
  armLocalTimers();
  try {
    await kvSet(ALARMS_KEY, list);
  } catch (err) {
    console.warn('[web] could not store alarms for the service worker', err);
  }
  await syncPush(list);
}

async function syncPush(list = pending()): Promise<void> {
  if (!pushSupported() || !reg) return;
  const want = (await getSettings()).backgroundAlarms && notificationsAllowed();
  try {
    if (want) {
      await schedulePushes(reg, list.map((a) => a.at));
      pushOn = true;
    } else if (pushOn !== false) {
      await stopPushes(reg);
      pushOn = false;
    }
  } catch (err) {
    console.warn('[web] background alarm schedule failed', err);
  }
}

/** Phones get the share sheet (Save to Files, Drive, AirDrop…); computers get a download. */
async function deliver(file: File): Promise<string | null> {
  const phone = window.matchMedia?.('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return file.name;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return null;
      // NotAllowedError (the tap was too long ago) and friends: fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name, rel: 'noopener' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return file.name;
}

const b64ToBytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

/**
 * The Android back gesture in the installed app walks browser history. Keep one entry on top for the UI to
 * consume (closing a sheet, going back to Focus); once the UI has nothing left to close, let it go through.
 */
function installBackHandler(h: PlatformHandlers) {
  if (!isStandalone() || isIOS()) return;
  history.pushState({ promodoro: 'back' }, '');
  window.addEventListener('popstate', () => {
    if (h.onBack?.()) history.pushState({ promodoro: 'back' }, '');
  });
}

/** A notification tapped while the app was closed opens it with ?action=…; act on it once. */
function takeLaunchAction(h: PlatformHandlers) {
  const url = new URL(location.href);
  const action = url.searchParams.get('action');
  const timer = url.searchParams.get('timer');
  if (!action && !timer) return;
  url.searchParams.delete('action');
  url.searchParams.delete('timer');
  history.replaceState(history.state, '', url.href);
  setTimeout(() => {
    if (isAction(action)) h.onAction(action);
    else if (timer) h.onAlarm(timer);
  }, 300);
}

export const web: Platform = {
  kind: 'web',
  backupFolderPickable: canPickFolders(),
  nativeAlarmSound: () => false,

  async init(h) {
    handlers = h;
    // Don't hold the app up on the service worker: alarms already scheduled get handed to it once it's ready.
    void registerServiceWorker().then((r) => {
      reg = r;
      if (r) void syncPush();
    });
    navigator.serviceWorker?.addEventListener('message', (e: MessageEvent<{ type?: string; action?: string; id?: string }>) => {
      if (e.data?.type === 'action' && isAction(e.data.action)) h.onAction(e.data.action);
      else if (e.data?.type === 'alarm' && e.data.id) h.onAlarm(e.data.id);
    });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        h.onBackground();
      } else {
        h.onResume(hiddenAt ? Date.now() - hiddenAt : 0);
        hiddenAt = 0;
      }
    });
    installBackHandler(h);
    takeLaunchAction(h);
    if (import.meta.env.DEV) {
      const { setShade } = await import('@/dev/shade');
      setShade({ handlers: h });
    }
  },

  async syncAlarms(specs: AlarmSpec[]) {
    // "Quiet" goals (overtime set to Nothing) are only noted in the app: no pop-up.
    alarms = specs.filter((a) => !a.quiet).map((a) => ({ id: a.id, at: a.at, title: a.title, body: a.body, kind: 'alarm', silent: a.silent }));
    await publish();
  },

  async setStatus(status: StatusSpec | null) {
    const title = status ? `${status.text} · Promodoro` : 'Promodoro';
    if (title !== lastTitle) document.title = lastTitle = title;
    if (import.meta.env.DEV) {
      const { setShade } = await import('@/dev/shade');
      setShade({ status, statusAt: Date.now() });
    }
  },

  async scheduleReport(r: ReportSpec | null) {
    report = r ? { id: 'report', at: r.at, title: r.title, body: r.body, kind: 'report', silent: false } : null;
    await publish();
  },

  async requestNotificationPermission() {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') {
      void syncPush();
      return true;
    }
    // Ask at most once per visit when it comes from starting a timer; Settings has its own button.
    if (Notification.permission === 'denied' || askedThisVisit) return false;
    askedThisVisit = true;
    try {
      const granted = (await Notification.requestPermission()) === 'granted';
      if (granted) void syncPush();
      return granted;
    } catch {
      return false;
    }
  },

  async saveExport(fileName, mime, contents) {
    return deliver(new File([contents], fileName, { type: mime }));
  },

  async saveBinary(fileName, mime, base64) {
    return deliver(new File([b64ToBytes(base64) as BlobPart], fileName, { type: mime }));
  },

  vibrate(kind) {
    try {
      navigator.vibrate?.(kind === 'tap' ? 12 : kind === 'success' ? [20, 60, 30] : [400, 200, 400, 200, 400]);
    } catch {
      /* not allowed without a gesture */
    }
  },

  async pickBackupFolder() {
    return pickFolder();
  },

  async defaultBackupFolder() {
    if (canPickFolders()) return null;
    return hasPrivateStorage() ? 'Private storage in this browser' : null;
  },

  async writeBackup(dir, fileName, contents, keep) {
    const h = await folderFor(dir, BACKUP_DIR);
    const pruned = await writeBackupFile(h, fileName, contents, keep);
    return { path: dir ? `${dir}/${fileName}` : `browser storage · ${fileName}`, pruned };
  },

  async readSyncFiles(dir) {
    if (!dir) return [];
    return readSyncFiles(await folderFor(dir, BACKUP_DIR));
  },

  async writeSyncFile(dir, fileName, contents) {
    if (!dir) throw new Error('Choose a sync folder first.');
    await writeText(await folderFor(dir, BACKUP_DIR), fileName, contents);
    return `${dir}/${fileName}`;
  },

  /** Only where backups live in private storage: hand the newest one to the user. */
  ...(canPickFolders()
    ? {}
    : {
        async saveLatestBackup() {
          const latest = await newestBackup(await folderFor(null, BACKUP_DIR));
          if (!latest) return null;
          return deliver(new File([latest.text], latest.name, { type: 'application/json' }));
        },
      }),
};

/** Settings → "Ring when Promodoro is closed" changed, or notifications were just allowed. */
export const refreshBackgroundAlarms = () => syncPush();
