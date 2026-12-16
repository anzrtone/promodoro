/**
 * Margins: the journal as a notebook. One page per day, turned with ‹ › (or ← →), and an index of every page
 * that has lines on it. Only reachable when Margins is on in Settings.
 */
import { useCallback, useMemo, useState } from 'react';
import { PenLine } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/schema';
import { useSettings } from '@/db/settings';
import { firstLine } from '@/engine/margins';
import { formatDayLabel, today } from '@/engine/time';
import type { Jot } from '@/engine/types';
import { openJot } from '@/features/margins';
import { navigate, useNav } from '@/features/nav';
import { DayLines, DayTurner, useDayPage } from '@/components/margins/DayPageSheet';
import { cx, Empty } from '@/components/ui';

const INDEX_STEP = 30;

export function MarginsScreen() {
  const { margins } = useSettings();
  const nav = useNav();
  const [day, setDay] = useState(() => nav.day ?? today());
  const [editing, setEditing] = useState<string | null>(null);
  const turn = useCallback((d: string) => {
    setEditing(null);
    setDay(d);
  }, []);

  if (!margins.enabled) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <Empty>Margins is off. Turn it on in Settings to keep a journal between sessions.</Empty>
        <div className="text-center">
          <button className="btn-soft" onClick={() => navigate('settings')}>
            Open Settings
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-2xl font-semibold">Margins</h2>
          <p className="font-hand text-[19px] text-ink/55">one page a day, in your own words</p>
        </div>
        <button className="btn-primary" onClick={() => openJot({ ts: Date.now() })}>
          <PenLine size={17} /> Write a line
        </button>
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <Page key={day} day={day} editing={editing} setEditing={setEditing} onTurn={turn} />
        <PageIndex day={day} onPick={turn} />
      </div>
    </div>
  );
}

function Page({ day, editing, setEditing, onTurn }: { day: string; editing: string | null; setEditing: (id: string | null) => void; onTurn: (d: string) => void }) {
  const page = useDayPage(day);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 border-b border-rule px-4 py-3">
        <div>
          <h3 className="font-display text-xl font-semibold">{formatDayLabel(day)}</h3>
          <p className="text-[13px] text-ink/55">{page.subtitle}</p>
        </div>
        {day !== today() && (
          <button className="chip" onClick={() => onTurn(today())}>
            Back to today
          </button>
        )}
      </div>
      <DayLines day={day} page={page} editing={editing} setEditing={setEditing} className="min-h-[340px]" />
      <div className="border-t border-rule px-2 py-2">
        <DayTurner screen day={day} onTurn={onTurn} hint={<span className="hidden font-hand text-[16px] text-ink/50 sm:inline">tap a line to change it</span>} />
      </div>
    </div>
  );
}

/** Every day that has Margins lines, newest first, with its first line as a preview. */
function PageIndex({ day, onPick }: { day: string; onPick: (d: string) => void }) {
  const [shown, setShown] = useState(INDEX_STEP);
  const jots = useLiveQuery(() => db.jots.orderBy('ts').reverse().toArray(), [], [] as Jot[]);
  const days = useMemo(() => {
    const map = new Map<string, Jot[]>();
    for (const j of jots) map.set(j.day, [...(map.get(j.day) ?? []), j]);
    return [...map.entries()].map(([d, list]) => ({ day: d, count: list.length, first: list[list.length - 1] }));
  }, [jots]);

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-rule px-4 py-2">
        <h3 className="font-display font-semibold">Pages</h3>
        <span className="text-[12px] font-bold text-ink/50">{days.length}</span>
      </div>
      {days.length === 0 ? (
        <p className="px-4 py-4 font-hand text-[18px] text-ink/50">Your pages will gather here as you write.</p>
      ) : (
        <ul className="max-h-[70vh] overflow-y-auto">
          {days.slice(0, shown).map((d) => (
            <li key={d.day}>
              <button
                className={cx('block w-full border-b border-rule/60 px-4 py-2 text-left hover:bg-halo/20', d.day === day && 'bg-halo/40')}
                onClick={() => onPick(d.day)}
                aria-current={d.day === day ? 'page' : undefined}
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="text-[13px] font-extrabold">{formatDayLabel(d.day)}</span>
                  <span className="shrink-0 text-[11px] font-bold text-ink/45">
                    {d.count} {d.count === 1 ? 'line' : 'lines'}
                  </span>
                </span>
                <span className="block truncate font-hand text-[17px] text-ink/65">{firstLine(d.first.text || d.first.next || '', 80)}</span>
              </button>
            </li>
          ))}
          {days.length > shown && (
            <li className="p-2 text-center">
              <button className="btn-ghost" onClick={() => setShown((n) => n + INDEX_STEP)}>
                Older pages
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
