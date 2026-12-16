/**
 * Margins: pure logic for the opt-in journal (docs/margins-journal.md).
 *  - typed plans: a line starting "next:" / "tomorrow:" becomes the entry's plan
 *  - the day's page: lines, sessions and unlogged gaps in one time-ordered list
 *  - Up next, and when the first-line / close-the-page / nudge prompts are due
 * No storage or UI here, so all of it is unit-tested.
 */
import type { Jot, Session } from './types';
import { MINUTE } from './time';

/* ---------- typed plans ---------- */

/** `next:` or `tomorrow:` at the start of a line, any capitalisation, spaces allowed before the colon. */
const PLAN_LINE = /^([ \t]*(next|tomorrow)[ \t]*:)(.*)$/i;

export interface ParsedPlan {
  /** The text with plan lines taken out (trailing blank lines trimmed). */
  text: string;
  /** The last plan line's words, or undefined when there's none. */
  next?: string;
  tomorrow: boolean;
}

/** Take "next:" / "tomorrow:" lines out of `text`. A label with nothing after it stays as text. Off = text untouched. */
export function parseTypedPlans(text: string, on = true): ParsedPlan {
  if (!on) return { text: text.replace(/\s+$/, ''), tomorrow: false };
  const keep: string[] = [];
  let next: string | undefined;
  let tomorrow = false;
  for (const line of text.split('\n')) {
    const m = line.match(PLAN_LINE);
    if (m && m[3].trim()) {
      next = m[3].trim();
      tomorrow = m[2].toLowerCase() === 'tomorrow';
    } else keep.push(line);
  }
  return { text: keep.join('\n').replace(/\s+$/, ''), next, tomorrow };
}

export type PlanSegment = { text: string; kind: 'plain' | 'label' | 'plan' };

/** Pieces of `text` for the live highlight: the label, the rest of a plan line, and everything else. */
export function planSegments(text: string, on = true): PlanSegment[][] {
  return text.split('\n').map((line) => {
    const m = on ? line.match(PLAN_LINE) : null;
    if (!m) return [{ text: line, kind: 'plain' as const }];
    return [
      { text: m[1], kind: 'label' as const },
      ...(m[3] ? [{ text: m[3], kind: 'plan' as const }] : []),
    ];
  });
}

/** Write a plan back as a typed line, so editing an entry edits its plan the same way. */
export function withPlan(text: string, next?: string, tomorrow?: boolean): string {
  if (!next) return text;
  return `${text ? text + '\n' : ''}${tomorrow ? 'tomorrow' : 'next'}: ${next}`;
}

/* ---------- previews ---------- */

/** One line for a two-line preview: paragraph breaks become spaces. */
export const flatten = (text: string) => text.replace(/\s*\n+\s*/g, ' ').trim();
/** Long enough that a preview should offer "read more". */
export const isLong = (text: string) => text.length > 90 || text.includes('\n');
/** The first line, cut to `max` characters with "…". */
export function firstLine(text: string, max = 60): string {
  const l = text.split('\n')[0].trim();
  if (l.length > max) return l.slice(0, max - 1).trimEnd() + '…';
  return text.includes('\n') ? `${l} …` : l;
}

/* ---------- the day's page ---------- */

export interface GapLike {
  start: number;
  end: number;
}

export type DayEntry =
  | { kind: 'jot'; t: number; jot: Jot; gap?: GapLike }
  | { kind: 'session'; t: number; session: Session }
  | { kind: 'gap'; t: number; gap: GapLike };

/** Lines, focus sessions and unlogged gaps in time order. A gap sorts just before the lines written inside it. */
export function dayEntries(sessions: Session[], jots: Jot[], gaps: GapLike[]): DayEntry[] {
  const rank = { gap: 0, session: 1, jot: 2 } as const;
  const gapAt = (t: number) => gaps.find((g) => t >= g.start && t <= g.end);
  const out: DayEntry[] = [
    ...sessions.filter((s) => s.phase === 'focus' && !s.deleted && !s.bulk).map((s) => ({ kind: 'session' as const, t: s.start, session: s })),
    ...gaps.map((g) => ({ kind: 'gap' as const, t: g.start, gap: g })),
    ...jots.map((j) => ({ kind: 'jot' as const, t: j.ts, jot: j, gap: gapAt(j.ts) })),
  ];
  return out.sort((a, b) => a.t - b.t || rank[a.kind] - rank[b.kind]);
}

/** How many written lines a day has: margin lines plus sessions with a margin note. */
export const lineCount = (entries: DayEntry[]) =>
  entries.filter((e) => e.kind === 'jot' || (e.kind === 'session' && !!e.session.note)).length;

/* ---------- Up next ---------- */

export interface UpNext {
  text: string;
  tomorrow: boolean;
  /** Where it was written: a session id or a jot id. */
  sourceId: string;
  source: 'session' | 'jot';
  /** When it was written. */
  at: number;
}

/**
 * The plan to show on the Focus screen: today's latest "next:" (from a wrap-up or a line), else yesterday's
 * latest "tomorrow:" plan. A focus session started after the plan was written uses it up.
 */
export function pickUpNext(args: { today: string; yesterday: string; sessions: Session[]; jots: Jot[]; dismissed?: string }): UpNext | null {
  const { today, yesterday, sessions, jots } = args;
  const plans: UpNext[] = [];
  for (const s of sessions) {
    if (s.deleted || s.phase !== 'focus' || !s.next) continue;
    if ((s.day === today && !s.nextTomorrow) || (s.day === yesterday && s.nextTomorrow))
      plans.push({ text: s.next, tomorrow: !!s.nextTomorrow, sourceId: s.id, source: 'session', at: s.end });
  }
  for (const j of jots) {
    if (!j.next) continue;
    const tomorrow = !!j.nextTomorrow || j.kind === 'close';
    if ((j.day === today && !tomorrow) || (j.day === yesterday && tomorrow))
      plans.push({ text: j.next, tomorrow, sourceId: j.id, source: 'jot', at: j.ts });
  }
  // Today's plans beat yesterday's "tomorrow:"; then the newest wins.
  plans.sort((a, b) => Number(a.tomorrow) - Number(b.tomorrow) || b.at - a.at);
  const best = plans[0];
  if (!best || best.sourceId === args.dismissed) return null;
  const usedUp = sessions.some((s) => !s.deleted && s.phase === 'focus' && s.start > best.at && s.id !== best.sourceId);
  return usedUp ? null : best;
}

/* ---------- prompts ---------- */

export interface PromptState {
  now: number;
  today: string;
  /** Local hour 0–23 now. */
  hour: number;
  /** Today's lines. */
  jots: Jot[];
  /** Today's focus sessions (not deleted). */
  sessions: Session[];
  /** A focus or break timer is running or paused. */
  busy: boolean;
  seen: { firstLine?: string; closePage?: string; nudgeAt?: number };
  settings: { enabled: boolean; firstLine: boolean; closePage: boolean; nudge: boolean; nudgeAfterMin: number; nudgeHours: [number, number] };
}

/** "First line of the day?": once a day, until any line is written today, and not while a timer runs. */
export function firstLineDue(p: PromptState): boolean {
  const s = p.settings;
  return s.enabled && s.firstLine && p.seen.firstLine !== p.today && !p.busy && p.jots.length === 0;
}

/** "Close today's page?": from 6 pm, after a day with focus, 20 min after the last session, if not closed yet. */
export function closePageDue(p: PromptState): boolean {
  const s = p.settings;
  if (!s.enabled || !s.closePage || p.seen.closePage === p.today || p.busy || p.hour < 18) return false;
  if (p.jots.some((j) => j.kind === 'close')) return false;
  const focus = p.sessions.filter((x) => x.phase === 'focus');
  if (!focus.length) return false;
  const lastEnd = Math.max(...focus.map((x) => x.end));
  return p.now - lastEnd >= 20 * MINUTE;
}

/** "Been a while. A line about the last hour?": one per quiet stretch, inside the chosen hours, never mid-session. */
export function nudgeDue(p: PromptState): boolean {
  const s = p.settings;
  if (!s.enabled || !s.nudge || p.busy) return false;
  const [from, to] = s.nudgeHours;
  if (p.hour < from || p.hour >= to) return false;
  const last = Math.max(0, ...p.sessions.map((x) => x.end), ...p.jots.map((j) => j.ts));
  if (!last) return false; // nothing yet today: that's the first line's job
  if (p.now - last < s.nudgeAfterMin * MINUTE) return false;
  return (p.seen.nudgeAt ?? 0) < last;
}
