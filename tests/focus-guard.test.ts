/**
 * Focus guard (Android app pausing): the engine hands the platform a guard only while the main timer is a
 * running focus session, stops it on pause / break / done, and moves pause-screen detours into the log.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { db } from '@/db/schema';
import { DEFAULT_FOCUS_GUARD, ensureSeeded, updateSettings } from '@/db/settings';
import { MINUTE } from '@/engine/time';
import { __setPlatform } from '@/platform';
import type { Detour, GuardSpec, Platform } from '@/platform/types';

const guards: Array<GuardSpec | null> = [];
let waiting: Detour[] = [];
const fake: Platform = {
  kind: 'android',
  nativeAlarmSound: () => false,
  backupFolderPickable: false,
  init: async () => undefined,
  syncAlarms: async () => undefined,
  setStatus: async () => undefined,
  requestNotificationPermission: async () => true,
  saveExport: async () => null,
  saveBinary: async () => null,
  vibrate: () => undefined,
  pickBackupFolder: async () => null,
  defaultBackupFolder: async () => null,
  writeBackup: async () => ({ path: '', pruned: 0 }),
  readSyncFiles: async () => [],
  writeSyncFile: async () => '',
  setGuard: async (g) => void guards.push(g),
  takeDetours: async () => {
    const out = waiting;
    waiting = [];
    return out;
  },
};

const settle = () => new Promise((r) => setTimeout(r, 30));
const last = () => guards.at(-1);

beforeAll(() => {
  Object.assign(globalThis, { document: { hidden: false, addEventListener() {}, removeEventListener() {} } });
  __setPlatform(fake);
});

describe('focus guard', () => {
  it('stays off until it is turned on with apps chosen', async () => {
    const { engine } = await import('@/hooks/usePromodoroEngine');
    await ensureSeeded();
    await engine.start();
    await engine.startTimer({ phase: 'focus', mode: 'overtime', minutes: 25 });
    await settle();
    expect(guards.every((g) => g === null)).toBe(true);
  });

  it('pauses the chosen apps during a running focus session, open-ended in Gentle Flow', async () => {
    await updateSettings({ focusGuard: { ...DEFAULT_FOCUS_GUARD, enabled: true, apps: [{ id: 'com.example.feed', label: 'Feed' }] } });
    await settle();
    expect(last()).toMatchObject({ apps: ['com.example.feed'], firm: false, graceMin: 5, until: 0 });
  });

  it('stops while paused and starts again on resume', async () => {
    const { engine } = await import('@/hooks/usePromodoroEngine');
    const id = engine.getState().timers[0].id;
    await engine.pause(id);
    await settle();
    expect(last()).toBeNull();
    await engine.resume(id);
    await settle();
    expect(last()?.apps).toEqual(['com.example.feed']);
  });

  it('tells a strict countdown when to end on its own, and stops for a break', async () => {
    const { engine } = await import('@/hooks/usePromodoroEngine');
    for (const t of engine.getState().timers) await engine.discard(t.id);
    await settle();
    expect(last()).toBeNull();
    const at = Date.now();
    await engine.startTimer({ phase: 'focus', mode: 'countdown', minutes: 25, at, label: 'Math' });
    await settle();
    expect(last()?.until).toBe(at + 25 * MINUTE);
    expect(last()?.message).toContain('on Math');
    for (const t of engine.getState().timers) await engine.discard(t.id);
    await engine.startTimer({ phase: 'short', mode: 'countdown', minutes: 5 });
    await settle();
    expect(last()).toBeNull();
  });

  it('logs pause-screen detours at the moment they happened', async () => {
    const { engine } = await import('@/hooks/usePromodoroEngine');
    const ts = Date.now() - 3 * MINUTE;
    waiting = [{ ts, app: 'com.example.feed', label: 'Feed', choice: 'back' }];
    // Coming back to the app takes them.
    const resume = (engine as unknown as { takeDetours(): Promise<void> }).takeDetours.bind(engine);
    await resume();
    const logged = await db.events.where('type').equals('focus.detour').toArray();
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ ts, data: { app: 'com.example.feed', choice: 'back' } });
    expect(logged[0].timerId).toBeUndefined();
  });
});
