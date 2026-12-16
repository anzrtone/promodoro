/**
 * Study with friends: circles (through the tiny relay) and week cards (no server). Opt-in and off by default:
 * nothing here touches the network until the person turns it on and creates or joins a circle.
 * Design and rules: docs/study-with-friends.md.
 */
import { useSyncExternalStore } from 'react';
import { API_BASE } from '@/config/api';
import { db } from '@/db/schema';
import { DEFAULT_FRIENDS, getSettings, updateSettings, type CircleMembership, type FriendsSettings } from '@/db/settings';
import { totalAt } from '@/engine/timer';
import { addDays, dayStart, MINUTE } from '@/engine/time';
import type { TimerState } from '@/engine/types';
import { decryptSnapshot, deriveCircleKeys, encryptSnapshot, formatSyncCode, newSyncCode, normalizeSyncCode, randomHex, type SyncKeys } from '@/sync/crypto';
import { circleGet, circleLeave, CircleError, circlePutEntry, circlePutMeta } from './api';
import { keepCard, makeCard, newCardKey, pruneCards, readCard } from './cards';
import { currentWeek, DEFAULT_META, freshWaves, MAX_CIRCLES, MAX_CIRCLE_NAME, parseEntry, parseMeta, weekStats, type CircleEntry, type CircleMeta } from './entry';
import { cleanAvatar } from './avatars';

export { CircleError } from './api';
export const circlesAvailable = () => API_BASE !== null;

/* ---------------- settings helpers ---------------- */

async function mutateFriends(fn: (f: FriendsSettings) => FriendsSettings): Promise<FriendsSettings> {
  return db.transaction('rw', db.settings, async () => {
    const next = fn((await getSettings()).friends);
    await updateSettings({ friends: next });
    return next;
  });
}

const patchCircle = (code: string, patch: Partial<CircleMembership>) =>
  mutateFriends((f) => ({ ...f, circles: f.circles.map((c) => (c.code === code ? { ...c, ...patch } : c)) }));

/* ---------------- what this device shares ---------------- */

/** The timer source: the engine in the app, a stub in tests. */
type PrimaryFn = () => TimerState | undefined;
let primaryTimer: PrimaryFn = () => undefined;
export const setPrimarySource = (fn: PrimaryFn) => void (primaryTimer = fn);

/** When the running focus session effectively started (so elapsed = its total so far), or null. */
export function liveSince(t: TimerState | undefined, now: number): number | null {
  if (!t || t.phase !== 'focus' || t.status !== 'running') return null;
  return now - totalAt(t, now);
}

/** This week's numbers for sharing, with subjects only if the person shares them. */
async function myWeekStats(friends: FriendsSettings, week: string) {
  const sessions = await db.sessions.where('day').between(week, addDays(week, 6), true, true).toArray();
  const subjects = friends.shareSubjects ? new Map((await db.boards.toArray()).map((b) => [b.id, { name: b.name, color: b.color }])) : undefined;
  return weekStats(sessions, week, subjects);
}

export async function buildMyEntry(friends: FriendsSettings, c: CircleMembership, now = Date.now()): Promise<CircleEntry> {
  const week = currentWeek();
  const { timedMin, recoveredMin, ...detail } = await myWeekStats(friends, week);
  const since = friends.shareLive ? liveSince(primaryTimer(), now) : null;
  return {
    ...detail,
    v: 1,
    av: cleanAvatar(friends.avatar),
    n: friends.nickname || 'Friend',
    w: week,
    t: timedMin,
    r: recoveredMin,
    s: since,
    rm: since !== null ? c.room : null,
    wv: freshWaves(c.waves ?? {}, dayStart(week)),
    at: now,
  };
}

/* ---------------- keys and blobs ---------------- */

const keyCache = new Map<string, Promise<SyncKeys>>();
const keysFor = (code: string) => {
  let k = keyCache.get(code);
  if (!k) keyCache.set(code, (k = deriveCircleKeys(code)));
  return k;
};

const toB64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const seal = async (value: unknown, key: CryptoKey) => toB64(await encryptSnapshot(JSON.stringify(value), key, { compress: false }));
const unseal = async (blob: string, key: CryptoKey) => decryptSnapshot(fromB64(blob), key);

/* ---------------- what the screen shows (in memory only) ---------------- */

export interface CircleState {
  status: 'idle' | 'loading' | 'ok' | 'gone' | 'error';
  error: string | null;
  meta: CircleMeta;
  members: Array<{ id: string; entry: CircleEntry }>;
  fetchedAt: number;
}

const EMPTY_STATE: CircleState = { status: 'idle', error: null, meta: DEFAULT_META, members: [], fetchedAt: 0 };
const states = new Map<string, CircleState>();
const subs = new Set<() => void>();
const setState = (code: string, patch: Partial<CircleState>) => {
  states.set(code, { ...(states.get(code) ?? EMPTY_STATE), ...patch });
  subs.forEach((f) => f());
};
export const circleState = (code: string) => states.get(code) ?? EMPTY_STATE;

export function useCircleState(code: string | null): CircleState {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => (code ? circleState(code) : EMPTY_STATE),
  );
}

/** Show my own new entry at once, without waiting for the next read. */
function showMine(code: string, memberId: string, entry: CircleEntry) {
  const st = circleState(code);
  const others = st.members.filter((m) => m.id !== memberId);
  setState(code, { members: [...others, { id: memberId, entry }] });
}

/* ---------------- talking to the circle ---------------- */

/** What was last written per circle (minus the time stamp), so unchanged entries are never re-sent. */
const lastSent = new Map<string, string>();
const fingerprint = (e: CircleEntry) => JSON.stringify({ ...e, at: 0 });

/** Writes to one circle run one after another, so overlapping triggers can't both slip past the "unchanged" check. */
const writeQueue = new Map<string, Promise<unknown>>();
function queued<T>(code: string, fn: () => Promise<T>): Promise<T> {
  const run = (writeQueue.get(code) ?? Promise.resolve()).catch(() => undefined).then(fn);
  writeQueue.set(code, run);
  void run.finally(() => writeQueue.get(code) === run && writeQueue.delete(code)).catch(() => undefined);
  return run;
}

export function publish(code: string, opts: { force?: boolean } = {}): Promise<boolean> {
  return queued(code, () => publishNow(code, opts));
}

async function publishNow(code: string, opts: { force?: boolean }): Promise<boolean> {
  const { friends } = await getSettings();
  const c = friends.circles.find((x) => x.code === code);
  if (!friends.enabled || !c || !circlesAvailable()) return false;
  const entry = await buildMyEntry(friends, c);
  const fp = fingerprint(entry);
  if (!opts.force && lastSent.get(code) === fp) return false;
  const keys = await keysFor(code);
  await circlePutEntry(keys.id, keys.token, c.memberId, c.memberToken, await seal(entry, keys.key));
  lastSent.set(code, fp);
  showMine(code, c.memberId, entry);
  return true;
}

/** Write this device's entry to every circle it's in (each one only if it changed). Never throws. */
export async function publishAll(opts: { force?: boolean } = {}): Promise<void> {
  const { friends } = await getSettings();
  if (!friends.enabled) return;
  for (const c of friends.circles) await publish(c.code, opts).catch(() => undefined);
}

/** Overlapping refreshes of one circle (screen mount, poll, Refresh button) share a single round trip. */
const refreshing = new Map<string, Promise<void>>();
export function refresh(code: string): Promise<void> {
  let r = refreshing.get(code);
  if (!r) {
    r = refreshNow(code).finally(() => refreshing.delete(code));
    refreshing.set(code, r);
  }
  return r;
}

async function refreshNow(code: string): Promise<void> {
  const { friends } = await getSettings();
  const c = friends.circles.find((x) => x.code === code);
  if (!friends.enabled || !c) return;
  setState(code, { status: circleState(code).fetchedAt ? 'ok' : 'loading', error: null });
  try {
    // Fresh numbers first, so what I see of myself matches what my friends see.
    await publish(code).catch((err) => {
      if (!(err instanceof CircleError && err.status === 403)) throw err;
    });
    const keys = await keysFor(code);
    const dump = await circleGet(keys.id, keys.token);
    if (!dump) return setState(code, { status: 'gone', members: [], fetchedAt: Date.now() });
    const members: CircleState['members'] = [];
    for (const m of dump.members) {
      const entry = await unseal(m.blob, keys.key).then(parseEntry, () => null);
      if (entry) members.push({ id: m.id, entry });
    }
    const meta = dump.meta ? ((await unseal(dump.meta, keys.key).then(parseMeta, () => null)) ?? DEFAULT_META) : DEFAULT_META;
    setState(code, { status: 'ok', error: null, meta, members, fetchedAt: Date.now() });
    // My entry is missing (the circle was emptied and remade, or my write never landed): write it again.
    if (!members.some((m) => m.id === c.memberId)) await publish(code, { force: true }).catch(() => undefined);
  } catch (err) {
    setState(code, { status: 'error', error: err instanceof Error ? err.message : String(err) });
  }
}

function newMembership(code: string): CircleMembership {
  return { code, memberId: randomHex(16), memberToken: randomHex(32), joinedAt: Date.now(), showRanking: false, room: null, roomJoinedAt: null, waves: {} };
}

function checkRoom(friends: FriendsSettings) {
  if (!friends.enabled) throw new CircleError('Turn on Study with friends first.');
  if (friends.circles.length >= MAX_CIRCLES) throw new CircleError(`You can be in up to ${MAX_CIRCLES} circles. Leave one to make room.`);
}

export async function createCircle(name: string): Promise<string> {
  const { friends } = await getSettings();
  checkRoom(friends);
  const code = formatSyncCode(normalizeSyncCode(newSyncCode())!);
  const keys = await keysFor(code);
  const meta: CircleMeta = { v: 1, name: name.trim().slice(0, MAX_CIRCLE_NAME) || DEFAULT_META.name, timedOnly: false };
  const c = newMembership(code);
  // The first write claims the circle on the server; only then does it exist for anyone else.
  await claimSlot(code, keys, friends, c);
  // Saved straight after the claim: if anything later fails, this device still holds the token to leave.
  await mutateFriends((f) => ({ ...f, circles: [...f.circles, c] }));
  setState(code, { meta });
  // A failed name write just leaves the default name; it can be renamed in circle settings.
  await circlePutMeta(keys.id, keys.token, await seal(meta, keys.key)).catch(() => setState(code, { meta: DEFAULT_META }));
  await refresh(code);
  return code;
}

export async function joinCircle(typed: string): Promise<string> {
  const norm = normalizeSyncCode(typed);
  if (!norm) throw new CircleError('A circle code is 20 letters and numbers, like ABCDE-FGHJK-MNPQR-STVWX.');
  const code = formatSyncCode(norm);
  const { friends } = await getSettings();
  if (friends.circles.some((c) => c.code === code)) return code;
  checkRoom(friends);
  const keys = await keysFor(code);
  const dump = await circleGet(keys.id, keys.token);
  if (!dump) throw new CircleError("There's no circle with that code. Check it, or ask for a fresh one (a circle disappears after 14 quiet days).");
  const c = newMembership(code);
  await claimSlot(code, keys, friends, c);
  await mutateFriends((f) => ({ ...f, circles: [...f.circles, c] }));
  await refresh(code);
  return code;
}

/** The first write of my entry, before the membership is saved (so a failed join leaves nothing behind). */
async function claimSlot(code: string, keys: SyncKeys, friends: FriendsSettings, c: CircleMembership): Promise<void> {
  const entry = await buildMyEntry(friends, c);
  await circlePutEntry(keys.id, keys.token, c.memberId, c.memberToken, await seal(entry, keys.key));
  lastSent.set(code, fingerprint(entry));
  showMine(code, c.memberId, entry);
}

/**
 * Leave: the server deletes my entry at once. With `anyway`, a failed request still removes the circle here
 * (the server deletes any entry not written for 14 days).
 */
export async function leaveCircle(code: string, opts: { anyway?: boolean } = {}): Promise<void> {
  const { friends } = await getSettings();
  const c = friends.circles.find((x) => x.code === code);
  if (!c) return;
  try {
    const keys = await keysFor(code);
    await circleLeave(keys.id, keys.token, c.memberId, c.memberToken);
  } catch (err) {
    if (!opts.anyway) throw err;
  }
  await mutateFriends((f) => ({ ...f, circles: f.circles.filter((x) => x.code !== code) }));
  lastSent.delete(code);
  states.delete(code);
  subs.forEach((f) => f());
}

export async function updateCircleMeta(code: string, patch: Partial<Omit<CircleMeta, 'v'>>): Promise<void> {
  const meta: CircleMeta = { ...circleState(code).meta, ...patch, v: 1 };
  meta.name = meta.name.trim().slice(0, MAX_CIRCLE_NAME) || DEFAULT_META.name;
  const keys = await keysFor(code);
  await circlePutMeta(keys.id, keys.token, await seal(meta, keys.key));
  setState(code, { meta });
}

export const setShowRanking = (code: string, on: boolean) => patchCircle(code, { showRanking: on });

/** A quiet 👋: it shows next to my name in their list for a day. No notification, nothing to answer. */
export async function wave(code: string, memberId: string): Promise<void> {
  const c = (await getSettings()).friends.circles.find((x) => x.code === code);
  if (!c) return;
  await patchCircle(code, { waves: { ...(c.waves ?? {}), [memberId]: Date.now() } });
  await publish(code);
}

/* ---------------- focus rooms ---------------- */

type StartFocus = () => Promise<unknown>;

/** Open a room (I'm the host) or join one; starts my focus timer if none is running. */
export async function enterRoom(code: string, roomKey: string | null, startFocus: StartFocus): Promise<void> {
  const { friends } = await getSettings();
  const c = friends.circles.find((x) => x.code === code);
  if (!c) return;
  if (!friends.shareLive) throw new CircleError('Focus rooms need “Show when I’m studying” on.');
  await patchCircle(code, { room: roomKey ?? `${c.memberId}:${Date.now()}`, roomJoinedAt: Date.now() });
  const p = primaryTimer();
  if (!p || p.phase !== 'focus') await startFocus();
  await publish(code);
}

/** My focus session ended: leave every room. Returns what to tell the person (nothing dies, leaving is just leaving). */
export async function leaveRooms(now = Date.now()): Promise<string | null> {
  const { friends } = await getSettings();
  const inRooms = friends.circles.filter((c) => c.room);
  if (!inRooms.length) return null;
  let message: string | null = null;
  for (const c of inRooms) {
    const others = circleState(c.code).members.filter((m) => m.id !== c.memberId && m.entry.rm === c.room && m.entry.s !== null).length;
    const min = c.roomJoinedAt ? Math.round((now - c.roomJoinedAt) / MINUTE) : 0;
    if (!message && min > 0) message = others ? `You focused ${min} min in the room with ${others} other${others === 1 ? '' : 's'}.` : `You focused ${min} min in the room.`;
  }
  await mutateFriends((f) => ({ ...f, circles: f.circles.map((c) => (c.room ? { ...c, room: null, roomJoinedAt: null } : c)) }));
  return message;
}

/* ---------------- the switch ---------------- */

export async function enableFriends(nickname: string): Promise<void> {
  await mutateFriends((f) => ({ ...f, enabled: true, nickname: nickname.trim().slice(0, 24) }));
}

/** Turning it off leaves every circle (deleting my entries) and forgets them here. The card key is kept. */
export async function disableFriends(): Promise<{ unreachable: number }> {
  const { friends } = await getSettings();
  let unreachable = 0;
  for (const c of friends.circles) {
    try {
      const keys = await keysFor(c.code);
      await circleLeave(keys.id, keys.token, c.memberId, c.memberToken);
    } catch {
      unreachable++;
    }
  }
  await mutateFriends((f) => ({ ...DEFAULT_FRIENDS, cardKey: f.cardKey }));
  lastSent.clear();
  states.clear();
  subs.forEach((f) => f());
  return { unreachable };
}

export async function setNickname(nickname: string): Promise<void> {
  await mutateFriends((f) => ({ ...f, nickname: nickname.trim().slice(0, 24) }));
  await publishAll();
}

export async function setAvatar(avatar: string): Promise<void> {
  await mutateFriends((f) => ({ ...f, avatar: cleanAvatar(avatar) }));
  await publishAll();
}

export async function setShareSubjects(on: boolean): Promise<void> {
  await mutateFriends((f) => ({ ...f, shareSubjects: on }));
  await publishAll();
}

export async function setShareLive(on: boolean): Promise<void> {
  await mutateFriends((f) => ({ ...f, shareLive: on, circles: on ? f.circles : f.circles.map((c) => ({ ...c, room: null, roomJoinedAt: null })) }));
  await publishAll();
}

/* ---------------- week cards ---------------- */

export async function myWeekCard(): Promise<string> {
  let { friends } = await getSettings();
  if (!friends.cardKey) friends = await mutateFriends((f) => (f.cardKey ? f : { ...f, cardKey: newCardKey() }));
  const week = currentWeek();
  const { timedMin, recoveredMin, ...detail } = await myWeekStats(friends, week);
  return makeCard(friends.cardKey!, { nick: friends.nickname || 'Friend', week, timedMin, recoveredMin, avatar: friends.avatar, detail });
}

/** This device's week as a person on the shared page (for week cards, where there's no circle entry). */
export async function myWeekPerson() {
  const { friends } = await getSettings();
  const week = currentWeek();
  const { timedMin, recoveredMin, ...detail } = await myWeekStats(friends, week);
  return { key: 'me', nick: friends.nickname || 'Friend', avatar: cleanAvatar(friends.avatar), me: true, timedMin, recoveredMin, detail };
}

export type AddCardResult = 'added' | 'updated' | 'older' | 'stale' | 'mine' | 'invalid';

export async function addWeekCard(text: string): Promise<{ result: AddCardResult; nick?: string }> {
  const card = readCard(text);
  if (!card) return { result: 'invalid' };
  const { friends } = await getSettings();
  if (friends.cardKey?.pub === card.k) return { result: 'mine', nick: card.n };
  let result: AddCardResult = 'invalid';
  await mutateFriends((f) => {
    const r = keepCard(f.cards, card, currentWeek());
    result = r.result;
    return { ...f, cards: r.cards };
  });
  return { result, nick: card.n };
}

export const removeWeekCard = (key: string) => mutateFriends((f) => ({ ...f, cards: f.cards.filter((c) => c.key !== key) }));

/* ---------------- background ---------------- */

/**
 * Keeps this device's entries current: when a focus timer starts, pauses, resumes or ends (debounced), every
 * 30 minutes and when the app comes back to the front (catches synced or hand-added sessions and the new week).
 * Each circle is only written when its entry actually changed. Does nothing at all while the feature is off.
 */
export function startCirclesLoop(engine: { subscribe(fn: () => void): () => void; primary(): TimerState | undefined }, onRoomLeft: (message: string) => void) {
  setPrimarySource(() => engine.primary());
  const keyOf = (t: TimerState | undefined) => (t ? `${t.id}:${t.phase}:${t.status}` : 'none');
  // Start from the timer as it is now: a focus session restored at launch must still count as "in focus",
  // or its end would never be noticed (the engine only notifies on changes).
  let lastKey = keyOf(engine.primary());
  let lastFocus = engine.primary()?.phase === 'focus';
  let debounce: ReturnType<typeof setTimeout> | undefined;
  /** Kept until the debounced run: a quick focus → none → break must still count as the focus ending. */
  let pendingEnded = false;
  // Closed mid-room with no timer left running: forget the room, so the next session doesn't land back in it.
  if (!lastFocus) void leaveRooms().catch(() => undefined);

  const unsub = engine.subscribe(() => {
    const p = engine.primary();
    const key = keyOf(p);
    if (key === lastKey) return;
    lastKey = key;
    const focus = p?.phase === 'focus';
    pendingEnded ||= lastFocus && !focus;
    lastFocus = focus;
    clearTimeout(debounce);
    debounce = setTimeout(async () => {
      const ended = pendingEnded;
      pendingEnded = false;
      const { friends } = await getSettings();
      if (!friends.enabled || !friends.circles.length) return;
      if (ended) {
        const msg = await leaveRooms();
        if (msg) onRoomLeft(msg);
      }
      await publishAll();
    }, 2500);
  });
  const tick = () => void publishAll();
  const first = setTimeout(tick, 15_000);
  const every = setInterval(tick, 30 * MINUTE);
  const onVisible = () => !document.hidden && tick();
  document.addEventListener('visibilitychange', onVisible);
  // Keep the kept week cards to this week and last.
  void getSettings().then(({ friends }) => {
    if (friends.cards.length && pruneCards(friends.cards, currentWeek()).length !== friends.cards.length) void mutateFriends((f) => ({ ...f, cards: pruneCards(f.cards, currentWeek()) }));
  });
  return {
    stop() {
      unsub();
      clearTimeout(debounce);
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener('visibilitychange', onVisible);
    },
  };
}
