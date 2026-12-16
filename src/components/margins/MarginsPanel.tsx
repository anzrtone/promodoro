/** Settings → Margins: the one opt-in switch for the journal. Off by default; with it off nothing changes. */
import { NotebookPen } from 'lucide-react';
import { deleteAllJots } from '@/db/margins';
import { DEFAULT_MARGINS, updateSettings, useSettings, type MarginsSettings } from '@/db/settings';
import { today } from '@/engine/time';
import { openDayPage } from '@/features/margins';
import { toast } from '@/features/toasts';
import { Section, Stepper, Toggle } from '../ui';

export function MarginsPanel() {
  const s = useSettings();
  const m = s.margins;
  const set = (patch: Partial<MarginsSettings>) => void updateSettings({ margins: { ...DEFAULT_MARGINS, ...m, ...patch } });
  return (
    <Section title="Margins" aside={<NotebookPen size={18} className="text-tomato" />}>
      <Toggle
        checked={m.enabled}
        onChange={(v) => {
          set({ enabled: v });
          if (v) toast({ text: 'Margins is on. Look for ✎ jot next to “side timer”.', tone: 'success' });
        }}
        label="Margins journal"
        hint={
          m.enabled
            ? 'Turning this off hides Margins everywhere. Your lines stay on this device and in backups, and come back if you turn it on again.'
            : "Jot a line between sessions: what you just did, what's next, how it's going. Only on this device and yours."
        }
      />
      {m.enabled && (
        <div className="mt-1 rounded-note border border-rule bg-creme px-3 py-1">
          <Toggle checked={m.askNext} onChange={(v) => set({ askNext: v })} label="Ask “what's next?” after a session" hint="A next: line under the margin note. It comes back as Up next on the Focus screen." />
          <Toggle checked={m.typedPlans} onChange={(v) => set({ typedPlans: v })} label="Turn typed “next:” and “tomorrow:” into plans" hint="Start a line with next: or tomorrow: and it lights up; on save it becomes the plan." />
          <Toggle checked={m.firstLine} onChange={(v) => set({ firstLine: v })} label="First line of the day" hint="Pomo asks once a day, in the app. Never a notification." />
          <Toggle checked={m.closePage} onChange={(v) => set({ closePage: v })} label="Close the page" hint="In the evening after a day with focus, Pomo offers to wrap it up in a line." />
          <Toggle checked={m.nudge} onChange={(v) => set({ nudge: v })} label="Nudge me after a long gap" hint="A quiet note in the app when nothing's been logged or written for a while. No sound." />
          {m.nudge && (
            <div className="flex flex-wrap items-center gap-2 pb-2 text-sm">
              after <Stepper value={m.nudgeAfterMin} onChange={(v) => set({ nudgeAfterMin: v })} min={30} max={180} step={15} suffix="m" />
              between <Stepper value={m.nudgeHours[0]} onChange={(v) => set({ nudgeHours: [v, Math.max(v + 1, m.nudgeHours[1])] })} min={0} max={23} suffix="h" />
              and <Stepper value={m.nudgeHours[1]} onChange={(v) => set({ nudgeHours: [Math.min(m.nudgeHours[0], v - 1), v] })} min={1} max={24} suffix="h" />
            </div>
          )}
          <div className="flex flex-wrap gap-2 py-2">
            <button className="btn-soft" onClick={() => openDayPage(today())}>
              Open today's page
            </button>
            <button
              className="btn-ghost !text-tomato"
              onClick={async () => {
                if (!confirm('Delete every line in your margins? This also deletes them on devices you sync with, and it can’t be undone (backups you already saved keep theirs).')) return;
                const n = await deleteAllJots();
                toast({ text: n ? `Deleted ${n} ${n === 1 ? 'line' : 'lines'}` : 'Nothing to delete' });
              }}
            >
              Delete all margins…
            </button>
          </div>
        </div>
      )}
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer font-bold text-ink/60 hover:text-ink">Where your lines go</summary>
        <p className="mt-2 text-ink/65">
          Nowhere but your own devices. Lines are saved on this device, included in your backups and exports, and travel to your other devices only through end-to-end encrypted Sync. They are never sent to study circles, week cards, the survey or the user count. Nothing reads or analyses what you write. Share my page leaves them out unless you switch them on for that picture.
        </p>
      </details>
    </Section>
  );
}
