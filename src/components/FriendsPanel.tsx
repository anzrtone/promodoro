/** Settings → Study with friends: the one opt-in switch. Off by default; nothing is sent while it's off. */
import { useState } from 'react';
import { Users } from 'lucide-react';
import { disableFriends, enableFriends, setNickname, setShareLive, setShareSubjects } from '@/circles';
import { MAX_NICK } from '@/circles/entry';
import { useSettings } from '@/db/settings';
import { navigate } from '@/features/nav';
import { toast } from '@/features/toasts';
import { MyAvatarButton } from './Avatar';
import { Section, Toggle } from './ui';

export function FriendsPanel() {
  const s = useSettings();
  const f = s.friends;
  const [asking, setAsking] = useState(false);
  const [nick, setNick] = useState<string | null>(null);

  const turnOn = async () => {
    const name = (nick ?? s.profile.name).trim();
    if (!name) return toast({ text: 'Pick a nickname your friends will see.' });
    await enableFriends(name);
    setAsking(false);
    setNick(null);
    toast({ text: 'Study with friends is on. Find it in the Friends tab.', tone: 'success' });
  };

  const turnOff = async () => {
    const n = f.circles.length;
    if (n && !confirm(`Turn off Study with friends? You'll leave your ${n === 1 ? 'circle' : `${n} circles`} and your entries are deleted from them.`)) return;
    const r = await disableFriends();
    if (r.unreachable) toast({ text: `Couldn't reach the server for ${r.unreachable === 1 ? 'one circle' : `${r.unreachable} circles`}. Your entry there disappears within 14 days.` });
  };

  return (
    <Section title="Study with friends" aside={<Users size={18} className="text-tomato" />}>
      <Toggle
        checked={f.enabled || asking}
        onChange={(v) => (v ? setAsking(true) : f.enabled ? void turnOff() : setAsking(false))}
        label="Circles and week cards"
        hint={
          f.enabled
            ? 'Small private circles and week cards. Turning this off leaves every circle.'
            : 'Off by default. Small private circles (up to 12 people) that see each other’s focus time for the week. No public leaderboards, no streaks, no penalties.'
        }
      />
      {asking && !f.enabled && (
        <div className="flex flex-wrap items-end gap-2 pb-2">
          <label className="min-w-[12rem] flex-1">
            <span className="label">Nickname your friends will see</span>
            <input className="field" maxLength={MAX_NICK} autoFocus value={nick ?? s.profile.name} placeholder="e.g. Ana" onChange={(e) => setNick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void turnOn()} />
          </label>
          <button className="btn-primary" onClick={() => void turnOn()}>
            Turn on
          </button>
        </div>
      )}
      {f.enabled && (
        <>
          <div className="flex items-end gap-3 py-2">
          <div className="text-center">
            <span className="label">Avatar</span>
            <MyAvatarButton id={f.avatar} size={44} />
          </div>
          <label className="block flex-1">
            <span className="label">Nickname</span>
            <input
              className="field max-w-[18rem]"
              maxLength={MAX_NICK}
              value={nick ?? f.nickname}
              onChange={(e) => setNick(e.target.value)}
              onBlur={() => {
                if (nick !== null && nick.trim() && nick.trim() !== f.nickname) void setNickname(nick);
                setNick(null);
              }}
            />
          </label>
          </div>
          <Toggle checked={f.shareLive} onChange={(v) => void setShareLive(v)} label="Show when I'm studying" hint="Your circles see that a focus timer is running and for how long. Needed for focus rooms." />
          <Toggle checked={f.shareSubjects} onChange={(v) => void setShareSubjects(v)} label="Share my subjects" hint="Your top five subjects this week, with their minutes, in circles and week cards." />
          <button className="btn-soft mt-1" onClick={() => navigate('friends')}>
            <Users size={16} /> Open Friends
          </button>
        </>
      )}
      <details className="mt-3 text-[13px]">
        <summary className="cursor-pointer font-bold text-ink/60 hover:text-ink">What gets shared</summary>
        <p className="mt-2 text-ink/65">
          Only with circles you start or join: your nickname and avatar, this week's focus minutes (timed and recovered per day, never imports), how many sessions, the longest one and the rest you took, your top five subjects and their minutes (unless you turn that off), whether a focus timer is running, and your waves. It is encrypted on
          this device with the circle's code, so the Promodoro server stores scrambled bytes it can't read and keeps no history. Leaving deletes your entry at once, and a circle nobody uses for 14
          days disappears. Week cards never touch a server. None of this is in your backups or device sync.
        </p>
      </details>
    </Section>
  );
}
