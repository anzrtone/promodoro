/**
 * The one-screen "Add to Home Screen" guide (web app only; the Android and desktop apps never mount it).
 *
 * It pops up on its own once on phones and tablets, a few seconds after the welcome notebook, and never over
 * onboarding, the tour, Focus mode or a running timer. "Maybe later" brings it back after a few days, a few
 * times at most; "I've added it" ends it. Settings → Promodoro on this device → "Show me how" opens it any time.
 * The steps follow the browser it's in: Safari, another iPhone browser, an in-app browser, Android, or a computer.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { ArrowDown, Bell, Check, Compass, Copy, Download, EllipsisVertical, Monitor, MonitorDown, Share, ShieldCheck, SquarePlus, WifiOff, X } from 'lucide-react';
import { updateSettings, useStoredSettings } from '@/db/settings';
import { isFocusMode } from '@/features/focusMode';
import {
  closeInstallGuide,
  GUIDE_MAX_SHOWS,
  GUIDE_SNOOZE_MS,
  installTarget,
  isTouchDevice,
  openInstallGuide,
  promptInstall,
  useInstallGuideOpen,
  useInstallState,
  type InstallTarget,
} from '@/features/install';
import { toast } from '@/features/toasts';
import { useTour } from '@/features/tour';
import { engine } from '@/hooks/usePromodoroEngine';
import { SpeechNote } from '@/screens/OnboardingScreen';
import { Pomo } from './Pomo';

const AUTO_DELAY_MS = 4000;

/** Mount once, web build only: decides when the guide pops up on its own, and draws it when open. */
export function InstallGuideHost() {
  const stored = useStoredSettings();
  const open = useInstallGuideOpen();
  const install = useInstallState();
  const tour = useTour();
  const busy = useSyncExternalStore(engine.subscribe, () => engine.getState().timers.some((t) => t.status === 'running'));
  const target = installTarget();
  const forced = import.meta.env.DEV && new URLSearchParams(location.search).has('installGuide');

  const g = stored?.installGuide;
  const due =
    !!stored?.onboarded &&
    !!g &&
    !!target &&
    install !== 'installed' &&
    (forced || (isTouchDevice() && !g.done && g.shows < GUIDE_MAX_SHOWS && Date.now() >= g.nextAt));
  const quiet = busy || tour.step !== null;

  useEffect(() => {
    if (!due || quiet || open || !g) return;
    const t = setTimeout(() => {
      if (isFocusMode()) return;
      if (!forced) void updateSettings({ installGuide: { ...g, shows: g.shows + 1, nextAt: Date.now() + GUIDE_SNOOZE_MS } });
      openInstallGuide();
    }, forced ? 300 : AUTO_DELAY_MS);
    return () => clearTimeout(t);
  }, [due, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open || !stored) return null;
  return <InstallGuide target={target ?? 'desktop'} accessory={stored.accessory} onDone={() => void updateSettings({ installGuide: { ...stored.installGuide, done: true } })} />;
}

interface Step {
  icon: ReactNode;
  title: ReactNode;
  hint?: ReactNode;
}

/** The look of the button to press: a small rounded key, tinted like the real one. */
function Key({ children, blue }: { children: ReactNode; blue?: boolean }) {
  return (
    <span
      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border shadow-note ${blue ? 'border-[#007AFF]/30 bg-white text-[#007AFF]' : 'border-rule bg-white text-ink/80'}`}
      aria-hidden
    >
      {children}
    </span>
  );
}

const iPad = () => /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Safari 26 tucked Share behind the ⋯ button. */
const safariMajor = () => Number(navigator.userAgent.match(/Version\/(\d+)/)?.[1] ?? 0);

function stepsFor(target: InstallTarget): Step[] {
  const addSteps: Step[] = [
    {
      icon: (
        <Key blue>
          <SquarePlus size={18} />
        </Key>
      ),
      title: (
        <>
          Tap <b>Add to Home Screen</b>
        </>
      ),
      hint: 'Scroll down the list to find it.',
    },
    {
      icon: (
        <Key blue>
          <span className="text-[13px] font-bold">Add</span>
        </Key>
      ),
      title: (
        <>
          Tap <b>Add</b>, then open me from your Home Screen
        </>
      ),
      hint: "That's the Promodoro that can ring when it's closed.",
    },
  ];
  switch (target) {
    case 'ios-safari':
      return [
        {
          icon: (
            <Key blue>
              <Share size={18} />
            </Key>
          ),
          title: (
            <>
              Tap the <b>Share</b> button
            </>
          ),
          hint:
            safariMajor() >= 26
              ? `Tap ⋯ ${iPad() ? 'at the top of Safari' : 'at the bottom right of Safari'}, then Share.`
              : iPad()
                ? 'At the top right of Safari.'
                : 'In the bar at the bottom of Safari.',
        },
        ...addSteps,
      ];
    case 'ios-other':
      return [
        {
          icon: (
            <Key blue>
              <Share size={18} />
            </Key>
          ),
          title: (
            <>
              Tap the <b>Share</b> button
            </>
          ),
          hint: 'Chrome and Edge: next to the address bar. Firefox: in the ☰ menu.',
        },
        ...addSteps,
      ];
    case 'in-app':
      return [
        {
          icon: (
            <Key>
              <EllipsisVertical size={18} />
            </Key>
          ),
          title: (
            <>
              Tap the <b>⋯</b> menu
            </>
          ),
          hint: 'In a corner of this screen. This app’s built-in browser can’t add me to your Home Screen.',
        },
        {
          icon: (
            <Key blue>
              <Compass size={18} />
            </Key>
          ),
          title: (
            <>
              Choose <b>Open in browser</b>
            </>
          ),
          hint: 'It may say Open in Safari or Open in Chrome.',
        },
        {
          icon: (
            <Key>
              <SquarePlus size={18} />
            </Key>
          ),
          title: 'Then add me to your Home Screen from there',
          hint: 'I’ll show you how when you get there.',
        },
      ];
    case 'android':
      return [
        {
          icon: (
            <Key>
              <EllipsisVertical size={18} />
            </Key>
          ),
          title: (
            <>
              Tap the <b>⋮</b> menu
            </>
          ),
          hint: 'Top right in Chrome. Samsung Internet: ☰ at the bottom.',
        },
        {
          icon: (
            <Key>
              <Download size={18} />
            </Key>
          ),
          title: (
            <>
              Tap <b>Install app</b>
            </>
          ),
          hint: 'Some phones say Add to Home screen.',
        },
        {
          icon: (
            <Key>
              <span className="text-[11px] font-bold">Install</span>
            </Key>
          ),
          title: (
            <>
              Tap <b>Install</b>
            </>
          ),
          hint: 'I’ll appear with your other apps.',
        },
      ];
    case 'desktop':
      return [
        {
          icon: (
            <Key>
              <MonitorDown size={18} />
            </Key>
          ),
          title: (
            <>
              Click the <b>install icon</b> in the address bar
            </>
          ),
          hint: 'At its right end. Or open the browser’s ⋮ menu and look for Install Promodoro.',
        },
        {
          icon: (
            <Key>
              <span className="text-[11px] font-bold">Install</span>
            </Key>
          ),
          title: (
            <>
              Click <b>Install</b>
            </>
          ),
        },
        {
          icon: (
            <Key>
              <Monitor size={18} />
            </Key>
          ),
          title: 'I open in my own window',
          hint: 'You’ll find me with your other apps, and I can ring when the window is closed.',
        },
      ];
  }
}

const REASONS: Record<'phone' | 'computer', Array<{ icon: ReactNode; text: string }>> = {
  phone: [
    { icon: <Bell size={15} />, text: 'Rings when closed' },
    { icon: <WifiOff size={15} />, text: 'Works offline' },
    { icon: <ShieldCheck size={15} />, text: 'Keeps your notebook safe' },
  ],
  computer: [
    { icon: <Bell size={15} />, text: 'Rings when closed' },
    { icon: <WifiOff size={15} />, text: 'Works offline' },
    { icon: <Monitor size={15} />, text: 'Its own window' },
  ],
};

function InstallGuide({ target, accessory, onDone }: { target: InstallTarget; accessory: Parameters<typeof Pomo>[0]['accessory']; onDone: () => void }) {
  const install = useInstallState();
  const [leaving, setLeaving] = useState(false);
  const steps = stepsFor(target);
  const oneTap = install === 'prompt' && (target === 'android' || target === 'desktop');
  const arrow = target === 'ios-safari' && !iPad();

  // Esc / Android back close it, like the other sheets.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const onBack = (e: Event) => {
      e.preventDefault();
      close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('promodoro:back', onBack);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('promodoro:back', onBack);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function close() {
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      closeInstallGuide();
    }, 200);
  }

  const install1 = async () => {
    if (await promptInstall()) {
      onDone();
      close();
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + location.pathname);
      toast({ text: 'Link copied. Paste it into Safari or Chrome.', tone: 'success' });
    } catch {
      toast({ text: location.origin + location.pathname, ttl: 10_000 });
    }
  };

  const line =
    target === 'in-app' ? 'Let’s open me in your real browser first!' : target === 'desktop' ? 'Want me in my own window?' : 'Let’s put me on your Home Screen!';

  return (
    <div
      className={`bg-notebook fixed inset-0 z-[60] overflow-y-auto transition-opacity duration-200 [--pm-margin-x:28px] md:[--pm-margin-x:44px] ${leaving ? 'opacity-0' : 'opacity-100'}`}
      role="dialog"
      aria-modal
      aria-label="Add Promodoro to your Home Screen"
    >
      <div className="flex min-h-full items-center justify-center px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-[calc(1.75rem+env(safe-area-inset-top))]">
        <div className="sticky-note relative w-full max-w-[460px] px-5 pb-5 pt-7 animate-pop sm:px-7">
          <div className="washi" />
          <button className="btn-ghost absolute right-2.5 top-2.5 !p-2 !text-ink/50" onClick={close} aria-label="Close">
            <X size={18} />
          </button>

          <div className="flex flex-col items-center">
            <Pomo mood="cheering" size={window.innerHeight < 700 ? 76 : 96} accessory={accessory} />
            <SpeechNote>{line}</SpeechNote>
          </div>

          <h2 className="mt-4 text-center font-display text-xl font-semibold leading-tight">
            {target === 'desktop' ? 'Install Promodoro on this computer' : target === 'in-app' ? 'Open Promodoro in your browser' : 'Add Promodoro to your Home Screen'}
          </h2>

          <ul className="mt-3 flex flex-wrap justify-center gap-1.5">
            {REASONS[target === 'desktop' ? 'computer' : 'phone'].map((r) => (
              <li key={r.text} className="flex items-center gap-1 rounded-full bg-halo/70 px-2.5 py-1 text-[12px] font-bold text-ink/75">
                <span className="text-tomato">{r.icon}</span> {r.text}
              </li>
            ))}
          </ul>

          {oneTap && (
            <div className="mt-4 flex flex-col items-center gap-1">
              <button className="btn-primary w-full justify-center" onClick={() => void install1()}>
                <Download size={17} /> Install Promodoro
              </button>
              <span className="text-[12px] text-ink/55">One tap. Or do it by hand:</span>
            </div>
          )}

          <ol className="mt-4 space-y-2.5">
            {steps.map((st, i) => (
              <li key={i} className="flex items-start gap-3 rounded-note border border-rule bg-sheet/70 px-3 py-2.5">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-tomato text-[13px] font-bold text-white">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-snug">{st.title}</span>
                  {st.hint && <span className="mt-0.5 block text-[12.5px] leading-snug text-ink/60">{st.hint}</span>}
                </span>
                {st.icon}
              </li>
            ))}
          </ol>

          {target === 'ios-other' && <p className="mt-2 text-center text-[12px] text-ink/55">Needs iOS 16.4 or newer. If you can’t find it, open this page in Safari.</p>}
          {target === 'in-app' && (
            <div className="mt-3 flex justify-center">
              <button className="btn-soft" onClick={() => void copyLink()}>
                <Copy size={15} /> Copy the link instead
              </button>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
            <button
              className="btn-primary flex-1 justify-center"
              onClick={() => {
                onDone();
                close();
              }}
            >
              <Check size={17} /> {target === 'in-app' ? 'Got it' : 'I’ve added it'}
            </button>
            <button className="btn-ghost flex-1 justify-center" onClick={close}>
              Maybe later
            </button>
          </div>
        </div>
      </div>

      {/* iPhone Safari keeps its buttons at the bottom of the screen: point at them. */}
      {arrow && (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 flex flex-col items-center pb-[calc(0.75rem+env(safe-area-inset-bottom))]" aria-hidden>
          <span className="mb-1 rounded-full bg-ink/80 px-3 py-1 text-[12px] font-bold text-white shadow-note">Safari’s buttons are down here</span>
          <ArrowDown size={30} className="animate-bounce text-tomato drop-shadow" />
        </div>
      )}
    </div>
  );
}
