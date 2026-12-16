/** Settings → "Promodoro on this device" (web build only): install the app, allow notifications, background alarms. */
import { useEffect, useState } from 'react';
import { Bell, BellOff, Check, Download, Smartphone } from 'lucide-react';
import { updateSettings, useSettings } from '@/db/settings';
import { installTarget, isIOS, isStandalone, openInstallGuide, promptInstall, useInstallState } from '@/features/install';
import { toast } from '@/features/toasts';
import { platform } from '@/platform';
import { pushSupported } from '@/platform/webPush';
import { Section, Toggle } from './ui';

type Perm = NotificationPermission | 'unsupported';
const readPerm = (): Perm => ('Notification' in window ? Notification.permission : 'unsupported');

function useNotificationPermission(): [Perm, () => void] {
  const [perm, setPerm] = useState<Perm>(readPerm);
  useEffect(() => {
    const refresh = () => setPerm(readPerm());
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return [perm, () => setPerm(readPerm())];
}

export function WebAppPanel() {
  const s = useSettings();
  const install = useInstallState();
  const [perm, refresh] = useNotificationPermission();
  const ios = isIOS();
  const push = pushSupported();
  const canGuide = installTarget() !== null;
  const showMe = canGuide && (
    <button className="btn-soft" onClick={openInstallGuide}>
      <Smartphone size={16} /> Show me how
    </button>
  );

  const allow = async () => {
    try {
      // Straight from the tap: Safari only asks when the request comes from a gesture.
      const r = await Notification.requestPermission();
      if (r === 'granted') {
        await platform().requestNotificationPermission();
        toast({ text: 'Notifications are on ✓', tone: 'success' });
      }
    } catch {
      /* the browser refused to ask */
    }
    refresh();
  };

  const setBackground = async (on: boolean) => {
    await updateSettings({ backgroundAlarms: on });
    await platform().requestNotificationPermission();
  };

  return (
    <Section title="Promodoro on this device">
      <div className="space-y-3">
        {install === 'installed' ? (
          <p className="flex items-center gap-2 text-sm text-ink/70">
            <Check size={16} className="text-leaf" /> Installed as an app. It works offline, and your notebook stays on this device.
          </p>
        ) : install === 'prompt' ? (
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" onClick={() => void promptInstall()}>
              <Download size={16} /> Install Promodoro
            </button>
            {showMe}
            <span className="text-xs text-ink/55">Opens in its own window, works offline, and can ring when it's closed.</span>
          </div>
        ) : install === 'ios' ? (
          <div className="rounded-note border border-rule bg-creme px-3 py-2 text-sm text-ink/75">
            <p className="font-bold">Add Promodoro to your Home Screen</p>
            <p className="mt-1">On iPhone and iPad, only the Home Screen app can ring alarms when it's closed, and Safari keeps its data safe for good.</p>
            <div className="mt-2">{showMe}</div>
          </div>
        ) : (
          canGuide && (
            <div className="flex flex-wrap items-center gap-3">
              {showMe}
              <p className="min-w-0 flex-1 text-sm text-ink/65">Install Promodoro from your browser to give it its own window and icon.</p>
            </div>
          )
        )}

        <div className="border-t border-rule pt-3">
          {perm === 'granted' ? (
            <p className="flex items-center gap-2 text-sm text-ink/70">
              <Bell size={16} className="text-leaf" /> Notifications are on.
            </p>
          ) : perm === 'default' ? (
            <div className="flex flex-wrap items-center gap-3">
              <button className="btn-soft" onClick={() => void allow()}>
                <Bell size={16} /> Allow notifications
              </button>
              <span className="text-xs text-ink/55">So a timer can tell you it's done when you're in another app.</span>
            </div>
          ) : perm === 'denied' ? (
            <p className="flex items-start gap-2 text-sm text-ink/70">
              <BellOff size={16} className="mt-0.5 shrink-0 text-tomato" /> Notifications are blocked for Promodoro. To turn them on, allow them in your browser's settings for this site{ios ? ' (Settings → Notifications → Promodoro)' : ''}.
            </p>
          ) : (
            <p className="flex items-start gap-2 text-sm text-ink/70">
              <BellOff size={16} className="mt-0.5 shrink-0 text-ink/50" />
              {ios && !isStandalone()
                ? 'Notifications work once Promodoro is on your Home Screen (see above). Until then, alarms ring while the app is open.'
                : "This browser can't show notifications. Alarms ring while Promodoro is open."}
            </p>
          )}

          {perm === 'granted' && push && (
            <Toggle
              checked={s.backgroundAlarms}
              onChange={(v) => void setBackground(v)}
              label="Ring when Promodoro is closed"
              hint="At alarm time the Promodoro server sends this browser an empty wake-up, and the notification is written here on your device. The server gets only the alarm times, never what you're working on."
            />
          )}
          {perm === 'granted' && (!push || !s.backgroundAlarms) && (
            <p className="mt-1 text-xs text-ink/55">Alarms ring while Promodoro is open or in a background tab. {ios ? 'On iPhone and iPad they pause when you leave the app.' : ''}</p>
          )}
        </div>
        {ios && <p className="text-xs text-ink/55">On iPhone and iPad, sounds played inside the app follow the ring/silent switch. Notifications use your notification sound.</p>}
      </div>
    </Section>
  );
}
