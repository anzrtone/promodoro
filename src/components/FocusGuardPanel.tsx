/**
 * Settings → Pause apps during focus (Android). Off by default. While a focus timer runs, opening a chosen app
 * brings up Pomo's pause screen: "Back to focus" or, unless firm mode is on, "Open anyway" for a few minutes.
 * See docs/app-blocking.md for why it uses Usage access and not an Accessibility service.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, ShieldCheck } from 'lucide-react';
import { db } from '@/db/schema';
import { updateSettings, useSettings, type GuardedApp } from '@/db/settings';
import { DAY } from '@/engine/time';
import { platform } from '@/platform';
import { cx, Section, Segmented, Sheet, Stepper, Toggle } from './ui';

type Perms = { usage: boolean; overlay: boolean };

function usePermissions(on: boolean): [Perms | null, () => void] {
  const [perms, setPerms] = useState<Perms | null>(null);
  const check = useCallback(() => {
    void platform()
      .guardPermissions?.()
      .then(setPerms)
      .catch(() => setPerms(null));
  }, []);
  useEffect(() => {
    if (!on) return;
    check();
    // Coming back from Android's settings page: look again.
    const vis = () => !document.hidden && check();
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [on, check]);
  return [perms, check];
}

export function FocusGuardPanel() {
  const s = useSettings();
  const g = s.focusGuard;
  const [perms] = usePermissions(g.enabled);
  const [picking, setPicking] = useState(false);
  const set = (patch: Partial<typeof g>) => void updateSettings({ focusGuard: { ...g, ...patch } });
  const ready = perms?.usage && perms.overlay;

  return (
    <Section title="Pause apps during focus" aside={<ShieldCheck size={18} className="text-tomato" />}>
      <Toggle
        checked={g.enabled}
        onChange={(v) => set({ enabled: v })}
        label="Pause chosen apps while I focus"
        hint={
          g.enabled
            ? 'Only during a running focus session. Breaks, pauses and stopped timers leave every app alone.'
            : "Off by default. Opening an app you chose brings up Pomo first, so you can go back to focus or open it anyway. Nothing leaves your phone."
        }
      />
      {g.enabled && (
        <div className="space-y-3 pb-1">
          {perms && !ready && <PermissionSteps perms={perms} />}

          <div>
            <span className="label">Apps to pause</span>
            {g.apps.length ? (
              <ul className="mt-1 flex flex-wrap gap-1.5">
                {g.apps.map((a) => (
                  <li key={a.id} className="pill flex items-center gap-1 bg-sheet px-3 py-1 text-sm">
                    {a.label}
                    <button className="ml-0.5 text-ink/45 hover:text-tomato" aria-label={`Stop pausing ${a.label}`} onClick={() => set({ apps: g.apps.filter((x) => x.id !== a.id) })}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink/55">None yet.</p>
            )}
            <button className="btn-soft mt-2" onClick={() => setPicking(true)}>
              Choose apps
            </button>
          </div>

          <div>
            <span className="label">When I open one</span>
            <Segmented
              value={g.firm ? 'firm' : 'gentle'}
              onChange={(v) => set({ firm: v === 'firm' })}
              options={[
                { value: 'gentle', label: 'Ask me' },
                { value: 'firm', label: 'Keep it paused' },
              ]}
            />
            <p className="mt-1 text-[13px] text-ink/60">
              {g.firm
                ? 'No "Open anyway". The app opens again when the focus session ends, or when you stop or pause the timer.'
                : 'Pomo asks first. "Open anyway" lets that app through for a few minutes.'}
            </p>
          </div>

          {!g.firm && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[15px] font-bold">"Open anyway" lasts</span>
              <Stepper value={g.graceMin} onChange={(v) => set({ graceMin: v })} min={1} max={30} suffix="min" />
            </div>
          )}

          <DetourNote />
        </div>
      )}
      <AppPicker open={picking} onClose={() => setPicking(false)} chosen={g.apps} onChange={(apps) => set({ apps })} />
    </Section>
  );
}

function PermissionSteps({ perms }: { perms: Perms }) {
  const open = (which: 'usage' | 'overlay' | 'appinfo') => void platform().openGuardSettings?.(which).catch(() => {});
  const Step = ({ done, title, hint, which }: { done: boolean; title: string; hint: string; which: 'usage' | 'overlay' }) => (
    <li className="flex items-start gap-3">
      <span className={cx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs', done ? 'border-leaf bg-leaf text-white' : 'border-rule')}>{done && <Check size={14} />}</span>
      <span className="flex-1">
        <span className="block text-[15px] font-bold">{title}</span>
        <span className="block text-[13px] text-ink/60">{hint}</span>
      </span>
      {!done && (
        <button className="btn-soft shrink-0 !py-1.5" onClick={() => open(which)}>
          Allow
        </button>
      )}
    </li>
  );
  return (
    <div className="rounded-sheet border border-rule bg-sheet/60 p-3">
      <p className="mb-2 text-[13px] text-ink/70">Android needs two permissions before Pomo can pause apps:</p>
      <ol className="space-y-2.5">
        <Step done={perms.usage} which="usage" title="Usage access" hint="Tells Promodoro which app just opened. Nothing is recorded or sent." />
        <Step done={perms.overlay} which="overlay" title="Display over other apps" hint="Lets Pomo's pause screen show up over a paused app." />
      </ol>
      <p className="mt-2 text-[12.5px] text-ink/55">
        If Android says the setting is restricted, open{' '}
        <button className="underline" onClick={() => open('appinfo')}>
          Promodoro's app info
        </button>
        , tap ⋮ and choose "Allow restricted settings", then try again.
      </p>
    </div>
  );
}

/** A quiet count for the last seven days. Just what happened, never a score. */
function DetourNote() {
  const since = useMemo(() => Date.now() - 7 * DAY, []);
  const counts = useLiveQuery(async () => {
    const list = await db.events.where('type').equals('focus.detour').and((e) => e.ts >= since).toArray();
    return { all: list.length, back: list.filter((e) => (e.data as { choice?: string }).choice === 'back').length };
  }, [since]);
  if (!counts?.all) return null;
  return (
    <p className="text-[13px] text-ink/60">
      In the last 7 days Pomo stepped in {counts.all === 1 ? 'once' : `${counts.all} times`}
      {counts.back ? `, and you went back to focus ${counts.back === 1 ? 'once' : `${counts.back} times`}` : ''}.
    </p>
  );
}

function AppPicker({ open, onClose, chosen, onChange }: { open: boolean; onClose: () => void; chosen: GuardedApp[]; onChange: (apps: GuardedApp[]) => void }) {
  const [apps, setApps] = useState<Array<{ id: string; label: string; icon?: string }> | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (!open || apps) return;
    platform()
      .guardApps?.()
      .then(setApps)
      .catch(() => setFailed(true));
  }, [open, apps]);
  const ids = new Set(chosen.map((a) => a.id));
  const toggle = (a: GuardedApp) => onChange(ids.has(a.id) ? chosen.filter((x) => x.id !== a.id) : [...chosen, { id: a.id, label: a.label }]);
  const shown = (apps ?? []).filter((a) => !q.trim() || a.label.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <Sheet open={open} onClose={onClose} title="Apps to pause">
      <input className="field mb-3" placeholder="Search apps" value={q} onChange={(e) => setQ(e.target.value)} />
      {failed ? (
        <p className="text-sm text-ink/60">Couldn't list the apps on this phone.</p>
      ) : !apps ? (
        <p className="text-sm text-ink/60">Looking at your apps…</p>
      ) : (
        <ul className="divide-y divide-rule/60">
          {shown.map((a) => {
            const on = ids.has(a.id);
            return (
              <li key={a.id}>
                <button className="flex w-full items-center gap-3 py-2 text-left" onClick={() => toggle(a)} aria-pressed={on}>
                  {a.icon ? <img src={a.icon} alt="" className="h-8 w-8 rounded-lg" /> : <span className="h-8 w-8 rounded-lg bg-rule/60" />}
                  <span className="flex-1 text-[15px]">{a.label}</span>
                  <span className={cx('grid h-6 w-6 place-items-center rounded-full border', on ? 'border-tomato bg-tomato text-white' : 'border-rule')}>{on && <Check size={14} />}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button className="btn-primary mt-4 w-full" onClick={onClose}>
        Done{chosen.length ? ` · ${chosen.length} chosen` : ''}
      </button>
    </Sheet>
  );
}
