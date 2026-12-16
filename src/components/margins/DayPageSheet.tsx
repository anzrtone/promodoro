/**
 * The day's page: one page per day holding all of that day's margins, top to bottom like a diary page, with
 * sessions and unlogged gaps stamped between them. Every place a line shows up opens this, scrolled to it.
 * Tap a line to edit it in place; today's page ends with a line to write on; ‹ › turn to other days.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react';
import { db } from '@/db/schema';
import { addJot, deleteJot, updateJot } from '@/db/margins';
import { useSettings } from '@/db/settings';
import { dayEntries, lineCount, parseTypedPlans, withPlan, type DayEntry } from '@/engine/margins';
import { formatDayLabel, formatDuration, formatTimeOfDay, today } from '@/engine/time';
import type { Board, Mood } from '@/engine/types';
import { closeDayPage, openDayPage, useMarginsUi } from '@/features/margins';
import { toast } from '@/features/toasts';
import { engine } from '@/hooks/usePromodoroEngine';
import { MOODS, moodFace } from '../moods';
import { cx, Sheet } from '../ui';
import { PlanText } from './PlanText';
import { useDayMargins } from './useDayMargins';

const PREFIX = { open: 'first line: ', close: 'closed the page: ', jot: '' } as const;

export function DayPageHost() {
  const { page } = useMarginsUi();
  const { margins } = useSettings();
  if (!page || !margins.enabled) return null;
  return <DayPageSheet key={page.day} day={page.day} focusId={page.focusId} />;
}

const entryId = (e: DayEntry) => (e.kind === 'jot' ? e.jot.id : e.kind === 'session' ? e.session.id : `gap:${e.gap.start}`);

/** Everything one day's page shows: its entries, the totals line and today's write line. */
export function useDayPage(day: string) {
  const { sessions, jots, gaps, isToday } = useDayMargins(day);
  const entries = dayEntries(sessions, jots, gaps);
  const focus = sessions.filter((x) => x.phase === 'focus').reduce((a, x) => a + x.actualMs, 0);
  const n = lineCount(entries);
  const subtitle = `${focus > 0 ? `${formatDuration(focus)} focused` : isToday ? 'no focus yet' : 'no focus'} · ${n} ${n === 1 ? 'line' : 'lines'}`;
  return { entries, gaps, isToday, subtitle };
}

/** The nearest days before and after `day` that have anything on them (today always counts). */
export function useAroundDays(day: string) {
  return useLiveQuery(async () => {
    const [jb, sb, ja, sa] = await Promise.all([
      db.jots.where('day').below(day).last(),
      db.sessions.where('day').below(day).filter((x) => !x.deleted).last(),
      db.jots.where('day').above(day).first(),
      db.sessions.where('day').above(day).filter((x) => !x.deleted).first(),
    ]);
    const prev = [jb?.day, sb?.day].filter(Boolean).sort().pop();
    const next = [ja?.day, sa?.day].filter((d): d is string => !!d && d <= today()).sort()[0] ?? (day < today() ? today() : undefined);
    return { prev, next };
  }, [day]);
}

/** ‹ previous day · hint · next day ›, plus ← → keys when nothing is being typed (and, on a screen, no sheet is open). */
export function DayTurner({ day, onTurn, hint, screen }: { day: string; onTurn: (day: string) => void; hint?: ReactNode; screen?: boolean }) {
  const around = useAroundDays(day);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if (screen && document.querySelector('[role=dialog]')) return;
      if (e.key === 'ArrowLeft' && around?.prev) onTurn(around.prev);
      if (e.key === 'ArrowRight' && around?.next) onTurn(around.next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [around?.prev, around?.next, onTurn, screen]);
  return (
    <div className="flex items-center justify-between gap-2">
      <button className="btn-ghost" onClick={() => around?.prev && onTurn(around.prev)} style={{ visibility: around?.prev ? 'visible' : 'hidden' }} aria-label="Previous page">
        <ChevronLeft size={16} /> {around?.prev ? formatDayLabel(around.prev) : ''}
      </button>
      {hint}
      <button className="btn-ghost" onClick={() => around?.next && onTurn(around.next)} style={{ visibility: around?.next ? 'visible' : 'hidden' }} aria-label="Next page">
        {around?.next ? formatDayLabel(around.next) : ''} <ChevronRight size={16} />
      </button>
    </div>
  );
}

/** The lined page itself: entries top to bottom, editable in place, with a line to write on today. */
export function DayLines({
  day,
  page,
  focusId,
  editing,
  setEditing,
  className,
  wide,
}: {
  day: string;
  page: ReturnType<typeof useDayPage>;
  focusId?: string;
  editing: string | null;
  setEditing: (id: string | null) => void;
  className?: string;
  wide?: boolean;
}) {
  const s = useSettings();
  const typed = s.margins.typedPlans;
  const [writing, setWriting] = useState('');
  const [hit, setHit] = useState<string | undefined>(focusId);
  const boards = useLiveQuery(() => db.boards.toArray(), [], [] as Board[]);
  const boardMap = new Map(boards.map((b) => [b.id, b]));
  const { entries, gaps, isToday } = page;
  const pageRef = useRef<HTMLDivElement>(null);

  // Scroll to the line that opened the page and glow it briefly.
  useEffect(() => {
    if (!hit) return;
    const el = pageRef.current?.querySelector(`[data-entry="${CSS.escape(hit)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    const t = setTimeout(() => setHit(undefined), 1600);
    return () => clearTimeout(t);
  }, [hit, entries.length]);

  const write = async () => {
    const p = parseTypedPlans(writing.trim(), typed);
    if (!p.text && !p.next) return;
    const now = Date.now();
    await addJot({ ts: now, text: p.text, next: p.next, nextTomorrow: p.tomorrow, inGap: gaps.some((g) => now >= g.start && now <= g.end) });
    setWriting('');
  };

  return (
    <div ref={pageRef} className={cx('bg-notebook pb-7 pt-7 [--pm-line:28px] [--pm-margin-x:60px]', className)} style={{ backgroundPositionY: '0px' }}>
      <div className={cx(wide && 'mx-auto max-w-3xl')}>
        {entries.length === 0 && !isToday && <p className="pl-[72px] font-hand text-[20px] leading-[28px] text-ink/45">a quiet page.</p>}
        {entries.map((e) => (
          <Entry
            key={entryId(e)}
            e={e}
            board={e.kind === 'session' && e.session.boardId ? boardMap.get(e.session.boardId) : undefined}
            hit={hit === entryId(e)}
            editing={editing === entryId(e)}
            onEdit={() => setEditing(entryId(e))}
            onDone={() => setEditing(null)}
            typed={typed}
          />
        ))}
        {isToday && day === today() && (
          <div className="grid grid-cols-[60px_1fr]">
            <span className="pr-2.5 text-right font-hand text-[16px] leading-[28px] text-tomato">now</span>
            <div className="pl-3 pr-5">
              <PlanText
                label="Write a line"
                value={writing}
                onChange={setWriting}
                typedPlans={typed}
                placeholder="write a line…"
                className="font-hand text-[21px] leading-[28px]"
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                    ev.preventDefault();
                    void write();
                  }
                }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DayPageSheet({ day, focusId }: { day: string; focusId?: string }) {
  const [full, setFull] = useState(() => window.innerWidth < 640);
  const [editing, setEditing] = useState<string | null>(null);
  const page = useDayPage(day);
  return (
    <Sheet
      open
      wide
      full={full}
      onClose={() => (editing ? setEditing(null) : closeDayPage())}
      title={
        <span className="block">
          <span className="label !mb-0">margins</span>
          {formatDayLabel(day)}
          <span className="block font-sans text-[13px] font-normal text-ink/55">{page.subtitle}</span>
        </span>
      }
      actions={
        <button className="btn-ghost !p-2" onClick={() => setFull((f) => !f)} aria-label={full ? 'Smaller' : 'Full page'} title={full ? 'Smaller' : 'Full page'}>
          {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      }
    >
      <DayLines
        day={day}
        page={page}
        focusId={focusId}
        editing={editing}
        setEditing={setEditing}
        wide={full}
        className={cx('-mx-5 border-y border-rule', full ? 'min-h-[60vh]' : 'max-h-[60vh] overflow-y-auto')}
      />
      <div className="mt-3">
        <DayTurner day={day} onTurn={(d) => openDayPage(d)} hint={<span className="font-hand text-[16px] text-ink/50">tap a line to change it</span>} />
      </div>
    </Sheet>
  );
}

function Entry({ e, board, hit, editing, onEdit, onDone, typed }: { e: DayEntry; board?: Board; hit: boolean; editing: boolean; onEdit: () => void; onDone: () => void; typed: boolean }) {
  const time = <span className="pr-2.5 text-right font-hand text-[16px] leading-[28px] text-ink/50">{formatTimeOfDay(e.t)}</span>;
  const row = (body: ReactNode, editable = false) => (
    <div
      data-entry={entryId(e)}
      className={cx('grid grid-cols-[60px_1fr] transition-colors duration-700', hit && 'bg-halo/45', editable && !editing && 'cursor-text hover:bg-halo/15')}
      onClick={editable && !editing ? onEdit : undefined}
    >
      {time}
      <div className="min-w-0 pl-3 pr-5">{body}</div>
    </div>
  );

  if (e.kind === 'gap')
    return row(
      <div className="flex h-7 items-center">
        <span className="rounded-full border-[1.5px] border-dashed border-ink/30 px-2 text-[12px] font-bold leading-[18px] text-ink/50">unlogged {formatDuration(e.gap.end - e.gap.start)}</span>
      </div>,
    );

  if (e.kind === 'session') {
    const x = e.session;
    const stamp = (
      <div className="flex h-7 items-center gap-1.5 text-[12px] font-extrabold text-ink/60">
        <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: board?.color ?? 'rgb(var(--pm-tomato))' }} />
        {['Focus', x.label ?? board?.name, formatDuration(x.actualMs)].filter(Boolean).join(' · ')}
      </div>
    );
    return row(
      <>
        {stamp}
        {editing ? (
          <Editor
            text0={x.note ?? ''}
            plan0={{ next: x.next, tomorrow: !!x.nextTomorrow }}
            mood={x.mood}
            typed={typed}
            onCancel={onDone}
            onSave={async (text, mood, plan) => {
              await engine.noteSession(x.id, text, mood, { next: plan.next ?? '', tomorrow: plan.tomorrow });
              onDone();
            }}
          />
        ) : (
          <Written text={x.note} mood={x.mood} next={x.next} tomorrow={x.nextTomorrow} placeholder="add a margin note…" />
        )}
      </>,
      true,
    );
  }

  const j = e.jot;
  return row(
    editing ? (
      <Editor
        text0={j.text}
        plan0={{ next: j.next, tomorrow: !!j.nextTomorrow || j.kind === 'close' }}
        mood={j.mood}
        typed={typed}
        onCancel={onDone}
        onDelete={async () => {
          if (!confirm('Delete this line? It goes from every device you sync with.')) return;
          await deleteJot(j.id);
          toast({ text: 'Line deleted' });
          onDone();
        }}
        onSave={async (text, mood, plan) => {
          if (!text && !plan.next) return onDone();
          await updateJot(j.id, { text, mood, next: plan.next, nextTomorrow: plan.tomorrow || (j.kind === 'close' && !!plan.next) });
          onDone();
        }}
      />
    ) : (
      <Written prefix={PREFIX[j.kind]} text={j.text} mood={j.mood} next={j.next} tomorrow={j.nextTomorrow || j.kind === 'close'} />
    ),
    true,
  );
}

function Written({ prefix, text, mood, next, tomorrow, placeholder }: { prefix?: string; text?: string; mood?: Mood; next?: string; tomorrow?: boolean; placeholder?: string }) {
  return (
    <>
      {(text || prefix || !next) && (
        <p className={cx('whitespace-pre-wrap break-words font-hand text-[21px] leading-[28px]', !text && !prefix && 'text-ink/30')}>
          {prefix && <span className="text-ink/50">{prefix}</span>}
          {text || (!prefix ? placeholder : '')}
          {mood && <span className="ml-1.5 text-[15px]">{moodFace(mood)}</span>}
        </p>
      )}
      {next && (
        <p className="font-hand text-[20px] leading-[28px] text-ink/75">
          <span className="text-tomato">{tomorrow ? 'tomorrow' : 'next'}:</span> {next}
        </p>
      )}
    </>
  );
}

function Editor({
  text0,
  plan0,
  mood: mood0,
  typed,
  onSave,
  onCancel,
  onDelete,
}: {
  text0: string;
  plan0: { next?: string; tomorrow: boolean };
  mood?: Mood;
  typed: boolean;
  onSave: (text: string, mood: Mood | undefined, plan: { next?: string; tomorrow: boolean }) => void | Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  // With typed plans on, the plan is written back as its "next:" / "tomorrow:" line, so editing it is editing that
  // line. Off, those words are ordinary text and the plan is kept as it was.
  const [text, setText] = useState(() => (typed ? withPlan(text0, plan0.next, plan0.tomorrow) : text0));
  const [mood, setMood] = useState(mood0);
  const save = () => {
    if (!typed) return void onSave(text.replace(/\s+$/, ''), mood, plan0);
    const p = parseTypedPlans(text, true);
    void onSave(p.text, mood, { next: p.next, tomorrow: p.tomorrow });
  };
  return (
    <div onClick={(ev) => ev.stopPropagation()}>
      <PlanText
        label="Edit this line"
        value={text}
        onChange={setText}
        typedPlans={typed}
        autoFocus
        className="font-hand text-[21px] leading-[28px]"
        onKeyDown={(ev) => {
          if (ev.key === 'Escape') {
            ev.stopPropagation();
            onCancel();
          }
          if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) save();
        }}
      />
      <div className="flex min-h-7 flex-wrap items-center gap-1 py-0.5">
        <button className="chip chip-on !py-1 !text-xs" onClick={save}>
          Save
        </button>
        <button className="chip !py-1 !text-xs" onClick={onCancel}>
          Cancel
        </button>
        {onDelete && (
          <button className="chip !py-1 !text-xs !text-tomato" onClick={onDelete}>
            Delete
          </button>
        )}
        <span className="mx-1 h-4 w-px bg-rule" />
        {MOODS.map((m) => (
          <button key={m.id} className={cx('chip !px-2 !py-0.5 !text-xs', mood === m.id && 'chip-on')} onClick={() => setMood(mood === m.id ? undefined : m.id)} title={m.label} aria-pressed={mood === m.id}>
            {m.face}
          </button>
        ))}
      </div>
    </div>
  );
}
