/**
 * Folders for the web build.
 *
 *  - Chromium on a computer (Chrome, Edge, Opera, Brave) has the File System Access API: the user picks a
 *    real folder (say, inside Dropbox or Google Drive) and we keep its handle in IndexedDB. Backups and
 *    folder sync then work just like the desktop app. The browser asks once per visit before we may write
 *    again, so a background backup that finds the permission lapsed reports it instead of failing quietly.
 *  - Everywhere else (iPhone / iPad Safari, Firefox, Android) there is no folder to pick. Backups go to the
 *    browser's own private storage (OPFS): out of reach of a bad import or a corrupted database, and the
 *    newest one can be saved or shared from Settings at any time.
 *
 * A `dir` string is `<handle key>` or `<handle key>/<sub>/<folders>`; the first part names a stored handle.
 */
import { kvGet, kvKeys, kvSet } from './webStore';

type Perm = 'granted' | 'denied' | 'prompt';
interface PermHandle {
  queryPermission?(o: { mode: 'readwrite' }): Promise<Perm>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<Perm>;
}
type DirHandle = FileSystemDirectoryHandle & PermHandle & { values(): AsyncIterable<FileSystemHandle> };

declare global {
  interface Window {
    showDirectoryPicker?(o?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }): Promise<FileSystemDirectoryHandle>;
  }
}

export const canPickFolders = (): boolean => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && window.isSecureContext;
export const hasPrivateStorage = (): boolean => typeof navigator !== 'undefined' && typeof navigator.storage?.getDirectory === 'function';

const HANDLE_PREFIX = 'dir:';

export class FolderPermissionError extends Error {
  constructor() {
    super('The browser needs your OK to use that folder again. Tap “Back up now” or “Sync now” to allow it.');
  }
}

/** Ask for a folder. The returned key is what the settings store as `dir`. */
export async function pickFolder(): Promise<string | null> {
  if (!canPickFolders()) return null;
  let handle: DirHandle;
  try {
    handle = (await window.showDirectoryPicker!({ id: 'promodoro', mode: 'readwrite' })) as DirHandle;
  } catch {
    return null; // cancelled
  }
  // Reuse the key of a handle we already have for this very folder; otherwise a fresh, readable one.
  const existing = (await kvKeys()).filter((k) => k.startsWith(HANDLE_PREFIX));
  for (const k of existing) {
    const h = await kvGet<DirHandle>(k);
    if (h && (await h.isSameEntry(handle).catch(() => false))) return k.slice(HANDLE_PREFIX.length);
  }
  const base = handle.name.replace(/[\\/]/g, '_') || 'Folder';
  let key = base;
  for (let i = 2; existing.includes(HANDLE_PREFIX + key); i++) key = `${base} (${i})`;
  await kvSet(HANDLE_PREFIX + key, handle);
  return key;
}

async function ensurePermission(h: DirHandle, interactive: boolean): Promise<void> {
  if (!h.queryPermission) return;
  let state = await h.queryPermission({ mode: 'readwrite' });
  if (state === 'prompt' && interactive && h.requestPermission) {
    try {
      state = await h.requestPermission({ mode: 'readwrite' });
    } catch {
      /* no user gesture: report below */
    }
  }
  if (state !== 'granted') throw new FolderPermissionError();
}

/** Resolve a stored `dir` to a writable folder handle, creating sub-folders on the way. */
async function resolveDir(dir: string): Promise<DirHandle> {
  const [key, ...rest] = dir.split('/').filter(Boolean);
  const root = key ? await kvGet<DirHandle>(HANDLE_PREFIX + key) : undefined;
  if (!root) throw new Error('That folder is no longer available here. Choose it again.');
  // A user tap is the only time the browser lets us ask again; navigator.userActivation tells us if we're in one.
  const interactive = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive ?? false;
  await ensurePermission(root, interactive);
  let h: DirHandle = root;
  for (const part of rest) h = (await h.getDirectoryHandle(part, { create: true })) as DirHandle;
  return h;
}

async function privateDir(name: string): Promise<DirHandle> {
  if (!hasPrivateStorage()) throw new Error('This browser has no private storage for backups. Use “Export backup” instead.');
  const root = (await navigator.storage.getDirectory()) as DirHandle;
  return (await root.getDirectoryHandle(name, { create: true })) as DirHandle;
}

/** The folder to use: the picked one, or the browser's private storage. */
export const folderFor = (dir: string | null, fallback: string) => (dir ? resolveDir(dir) : privateDir(fallback));

async function names(h: DirHandle): Promise<string[]> {
  const out: string[] = [];
  for await (const e of h.values()) if (e.kind === 'file') out.push(e.name);
  return out;
}

/**
 * Write a whole file. Where createWritable exists (Chromium, Firefox) the browser writes aside and swaps the
 * file in on close, so it is atomic. Safari's private storage only writes from a worker (writeViaWorker),
 * which writes a temp copy first so a crash mid-write still leaves one complete file behind.
 */
export async function writeText(h: DirHandle, name: string, text: string): Promise<void> {
  const file = await h.getFileHandle(name, { create: true });
  if ('createWritable' in file && typeof file.createWritable === 'function') {
    const w = await file.createWritable();
    await w.write(text);
    await w.close();
    return;
  }
  await writeViaWorker(h, name, text);
}

/** Safari (iOS 15.2+) writes to private storage only from a worker, through a sync access handle. */
async function writeViaWorker(h: DirHandle, name: string, text: string): Promise<void> {
  // The folder path inside private storage: resolve it from the root so the worker can walk to it.
  const root = (await navigator.storage.getDirectory()) as DirHandle;
  const path = (await root.resolve(h)) ?? [];
  const src = `onmessage = async (e) => {
    try {
      const { path, name, text } = e.data;
      let d = await navigator.storage.getDirectory();
      for (const p of path) d = await d.getDirectoryHandle(p, { create: true });
      const enc = new TextEncoder().encode(text);
      const tmpH = await d.getFileHandle('.' + name + '.tmp', { create: true });
      let a = await tmpH.createSyncAccessHandle(); a.truncate(0); a.write(enc, { at: 0 }); a.flush(); a.close();
      const fh = await d.getFileHandle(name, { create: true });
      a = await fh.createSyncAccessHandle(); a.truncate(0); a.write(enc, { at: 0 }); a.flush(); a.close();
      await d.removeEntry('.' + name + '.tmp');
      postMessage({ ok: true });
    } catch (err) { postMessage({ ok: false, error: String(err && err.message || err) }); }
  };`;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const worker = new Worker(url);
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ ok: boolean; error?: string }>) => (e.data.ok ? resolve() : reject(new Error(e.data.error ?? 'Could not write the file')));
      worker.onerror = (e) => reject(new Error(e.message || 'Could not write the file'));
      worker.postMessage({ path, name, text });
    });
  } finally {
    worker.terminate();
    URL.revokeObjectURL(url);
  }
}

export async function readText(h: DirHandle, name: string): Promise<string> {
  return (await (await h.getFileHandle(name)).getFile()).text();
}

/** Write a dated backup and keep only the newest `keep`. */
export async function writeBackupFile(h: DirHandle, fileName: string, contents: string, keep: number): Promise<number> {
  await writeText(h, fileName, contents);
  const ours = (await names(h))
    .filter((n) => /^promodoro-backup-.*\.json$/.test(n))
    .sort()
    .reverse();
  const old = ours.slice(Math.max(1, keep));
  for (const n of old) await h.removeEntry(n).catch(() => undefined);
  return old.length;
}

/** The newest backup in a folder, if any. */
export async function newestBackup(h: DirHandle): Promise<{ name: string; text: string } | null> {
  const ours = (await names(h)).filter((n) => /^promodoro-backup-.*\.json$/.test(n)).sort();
  const name = ours.at(-1);
  return name ? { name, text: await readText(h, name) } : null;
}

export async function readSyncFiles(h: DirHandle): Promise<Array<{ name: string; text: string }>> {
  const out: Array<{ name: string; text: string }> = [];
  for (const name of (await names(h)).filter((n) => /^promodoro-sync-[\w-]+\.json$/.test(n))) {
    try {
      out.push({ name, text: await readText(h, name) });
    } catch {
      /* the cloud app hasn't finished downloading it: next time */
    }
  }
  return out;
}
