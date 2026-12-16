/** Margins on the Focus screen: the Up next note and the once-a-day prompts (first line, close the page, nudge). */
import { ChevronRight, Play, Plus, X } from 'lucide-react';
import { useCachedLiveQuery } from '@/hooks/useCachedLiveQuery';
import { db } from '@/db/schema';
import { updateSettings, useSettings } from '@/db/settings';
import { closePageDue, firstLineDue, nudgeDue, pickUpNext, type PromptState } from '@/engine/margins';
import { addDays, formatDuration, formatTimeOfDay, MINUTE, today, uid } from '@/engine/time';
import { openDayPage, openJot } from '@/features/margins';
import { toast } from '@/features/toasts';
import { engine, usePromodoroEngine } from '@/hooks/usePromodoroEngine';
import { Pomo } from '../Pomo';

export function FocusMargins() {
  const { margins } = useSettings();
  if (!margins.enabled) return null;
  return (
    <>
      <MarginPrompt />
      <UpNextNote />
    </>
  );
}

function useRecent() {
  const t = today();
  const y = addDays(t, -1);
  const sessions = useCachedLiveQuery(`margins:recent:sessions:${t}`, () => db.sessions.where('day').between(y, t, true, true).filter((s) => !s.deleted).toArray(), [y, t], []);
  const jots = useCachedLiveQuery(`margins:recent:jots:${t}`, () => db.jots.where('day').between(y, t, true, true).toArray(), [y, t], []);
  return { t, y, sessions, jots };
}

function UpNextNote() {
  const s = useSettings();
  const { primary } = usePromodoroEngine();
  const { t, y, sessions, jots } = useRecent();
  const up = pickUpNext({ today: t, yesterday: y, sessions, jots, dismissed: s.marginsSeen.upNext });
  if (!up || (primary && primary.phase === 'focus')) return null;
  const src = up.source === 'session' ? sessions.find((x) => x.id === up.sourceId) : undefined;
  const srcDay = up.source === 'session' ? src?.day : jots.find((j) => j.id === up.sourceId)?.day;
  const from = up.source === 'session' ? `from your ${formatTimeOfDay(up.at)} wrap-up` : up.tomorrow ? 'from last night' : `from your ${formatTimeOfDay(up.at)} line`;
  return (
    <div className="sticky-note relative mx-auto w-full max-w-[520px] -rotate-[0.4deg] bg-halo/30 px-4 py-3" role="note">
      <div className="flex items-center justify-between">
        <span className="label !mb-0">{up.tomorrow ? 'up next today' : 'up next'}</span>
        <button className="btn-ghost -mr-2 !p-1.5" onClick={() => void updateSettings({ marginsSeen: { ...s.marginsSeen, upNext: up.sourceId } })} aria-label="Put away">
          <X size={15} />
        </button>
      </div>
      <p className="mt-0.5 font-hand text-[22px] leading-7">{up.text}</p>
      <button className="mb-2 flex items-center text-[12px] font-bold text-ink/55 hover:text-ink" onClick={() => srcDay && openDayPage(srcDay, up.sourceId)}>
        {from} <ChevronRight size={13} />
      </button>
      <div className="flex flex-wrap gap-2">
        <button className="btn-soft !py-2" disabled={!!primary} onClick={() => void engine.startFocus({ label: up.text })}>
          <Play size={15} /> Focus on this
        </button>
        <button
          className="btn-ghost"
          onClick={async () => {
            await db.tasks.put({ id: uid('t'), title: up.text, done: false, createdAt: Date.now(), today: true });
            await updateSettings({ marginsSeen: { ...s.marginsSeen, upNext: up.sourceId } });
            toast({ text: "Added to today's focus tasks", tone: 'success' });
          }}
        >
          <Plus size={15} /> Make it a task
        </button>
      </div>
    </div>
  );
}

function MarginPrompt() {
  const s = useSettings();
  const { primary, now } = usePromodoroEngine();
  const { t, sessions, jots } = useRecent();
  const minute = Math.floor(now / MINUTE);
  const p: PromptState = {
    now: minute * MINUTE,
    today: t,
    hour: new Date(now).getHours(),
    jots: jots.filter((j) => j.day === t),
    sessions: sessions.filter((x) => x.day === t && x.phase === 'focus'),
    busy: !!primary,
    seen: s.marginsSeen,
    settings: s.margins,
  };
  const seen = (patch: Partial<typeof s.marginsSeen>) => void updateSettings({ marginsSeen: { ...s.marginsSeen, ...patch } });

  let prompt: { text: string; mood: 'happy' | 'sleepy' | 'puzzled'; write: () => void; later: () => void; laterLabel: string } | null = null;
  if (closePageDue(p)) {
    const focus = p.sessions.reduce((a, x) => a + x.actualMs, 0);
    prompt = {
      text: `You focused ${formatDuration(focus)} today. Close today's page?`,
      mood: 'sleepy',
      write: () => {
        seen({ closePage: t });
        openJot({ kind: 'close', prompt: "Close today's page", ts: Date.now() });
      },
      later: () => seen({ closePage: t }),
      laterLabel: 'Not tonight',
    };
  } else if (firstLineDue(p)) {
    prompt = {
      text: `Good ${p.hour < 12 ? 'morning' : p.hour < 18 ? 'afternoon' : 'evening'}${s.profile.name ? `, ${s.profile.name}` : ''}! First line of the day?`,
      mood: 'happy',
      write: () => {
        seen({ firstLine: t });
        openJot({ kind: 'open', prompt: 'First line of the day', ts: Date.now() });
      },
      later: () => seen({ firstLine: t }),
      laterLabel: 'Not today',
    };
  } else if (nudgeDue(p)) {
    prompt = {
      text: 'Been a while. A line about the last hour?',
      mood: 'puzzled',
      write: () => {
        seen({ nudgeAt: Date.now() });
        openJot({ ts: Date.now() });
      },
      later: () => seen({ nudgeAt: Date.now() }),
      laterLabel: 'Not now',
    };
  }
  if (!prompt) return null;
  return (
    <div className="sticky-note relative mx-auto flex w-full max-w-[560px] items-start gap-3 p-3 animate-pop" role="note">
      <Pomo mood={prompt.mood} size={54} accessory={s.accessory} />
      <div className="flex-1">
        <p className="font-hand text-[20px] leading-6">{prompt.text}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button className="chip chip-on" onClick={prompt.write}>
            Write a line
          </button>
          <button className="chip" onClick={prompt.later}>
            {prompt.laterLabel}
          </button>
        </div>
      </div>
      <button className="btn-ghost !p-1.5" onClick={prompt.later} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}

/** The ✎ jot button, next to "side timer". Hidden while a focus session runs, so it never competes with the timer. */
export function JotButton() {
  const { margins } = useSettings();
  const { primary } = usePromodoroEngine();
  if (!margins.enabled || (primary && primary.phase === 'focus' && primary.status === 'running')) return null;
  return (
    <button className="pill min-h-[64px] border border-dashed border-rule px-4 font-hand text-[19px] text-ink/55 hover:bg-paper" onClick={() => openJot({ ts: Date.now() })}>
      ✎ jot
    </button>
  );
}
