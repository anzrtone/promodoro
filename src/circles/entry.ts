/**
 * Study circles, the pure part: what each member shares, this week's totals, and how a circle is shown.
 * No I/O here (see index.ts for that). Design: docs/study-with-friends.md.
 */
import { isBreak } from '@/engine/cycle';
import { addDays, MINUTE, today, weekStart } from '@/engine/time';
import type { Session } from '@/engine/types';
import { cleanAvatar } from './avatars';

export const MAX_CIRCLES = 5;
export const MAX_NICK = 24;
export const MAX_CIRCLE_NAME = 40;

/** The week in a little more detail, for the friend sheet and the shared page. Monday first. */
export interface WeekDetail {
  /** Timed focus minutes per day. */
  dt: number[];
  /** Recovered focus minutes per day. */
  dr: number[];
  /** Focus sessions. */
  ns: number;
  /** Longest focus session, minutes. */
  lg: number;
  /** Breaks taken, minutes (rest counts too). */
  b: number;
  /** Top subjects this week, most minutes first: [name, colour, focus minutes]. Empty if not shared. */
  sj: SubjectMinutes[];
}

export type SubjectMinutes = [name: string, color: string, minutes: number];

export const MAX_SUBJECTS = 5;
export const MAX_SUBJECT_NAME = 32;
export const SUBJECT_FALLBACK_COLOR = '#B8AFA3';

export const EMPTY_DETAIL: WeekDetail = { dt: [0, 0, 0, 0, 0, 0, 0], dr: [0, 0, 0, 0, 0, 0, 0], ns: 0, lg: 0, b: 0, sj: [] };

/** One member's entry. Encrypted on the device; the server never sees these fields. */
export interface CircleEntry extends WeekDetail {
  v: 1;
  /** Avatar id (see avatars.ts). */
  av: string;
  /** Nickname. */
  n: string;
  /** Monday (YYYY-MM-DD) of the week the numbers are for. */
  w: string;
  /** This week's timed focus minutes. */
  t: number;
  /** This week's recovered focus minutes (backdated, turned forward, claimed or added by hand). */
  r: number;
  /** When the running focus session effectively started (now minus its total so far), or null. */
  s: number | null;
  /** The focus room this member is in: `<host member id>:<opened ms>`. */
  rm: string | null;
  /** Latest wave this member sent to each other member (this week only). */
  wv: Record<string, number>;
  /** When the entry was made. */
  at: number;
}

export interface CircleMeta {
  v: 1;
  name: string;
  /** Count only timed minutes in the circle's totals. */
  timedOnly: boolean;
}

export const DEFAULT_META: CircleMeta = { v: 1, name: 'Study circle', timedOnly: false };

const isHex32 = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const minutes = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(Math.round(v), 7 * 24 * 60)) : 0);
const cleanText = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '');
const isRoomKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}:\d{10,14}$/.test(v);
const dayMinutes = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(Math.round(v), 24 * 60)) : 0);
const days = (v: unknown) => (Array.isArray(v) && v.length === 7 ? v.map(dayMinutes) : [...EMPTY_DETAIL.dt]);

/** The detail fields from an untrusted entry or card (older apps send none: all zeros). */
export function cleanDetail(e: Partial<WeekDetail>): WeekDetail {
  return { dt: days(e.dt), dr: days(e.dr), ns: Math.max(0, Math.min(Math.round(Number(e.ns) || 0), 500)), lg: dayMinutes(e.lg), b: minutes(e.b), sj: cleanSubjects(e.sj) };
}

/** Subjects from a friend's device: names cleaned, colours plain hex, at most five, biggest first. */
export function cleanSubjects(v: unknown): SubjectMinutes[] {
  if (!Array.isArray(v)) return [];
  const out: SubjectMinutes[] = [];
  for (const s of v) {
    if (!Array.isArray(s)) continue;
    const name = cleanText(s[0], MAX_SUBJECT_NAME);
    const m = minutes(s[2]);
    if (!name || !m) continue;
    const color = typeof s[1] === 'string' && /^#[0-9a-fA-F]{6}$/.test(s[1]) ? s[1] : SUBJECT_FALLBACK_COLOR;
    out.push([name, color, m]);
  }
  return out.sort((a, b) => b[2] - a[2]).slice(0, MAX_SUBJECTS);
}

/** Accept only well-formed entries; anything else from a friend's device is dropped, never trusted. */
export function parseEntry(json: string): CircleEntry | null {
  try {
    const e = JSON.parse(json) as Partial<CircleEntry>;
    if (e?.v !== 1 || typeof e.w !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.w)) return null;
    const wv: Record<string, number> = {};
    if (e.wv && typeof e.wv === 'object') for (const [k, t] of Object.entries(e.wv)) if (isHex32(k) && typeof t === 'number' && Number.isFinite(t)) wv[k] = t;
    return {
      ...cleanDetail(e),
      v: 1,
      av: cleanAvatar(e.av),
      n: cleanText(e.n, MAX_NICK) || 'Friend',
      w: e.w,
      t: minutes(e.t),
      r: minutes(e.r),
      s: typeof e.s === 'number' && Number.isFinite(e.s) ? e.s : null,
      rm: isRoomKey(e.rm) ? e.rm : null,
      wv,
      at: typeof e.at === 'number' ? e.at : 0,
    };
  } catch {
    return null;
  }
}

export function parseMeta(json: string): CircleMeta | null {
  try {
    const m = JSON.parse(json) as Partial<CircleMeta>;
    if (m?.v !== 1) return null;
    return { v: 1, name: cleanText(m.name, MAX_CIRCLE_NAME) || DEFAULT_META.name, timedOnly: m.timedOnly === true };
  } catch {
    return null;
  }
}

/**
 * This week's focus, split the honest way. Timed = measured by the timer. Recovered = time added after the fact
 * (backdated, turned forward, claimed from a gap, typed in). Imports never count: they are history, not this week.
 */
export function weekTotals(sessions: Session[], week: string): { timedMin: number; recoveredMin: number } {
  const { timedMin, recoveredMin } = weekStats(sessions, week);
  return { timedMin, recoveredMin };
}

/** Totals plus the per-day split, session count, longest session and rest taken (imports and lumps never count). */
export function weekStats(
  sessions: Session[],
  week: string,
  /** Subject names and colours by id. Leave out to share no subjects. */
  subjects?: Map<string, { name: string; color: string }>,
): { timedMin: number; recoveredMin: number } & WeekDetail {
  const bySubject = new Map<string, number>();
  const last = addDays(week, 6);
  const dayIndex = new Map(Array.from({ length: 7 }, (_, i) => [addDays(week, i), i]));
  const dt = [0, 0, 0, 0, 0, 0, 0];
  const dr = [0, 0, 0, 0, 0, 0, 0];
  let timed = 0;
  let recovered = 0;
  let n = 0;
  let longest = 0;
  let rest = 0;
  for (const s of sessions) {
    if (s.deleted || s.bulk || s.source === 'imported' || s.day < week || s.day > last) continue;
    if (isBreak(s.phase)) {
      rest += s.actualMs;
      continue;
    }
    if (s.phase !== 'focus') continue;
    let t = 0;
    let r = 0;
    if (s.source === 'timed') t = s.actualMs;
    else if (s.source === 'adjusted') {
      t = Math.min(s.timedMs, s.actualMs);
      r = Math.max(0, s.actualMs - t);
    } else if (s.source === 'manual') r = s.actualMs;
    timed += t;
    recovered += r;
    const i = dayIndex.get(s.day)!;
    dt[i] += t;
    dr[i] += r;
    n += 1;
    longest = Math.max(longest, s.actualMs);
    if (subjects && s.boardId && subjects.has(s.boardId)) bySubject.set(s.boardId, (bySubject.get(s.boardId) ?? 0) + t + r);
  }
  const min = (ms: number) => Math.round(ms / MINUTE);
  const sj = cleanSubjects(
    [...bySubject].map(([id, ms]) => {
      const b = subjects!.get(id)!;
      return [b.name, b.color, min(ms)];
    }),
  );
  return { timedMin: min(timed), recoveredMin: min(recovered), dt: dt.map(min), dr: dr.map(min), ns: n, lg: Math.min(min(longest), 24 * 60), b: min(rest), sj };
}

export const currentWeek = () => weekStart(today());

/** Waves older than this week are dropped from the entry, so nothing lingers. */
export function freshWaves(wv: Record<string, number>, weekStartMs: number): Record<string, number> {
  return Object.fromEntries(Object.entries(wv).filter(([, t]) => t >= weekStartMs));
}

/* ---------------- how a circle is shown ---------------- */

export interface MemberRow {
  id: string;
  nick: string;
  avatar: string;
  /** This week's detail (all zeros when the entry is from an earlier week). */
  detail: WeekDetail;
  me: boolean;
  /** False when the entry is from an earlier week: shown as "new week", no number. */
  thisWeek: boolean;
  timedMin: number;
  recoveredMin: number;
  /** What counts toward the circle (timed, plus recovered unless the circle counts only timed). */
  countedMin: number;
  /** Running focus session start, if they share it. */
  since: number | null;
  room: string | null;
  /** When they last waved at me (only within the last day). */
  wavedAtMe: number | null;
}

export interface Room {
  key: string;
  hostId: string;
  hostNick: string;
  openedAt: number;
  members: MemberRow[];
}

export interface CircleView {
  rows: MemberRow[];
  totalMin: number;
  /** How many members have focused this week. */
  activeCount: number;
  studying: MemberRow[];
  rooms: Room[];
}

/** A running session older than this is treated as a timer left on by mistake and not shown as "studying now". */
export const STALE_LIVE_MS = 12 * 60 * 60 * 1000;
const WAVE_SHOWN_MS = 24 * 60 * 60 * 1000;
/** Phone clocks drift; a friend's start a little "in the future" is their clock, not a bad entry. */
const CLOCK_SKEW_MS = 15 * MINUTE;

export function buildView(
  members: Array<{ id: string; entry: CircleEntry }>,
  opts: { meId: string; week: string; timedOnly: boolean; ranked: boolean; now: number },
): CircleView {
  const rows: MemberRow[] = members.map(({ id, entry: e }) => {
    const thisWeek = e.w === opts.week;
    const timedMin = thisWeek ? e.t : 0;
    const recoveredMin = thisWeek ? e.r : 0;
    const live = e.s !== null && e.s <= opts.now + CLOCK_SKEW_MS && opts.now - e.s < STALE_LIVE_MS;
    const waved = id !== opts.meId ? e.wv[opts.meId] : undefined;
    return {
      id,
      nick: e.n,
      avatar: e.av,
      detail: thisWeek ? { dt: e.dt, dr: e.dr, ns: e.ns, lg: e.lg, b: e.b, sj: e.sj } : EMPTY_DETAIL,
      me: id === opts.meId,
      thisWeek,
      timedMin,
      recoveredMin,
      countedMin: timedMin + (opts.timedOnly ? 0 : recoveredMin),
      since: live ? e.s : null,
      room: live ? e.rm : null,
      wavedAtMe: waved !== undefined && opts.now - waved < WAVE_SHOWN_MS ? waved : null,
    };
  });
  const byName = (a: MemberRow, b: MemberRow) => a.nick.localeCompare(b.nick, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  rows.sort(opts.ranked ? (a, b) => b.countedMin - a.countedMin || byName(a, b) : byName);

  const rooms = new Map<string, Room>();
  for (const r of rows) {
    if (!r.room) continue;
    const [hostId, opened] = r.room.split(':');
    let room = rooms.get(r.room);
    if (!room) {
      const host = rows.find((x) => x.id === hostId);
      room = { key: r.room, hostId, hostNick: host?.nick ?? 'A friend', openedAt: Number(opened), members: [] };
      rooms.set(r.room, room);
    }
    room.members.push(r);
  }

  return {
    rows,
    totalMin: rows.reduce((a, r) => a + r.countedMin, 0),
    activeCount: rows.filter((r) => r.countedMin > 0).length,
    studying: rows.filter((r) => r.since !== null).sort((a, b) => a.since! - b.since!),
    rooms: [...rooms.values()].sort((a, b) => a.openedAt - b.openedAt),
  };
}

/** "31 h", "4 h 20 min", "45 min". */
export function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h >= 10 || !m ? `${h} h` : `${h} h ${m} min`;
}

export function headline(view: CircleView, memberCount: number): string {
  if (memberCount <= 1) return 'Just you so far. Share the code and your friends will show up here.';
  if (view.totalMin === 0) return 'A fresh week for your circle.';
  return `Your circle focused ${formatMinutes(view.totalMin)} together this week.`;
}
