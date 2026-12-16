/** After-session wrap-up (summary, suggested break, margin note) and missed-alarm notices. */
import { useEffect, useState } from 'react';
import { Coffee, Pencil, Play, X } from 'lucide-react';
import { SessionDetail } from './SessionEditor';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/schema';
import { addManualSession, append } from '@/db/repo';
import type { PendingEvent } from '@/engine/timer';
import { useSettings } from '@/db/settings';
import { formatAgo, formatClock, formatDuration, formatTimeOfDay, MINUTE } from '@/engine/time';
import type { Mood } from '@/engine/types';
import { engine, usePromodoroEngine } from '@/hooks/usePromodoroEngine';
import { Pomo } from './Pomo';
import { cx, Sheet, Stepper } from './ui';
import { award } from '@/features/stickers';
import { MOODS } from './moods';
import { PlanText } from './margins/PlanText';
import { parseTypedPlans } from '@/engine/margins';


export function WrapSheet() {
  const { wrap, primary } = usePromodoroEngine();
  const settings = useSettings();
  const [breakMin, setBreakMin] = useState(5);
  const [note, setNote] = useState('');
  const [mood, setMood] = useState<Mood | undefined>();
  const [editing, setEditing] = useState(false);
  // Margins (opt-in): the "next:" plan line, and whether it's being filled from a typed "next:" line in the note.
  const [plan, setPlan] = useState('');
  const [planTomorrow, setPlanTomorrow] = useState(false);
  const [mirrored, setMirrored] = useState(false);
  const margins = settings.margins.enabled;
  const askNext = margins && settings.margins.askNext;
  const typed = margins && settings.margins.typedPlans;

  useEffect(() => {
    if (!wrap) return;
    setBreakMin(Math.max(1, Math.round(wrap.suggestedBreakMs / MINUTE)));
    setNote(wrap.session.note ?? '');
    setMood(wrap.session.mood);
    setPlan(wrap.session.next ?? '');
    setPlanTomorrow(!!wrap.session.nextTomorrow);
    setMirrored(false);
  }, [wrap?.session.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const p = parseTypedPlans(note, typed);
    if (p.next && (mirrored || !plan)) {
      setPlan(p.next);
      setPlanTomorrow(p.tomorrow);
      setMirrored(true);
    } else if (!p.next && mirrored) {
      setPlan('');
      setPlanTomorrow(false);
      setMirrored(false);
    }
  }, [note, typed]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same inference the focus screen uses for "working on": the picked task, else the subject's first open one.
  const workedTask = useLiveQuery(async () => {
    const sess = wrap?.session;
    if (!sess) return undefined;
    if (sess.taskId) return db.tasks.get(sess.taskId);
    return db.tasks
      .orderBy('createdAt')
      .filter((x) => !x.done && (sess.boardId ? x.boardId === sess.boardId : !x.boardId && !x.folderId))
      .first();
  }, [wrap?.session.taskId, wrap?.session.boardId, wrap?.session.id]);

  // The stored copy, so edits made in the full editor show up here when it closes.
  const stored = useLiveQuery(() => (wrap ? db.sessions.get(wrap.session.id) : undefined), [wrap?.session.id]);

  if (!wrap) return null;
  const s = stored ?? wrap.session;
  const focus = s.phase === 'focus';

  if (editing) {
    return (
      <SessionDetail
        session={s}
        onClose={() => {
          setEditing(false);
          setNote(s.note ?? '');
          setMood(s.mood);
        }}
      />
    );
  }

  const saveNote = async () => {
    const text = typed ? parseTypedPlans(note, true).text : note;
    const next = plan.trim();
    const planChanged = (askNext || typed) && (next !== (s.next ?? '') || (!!next && planTomorrow !== !!s.nextTomorrow));
    if ((text || '') !== (s.note || '') || mood !== s.mood || planChanged)
      await engine.noteSession(s.id, text || undefined, mood, planChanged ? { next, tomorrow: planTomorrow } : undefined);
  };
  const close = async () => {
    await saveNote();
    engine.dismissWrap();
  };

  const rows: Array<[string, string]> = [];
  if (s.plannedMs > 0) rows.push(['planned', formatDuration(s.plannedMs)]);
  rows.push(['worked', formatDuration(s.actualMs, { seconds: true })]);
  if (s.overtimeMs > 0) rows.push(['overtime', `+${formatDuration(s.overtimeMs)}`]);
  if (s.recoveredMs > 0) rows.push(['recovered', formatDuration(s.recoveredMs)]);
  if (s.pausedMs > MINUTE) rows.push(['paused', formatDuration(s.pausedMs)]);

  return (
    <Sheet open onClose={() => void close()} title={focus ? (s.endReason === 'early' ? 'Done is done ✓' : 'Session complete!') : 'Break over'}>
      <div className="flex items-center gap-4">
        <Pomo mood={focus ? 'cheering' : 'happy'} size={92} accessory={settings.accessory} />
        <div className="relative flex-1">
          {s.source !== 'manual' && (
            <button
              type="button"
              className="btn-ghost absolute -top-1 right-0 !p-1.5 !text-ink/45 hover:!text-ink/80"
              onClick={() => setEditing(true)}
              aria-label="Edit this session"
              title="Edit this session"
            >
              <Pencil size={16} />
            </button>
          )}
          {wrap.late && <p className="mb-1 text-sm text-ink/60">This finished while you were away, at {formatTimeOfDay(s.end)}. Saved exactly as it happened.</p>}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="font-hand text-[19px] text-ink/60">{k}</dt>
                <dd className="font-display text-lg font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {focus && (
        <div className="mt-4 space-y-2 rounded-note border border-rule bg-sheet p-3 bg-lined" style={{ backgroundPositionY: '4px' }}>
          {margins ? (
            // With Margins on, the note grows like a margin line (no 200-character cap) and can carry a plan.
            <PlanText label="Margin note" value={note} onChange={setNote} typedPlans={typed} placeholder="margin note: what did you work on?" className="font-hand text-[20px] leading-[28px]" />
          ) : (
            <input
              className="w-full bg-transparent font-hand text-[20px] outline-none placeholder:text-ink/35"
              placeholder="margin note: what did you work on?"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
            />
          )}
          {(askNext || (typed && plan)) && (
            <div className="relative flex items-center gap-1.5">
              <span className="font-hand text-[20px] leading-7 text-tomato">{planTomorrow ? 'tomorrow:' : 'next:'}</span>
              <input
                className="h-7 min-w-0 flex-1 bg-transparent font-hand text-[20px] outline-none placeholder:text-ink/35"
                placeholder="the first thing you'll do next"
                value={plan}
                onChange={(e) => {
                  setPlan(e.target.value);
                  setMirrored(false);
                }}
              />
              {mirrored && <span className="absolute -top-2.5 right-0 bg-sheet px-1 text-[11px] font-extrabold text-tomato">from your text ↑</span>}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <span className="mr-1 text-xs font-bold uppercase tracking-wide text-ink/50">felt</span>
            {MOODS.map((m) => (
              <button key={m.id} className={cx('chip !px-2.5', mood === m.id && 'chip-on')} onClick={() => setMood(mood === m.id ? undefined : m.id)} title={m.label}>
                {m.face}
              </button>
            ))}
          </div>
        </div>
      )}

      {focus && settings.showTasks && workedTask && (
        <button
          className="mt-3 flex w-full items-center gap-2 text-left"
          onClick={() => void append([{ type: 'task.done', ts: Date.now(), data: { taskId: workedTask.id, done: !workedTask.done } } as PendingEvent])}
          aria-label={workedTask.done ? 'Mark not done' : 'Mark done'}
        >
          <span className={cx('flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border-2 text-[10px] transition', workedTask.done ? 'border-leaf bg-leaf text-white' : 'border-ink/40')}>
            {workedTask.done && '✓'}
          </span>
          <span className={cx('flex-1 truncate font-hand text-[18px] leading-none', workedTask.done && 'text-ink/40 line-through decoration-tomato/70')}>
            {workedTask.title}
          </span>
          <span className="text-xs font-bold uppercase tracking-wide text-ink/50">{workedTask.done ? 'done' : 'mark done?'}</span>
        </button>
      )}

      {focus && wrap.nextBreak && !primary ? (
        <div className="mt-5">
          <p className="mb-2 text-sm text-ink/70">
            Suggested {wrap.nextBreak === 'long' ? 'long ' : ''}break:{' '}
            <b>
              {Math.round(wrap.suggestedBreakMs / MINUTE)} min
            </b>{' '}
            {settings.breakPolicy.mode === 'ratio' && <span className="text-ink/50">(you worked {formatDuration(s.actualMs)} ÷ {settings.breakPolicy.ratio})</span>}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Stepper value={breakMin} onChange={setBreakMin} suffix="m" max={120} />
            <button
              className="btn-rest"
              onClick={async () => {
                await saveNote();
                await engine.startBreak(wrap.nextBreak!, breakMin);
              }}
            >
              <Coffee size={18} /> Start break
            </button>
            <button
              className="btn-ghost"
              onClick={async () => {
                await saveNote();
                engine.dismissWrap();
                await engine.startFocus();
              }}
            >
              <Play size={16} /> Keep going
            </button>
            <button className="btn-ghost" onClick={() => void close()}>
              Skip
            </button>
          </div>
        </div>
      ) : !focus && !primary ? (
        <div className="mt-5 flex gap-3">
          <button
            className="btn-primary"
            onClick={async () => {
              engine.dismissWrap();
              await engine.startFocus();
            }}
          >
            <Play size={18} /> Start focus
          </button>
          <button className="btn-ghost" onClick={() => void close()}>
            Not yet
          </button>
        </div>
      ) : (
        <div className="mt-5">
          <button className="btn-soft" onClick={() => void close()}>
            Lovely
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** "Your focus ended 14 min ago while you were away." — with gentle recovery options. */
export function Notices() {
  const { notices, primary } = usePromodoroEngine();
  if (!notices.length) return null;
  const n = notices[notices.length - 1];
  const away = Date.now() - n.at;
  return (
    <div className="sticky-note relative mx-auto flex w-full max-w-[560px] items-start gap-3 p-3 animate-pop">
      <Pomo mood="puzzled" size={56} />
      <div className="flex-1">
        <p className="font-hand text-[19px] leading-6">
          {n.label ?? (n.phase === 'focus' ? 'Your focus' : 'Your break')} {n.stopped ? 'finished' : 'reached its goal'} {formatAgo(away)}, while you were away.
        </p>
        <p className="text-sm text-ink/60">
          {n.stopped ? `It's saved, ending at ${formatTimeOfDay(n.at)}.` : `I kept counting: you're at +${formatClock(away)} overtime.`}
        </p>
        {n.stopped && n.phase === 'focus' && away > 2 * MINUTE && (
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              className="chip"
              disabled={!!primary}
              onClick={async () => {
                await addManualSession({ start: n.at, end: Date.now(), durationMs: Date.now() - n.at, phase: 'focus', label: n.label, kind: 'claim' });
                void award('found-time');
                engine.dismissNotice(n.id);
              }}
            >
              I kept working, add the {formatDuration(away)}
            </button>
            <button className="chip" onClick={() => engine.dismissNotice(n.id)}>
              I stopped on time
            </button>
          </div>
        )}
      </div>
      <button className="btn-ghost !p-1.5" onClick={() => engine.dismissNotice(n.id)} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}
