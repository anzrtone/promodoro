/** The jot sheet: one line (or a page) for the margins, with an editable time, a plan line and a mood. */
import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, PenLine } from 'lucide-react';
import { addJot } from '@/db/margins';
import { useSettings } from '@/db/settings';
import { parseTypedPlans } from '@/engine/margins';
import { formatDuration, localDay } from '@/engine/time';
import type { Mood } from '@/engine/types';
import { closeJot, useMarginsUi } from '@/features/margins';
import { toast } from '@/features/toasts';
import { Pomo } from '../Pomo';
import { MOODS } from '../moods';
import { cx, Sheet } from '../ui';
import { PlanText } from './PlanText';
import { gapAt, useDayMargins } from './useDayMargins';

const pad = (n: number) => String(n).padStart(2, '0');
const toTimeInput = (ts: number) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
/** The same day as `base`, at the time typed into a time input. */
const fromTimeInput = (base: number, v: string) => {
  const [h, m] = v.split(':').map(Number);
  const d = new Date(base);
  d.setHours(h || 0, m || 0, 0, 0);
  return d.getTime();
};

export function JotSheetHost() {
  const { jot } = useMarginsUi();
  const { margins } = useSettings();
  if (!jot || !margins.enabled) return null;
  return <JotSheet key={`${jot.kind}:${jot.ts}:${jot.prompt}`} />;
}

function JotSheet() {
  const { jot: draft } = useMarginsUi();
  const s = useSettings();
  const [ts, setTs] = useState(() => draft?.ts ?? Date.now());
  const [text, setText] = useState(draft?.text ?? '');
  const [plan, setPlan] = useState('');
  const [planTomorrow, setPlanTomorrow] = useState(draft?.kind === 'close');
  /** The plan line is being filled from a typed "next:" line (until the person types into it). */
  const [mirrored, setMirrored] = useState(false);
  const [mood, setMood] = useState<Mood | undefined>();
  const [full, setFull] = useState(false);
  const typed = s.margins.typedPlans;
  const kind = draft?.kind ?? 'jot';
  const { gaps } = useDayMargins(localDay(ts));
  const gap = gapAt(gaps, ts);

  // Mirror a typed plan into the plan line as you type, so you see where it'll go before saving.
  useEffect(() => {
    const p = parseTypedPlans(text, typed);
    if (p.next && (mirrored || !plan)) {
      setPlan(p.next);
      setPlanTomorrow(p.tomorrow || kind === 'close');
      setMirrored(true);
    } else if (!p.next && mirrored) {
      setPlan('');
      setPlanTomorrow(kind === 'close');
      setMirrored(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, typed]);

  const save = async () => {
    const p = parseTypedPlans(text.trim(), typed);
    const next = plan.trim();
    if (!p.text && !next) return closeJot();
    await addJot({ ts, text: p.text, kind, mood, next: next || undefined, nextTomorrow: !!next && planTomorrow, inGap: !!gap });
    closeJot();
    toast({ text: kind === 'close' ? "Today's page is closed. Sleep well." : 'Added to the page', tone: 'success' });
  };

  return (
    <Sheet
      open
      full={full}
      wide
      onClose={closeJot}
      title={draft?.prompt ?? 'A line for the page'}
      actions={
        <>
          <label className="chip cursor-pointer !py-1" title="When this is about">
            <span className="sr-only">Time</span>
            <input type="time" className="bg-transparent text-[13px] font-bold outline-none" value={toTimeInput(ts)} onChange={(e) => e.target.value && setTs(fromTimeInput(ts, e.target.value))} />
          </label>
          <button className="btn-ghost !p-2" onClick={() => setFull((f) => !f)} aria-label={full ? 'Back to a small sheet' : 'Write on a full page'} title={full ? 'Back to a small sheet' : 'Write on a full page'}>
            {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          </button>
        </>
      }
    >
      <div className={cx('flex items-start gap-3', full && 'mx-auto max-w-3xl')}>
        <div className="min-w-0 flex-1 rounded-note border border-rule bg-sheet bg-lined px-3 pb-2 pt-1 [--pm-line:28px]" style={{ backgroundPositionY: '4px' }}>
          <PlanText
            label="What just happened, what's next"
            value={text}
            onChange={setText}
            typedPlans={typed}
            autoFocus
            rows={full ? 10 : 1}
            placeholder="what just happened? what's next?"
            className="font-hand text-[21px] leading-[28px]"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void save();
              }
            }}
          />
          <div className="relative flex items-center gap-1.5">
            <span className="font-hand text-[20px] leading-[28px] text-tomato">{planTomorrow ? 'tomorrow:' : 'next:'}</span>
            <input
              className="h-7 min-w-0 flex-1 bg-transparent font-hand text-[20px] outline-none placeholder:text-ink/35"
              placeholder="(optional)"
              value={plan}
              onChange={(e) => {
                setPlan(e.target.value);
                setMirrored(false);
              }}
            />
            {mirrored && <span className="absolute -top-2.5 right-0 bg-sheet px-1 text-[11px] font-extrabold text-tomato">from your text ↑</span>}
          </div>
        </div>
        {!full && (
          <div className="relative hidden shrink-0 sm:block">
            <Pomo mood="happy" size={62} accessory={s.accessory} />
            <PenLine size={20} className="absolute -right-1 bottom-0 rotate-12 text-ink/70" />
          </div>
        )}
      </div>

      <div className={cx('mt-3 flex flex-wrap items-center gap-1.5', full && 'mx-auto max-w-3xl')}>
        <span className="label !mb-0 mr-1">feeling</span>
        {MOODS.map((m) => (
          <button key={m.id} className={cx('chip !px-2.5', mood === m.id && 'chip-on')} onClick={() => setMood(mood === m.id ? undefined : m.id)} title={m.label} aria-pressed={mood === m.id}>
            {m.face}
          </button>
        ))}
      </div>

      <div className={cx('mt-4 flex flex-wrap items-center gap-2', full && 'mx-auto max-w-3xl')}>
        <button className="btn-primary" onClick={() => void save()}>
          <PenLine size={17} /> Add to the page
        </button>
        <button className="btn-ghost" onClick={closeJot}>
          Cancel
        </button>
      </div>
      <p className={cx('mt-3 font-hand text-[17px] leading-5 text-ink/55', full && 'mx-auto max-w-3xl')}>
        {gap
          ? `this lands in “unlogged ${formatDuration(gap.end - gap.start)}”. it won't count as focus, it just explains the gap.`
          : 'Enter adds it, Shift+Enter starts a new paragraph.'}
        {typed && ' Start a line with next: or tomorrow: to make it a plan.'}
      </p>
    </Sheet>
  );
}
