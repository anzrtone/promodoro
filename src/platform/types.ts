/**
 * Native bridge contract. The engine, database and UI are shared; each shell
 * (Tauri desktop, Capacitor Android, the web PWA) implements this interface for the things a
 * WebView can't do reliably on its own: background alarms, files, tray/notifications.
 */

export interface AlarmSpec {
  /** Timer id. */
  id: string;
  /** Wall-clock epoch ms when it should ring. */
  at: number;
  title: string;
  body: string;
  soundId: string;
  /** No alarm sound. */
  silent: boolean;
  vibrate: boolean;
  /** No sound, no buzz, no pop-up: the goal is only noted quietly (overtime set to "Nothing"). */
  quiet: boolean;
}

export interface StatusSpec {
  /** e.g. "Focus · 12:04 left" — shown in the tray tooltip / ongoing notification. */
  text: string;
  /** Short title for the persistent notification, e.g. "Focusing on Math". */
  title: string;
  /** Static detail (end time) so we don't spam notification updates every second. */
  detail: string;
  running: boolean;
  /** Changes only when the static parts change; used to throttle native updates. */
  key: string;
  /**
   * Android's ticking notification. Absent when the user turned it off. `down`: `at` is when
   * it reaches zero; `up`: `at` is when counting began; `paused`: show `frozen` as is.
   */
  live?: { kind: 'down' | 'up' | 'paused'; at: number; frozen: string; after?: 'up' | 'end'; plus?: boolean };
}

/** A notification to deliver at `at`, replacing any earlier one of its kind. */
export interface ReportSpec {
  at: number;
  title: string;
  body: string;
}

/** Apps to pause while a focus timer runs (Android). See docs/app-blocking.md. */
export interface GuardSpec {
  /** Package names. */
  apps: string[];
  firm: boolean;
  /** Shown on the pause screen, e.g. "You're focusing on Math until about 3:45 PM." */
  message: string;
  /** Epoch ms the guard ends on its own, or 0 to wait to be told. */
  until: number;
  graceMin: number;
}

/** Someone opened a paused app and chose what to do on Pomo's pause screen. */
export interface Detour {
  ts: number;
  app: string;
  label: string;
  /** Back to focus, opened it anyway, or left the screen without choosing. */
  choice: 'back' | 'anyway' | 'left';
}

export type NativeAction = 'toggle' | 'done' | 'show' | 'mini' | 'start-focus' | 'start-break' | 'open-stats';

export interface PlatformHandlers {
  /** A native alarm fired (desktop scheduler / notification tap). */
  onAlarm(timerId: string): void;
  /** Tray menu, global shortcut, or notification action. */
  onAction(action: NativeAction): void;
  /** App returned to foreground: re-settle timers from timestamps. */
  onResume(awayMs: number): void;
  onBackground(): void;
  /** Android hardware back. Return true if handled. */
  onBack?(): boolean;
}

export interface BackupWriteResult {
  path: string;
  pruned: number;
}

export interface Platform {
  kind: 'desktop' | 'android' | 'web' | 'dev';
  /**
   * True when the OS plays the alarm sound itself (Android notification channels).
   * The in-app queue then stays quiet for on-time alarms to avoid ringing twice.
   */
  nativeAlarmSound(): boolean;
  init(h: PlatformHandlers): Promise<void>;
  /** Replace the full set of scheduled native alarms. */
  syncAlarms(alarms: AlarmSpec[]): Promise<void>;
  setStatus(status: StatusSpec | null): Promise<void>;
  requestNotificationPermission(): Promise<boolean>;
  /** Android: schedule (or, with null, cancel) the daily report notification. */
  scheduleReport?(report: ReportSpec | null): Promise<void>;
  /** Let the user save an export somewhere (Save dialog on desktop, share sheet on Android). */
  saveExport(fileName: string, mime: string, contents: string): Promise<string | null>;
  /** Same as saveExport for binary data (e.g. the shareable PNG page), base64-encoded. */
  saveBinary(fileName: string, mime: string, base64: string): Promise<string | null>;
  vibrate(kind: 'tap' | 'alarm' | 'success'): void;

  /* ---- auto backup ---- */
  /** Whether the user must choose a folder (desktop) or it's fixed (Android). */
  backupFolderPickable: boolean;
  /** Ask the user for a folder. Returns null when cancelled. */
  pickBackupFolder(title?: string): Promise<string | null>;
  /** Dropbox / OneDrive / Google Drive / iCloud folders found on this computer, each with the "Promodoro Sync" folder inside it to use. */
  cloudFolders?(): Promise<Array<{ label: string; path: string }>>;
  /** Human-readable default/fixed location, if any. */
  defaultBackupFolder(): Promise<string | null>;
  /** Write one dated backup file atomically and keep only the newest `keep`. */
  writeBackup(dir: string | null, fileName: string, contents: string, keep: number): Promise<BackupWriteResult>;
  /* ---- folder sync ---- */
  /** Every `promodoro-sync-*.json` snapshot in the folder (this device's own file included). */
  readSyncFiles(dir: string | null): Promise<Array<{ name: string; text: string }>>;
  /** Write this device's snapshot file atomically. Returns where it landed. */
  writeSyncFile(dir: string | null, fileName: string, contents: string): Promise<string>;
  /** Open the folder in the OS file browser (desktop only). */
  revealFolder?(dir: string): Promise<void>;
  /** Web without a folder picker: backups live in browser storage, so offer the newest one as a file. */
  saveLatestBackup?(): Promise<string | null>;

  /* ---- desktop extras ---- */
  setMiniMode?(on: boolean): Promise<void>;
  setCloseToTray?(on: boolean): Promise<void>;
  quit?(): Promise<void>;
  minimize?(): Promise<void>;
  /** Open a link in the system browser / mail app. Without it the shared code falls back to window.open. */
  openExternal?(url: string): Promise<void>;

  /* ---- focus guard (Android) ---- */
  /** Start or replace (spec) or stop (null) pausing apps. */
  setGuard?(spec: GuardSpec | null): Promise<void>;
  /** Apps the person can choose to pause, sorted by name. */
  guardApps?(): Promise<Array<{ id: string; label: string; icon?: string }>>;
  guardPermissions?(): Promise<{ usage: boolean; overlay: boolean }>;
  openGuardSettings?(which: 'usage' | 'overlay' | 'appinfo'): Promise<void>;
  /** What happened at the pause screen since the last call (each detour is handed over once). */
  takeDetours?(): Promise<Detour[]>;
  /** Called when a detour is waiting to be taken. */
  onDetour?(cb: () => void): void;
}
