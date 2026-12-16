/**
 * Promodoro domain types.
 *
 * The engine is event-sourced: every user/system action is appended to an immutable
 * log (`LogEvent`), and timer state is a pure fold over that log. Sessions are a
 * projection written when a timer ends, and can always be rebuilt from the log.
 *
 * All timestamps are UTC epoch milliseconds. Every event also carries `tz`, the
 * device's UTC offset in minutes *east* of UTC at the time it was written, so day
 * boundaries stay correct across DST changes and travel.
 */

export type TimerMode = 'countdown' | 'countup';
/** UI-level mode. "overtime" is a countdown that keeps counting past zero. */
export type ModeChoice = 'countdown' | 'countup' | 'overtime';
export type Phase = 'focus' | 'short' | 'long' | 'side';
export type TimerStatus = 'running' | 'paused' | 'done';
export type EndReason = 'complete' | 'early' | 'stopped' | 'discarded';

/** How a piece of time entered the record. Labels describe; they never judge. */
export type TimeSource = 'timed' | 'adjusted' | 'manual' | 'imported';

export interface StartPayload {
  mode: TimerMode;
  overtime: boolean;
  phase: Phase;
  /** Countdown length, or the soft goal on a count-up (0 = none). */
  plannedMs: number;
  /** "I started X min ago": time worked before tapping start. */
  backdateMs?: number;
  label?: string;
  boardId?: string;
  taskId?: string;
  soundId?: string;
  presetId?: string;
  /** 1-based focus round inside the current preset cycle. */
  round?: number;
  /** Set when the phase was started automatically (auto-advance). */
  auto?: boolean;
}

export type EventMap = {
  'timer.start': StartPayload;
  'timer.pause': Record<string, never>;
  'timer.resume': Record<string, never>;
  /** +1 / +5 nudges: extend the plan. */
  'timer.nudge': { ms: number };
  /** Turn the clock forward: record time worked while the timer was not running. */
  'timer.backfill': { ms: number };
  /** Scrubbing the focus ring: move elapsed time forward (+) or back (−). Signed, never below zero in total. */
  'timer.adjust': { ms: number };
  'timer.overtime': { on: boolean; softTargetMs?: number };
  'timer.alarm': { late?: boolean };
  'timer.done': { reason: Exclude<EndReason, 'discarded'> };
  'timer.discard': Record<string, never>;
  /** `next` is the plan written with it ("" clears it); `nextTomorrow` marks a plan for tomorrow. */
  'timer.note': { note?: string; mood?: Mood; next?: string; nextTomorrow?: boolean };
  /** Change the task being focused on mid-session; undefined clears it. */
  'timer.retask': { taskId?: string };
  /** Move the session to another subject (null = none); `label` follows when it was the subject's name. */
  'timer.subject': { boardId: string | null; label?: string };
  'session.manual': ManualSessionPayload;
  'session.edit': { sessionId: string; patch: SessionPatch };
  'session.delete': { sessionId: string };
  'session.restore': { sessionId: string };
  'import.batch': { count: number; format: 'csv' | 'json'; file?: string };
  'app.open': Record<string, never>;
  'app.resume': { awayMs?: number };
  'app.background': Record<string, never>;
  'clock.jump': { deltaMs: number };
  'task.done': { taskId: string; done: boolean };
  /**
   * A paused app was opened during focus and Pomo's pause screen came up (Android focus guard).
   * Noted honestly, never held against a session. `timer` is the focus timer, kept in data (not
   * timerId) so it never touches the timer's fold.
   */
  'focus.detour': { app: string; label: string; choice: 'back' | 'anyway' | 'left'; timer?: string };
};

export type EventType = keyof EventMap;

export interface LogEvent<T extends EventType = EventType> {
  id?: number;
  ts: number;
  tz: number;
  type: T;
  timerId?: string;
  data: EventMap[T];
}

export type AnyEvent = { [K in EventType]: LogEvent<K> }[EventType];

export type Mood = 'great' | 'good' | 'meh' | 'tough';

export interface ManualSessionPayload {
  sessionId: string;
  start: number;
  end: number;
  durationMs: number;
  phase: Phase;
  label?: string;
  boardId?: string;
  note?: string;
  /** Drag-to-claim from a timeline gap vs typed in / bulk. */
  kind: 'claim' | 'entry' | 'bulk';
}

/** Live (or finished) timer state: a pure fold over a timer's events. */
export interface TimerState {
  id: string;
  mode: TimerMode;
  overtime: boolean;
  phase: Phase;
  plannedMs: number;
  nudgedMs: number;
  backfillMs: number;
  /** Signed scrub offset from dragging the focus ring. */
  adjustMs: number;
  backdatedMs: number;
  /** Wall time the start button was pressed. */
  createdAt: number;
  createdTz: number;
  /** Run segments [start, end|null] of real, timer-measured time. */
  runs: Array<[number, number | null]>;
  status: TimerStatus;
  alarmAt: number | null;
  alarmLate: boolean;
  endedAt: number | null;
  endReason: EndReason | null;
  label?: string;
  boardId?: string;
  taskId?: string;
  soundId?: string;
  presetId?: string;
  round?: number;
  auto?: boolean;
  note?: string;
  mood?: Mood;
  /** Margins: the plan written in the wrap-up ("next:"). */
  next?: string;
  nextTomorrow?: boolean;
  /** Last event time folded in. */
  updatedAt: number;
}

/** Derived numbers for display at a moment in time. */
export interface TimerSnapshot {
  /** Real measured time (runs). */
  timedMs: number;
  /** backdated + backfill. */
  recoveredMs: number;
  /** timed + recovered. */
  totalMs: number;
  /** planned + nudges (0 when no target). */
  targetMs: number;
  /** target - total (may be negative in overtime). */
  remainingMs: number;
  overtimeMs: number;
  inOvertime: boolean;
  pausedMs: number;
  /** 0..1 progress to target (1 when no target). */
  progress: number;
}

export interface Session {
  id: string;
  timerId?: string;
  start: number;
  end: number;
  tz: number;
  /** Local calendar day of `start`, YYYY-MM-DD. */
  day: string;
  phase: Phase;
  mode?: TimerMode;
  label?: string;
  boardId?: string;
  taskId?: string;
  presetId?: string;
  /** Planned target incl. nudges. 0 for open count-ups. */
  plannedMs: number;
  actualMs: number;
  timedMs: number;
  recoveredMs: number;
  pausedMs: number;
  overtimeMs: number;
  source: TimeSource;
  endReason?: EndReason;
  note?: string;
  mood?: Mood;
  /** Margins: the plan written in the wrap-up ("next:"); `nextTomorrow` when it was typed as "tomorrow:". */
  next?: string;
  nextTomorrow?: boolean;
  /** Bulk lump (e.g. "300 hours"): counted in totals, hidden from the day strip. */
  bulk?: boolean;
  /** Dedupe fingerprint for imports. */
  importKey?: string;
  importFrom?: string;
  deleted?: boolean;
  createdAt: number;  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

/** What an edit may change: the details, or (via `retime`) the times and everything derived from them. */
export type SessionPatch = Partial<
  Pick<Session, 'label' | 'boardId' | 'note' | 'mood' | 'next' | 'nextTomorrow' | 'start' | 'end' | 'day' | 'actualMs' | 'timedMs' | 'recoveredMs' | 'pausedMs' | 'overtimeMs' | 'source'>
>;

export interface Preset {
  id: string;
  name: string;
  focusMin: number;
  shortMin: number;
  longMin: number;
  rounds: number;
  builtin?: boolean;
  /** The "use once" slot from the Focus screen: shown only while it's the active preset. */
  once?: boolean;
  order: number;  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

export interface Board {
  id: string;
  name: string;
  color: string;
  soundId?: string;
  archived?: boolean;
  /** Folder (or subfolder) this subject sits in; none = loose. */
  folderId?: string;
  order: number;  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

/** Groups subjects. Two levels at most: a folder, and subfolders inside it. */
export interface Folder {
  id: string;
  name: string;
  color: string;
  /** Parent folder; none = top level. A subfolder never has subfolders of its own. */
  parentId?: string;
  archived?: boolean;
  order: number;  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

export interface Task {
  id: string;
  title: string;
  done: boolean;
  /** A task belongs to a subject, a folder, or neither (a loose "today" task). */
  boardId?: string;
  folderId?: string;
  createdAt: number;
  /** Put on "Today's focus tasks" (added there or from focus mode): it stays on the note when moved to another subject. */
  today?: boolean;
  /** Position set by dragging; tasks never dragged fall back to creation time. */
  order?: number;
  doneAt?: number;
  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  boardId?: string;
  folderId?: string;
  createdAt: number;
  updatedAt: number;
  order: number;
}

/** Margins (opt-in journal): a kind of line. `open` / `close` come from the first-line and close-the-page prompts. */
export type JotKind = 'jot' | 'open' | 'close';

/** Margins: one timestamped line written between things (see docs/margins-journal.md). */
export interface Jot {
  id: string;
  /** When it was about (editable), not when it was typed. */
  ts: number;
  /** Local calendar day of `ts`, YYYY-MM-DD. */
  day: string;
  text: string;
  kind: JotKind;
  mood?: Mood;
  /** The plan attached to it: its own line, or a typed "next:" / "tomorrow:" line moved here on save. */
  next?: string;
  /** The plan is for tomorrow. */
  nextTomorrow?: boolean;
  createdAt: number;
  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

export interface Sticker {
  id: string;
  earnedAt: number;
  seen?: boolean;  /** Last change, for cross-device sync (stamped automatically by the database). */
  updatedAt?: number;
}

export interface DailySummary {
  day: string;
  focusMs: number;
  breakMs: number;
  overtimeMs: number;
  sessions: number;
  bySource: Record<TimeSource, number>;
}
