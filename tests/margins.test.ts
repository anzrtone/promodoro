import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/schema';
import { append } from '@/db/repo';
import { buildBackup, importJSON } from '@/db/backup';
import { addJot, deleteAllJots, deleteJot, updateJot } from '@/db/margins';
import { mergeBackup } from '@/sync/merge';
import { closePageDue, dayEntries, firstLine, firstLineDue, flatten, isLong, lineCount, nudgeDue, parseTypedPlans, pickUpNext, planSegments, withPlan, type PromptState } from '@/engine/margins';
import { HOUR, MINUTE } from '@/engine/time';
import type { PendingEvent } from '@/engine/timer';
import type { Jot, Session } from '@/engine/types';

const T0 = Date.UTC(2026, 11, 15, 12, 0); // midday UTC: the same calendar day in almost every timezone
const e = (type: string, ts: number, data: unknown = {}, timerId = 't1') => ({ type, ts, timerId, data, tz: 0 }) as PendingEvent;

const session = (id: string, start: number, mins: number, extra: Partial<Session> = {}): Session => ({
  id, start, end: start + mins * MINUTE, tz: 0, day: '2026-12-15', phase: 'focus', plannedMs: 0, actualMs: mins * MINUTE, timedMs: mins * MINUTE,
  recoveredMs: 0, pausedMs: 0, overtimeMs: 0, source: 'timed', createdAt: start, ...extra,
});
const jot = (id: string, ts: number, extra: Partial<Jot> = {}): Jot => ({ id, ts, day: '2026-12-15', text: 'a line', kind: 'jot', createdAt: ts, ...extra });

describe('typed plans', () => {
  it('takes a "next:" line out of the text and keeps the rest', () => {
    expect(parseTypedPlans('call with Sam\nnext: rewrite the intro')).toEqual({ text: 'call with Sam', next: 'rewrite the intro', tomorrow: false });
  });
  it('accepts any capitalisation and spaces before the colon; tomorrow: marks it for tomorrow', () => {
    expect(parseTypedPlans('done\n  Tomorrow : 4.5 + email')).toEqual({ text: 'done', next: '4.5 + email', tomorrow: true });
  });
  it('the last plan line wins', () => {
    expect(parseTypedPlans('next: a\nmiddle\nnext: b').next).toBe('b');
  });
  it('leaves mid-sentence uses, empty labels and the off switch alone', () => {
    expect(parseTypedPlans("what's next: no idea").next).toBeUndefined();
    expect(parseTypedPlans('next:')).toEqual({ text: 'next:', tomorrow: false });
    expect(parseTypedPlans('note\nnext: plan', false)).toEqual({ text: 'note\nnext: plan', tomorrow: false });
  });
  it('splits lines into highlight segments', () => {
    expect(planSegments('hi\nNext: go')).toEqual([[{ text: 'hi', kind: 'plain' }], [{ text: 'Next:', kind: 'label' }, { text: ' go', kind: 'plan' }]]);
    expect(planSegments('next: go', false)).toEqual([[{ text: 'next: go', kind: 'plain' }]]);
  });
  it('writes a plan back as a typed line, and parsing it gives the same plan', () => {
    const t = withPlan('lunch ran long', 'call grandma', true);
    expect(t).toBe('lunch ran long\ntomorrow: call grandma');
    expect(parseTypedPlans(t)).toEqual({ text: 'lunch ran long', next: 'call grandma', tomorrow: true });
    expect(withPlan('only text')).toBe('only text');
  });
});

describe('previews', () => {
  it('flattens paragraphs and knows when a line is long', () => {
    expect(flatten('one\n\ntwo ')).toBe('one two');
    expect(isLong('short')).toBe(false);
    expect(isLong('a\nb')).toBe(true);
    expect(firstLine('first\nsecond')).toBe('first …');
    expect(firstLine('x'.repeat(80), 10)).toBe('xxxxxxxxx…');
  });
});

describe("the day's page", () => {
  it('orders lines, sessions and gaps by time; a gap comes just before the lines inside it', () => {
    const s1 = session('s1', T0, 48, { note: 'did 4.1' });
    const s2 = session('s2', T0 + 90 * MINUTE, 25);
    const gap = { start: s1.end, end: s2.start };
    const j1 = jot('j1', T0 - 5 * MINUTE, { kind: 'open' });
    const j2 = jot('j2', gap.start); // written right as the gap opens
    const entries = dayEntries([s2, s1, session('brk', T0 + 50 * MINUTE, 5, { phase: 'short' })], [j2, j1], [gap]);
    expect(entries.map((x) => (x.kind === 'jot' ? x.jot.id : x.kind === 'session' ? x.session.id : 'gap'))).toEqual(['j1', 's1', 'gap', 'j2', 's2']);
    const inGap = entries.find((x) => x.kind === 'jot' && x.jot.id === 'j2');
    expect(inGap?.kind === 'jot' && inGap.gap).toEqual(gap);
    expect(lineCount(entries)).toBe(3);
  });
});

describe('Up next', () => {
  const base = { today: '2026-12-15', yesterday: '2026-12-14' };
  it("shows today's latest plan from a wrap-up or a line", () => {
    const s = session('s1', T0, 30, { next: 'practice 4.4' });
    const j = jot('j1', T0 + 40 * MINUTE, { next: 'email Ms. Rahman' });
    expect(pickUpNext({ ...base, sessions: [s], jots: [j] })?.text).toBe('email Ms. Rahman');
    expect(pickUpNext({ ...base, sessions: [s], jots: [] })).toMatchObject({ text: 'practice 4.4', source: 'session', sourceId: 's1' });
  });
  it("falls back to yesterday's tomorrow: plan, and ignores a tomorrow: plan written today", () => {
    const close = jot('c', T0 - 12 * HOUR, { day: '2026-12-14', kind: 'close', next: '4.5 first' });
    const todayTomorrow = jot('t', T0, { next: 'not yet', nextTomorrow: true });
    expect(pickUpNext({ ...base, sessions: [], jots: [close, todayTomorrow] })).toMatchObject({ text: '4.5 first', tomorrow: true });
  });
  it('a focus session started after the plan uses it up; dismissing hides it', () => {
    const s = session('s1', T0, 30, { next: 'practice 4.4' });
    expect(pickUpNext({ ...base, sessions: [s, session('s2', T0 + HOUR, 25)], jots: [] })).toBeNull();
    expect(pickUpNext({ ...base, sessions: [s], jots: [], dismissed: 's1' })).toBeNull();
  });
});

describe('prompts', () => {
  const settings = { enabled: true, firstLine: true, closePage: true, nudge: true, nudgeAfterMin: 60, nudgeHours: [9, 21] as [number, number] };
  const state = (p: Partial<PromptState> = {}): PromptState => ({ now: T0, today: '2026-12-15', hour: 10, jots: [], sessions: [], busy: false, seen: {}, settings, ...p });

  it('first line: once a day, only before any line, never while a timer runs, never with Margins off', () => {
    expect(firstLineDue(state())).toBe(true);
    expect(firstLineDue(state({ jots: [jot('j', T0)] }))).toBe(false);
    expect(firstLineDue(state({ seen: { firstLine: '2026-12-15' } }))).toBe(false);
    expect(firstLineDue(state({ busy: true }))).toBe(false);
    expect(firstLineDue(state({ settings: { ...settings, enabled: false } }))).toBe(false);
  });
  it('close the page: evenings after a day with focus, a little after the last session, until closed', () => {
    const s = session('s', T0 + 8 * HOUR, 30); // ends 17:30
    const evening = { hour: 18, now: T0 + 9 * HOUR + 10 * MINUTE, sessions: [s] };
    expect(closePageDue(state(evening))).toBe(true);
    expect(closePageDue(state({ ...evening, hour: 17 }))).toBe(false);
    expect(closePageDue(state({ ...evening, now: s.end + 5 * MINUTE }))).toBe(false);
    expect(closePageDue(state({ ...evening, sessions: [] }))).toBe(false);
    expect(closePageDue(state({ ...evening, jots: [jot('c', T0, { kind: 'close' })] }))).toBe(false);
  });
  it('nudge: one per quiet stretch, inside the chosen hours', () => {
    const s = session('s', T0, 30);
    const later = { sessions: [s], now: s.end + 70 * MINUTE, hour: 11 };
    expect(nudgeDue(state(later))).toBe(true);
    expect(nudgeDue(state({ ...later, now: s.end + 30 * MINUTE }))).toBe(false);
    expect(nudgeDue(state({ ...later, seen: { nudgeAt: s.end + 61 * MINUTE } }))).toBe(false);
    expect(nudgeDue(state({ ...later, hour: 22 }))).toBe(false);
    expect(nudgeDue(state({ ...later, settings: { ...settings, nudge: false } }))).toBe(false);
  });
});

describe('storage', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
  });

  it('adds, edits and deletes lines; deleting leaves a tombstone for sync', async () => {
    const id = await addJot({ ts: T0, text: 'first', mood: 'good', next: 'plan', nextTomorrow: true });
    const row = await db.jots.get(id);
    expect(row).toMatchObject({ text: 'first', kind: 'jot', mood: 'good', next: 'plan', nextTomorrow: true, day: '2026-12-15' });
    expect(row?.updatedAt).toBeGreaterThan(0);
    await updateJot(id, { text: 'changed', next: undefined, mood: undefined });
    const edited = await db.jots.get(id);
    expect(edited?.text).toBe('changed');
    expect(edited && 'next' in edited).toBe(false);
    expect(edited && 'nextTomorrow' in edited).toBe(false);
    await deleteJot(id);
    await new Promise((r) => setTimeout(r, 10));
    expect(await db.tombstones.get(`jots:${id}`)).toBeTruthy();
  });

  it('awards the Margins stickers', async () => {
    await addJot({ ts: T0, text: 'in a gap', inGap: true });
    await addJot({ ts: T0 + HOUR, text: 'closing', kind: 'close' });
    await new Promise((r) => setTimeout(r, 20));
    const ids = (await db.stickers.toArray()).map((s) => s.id).sort();
    expect(ids).toEqual(['closed-the-page', 'first-margin', 'wrote-it-down']);
  });

  it('lines travel in backups and merge between devices (a newer edit wins, a delete travels)', async () => {
    const id = await addJot({ ts: T0, text: 'mine' });
    const other = await addJot({ ts: T0 + HOUR, text: 'goes away' });
    const backup = await buildBackup();
    expect(backup.jots.map((j) => j.text).sort()).toEqual(['goes away', 'mine']);

    // The other device edited one line later and deleted the other.
    const remote = {
      ...backup,
      jots: [{ ...backup.jots.find((j) => j.id === id)!, text: 'edited there', updatedAt: Date.now() + 1000 }],
      tombstones: [{ id: `jots:${other}`, table: 'jots' as const, rid: other, at: Date.now() + 1000 }],
    };
    await mergeBackup(remote, { honorDeletes: true });
    expect((await db.jots.get(id))?.text).toBe('edited there');
    expect(await db.jots.get(other)).toBeUndefined();

    await importJSON(JSON.stringify(backup), 'replace');
    expect(await db.jots.count()).toBe(2);
    expect(await deleteAllJots()).toBe(2);
    expect(await db.jots.count()).toBe(0);
  });

  it('reads backups made before Margins existed', async () => {
    const old = { format: 'promodoro-backup', version: 1, exportedAt: '', events: [], sessions: [], presets: [], boards: [], tasks: [], stickers: [], settings: [] };
    await importJSON(JSON.stringify(old), 'merge');
    expect(await db.jots.count()).toBe(0);
  });

  it('a wrap-up plan is stored on the session and can be cleared', async () => {
    await append([e('timer.start', T0, { mode: 'countup', overtime: false, phase: 'focus', plannedMs: 0 })]);
    await append([e('timer.note', T0 + 10 * MINUTE, { note: 'did it', next: 'next bit' }), e('timer.done', T0 + 10 * MINUTE, { reason: 'complete' })]);
    expect(await db.sessions.get('t1')).toMatchObject({ note: 'did it', next: 'next bit' });
    await append([e('timer.note', T0 + 11 * MINUTE, { next: 'for tomorrow', nextTomorrow: true })]);
    expect(await db.sessions.get('t1')).toMatchObject({ next: 'for tomorrow', nextTomorrow: true });
    await append([e('timer.note', T0 + 12 * MINUTE, { next: '' })]);
    const s = await db.sessions.get('t1');
    expect(s?.next).toBeUndefined();
    expect(s?.nextTomorrow).toBeUndefined();
    expect(s?.note).toBe('did it');
  });
});
