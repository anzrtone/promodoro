/**
 * Study with friends: small private circles and week cards. This tab only exists once the person turns the
 * feature on in Settings. Rules and design: docs/study-with-friends.md.
 */
import { useEffect, useMemo, useState } from 'react';
import { Copy, DoorOpen, ImageDown, Plus, RefreshCw, Settings2, Trash2, UserPlus, Users } from 'lucide-react';
import { useSettings, type CircleMembership, type StoredWeekCard } from '@/db/settings';
import { addDays, formatAgo, MINUTE } from '@/engine/time';
import {
  addWeekCard,
  circlesAvailable,
  createCircle,
  enterRoom,
  joinCircle,
  leaveCircle,
  myWeekCard,
  myWeekPerson,
  refresh,
  removeWeekCard,
  setShareLive,
  setShareSubjects,
  setShowRanking,
  updateCircleMeta,
  useCircleState,
  wave,
} from '@/circles';
import { buildView, cleanDetail, currentWeek, formatMinutes, headline, MAX_CIRCLES, type MemberRow } from '@/circles/entry';
import { cleanAvatar } from '@/circles/avatars';
import { Avatar, MyAvatarButton } from '@/components/Avatar';
import { FriendWeekSheet, ShareWeekSheet, SubjectStrip, type WeekPageData, type WeekPerson } from '@/components/FriendsWeek';
import { toast } from '@/features/toasts';
import { navigate } from '@/features/nav';
import { engine, useNow } from '@/hooks/usePromodoroEngine';
import { cx, Empty, Section, Sheet, SourceDot, Toggle } from '@/components/ui';

const POLL_MS = 60_000;
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function FriendsScreen() {
  const s = useSettings();
  const f = s.friends;
  const [picked, setPicked] = useState<string | null>(null);
  const current = f.circles.find((c) => c.code === picked) ?? f.circles[0] ?? null;

  if (!f.enabled) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <Empty>Study with friends is off. Turn it on in Settings.</Empty>
        <div className="text-center">
          <button className="btn-soft" onClick={() => navigate('settings')}>
            Open Settings
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-semibold">Study with friends</h2>
        <span className="flex items-center gap-2 font-hand text-[20px] text-ink/55">
          as {f.nickname || 'Friend'} <MyAvatarButton id={f.avatar} />
        </span>
      </div>
      {circlesAvailable() ? (
        <>
          <CirclePicker circles={f.circles} current={current?.code ?? null} onPick={setPicked} />
          {current && <CirclePanel key={current.code} membership={current} shareLive={f.shareLive} />}
        </>
      ) : (
        <Section title="Study circles">
          <p className="text-sm text-ink/65">This build isn't connected to the Promodoro server, so circles aren't available. Week cards below work without one.</p>
        </Section>
      )}
      <WeekCards cards={f.cards} />
    </div>
  );
}

/* ---------------- circles ---------------- */

function CirclePicker({ circles, current, onPick }: { circles: CircleMembership[]; current: string | null; onPick: (code: string) => void }) {
  const [mode, setMode] = useState<'new' | 'join' | null>(circles.length ? null : 'new');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const full = circles.length >= MAX_CIRCLES;

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try {
      const made = await fn();
      onPick(made);
      setMode(null);
      setName('');
      setCode('');
    } catch (err) {
      toast({ text: errText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Study circles"
      aside={
        !full && (
          <div className="flex gap-1.5">
            <button className={cx('chip', mode === 'new' && 'chip-on')} onClick={() => setMode(mode === 'new' ? null : 'new')}>
              <Plus size={14} /> New
            </button>
            <button className={cx('chip', mode === 'join' && 'chip-on')} onClick={() => setMode(mode === 'join' ? null : 'join')}>
              <UserPlus size={14} /> Join
            </button>
          </div>
        )
      }
    >
      {!circles.length && (
        <p className="mb-3 text-sm text-ink/65">
          A circle is a few friends (up to 12) who see each other's focus time for the week. Start one and share its code, or join with a code a friend sent you. Everything is encrypted on your
          device; the server can't read names or numbers.
        </p>
      )}
      {circles.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {circles.map((c) => (
            <CircleChip key={c.code} membership={c} on={c.code === current} onClick={() => onPick(c.code)} />
          ))}
        </div>
      )}
      {mode === 'new' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input className="field max-w-[18rem]" placeholder="Circle name, e.g. Library crew" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void run(() => createCircle(name))} />
          <button className="btn-primary" disabled={busy} onClick={() => void run(() => createCircle(name))}>
            <Users size={16} /> Start circle
          </button>
        </div>
      )}
      {mode === 'join' && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            className="field max-w-[18rem] font-mono uppercase tracking-wider"
            placeholder="ABCDE-FGHJK-MNPQR-STVWX"
            value={code}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setCode(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void run(() => joinCircle(code))}
          />
          <button className="btn-primary" disabled={busy} onClick={() => void run(() => joinCircle(code))}>
            Join
          </button>
        </div>
      )}
      {full && <p className="text-xs text-ink/55">You're in {MAX_CIRCLES} circles, the most one device can join.</p>}
    </Section>
  );
}

function CircleChip({ membership, on, onClick }: { membership: CircleMembership; on: boolean; onClick: () => void }) {
  const st = useCircleState(membership.code);
  return (
    <button className={cx('chip', on && 'chip-on')} onClick={onClick}>
      {st.fetchedAt ? st.meta.name : membership.code.slice(0, 5)}
    </button>
  );
}

function CirclePanel({ membership: c, shareLive }: { membership: CircleMembership; shareLive: boolean }) {
  const st = useCircleState(c.code);
  const now = useNow(30_000);
  const [settings, setSettings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<WeekPerson | null>(null);
  const [sharing, setSharing] = useState<Omit<WeekPageData, 'showNames'> | null>(null);
  const week = currentWeek();
  const asPerson = (r: MemberRow): WeekPerson => ({ key: r.id, nick: r.nick, avatar: r.avatar, me: r.me, timedMin: r.timedMin, recoveredMin: r.recoveredMin, detail: r.detail });

  // Read on open, then once a minute while this tab is on screen.
  useEffect(() => {
    void refresh(c.code);
    const t = setInterval(() => !document.hidden && void refresh(c.code), POLL_MS);
    const onVisible = () => !document.hidden && void refresh(c.code);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [c.code]);

  const view = useMemo(
    () => buildView(st.members, { meId: c.memberId, week, timedOnly: st.meta.timedOnly, ranked: c.showRanking, now }),
    [st.members, c.memberId, week, st.meta.timedOnly, c.showRanking, now],
  );

  const reload = async () => {
    setBusy(true);
    await refresh(c.code);
    setBusy(false);
  };
  const goToRoom = async (key: string | null) => {
    try {
      await enterRoom(c.code, key, async () => {
        // A running break would stay the main timer, so the room couldn't see this focus session: end it first.
        const p = engine.primary();
        if (p && p.phase !== 'focus') await engine.done(p.id);
        await engine.startFocus();
      });
      toast({ text: key ? 'You joined the room. Stopping your timer leaves it.' : 'Room open. Your circle can join you now.', tone: 'success' });
    } catch (err) {
      toast({ text: errText(err) });
    }
  };
  const myRoom = c.room ? view.rooms.find((r) => r.key === c.room) : undefined;

  return (
    <Section
      title={st.meta.name}
      aside={
        <div className="flex gap-1">
          <button
            className="btn-ghost !p-2"
            onClick={() => setSharing({ title: st.meta.name, week, timedOnly: st.meta.timedOnly, people: view.rows.filter((r) => r.thisWeek || r.me).map(asPerson) })}
            aria-label="Share this week as a page"
            title="Share this week as a page"
          >
            <ImageDown size={16} />
          </button>
          <button className="btn-ghost !p-2" onClick={() => void reload()} aria-label="Refresh" title="Refresh">
            <RefreshCw size={16} className={cx(busy && 'animate-spin')} />
          </button>
          <button className="btn-ghost !p-2" onClick={() => setSettings(true)} aria-label="Circle settings" title="Circle settings">
            <Settings2 size={16} />
          </button>
        </div>
      }
    >
      {st.status === 'error' && <p className="mb-3 rounded-note border border-rule bg-creme px-3 py-2 text-sm text-ink/70">{st.error}</p>}
      {st.status === 'gone' && (
        <p className="mb-3 rounded-note border border-rule bg-creme px-3 py-2 text-sm text-ink/70">This circle was cleared after 14 quiet days. Refresh to bring it back with you in it, and share the code again.</p>
      )}
      {st.status === 'loading' && !st.fetchedAt ? (
        <p className="py-4 text-center font-hand text-[20px] text-ink/45">Opening the circle…</p>
      ) : (
        <>
          <p className="font-hand text-[24px] leading-tight text-ink/85">{headline(view, st.members.length)}</p>
          {st.meta.timedOnly && <p className="mt-0.5 text-xs text-ink/55">This circle counts timed minutes only.</p>}

          {/* Studying now and focus rooms */}
          <div className="mt-4">
            <span className="label">Studying now</span>
            {view.studying.length === 0 ? (
              <p className="text-sm text-ink/55">Nobody has a timer running right now.</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {view.studying.map((r) => (
                  <li key={r.id} className="chip !cursor-default !pl-1.5">
                    <Avatar id={r.avatar} size={22} />
                    <span className="h-2 w-2 animate-pulse rounded-full bg-tomato" /> {r.nick}
                    {r.me && ' (you)'} · {formatMinutes(Math.max(0, Math.round((now - r.since!) / MINUTE)))}
                  </li>
                ))}
              </ul>
            )}
            {view.rooms.map((room) => {
              const inside = room.key === c.room;
              return (
                <div key={room.key} className="mt-2 flex flex-wrap items-center gap-2 rounded-note border border-rule bg-creme px-3 py-2 text-sm">
                  <DoorOpen size={16} className="text-tomato" />
                  <span className="flex -space-x-2">
                    {room.members.slice(0, 5).map((m) => (
                      <Avatar key={m.id} id={m.avatar} size={24} title={m.nick} />
                    ))}
                  </span>
                  <span className="flex-1">
                    <b>{room.hostId === c.memberId ? 'Your' : `${room.hostNick}'s`} focus room</b> · open {formatAgo(now - room.openedAt).replace(' ago', '')} · {room.members.length} inside
                  </span>
                  {!inside && shareLive && (
                    <button className="btn-soft !py-1" onClick={() => void goToRoom(room.key)}>
                      Join
                    </button>
                  )}
                  {inside && <span className="text-xs text-ink/55">You're in. Stopping your timer leaves it.</span>}
                </div>
              );
            })}
            {shareLive && !myRoom && (
              <button className="btn-soft mt-2" onClick={() => void goToRoom(null)}>
                <DoorOpen size={16} /> Open a focus room
              </button>
            )}
            {!shareLive && <p className="mt-1 text-xs text-ink/55">You're not sharing when you study, so focus rooms are off. Turn on “Show when I'm studying” in circle settings.</p>}
          </div>

          {/* This week */}
          <div className="mt-4">
            <span className="label">This week{c.showRanking ? ' · ranked' : ''}</span>
            <ul className="divide-y divide-rule">
              {view.rows.map((r, i) => (
                <MemberLine key={r.id} row={r} place={c.showRanking ? i + 1 : null} code={c.code} wavedAt={c.waves?.[r.id]} now={now} timedOnly={st.meta.timedOnly} onOpen={() => setOpen(asPerson(r))} />
              ))}
            </ul>
          </div>
        </>
      )}
      <CircleSettings open={settings} onClose={() => setSettings(false)} membership={c} shareLive={shareLive} />
      <FriendWeekSheet person={open} week={week} timedOnly={st.meta.timedOnly} onClose={() => setOpen(null)} />
      {sharing && <ShareWeekSheet data={sharing} onClose={() => setSharing(null)} />}
    </Section>
  );
}

function MemberLine({ row: r, place, code, wavedAt, now, timedOnly, onOpen }: { row: MemberRow; place: number | null; code: string; wavedAt?: number; now: number; timedOnly: boolean; onOpen: () => void }) {
  const wavedRecently = wavedAt !== undefined && now - wavedAt < 24 * 60 * MINUTE;
  return (
    <li className="flex items-center gap-3 py-2.5">
      {place !== null && <span className="w-5 text-right font-display text-sm text-ink/45 tabular">{place}</span>}
      <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={onOpen} title={`See ${r.me ? 'your' : `${r.nick}'s`} week`}>
      <Avatar id={r.avatar} size={36} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-bold">
          {r.nick}
          {r.me && <span className="font-normal text-ink/50"> (you)</span>}
          {r.wavedAtMe !== null && <span className="ml-2 text-[13px] font-normal text-ink/60">👋 waved {formatAgo(now - r.wavedAtMe)}</span>}
        </div>
        {r.thisWeek ? (
          <div className="flex flex-wrap items-center gap-x-3 text-[12.5px] text-ink/60">
            <span className="inline-flex items-center gap-1">
              <SourceDot source="timed" /> timed {formatMinutes(r.timedMin)}
            </span>
            {r.recoveredMin > 0 && (
              <span className={cx('inline-flex items-center gap-1', timedOnly && 'line-through decoration-ink/30')} title={timedOnly ? 'This circle counts timed minutes only' : undefined}>
                <SourceDot source="manual" /> recovered {formatMinutes(r.recoveredMin)}
              </span>
            )}
          </div>
        ) : (
          <div className="text-[12.5px] text-ink/50">new week</div>
        )}
        {r.thisWeek && <SubjectStrip sj={r.detail.sj} total={r.timedMin + r.recoveredMin} />}
      </div>
      {r.thisWeek && <span className="font-display text-lg font-semibold tabular">{formatMinutes(r.countedMin)}</span>}
      </button>
      {!r.me && (
        <button
          className={cx('btn-ghost !px-2 !py-1 text-lg', wavedRecently && 'opacity-40')}
          disabled={wavedRecently}
          title={wavedRecently ? 'You waved today' : `Wave at ${r.nick}`}
          aria-label={`Wave at ${r.nick}`}
          onClick={() => void wave(code, r.id).catch((err) => toast({ text: errText(err) }))}
        >
          👋
        </button>
      )}
    </li>
  );
}

function CircleSettings({ open, onClose, membership: c, shareLive }: { open: boolean; onClose: () => void; membership: CircleMembership; shareLive: boolean }) {
  const shareSubjects = useSettings().friends.shareSubjects;
  const st = useCircleState(c.code);
  const [name, setName] = useState<string | null>(null);
  const shared = async (fn: () => Promise<unknown>) => fn().catch((err) => toast({ text: errText(err) }));
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Join my Promodoro study circle “${st.meta.name}”: Friends → Join → ${c.code}`);
      toast({ text: 'Invite copied', tone: 'success' });
    } catch {
      toast({ text: 'Couldn’t copy. Select the code and copy it by hand.' });
    }
  };
  const leave = async () => {
    if (!confirm(`Leave “${st.meta.name}”? Your entry is deleted from the circle right away.`)) return;
    try {
      await leaveCircle(c.code);
      onClose();
    } catch (err) {
      if (confirm(`${errText(err)}\n\nRemove the circle from this device anyway? Your entry then disappears within 14 days.`)) {
        await leaveCircle(c.code, { anyway: true });
        onClose();
      }
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Circle settings">
      <span className="label">Shared with the circle</span>
      <label className="block pb-1">
        <span className="text-[15px] font-bold">Name</span>
        <input
          className="field mt-1"
          maxLength={40}
          value={name ?? st.meta.name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name !== null && name.trim() !== st.meta.name) void shared(() => updateCircleMeta(c.code, { name }));
            setName(null);
          }}
        />
      </label>
      <Toggle
        checked={st.meta.timedOnly}
        onChange={(v) => void shared(() => updateCircleMeta(c.code, { timedOnly: v }))}
        label="Count only timed minutes"
        hint="Recovered time (backdated, turned forward, added by hand) still shows on each line, but the circle's totals skip it."
      />
      <span className="label mt-3">Just for you</span>
      <Toggle checked={c.showRanking} onChange={(v) => void setShowRanking(c.code, v)} label="Show ranking" hint="Off: everyone is listed alphabetically. Nobody else sees what you pick." />
      <Toggle
        checked={shareLive}
        onChange={(v) => void setShareLive(v)}
        label="Show when I'm studying"
        hint="Your circles see that a focus timer is running and for how long, and you can use focus rooms. Applies to all your circles."
      />
      <Toggle
        checked={shareSubjects}
        onChange={(v) => void setShareSubjects(v)}
        label="Share my subjects"
        hint="Your top five subjects this week, with their minutes, in your circles and week cards. Applies to all your circles."
      />
      <span className="label mt-3">Invite code</span>
      <div className="flex flex-wrap items-center gap-2 rounded-note border border-rule bg-creme px-3 py-2">
        <span className="min-w-0 flex-1 select-all font-mono text-[15px] tracking-wider">{c.code}</span>
        <button className="chip" onClick={() => void copy()}>
          <Copy size={14} /> Copy invite
        </button>
      </div>
      <p className="mt-1 text-xs text-ink/55">Anyone with this code can join and read the circle, so share it only with the people you want in it (up to 12).</p>
      <button className="mt-4 text-sm font-bold text-tomato underline" onClick={() => void leave()}>
        Leave circle
      </button>
    </Sheet>
  );
}

/* ---------------- week cards ---------------- */

function WeekCards({ cards }: { cards: StoredWeekCard[] }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [mine, setMine] = useState<string | null>(null);
  const [open, setOpen] = useState<WeekPerson | null>(null);
  const [sharing, setSharing] = useState<Omit<WeekPageData, 'showNames'> | null>(null);
  const week = currentWeek();
  const asPerson = (c: StoredWeekCard): WeekPerson => ({
    key: c.key,
    nick: c.nick,
    avatar: cleanAvatar(c.avatar),
    me: false,
    timedMin: c.timedMin,
    recoveredMin: c.recoveredMin,
    detail: cleanDetail(c),
  });
  const sharePage = async () => {
    const me = await myWeekPerson();
    const friends = cards.filter((c) => c.week === week).map(asPerson).sort((a, b) => a.nick.localeCompare(b.nick));
    setSharing({ title: 'Our week', week, timedOnly: false, people: [me, ...friends] });
  };
  const lastWeek = addDays(week, -7);
  const shown = [...cards].filter((c) => c.week >= lastWeek).sort((a, b) => (a.week === b.week ? b.timedMin + b.recoveredMin - (a.timedMin + a.recoveredMin) : a.week < b.week ? 1 : -1));

  const copyMine = async () => {
    const card = await myWeekCard();
    try {
      await navigator.clipboard.writeText(`My Promodoro week 🍅 ${card}`);
      toast({ text: 'Week card copied. Paste it in your group chat.', tone: 'success' });
      setMine(null);
    } catch {
      setMine(card);
    }
  };
  const add = async () => {
    const r = await addWeekCard(text);
    const msg = {
      added: `Added ${r.nick}'s week.`,
      updated: `Updated ${r.nick}'s week.`,
      older: `You already have a newer card from ${r.nick}.`,
      stale: 'That card is from more than a week ago.',
      mine: "That's your own card.",
      invalid: "That doesn't look like a week card. Paste the whole PMD1.… line.",
    }[r.result];
    toast({ text: msg, tone: r.result === 'added' || r.result === 'updated' ? 'success' : 'info' });
    if (r.result === 'added' || r.result === 'updated') {
      setText('');
      setAdding(false);
    }
  };

  return (
    <Section title="Week cards">
      <p className="mb-3 text-sm text-ink/65">No server needed: copy a signed card with this week's minutes and paste it in a group chat. Add your friends' cards here to see their weeks. Cards stay on this device.</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-soft" onClick={() => void copyMine()}>
          <Copy size={15} /> Copy my week card
        </button>
        <button className={cx('btn-soft', adding && 'bg-halo')} onClick={() => setAdding((v) => !v)}>
          <Plus size={15} /> Add a friend's card
        </button>
        <button className="btn-soft" onClick={() => void sharePage()}>
          <ImageDown size={15} /> Share page
        </button>
      </div>
      {mine && <textarea readOnly className="field mt-2 h-20 font-mono !text-xs" value={mine} onFocus={(e) => e.target.select()} />}
      {adding && (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <textarea className="field h-20 flex-1 font-mono !text-xs" placeholder="Paste the message with PMD1.…" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="btn-primary self-start" onClick={() => void add()}>
            Add
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="mt-3 divide-y divide-rule">
          {shown.map((c) => (
            <li key={c.key} className="flex items-center gap-3 py-2">
              <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setOpen(asPerson(c))} title={`See ${c.nick}'s week`}>
              <Avatar id={cleanAvatar(c.avatar)} size={36} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[15px] font-bold">{c.nick}</div>
                <div className="text-[12.5px] text-ink/60">
                  {c.week === week ? 'this week' : 'last week'} · timed {formatMinutes(c.timedMin)}
                  {c.recoveredMin > 0 && ` · recovered ${formatMinutes(c.recoveredMin)}`}
                </div>
                <SubjectStrip sj={cleanDetail(c).sj} total={c.timedMin + c.recoveredMin} />
              </div>
              <span className="font-display text-lg font-semibold tabular">{formatMinutes(c.timedMin + c.recoveredMin)}</span>
              </button>
              <button className="btn-ghost !p-2" aria-label={`Remove ${c.nick}'s card`} onClick={() => void removeWeekCard(c.key)}>
                <Trash2 size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <FriendWeekSheet person={open} week={open ? (cards.find((c) => c.key === open.key)?.week ?? week) : week} timedOnly={false} onClose={() => setOpen(null)} />
      {sharing && <ShareWeekSheet data={sharing} onClose={() => setSharing(null)} />}
    </Section>
  );
}
