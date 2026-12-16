import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/config/api', () => ({ API_BASE: 'https://api.test' }));

// @ts-expect-error plain JS module, deployed as-is
import worker, { CircleRoom } from '../worker/index.js';
import { db, flushTombstones } from '@/db/schema';
import { getSettings, updateSettings } from '@/db/settings';
import { addManualSession } from '@/db/repo';
import { addDays, dayStart, MINUTE, today, weekStart } from '@/engine/time';
import type { Session, TimerState } from '@/engine/types';
import { buildView, formatMinutes, headline, parseEntry, weekStats, weekTotals, type CircleEntry } from '@/circles/entry';
import { cleanAvatar, readAvatar } from '@/circles/avatars';
import { keepCard, makeCard, newCardKey, readCard } from '@/circles/cards';
import {
  addWeekCard,
  circleState,
  createCircle,
  disableFriends,
  enableFriends,
  enterRoom,
  joinCircle,
  leaveCircle,
  leaveRooms,
  liveSince,
  myWeekCard,
  publish,
  refresh,
  setAvatar,
  setPrimarySource,
  setShareSubjects,
  startCirclesLoop,
  updateCircleMeta,
  wave,
} from '@/circles';

const WEEK = '2026-12-14';

const session = (p: Partial<Session>): Session => ({
  id: Math.random().toString(36),
  start: 0,
  end: 0,
  tz: 0,
  day: WEEK,
  phase: 'focus',
  plannedMs: 0,
  actualMs: 0,
  timedMs: 0,
  recoveredMs: 0,
  pausedMs: 0,
  overtimeMs: 0,
  source: 'timed',
  createdAt: 0,
  ...p,
});

describe('circles: weekly totals', () => {
  it('splits timed and recovered, and leaves out imports, breaks, deleted and other weeks', () => {
    const t = weekTotals(
      [
        session({ actualMs: 50 * MINUTE, timedMs: 50 * MINUTE }),
        session({ source: 'adjusted', actualMs: 40 * MINUTE, timedMs: 30 * MINUTE, recoveredMs: 10 * MINUTE }),
        session({ source: 'manual', actualMs: 20 * MINUTE }),
        session({ source: 'imported', actualMs: 300 * 60 * MINUTE }),
        session({ phase: 'short', actualMs: 5 * MINUTE }),
        session({ deleted: true, actualMs: 99 * MINUTE }),
        session({ day: addDays(WEEK, 7), actualMs: 99 * MINUTE }),
        session({ day: addDays(WEEK, 6), actualMs: 10 * MINUTE }),
      ],
      WEEK,
    );
    expect(t).toEqual({ timedMin: 90, recoveredMin: 30 });
  });

  it('breaks the week down by day, with sessions, the longest one and rest taken', () => {
    const s = weekStats(
      [
        session({ actualMs: 50 * MINUTE, timedMs: 50 * MINUTE }),
        session({ day: addDays(WEEK, 2), source: 'adjusted', actualMs: 40 * MINUTE, timedMs: 30 * MINUTE }),
        session({ day: addDays(WEEK, 6), source: 'manual', actualMs: 20 * MINUTE }),
        session({ phase: 'short', actualMs: 5 * MINUTE }),
        session({ phase: 'long', day: addDays(WEEK, 2), actualMs: 15 * MINUTE }),
        session({ phase: 'short', source: 'imported', actualMs: 99 * MINUTE }),
        session({ bulk: true, actualMs: 600 * MINUTE }),
      ],
      WEEK,
    );
    expect(s).toEqual({ timedMin: 80, recoveredMin: 30, dt: [50, 0, 30, 0, 0, 0, 0], dr: [0, 0, 10, 0, 0, 0, 20], ns: 3, lg: 50, b: 20, sj: [] });
  });

  it('adds up the top five subjects, biggest first, only when subjects are given', () => {
    const subjects = new Map(['bio', 'math', 'chem', 'art', 'hist', 'geo'].map((id, i) => [id, { name: id.toUpperCase(), color: i === 5 ? 'red' : '#112233' }]));
    const sessions = [
      session({ boardId: 'math', actualMs: 30 * MINUTE, timedMs: 30 * MINUTE }),
      session({ boardId: 'bio', actualMs: 50 * MINUTE, timedMs: 50 * MINUTE }),
      session({ boardId: 'math', source: 'manual', actualMs: 40 * MINUTE }),
      session({ boardId: 'chem', actualMs: 10 * MINUTE, timedMs: 10 * MINUTE }),
      session({ boardId: 'art', actualMs: 9 * MINUTE, timedMs: 9 * MINUTE }),
      session({ boardId: 'hist', actualMs: 8 * MINUTE, timedMs: 8 * MINUTE }),
      session({ boardId: 'geo', actualMs: 7 * MINUTE, timedMs: 7 * MINUTE }),
      session({ boardId: 'gone', actualMs: 99 * MINUTE, timedMs: 99 * MINUTE }),
      session({ boardId: 'bio', source: 'imported', actualMs: 999 * MINUTE }),
      session({ boardId: 'bio', phase: 'short', actualMs: 5 * MINUTE }),
    ];
    expect(weekStats(sessions, WEEK, subjects).sj).toEqual([
      ['MATH', '#112233', 70],
      ['BIO', '#112233', 50],
      ['CHEM', '#112233', 10],
      ['ART', '#112233', 9],
      ['HIST', '#112233', 8],
    ]);
    expect(weekStats(sessions, WEEK).sj).toEqual([]);
  });
});

describe('circles: avatars', () => {
  it('keeps known avatars and turns anything else into plain Pomo', () => {
    expect(readAvatar('pomo-gradcap.3')).toMatchObject({ kind: 'pomo', outfit: 'gradcap' });
    expect(readAvatar('fox.1')).toMatchObject({ kind: 'emoji', emoji: '🦊' });
    for (const bad of ['pomo-jetpack.1', 'fox.9', '<img>.1', 42, null, 'fox']) expect(cleanAvatar(bad)).toBe('pomo.0');
  });

  it('entries from older apps (no avatar, no detail) still read, with zeros', () => {
    const e = parseEntry(JSON.stringify({ v: 1, n: 'Old', w: WEEK, t: 10, r: 0, s: null, rm: null, wv: {}, at: 1 }))!;
    expect(e).toMatchObject({ av: 'pomo.0', dt: [0, 0, 0, 0, 0, 0, 0], ns: 0, lg: 0, b: 0 });
    const odd = parseEntry(JSON.stringify({ v: 1, n: 'X', w: WEEK, av: 'cat.2', dt: [1, 2, 3], dr: [5000, -4, 'x', 1, 1, 1, 1], ns: 1e9, lg: -3 }))!;
    expect(odd).toMatchObject({ av: 'cat.2', dt: [0, 0, 0, 0, 0, 0, 0], dr: [1440, 0, 0, 1, 1, 1, 1], ns: 500, lg: 0, sj: [] });
    const subj = parseEntry(JSON.stringify({ v: 1, n: 'X', w: WEEK, sj: [['Bio\u0000logy', 'url(x)', 30], ['Maths', '#00ff00', 90], 'junk', ['', '#000000', 5], ['Zero', '#000000', 0]] }))!;
    expect(subj.sj).toEqual([
      ['Maths', '#00ff00', 90],
      ['Biology', '#B8AFA3', 30],
    ]);
  });
});

describe('circles: entries and the view', () => {
  const entry = (p: Partial<CircleEntry>): CircleEntry => ({ v: 1, av: 'pomo.0', n: 'X', w: WEEK, t: 0, r: 0, s: null, rm: null, wv: {}, at: 0, dt: [0, 0, 0, 0, 0, 0, 0], dr: [0, 0, 0, 0, 0, 0, 0], ns: 0, lg: 0, b: 0, sj: [], ...p });
  const A = 'a'.repeat(32);
  const B = 'b'.repeat(32);
  const C = 'c'.repeat(32);
  const now = dayStart(WEEK) + 3 * 24 * 60 * MINUTE;

  it('drops malformed entries and cleans what it keeps', () => {
    expect(parseEntry('nope')).toBeNull();
    expect(parseEntry(JSON.stringify({ v: 2, w: WEEK }))).toBeNull();
    const e = parseEntry(JSON.stringify({ v: 1, n: '  Ana\u0007'.padEnd(80, '!'), w: WEEK, t: -5, r: 1e9, s: 'x', rm: 'bogus', wv: { nothex: 1, [A]: 5 } }))!;
    expect(e.n.length).toBeLessThanOrEqual(24);
    expect(e.n.startsWith('Ana')).toBe(true);
    expect(e).toMatchObject({ t: 0, r: 7 * 24 * 60, s: null, rm: null, wv: { [A]: 5 } });
  });

  it('lists alphabetically by default and ranks only when asked', () => {
    const members = [
      { id: A, entry: entry({ n: 'zoe', t: 10 }) },
      { id: B, entry: entry({ n: 'Ana', t: 30, r: 100 }) },
      { id: C, entry: entry({ n: 'mo', t: 50 }) },
    ];
    expect(buildView(members, { meId: A, week: WEEK, timedOnly: false, ranked: false, now }).rows.map((r) => r.nick)).toEqual(['Ana', 'mo', 'zoe']);
    expect(buildView(members, { meId: A, week: WEEK, timedOnly: false, ranked: true, now }).rows.map((r) => r.nick)).toEqual(['Ana', 'mo', 'zoe']);
    expect(buildView(members, { meId: A, week: WEEK, timedOnly: true, ranked: true, now }).rows.map((r) => r.nick)).toEqual(['mo', 'Ana', 'zoe']);
  });

  it('counts the group total, honoring timed-only, and shows earlier weeks as a new week', () => {
    const members = [
      { id: A, entry: entry({ t: 60, r: 30 }) },
      { id: B, entry: entry({ w: addDays(WEEK, -7), t: 500 }) },
    ];
    const v = buildView(members, { meId: A, week: WEEK, timedOnly: false, ranked: false, now });
    expect(v.totalMin).toBe(90);
    expect(v.rows.find((r) => r.id === B)).toMatchObject({ thisWeek: false, countedMin: 0 });
    expect(buildView(members, { meId: A, week: WEEK, timedOnly: true, ranked: false, now }).totalMin).toBe(60);
    expect(headline(v, 2)).toBe('Your circle focused 1 h 30 min together this week.');
    expect(headline(v, 1)).toMatch(/Just you/);
    expect(formatMinutes(31 * 60 + 5)).toBe('31 h');
  });

  it('shows who is studying now and groups focus rooms, ignoring timers left on for half a day', () => {
    const room = `${A}:${now - 10 * MINUTE}`;
    const v = buildView(
      [
        { id: A, entry: entry({ n: 'Ana', s: now - 10 * MINUTE, rm: room }) },
        { id: B, entry: entry({ n: 'Bo', s: now - 3 * MINUTE, rm: room }) },
        { id: C, entry: entry({ n: 'Cy', s: now - 13 * 60 * MINUTE, rm: room }) },
      ],
      { meId: B, week: WEEK, timedOnly: false, ranked: false, now },
    );
    expect(v.studying.map((r) => r.nick)).toEqual(['Ana', 'Bo']);
    expect(v.rooms).toHaveLength(1);
    expect(v.rooms[0]).toMatchObject({ hostId: A, hostNick: 'Ana' });
    expect(v.rooms[0].members.map((m) => m.nick)).toEqual(['Ana', 'Bo']);
  });

  it('shows a wave aimed at me for a day', () => {
    const members = [{ id: A, entry: entry({ wv: { [B]: now - 60 * MINUTE } }) }, { id: B, entry: entry({}) }];
    expect(buildView(members, { meId: B, week: WEEK, timedOnly: false, ranked: false, now }).rows.find((r) => r.id === A)!.wavedAtMe).toBe(now - 60 * MINUTE);
    expect(buildView(members, { meId: B, week: WEEK, timedOnly: false, ranked: false, now: now + 25 * 60 * MINUTE }).rows.find((r) => r.id === A)!.wavedAtMe).toBeNull();
  });

  it('works out the running session start from its total, not a ticking clock', () => {
    const t = { phase: 'focus', status: 'running', runs: [[1000, null]], backdatedMs: 10 * MINUTE, backfillMs: 0, adjustMs: 0 } as unknown as TimerState;
    expect(liveSince(t, 1000 + 5 * MINUTE)).toBe(1000 - 10 * MINUTE);
    expect(liveSince({ ...t, status: 'paused' }, 5000)).toBeNull();
    expect(liveSince({ ...t, phase: 'short' }, 5000)).toBeNull();
  });
});

describe('circles: week cards', () => {
  it('signs, finds a card inside chat text, and refuses a tampered one', () => {
    const key = newCardKey();
    const card = makeCard(key, { nick: 'Ana', week: WEEK, timedMin: 400, recoveredMin: 20 });
    expect(readCard(`[10:42] Ana: my week ${card} 🍅`)).toMatchObject({ n: 'Ana', w: WEEK, t: 400, r: 20, k: key.pub, av: 'pomo.0' });
    const detailed = makeCard(key, { nick: 'Ana', week: WEEK, timedMin: 60, recoveredMin: 0, avatar: 'owl.4', detail: { dt: [60, 0, 0, 0, 0, 0, 0], dr: [0, 0, 0, 0, 0, 0, 0], ns: 2, lg: 35, b: 10, sj: [] } });
    expect(readCard(detailed)).toMatchObject({ av: 'owl.4', dt: [60, 0, 0, 0, 0, 0, 0], ns: 2, lg: 35, b: 10 });
    const [p, payload, sig] = card.split('.');
    const forged = btoa(atob(payload.replace(/-/g, '+').replace(/_/g, '/')).replace('400', '900')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(readCard(`${p}.${forged}.${sig}`)).toBeNull();
    expect(readCard('hello')).toBeNull();
  });

  it('keeps the newest card per friend and drops cards older than last week', () => {
    const key = newCardKey();
    const read = (week: string, t: number) => readCard(makeCard(key, { nick: 'Ana', week, timedMin: t, recoveredMin: 0 }))!;
    let r = keepCard([], read(WEEK, 10), WEEK);
    expect(r.result).toBe('added');
    r = keepCard(r.cards, read(addDays(WEEK, -7), 5), WEEK);
    expect(r.result).toBe('older');
    r = keepCard(r.cards, read(WEEK, 20), WEEK);
    expect(r).toMatchObject({ result: 'updated', cards: [{ timedMin: 20 }] });
    expect(keepCard(r.cards, read(addDays(WEEK, -14), 5), WEEK).result).toBe('stale');
    expect(keepCard(r.cards, read('2099-01-05', 5), WEEK).result).toBe('stale');
    // Two weeks on, this week's card is stale and the kept ones are pruned.
    expect(keepCard(r.cards, read(WEEK, 20), addDays(WEEK, 14))).toMatchObject({ result: 'stale', cards: [] });
  });
});

/* ---------------- the whole loop, against the real Worker ---------------- */

function makeServer() {
  const objects = new Map<string, InstanceType<typeof CircleRoom>>();
  const datas = new Map<string, Map<string, unknown>>();
  const ns = {
    idFromName: (n: string) => n,
    get: (n: string) => {
      let room = objects.get(n);
      if (!room) {
        const data = new Map<string, unknown>();
        datas.set(n, data);
        const storage = {
          get: async (k: string) => structuredClone(data.get(k)),
          put: async (k: string, v: unknown) => void data.set(k, structuredClone(v)),
          delete: async (k: string) => data.delete(k),
          list: async ({ prefix, limit }: { prefix: string; limit?: number }) => new Map([...data].filter(([k]) => k.startsWith(prefix)).slice(0, limit ?? Infinity)),
          deleteAll: async () => data.clear(),
          setAlarm: async () => undefined,
          deleteAlarm: async () => undefined,
        };
        room = new CircleRoom({ storage }, {});
        objects.set(n, room);
      }
      return { fetch: (url: string, init?: RequestInit) => room!.fetch(new Request(url, init)) };
    },
  };
  const env = { CIRCLES: ns };
  const requests: string[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    requests.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
    const { signal: _s, ...rest } = init ?? {};
    return worker.fetch(new Request(url, rest), env) as Promise<Response>;
  };
  return { fetchImpl, requests, datas };
}

async function wipe() {
  await Promise.all(db.tables.filter((t) => t.name !== 'tombstones').map((t) => t.clear()));
  await flushTombstones();
  await db.tombstones.clear();
}

/** Each "device" keeps its own settings row; swap them in and out of the one test database. */
async function asDevice<T>(friends: Awaited<ReturnType<typeof getSettings>>['friends'] | null, fn: () => Promise<T>) {
  if (friends) await updateSettings({ friends });
  const out = await fn();
  return { out, friends: (await getSettings()).friends };
}

let server: ReturnType<typeof makeServer>;
beforeEach(async () => {
  await wipe();
  server = makeServer();
  vi.stubGlobal('fetch', server.fetchImpl);
  setPrimarySource(() => undefined);
});
afterEach(() => vi.unstubAllGlobals());

describe('circles: end to end', () => {
  it('sends nothing at all while the feature is off', async () => {
    expect(await publish('ABCDE-FGHJK-MNPQR-STVWX')).toBe(false);
    await expect(createCircle('Library')).rejects.toThrow(/Turn on/);
    expect(server.requests).toEqual([]);
  });

  it('creates, joins, shares weekly minutes, waves, leaves, and the server sees only ciphertext', async () => {
    const now = Date.now();
    await db.boards.put({ id: 'b-chem', name: 'Organic chemistry', color: '#7FC8A9', order: 0 });
    await addManualSession({ start: now - 30 * MINUTE, end: now, durationMs: 30 * MINUTE, phase: 'focus', kind: 'entry', boardId: 'b-chem' });

    // Device A creates the circle.
    const a = await asDevice(null, async () => {
      await enableFriends('Ana');
      await setAvatar('pomo-wizard.5');
      return createCircle('Thursday library');
    });
    const code = a.out;
    expect(circleState(code).meta.name).toBe('Thursday library');

    // Device B joins with the code (its own sessions: none this week).
    await db.sessions.clear();
    let b: { out: string | null; friends: Awaited<ReturnType<typeof getSettings>>['friends'] } = await asDevice({ ...a.friends, enabled: false, circles: [] }, async () => {
      await enableFriends('Bo');
      return joinCircle(code.toLowerCase().replace(/-/g, ' '));
    });
    expect(b.out).toBe(code);
    const view = circleState(code);
    expect(view.members.map((m) => m.entry.n).sort()).toEqual(['Ana', 'Bo']);
    const dayOfWeek = Math.round((dayStart(today()) - dayStart(weekStart(today()))) / (24 * 60 * MINUTE));
    const dr = [0, 0, 0, 0, 0, 0, 0];
    dr[dayOfWeek] = 30;
    expect(view.members.find((m) => m.entry.n === 'Ana')!.entry).toMatchObject({ t: 0, r: 30, w: weekStart(today()), av: 'pomo-wizard.5', dr, ns: 1, lg: 30, sj: [['Organic chemistry', '#7FC8A9', 30]] });

    // Nothing readable on the server.
    const rows = [...[...server.datas.values()][0].values()] as Array<{ blob?: string }>;
    const bytes = rows.filter((r) => r.blob).map((r) => Buffer.from(r.blob!, 'base64').toString('latin1')).join('|');
    expect(bytes.length).toBeGreaterThan(100);
    for (const plain of ['"n":', 'Ana', 'Thursday library', '"w":', 'wizard', '"dr":', 'Organic chemistry']) expect(bytes).not.toContain(plain);

    // B waves at A; unchanged entries are not re-sent.
    const aId = a.friends.circles[0].memberId;
    b = await asDevice(b.friends, async () => {
      await wave(code, aId);
      const before = server.requests.length;
      expect(await publish(code)).toBe(false);
      expect(server.requests.length).toBe(before);
      return null;
    });

    // A sees the wave and renames the circle; timed-only is shared.
    a.friends.circles[0] = { ...a.friends.circles[0] };
    await asDevice(a.friends, async () => {
      await refresh(code);
      const bo = circleState(code).members.find((m) => m.entry.n === 'Bo')!;
      expect(bo.entry.wv[aId]).toBeGreaterThan(0);
      await updateCircleMeta(code, { timedOnly: true });
      return null;
    });

    // B leaves: its entry is gone at once.
    await asDevice(b.friends, async () => {
      await leaveCircle(code);
      return null;
    });
    await asDevice(a.friends, async () => {
      await refresh(code);
      expect(circleState(code).members.map((m) => m.entry.n)).toEqual(['Ana']);
      expect(circleState(code).meta.timedOnly).toBe(true);
      return null;
    });
  });

  it('writes an unchanged entry once, even when refreshes and publishes overlap', async () => {
    await enableFriends('Ana');
    const code = await createCircle('Quiet');
    await Promise.all([refresh(code), refresh(code), publish(code), publish(code)]);
    const entryWrites = server.requests.filter((r) => r.startsWith('PUT') && r.includes('/m/'));
    const reads = server.requests.filter((r) => r.startsWith('GET'));
    expect(entryWrites).toHaveLength(1);
    expect(reads.length).toBeLessThanOrEqual(2);
  });

  it('refuses a code nobody made', async () => {
    await enableFriends('Ana');
    await expect(joinCircle('ABCDE-FGHJK-MNPQR-STVWX')).rejects.toThrow(/no circle with that code/);
    expect((await getSettings()).friends.circles).toEqual([]);
  });

  it('shares a running focus timer and rooms only with "Show when I\'m studying" on', async () => {
    await enableFriends('Ana');
    const code = await createCircle('Room test');
    let running: TimerState | undefined;
    setPrimarySource(() => running);
    await enterRoom(code, null, async () => {
      running = { id: 't1', phase: 'focus', status: 'running', runs: [[Date.now() - 5 * MINUTE, null]], backdatedMs: 0, backfillMs: 0, adjustMs: 0 } as unknown as TimerState;
    });
    const mine = () => circleState(code).members[0].entry;
    expect(mine().s).not.toBeNull();
    expect(mine().rm).toMatch(/^[0-9a-f]{32}:\d+$/);

    running = undefined;
    const msg = await leaveRooms(Date.now() + 52 * MINUTE);
    expect(msg).toBe('You focused 52 min in the room.');
    await publish(code);
    expect(mine()).toMatchObject({ s: null, rm: null });
  });

  it('notices the end of a focus session that was already running when the app opened, and leaves the room', async () => {
    vi.stubGlobal('document', { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined });
    await enableFriends('Ana');
    const code = await createCircle('Reopened');
    let running: TimerState | undefined = { id: 't1', phase: 'focus', status: 'running', runs: [[Date.now() - 5 * MINUTE, null]], backdatedMs: 0, backfillMs: 0, adjustMs: 0 } as unknown as TimerState;
    setPrimarySource(() => running);
    await enterRoom(code, null, async () => undefined);
    // The app restarts with the timer still running: the loop starts after the engine has restored it.
    const listeners = new Set<() => void>();
    const messages: string[] = [];
    const loop = startCirclesLoop({ subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)), primary: () => running }, (m) => messages.push(m));
    running = undefined;
    listeners.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 2800));
    loop.stop();
    expect((await getSettings()).friends.circles[0].room).toBeNull();
    expect(messages).toHaveLength(0); // under a minute in the room: nothing to say
    expect(circleState(code).members[0].entry).toMatchObject({ s: null, rm: null });
  });

  it('still leaves the room when a break starts right after the focus session ends', async () => {
    vi.stubGlobal('document', { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined });
    await enableFriends('Ana');
    const code = await createCircle('Quick break');
    let running: TimerState | undefined = { id: 't1', phase: 'focus', status: 'running', runs: [[Date.now(), null]], backdatedMs: 0, backfillMs: 0, adjustMs: 0 } as unknown as TimerState;
    setPrimarySource(() => running);
    await enterRoom(code, null, async () => undefined);
    const listeners = new Set<() => void>();
    const loop = startCirclesLoop({ subscribe: (fn) => (listeners.add(fn), () => listeners.delete(fn)), primary: () => running }, () => undefined);
    running = undefined;
    listeners.forEach((f) => f());
    running = { id: 't2', phase: 'short', status: 'running', runs: [[Date.now(), null]], backdatedMs: 0, backfillMs: 0, adjustMs: 0 } as unknown as TimerState;
    listeners.forEach((f) => f());
    await new Promise((r) => setTimeout(r, 2800));
    loop.stop();
    expect((await getSettings()).friends.circles[0].room).toBeNull();
  });

  it('turning it off leaves every circle and forgets them', async () => {
    await enableFriends('Ana');
    const code = await createCircle('Bye');
    const r = await disableFriends();
    expect(r.unreachable).toBe(0);
    expect((await getSettings()).friends).toMatchObject({ enabled: false, circles: [] });
    expect([...server.datas.values()][0].size).toBe(0);
    expect(circleState(code).members).toEqual([]);
  });

  it('week cards: my card round-trips to a friend, and my own card is recognised', async () => {
    await db.sessions.clear();
    await enableFriends('Ana');
    const card = await myWeekCard();
    expect(await addWeekCard(card)).toEqual({ result: 'mine', nick: 'Ana' });
    const friend = makeCard(newCardKey(), { nick: 'Bo', week: weekStart(today()), timedMin: 120, recoveredMin: 0 });
    expect(await addWeekCard(`Bo: ${friend}`)).toEqual({ result: 'added', nick: 'Bo' });
    expect((await getSettings()).friends.cards).toMatchObject([{ nick: 'Bo', timedMin: 120, avatar: 'pomo.0', dt: [0, 0, 0, 0, 0, 0, 0] }]);
    expect(await addWeekCard('garbage')).toEqual({ result: 'invalid' });

    // Subjects ride along, unless the person turns "Share my subjects" off.
    await db.boards.put({ id: 'b-art', name: 'Life drawing', color: '#F28AB2', order: 0 });
    const now = Date.now();
    await addManualSession({ start: now - 20 * MINUTE, end: now, durationMs: 20 * MINUTE, phase: 'focus', kind: 'entry', boardId: 'b-art' });
    expect(readCard(await myWeekCard())!.sj).toEqual([['Life drawing', '#F28AB2', 20]]);
    await setShareSubjects(false);
    expect(readCard(await myWeekCard())!.sj).toEqual([]);
    expect(server.requests).toEqual([]);
  });

  it('never puts circles in a backup', async () => {
    const { buildBackup } = await import('@/db/backup');
    await enableFriends('Ana');
    await createCircle('Secret');
    const b = await buildBackup();
    expect(JSON.stringify(b.settings)).not.toContain((await getSettings()).friends.circles[0].code);
  });
});
