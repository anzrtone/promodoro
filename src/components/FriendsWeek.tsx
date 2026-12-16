/**
 * The week, a little closer: a friend's sheet (days, sessions, longest session, rest) and a shareable notebook
 * page for a circle or a set of week cards, drawn like the day and stats pages (1080×1350 PNG with the
 * "made with Promodoro" footer). Nothing here compares or judges: rest counts, and a quiet day is just a day.
 */
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { Download } from 'lucide-react';
import { readAvatar } from '@/circles/avatars';
import { formatMinutes, SUBJECT_FALLBACK_COLOR, type WeekDetail } from '@/circles/entry';
import { useSettings } from '@/db/settings';
import { addDays, HOUR, dayStart } from '@/engine/time';
import { STICKER_ART } from '@/features/stickers';
import { platform } from '@/platform';
import { toast } from '@/features/toasts';
import { Avatar } from './Avatar';
import { clip, css, loadImg, roundRect } from './DayPage';
import { Pomo } from './Pomo';
import { cx, Sheet, Toggle } from './ui';

/** One person on a page or in a sheet: a circle member, a week card, or me. */
export interface WeekPerson {
  key: string;
  nick: string;
  avatar: string;
  me: boolean;
  timedMin: number;
  recoveredMin: number;
  detail: WeekDetail;
}

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const RECOVERED = '#F4A2A2';

export function weekLabel(week: string): string {
  const a = new Date(dayStart(week) + 12 * HOUR);
  const b = new Date(dayStart(addDays(week, 6)) + 12 * HOUR);
  const sameMonth = a.getMonth() === b.getMonth();
  const left = a.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const right = b.toLocaleDateString(undefined, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  return `${left} – ${right}`;
}

const counted = (p: WeekPerson, timedOnly: boolean) => p.timedMin + (timedOnly ? 0 : p.recoveredMin);

/* ---------------- a friend's week ---------------- */

export function FriendWeekSheet({ person, week, timedOnly, onClose }: { person: WeekPerson | null; week: string; timedOnly: boolean; onClose: () => void }) {
  if (!person) return null;
  const d = person.detail;
  const perDay = d.dt.map((t, i) => t + (timedOnly ? 0 : d.dr[i]));
  const max = Math.max(60, ...d.dt.map((t, i) => t + d.dr[i]));
  const focusedDays = perDay.filter((m) => m > 0).length;
  const total = counted(person, timedOnly);
  const avg = d.ns ? Math.round((person.timedMin + person.recoveredMin) / d.ns) : 0;
  return (
    <Sheet open onClose={onClose} title={person.me ? 'Your week' : `${person.nick}'s week`}>
      <div className="flex items-center gap-3">
        <Avatar id={person.avatar} size={56} />
        <div>
          <div className="font-display text-2xl font-semibold">{formatMinutes(total)}</div>
          <div className="text-[13px] text-ink/60">
            {weekLabel(week)} · timed {formatMinutes(person.timedMin)}
            {person.recoveredMin > 0 && ` · recovered ${formatMinutes(person.recoveredMin)}`}
          </div>
        </div>
      </div>

      <div className="mt-5 flex h-36 items-end gap-2" role="img" aria-label="Focus minutes per day">
        {d.dt.map((t, i) => {
          const r = d.dr[i];
          return (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[11px] text-ink/55 tabular">{t + r ? formatMinutes(t + r).replace(' min', 'm').replace(' h', 'h') : ''}</span>
              <div className="flex w-full max-w-[34px] flex-col justify-end overflow-hidden rounded-t-[8px]" style={{ height: `${((t + r) / max) * 100}%` }}>
                {r > 0 && <div className={cx('w-full', timedOnly && 'opacity-40')} style={{ height: `${(r / (t + r)) * 100}%`, background: RECOVERED }} />}
                {t > 0 && <div className="w-full flex-1 bg-tomato" />}
              </div>
              <span className="text-[12px] font-bold text-ink/55">{DAY_LETTERS[i]}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-center gap-4 text-[12px] text-ink/55">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-tomato" /> timed
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: RECOVERED }} /> recovered{timedOnly ? ' (not counted here)' : ''}
        </span>
      </div>

      <Subjects person={person} />

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Tile label="Focus sessions" value={String(d.ns)} />
        <Tile label="Longest session" value={d.lg ? formatMinutes(d.lg) : '—'} />
        <Tile label="Typical session" value={avg ? formatMinutes(avg) : '—'} />
        <Tile label="Rest taken" value={d.b ? formatMinutes(d.b) : '—'} />
      </div>
      <p className="mt-3 text-center font-hand text-[19px] text-ink/60">{focusedDays ? `Focused on ${focusedDays} day${focusedDays === 1 ? '' : 's'} this week.` : 'A quiet week so far.'}</p>
    </Sheet>
  );
}

/** What they focused on: their top subjects, and whatever's left as "other or no subject". */
function Subjects({ person }: { person: WeekPerson }) {
  const sj = person.detail.sj;
  if (!sj.length) return null;
  const all = person.timedMin + person.recoveredMin;
  const rest = Math.max(0, all - sj.reduce((a, s) => a + s[2], 0));
  const rows: Array<[string, string, number]> = rest > 0 ? [...sj, ['Other or no subject', SUBJECT_FALLBACK_COLOR, rest]] : sj;
  const max = Math.max(...rows.map((r) => r[2]));
  return (
    <div className="mt-4">
      <span className="label">{person.me ? 'What I focused on' : 'What they focused on'}</span>
      <ul className="space-y-1.5">
        {rows.map(([name, color, m]) => (
          <li key={name} className="flex items-center gap-2 text-[14px]">
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: color }} />
            <span className="w-32 min-w-0 truncate sm:w-40">{name}</span>
            <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper">
              <span className="block h-full rounded-full" style={{ width: `${(m / max) * 100}%`, background: color }} />
            </span>
            <span className="w-16 text-right font-display text-[13px] font-semibold tabular">{formatMinutes(m)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A person's top subjects in a list row: a thin bar in their subjects' colours, then the top three by name. */
export function SubjectStrip({ sj, total }: { sj: Array<[string, string, number]>; total: number }) {
  if (!sj.length) return null;
  const sum = Math.max(total, sj.reduce((a, s) => a + s[2], 0));
  return (
    <div className="mt-1">
      <div className="flex h-1.5 max-w-[16rem] overflow-hidden rounded-full bg-paper" aria-hidden>
        {sj.map(([name, color, m]) => (
          <span key={name} style={{ width: `${(m / sum) * 100}%`, background: color }} />
        ))}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[12px] text-ink/60">
        {sj.slice(0, 3).map(([name, color, m]) => (
          <span key={name} className="inline-flex min-w-0 items-center gap-1" title={`${name}: ${formatMinutes(m)}`}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
            <span className="max-w-[9rem] truncate">{name}</span>
          </span>
        ))}
        {sj.length > 3 && <span>+{sj.length - 3}</span>}
      </div>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-note border border-rule bg-creme px-3 py-2">
      <div className="text-[12px] font-bold text-ink/55">{label}</div>
      <div className="font-display text-lg font-semibold tabular">{value}</div>
    </div>
  );
}

/* ---------------- the shareable page ---------------- */

const W = 1080;
const H = 1350;
const X0 = 150;
const X1 = W - 70;

/** Pomo avatars become images by rendering the same SVG the app shows; cached per outfit. */
const pomoImages = new Map<string, Promise<HTMLImageElement>>();
function svgImage(el: ReactElement): Promise<HTMLImageElement> {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(el));
  const markup = host.innerHTML.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  root.unmount();
  return loadImg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`);
}

async function drawAvatar(c: CanvasRenderingContext2D, id: string, x: number, y: number, size: number) {
  const a = readAvatar(id);
  c.save();
  c.beginPath();
  c.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  c.fillStyle = a.color;
  c.fill();
  c.clip();
  if (a.kind === 'pomo') {
    let img = pomoImages.get(a.outfit);
    if (!img) pomoImages.set(a.outfit, (img = svgImage(<Pomo still framing="face" mood="happy" size={200} accessory={a.outfit} />)));
    try {
      c.drawImage(await img, x, y, size, size);
    } catch {
      /* an avatar that won't draw just leaves its colour */
    }
  } else {
    c.font = `${Math.round(size * 0.58)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(a.emoji, x + size / 2, y + size / 2 + size * 0.04);
  }
  c.restore();
  c.strokeStyle = css('rule');
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  c.stroke();
}

/** Split text into lines: the first up to `first` wide, the rest up to `rest`. */
function wrap(c: CanvasRenderingContext2D, text: string, first: number, rest: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && c.measureText(next).width > (lines.length ? rest : first)) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

const listOf = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

export interface WeekPageData {
  title: string;
  week: string;
  people: WeekPerson[];
  timedOnly: boolean;
  /** Friends' nicknames on the image. Off shows their initial, since the page may travel beyond the circle. */
  showNames: boolean;
}

export async function renderWeekPage(canvas: HTMLCanvasElement, d: WeekPageData): Promise<void> {
  await Promise.all(['400 64px "Patrick Hand"', '600 48px Fredoka', '700 28px Nunito'].map((f) => document.fonts.load(f)));
  const c = canvas.getContext('2d')!;
  canvas.width = W;
  canvas.height = H;
  const ink = css('ink');
  const tomato = css('tomato');

  // paper, rules, margin and binder holes (the same notebook as the day page)
  c.fillStyle = css('creme');
  c.fillRect(0, 0, W, H);
  c.strokeStyle = css('rule');
  c.lineWidth = 2;
  for (let y = 250; y < H - 90; y += 64) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(W, y);
    c.stroke();
  }
  c.strokeStyle = css('margin');
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(120, 0);
  c.lineTo(120, H);
  c.stroke();
  c.fillStyle = css('paper');
  for (const y of [180, H / 2, H - 180]) {
    c.beginPath();
    c.arc(56, y, 18, 0, Math.PI * 2);
    c.fill();
  }

  const total = d.people.reduce((a, p) => a + counted(p, d.timedOnly), 0);
  const solo = d.people.length === 1;

  // header
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  c.fillStyle = tomato;
  c.font = '400 70px "Patrick Hand"';
  c.fillText(clip(c, d.title, W - X0 - 330), X0, 120);
  c.fillStyle = ink;
  c.globalAlpha = 0.55;
  c.font = '700 28px Nunito';
  c.fillText(`${weekLabel(d.week)}${d.timedOnly ? '  ·  timed minutes' : ''}`, X0, 165);
  c.globalAlpha = 1;
  const headline = total ? `${formatMinutes(total)} ${solo ? 'focused' : 'focused together'}` : 'a fresh week';
  let size = 54;
  do c.font = `600 ${size}px Fredoka`;
  while (c.measureText(headline).width > W - X0 - 290 && (size -= 2) >= 40);
  c.fillText(clip(c, headline, W - X0 - 290), X0, 230);

  // Pomo, stuck on the corner like the day page
  try {
    const pomo = await loadImg(STICKER_ART[total ? 'excited' : 'sleeping']);
    c.save();
    c.translate(W - 175, 130);
    c.rotate(0.08);
    c.drawImage(pomo, -115, -105, 230, 230 * (pomo.height / pomo.width));
    c.restore();
  } catch {
    /* the page works without the sticker */
  }

  // the group's week, day by day (stacked: timed, then recovered)
  const chartTop = 280;
  const chartH = 200;
  const slot = (X1 - X0) / 7;
  const byDay = Array.from({ length: 7 }, (_, i) => ({
    t: d.people.reduce((a, p) => a + p.detail.dt[i], 0),
    r: d.timedOnly ? 0 : d.people.reduce((a, p) => a + p.detail.dr[i], 0),
  }));
  const max = Math.max(60, ...byDay.map((x) => x.t + x.r));
  byDay.forEach((x, i) => {
    const cx0 = X0 + i * slot + slot * 0.22;
    const w = slot * 0.56;
    const ht = (x.t / max) * chartH;
    const hr = (x.r / max) * chartH;
    const base = chartTop + chartH;
    c.fillStyle = css('paper');
    roundRect(c, cx0, chartTop, w, chartH, 14);
    c.fill();
    if (ht + hr > 0) {
      c.save();
      roundRect(c, cx0, base - ht - hr, w, ht + hr, 14);
      c.clip();
      c.fillStyle = tomato;
      c.fillRect(cx0, base - ht, w, ht);
      c.fillStyle = RECOVERED;
      c.fillRect(cx0, base - ht - hr, w, hr);
      c.restore();
    }
    c.fillStyle = ink;
    c.globalAlpha = 0.55;
    c.font = '700 26px Nunito';
    c.textAlign = 'center';
    c.fillText(DAY_LETTERS[i], cx0 + w / 2, base + 40);
    c.globalAlpha = 1;
  });
  c.textAlign = 'left';

  // one line per person
  const rowsTop = 570;
  const maxRows = 8;
  const rowH = d.people.length <= 4 ? 104 : 86;
  const av = rowH === 104 ? 76 : 64;
  const people = d.people.length > maxRows ? d.people.slice(0, maxRows - 1) : d.people;
  const best = Math.max(60, ...d.people.map((p) => p.timedMin + p.recoveredMin));
  for (let i = 0; i < people.length; i++) {
    const p = people[i];
    const y = rowsTop + i * rowH;
    await drawAvatar(c, p.avatar, X0, y, av);
    const name = p.me ? `${p.nick} (me)` : d.showNames ? p.nick : `${[...p.nick][0]?.toUpperCase() ?? '?'}.`;
    const mid = y + av / 2;
    c.fillStyle = ink;
    c.font = '400 44px "Patrick Hand"';
    const nameX = X0 + av + 22;
    const sj = p.detail.sj;
    c.fillText(clip(c, name, 290), nameX, sj.length ? mid - 2 : mid + 14);
    // what they focused on: coloured dots and the top subjects, small, under the name
    if (sj.length) {
      c.font = '700 22px Nunito';
      let x = nameX;
      for (const [subject, color] of sj.slice(0, 3)) {
        const label = clip(c, subject, 110);
        const w = c.measureText(label).width;
        if (x + 16 + w > X0 + 420) break;
        c.fillStyle = color;
        c.beginPath();
        c.arc(x + 6, mid + 24, 6, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = ink;
        c.globalAlpha = 0.65;
        c.fillText(label, x + 16, mid + 32);
        c.globalAlpha = 1;
        x += 16 + w + 14;
      }
    }
    // seven little day bars on a shared baseline
    const sx = X0 + 430;
    const own = Math.max(60, ...p.detail.dt.map((t, j) => t + (d.timedOnly ? 0 : p.detail.dr[j])));
    for (let k = 0; k < 7; k++) {
      const m = p.detail.dt[k] + (d.timedOnly ? 0 : p.detail.dr[k]);
      const h = m ? Math.max(8, (m / own) * 50) : 6;
      c.fillStyle = m ? tomato : css('rule');
      roundRect(c, sx + k * 28, mid + 25 - h, 18, h, 5);
      c.fill();
    }
    // the total, with a soft bar under it (no places, no medals)
    const label = formatMinutes(counted(p, d.timedOnly));
    c.font = '600 38px Fredoka';
    c.fillStyle = ink;
    c.fillText(label, X1 - c.measureText(label).width, mid + 8);
    c.fillStyle = tomato;
    c.globalAlpha = 0.18;
    const bw = ((p.timedMin + p.recoveredMin) / best) * 190;
    roundRect(c, X1 - 190, mid + 20, Math.max(8, bw), 8, 4);
    c.fill();
    c.globalAlpha = 1;
  }
  let notesY = rowsTop + people.length * rowH + 50;
  if (d.people.length > maxRows) {
    c.fillStyle = ink;
    c.font = '400 36px "Patrick Hand"';
    c.fillText(`…and ${d.people.length - people.length} more`, X0 + av + 22, notesY - 10);
    notesY += 50;
  }

  // a few handwritten notes about the week, while there's room on the page
  const sessions = d.people.reduce((a, p) => a + p.detail.ns, 0);
  const longest = Math.max(0, ...d.people.map((p) => p.detail.lg));
  const rest = d.people.reduce((a, p) => a + p.detail.b, 0);
  const subjectTotals = new Map<string, number>();
  for (const p of d.people) for (const [subject, , m] of p.detail.sj) subjectTotals.set(subject, (subjectTotals.get(subject) ?? 0) + m);
  const topSubjects = [...subjectTotals].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([subject]) => subject);
  const subjectNote = () => (topSubjects.length ? `📚 ${solo ? 'I mostly focused on' : 'we mostly focused on'} ${listOf(topSubjects)}` : null);
  const busiest = byDay.reduce((best, x, i) => (x.t + x.r > byDay[best].t + byDay[best].r ? i : best), 0);
  const notes = [
    sessions ? `✔ ${sessions} focus session${sessions === 1 ? '' : 's'}${longest ? `, the longest ${formatMinutes(longest)}` : ''}` : null,
    rest ? `☕ ${formatMinutes(rest)} of rest, because rest counts too` : null,
    subjectNote(),
    byDay[busiest].t + byDay[busiest].r > 0 ? `✦ ${solo ? 'my' : 'our'} biggest day: ${DAY_NAMES[busiest]}` : null,
  ].filter((n): n is string => !!n);
  const lineY = (y: number) => 250 + Math.ceil((y - 250) / 64) * 64 - 14; // sit the notes on the ruled lines
  let ny = lineY(notesY);
  c.fillStyle = ink;
  c.font = '400 42px "Patrick Hand"';
  for (const n of notes) {
    // a long note carries on to the next ruled line (two at most), indented like handwriting
    const lines = wrap(c, n, X1 - X0, X1 - X0 - 48).slice(0, 2);
    for (let i = 0; i < lines.length; i++) {
      if (ny > H - 130) break;
      c.fillText(i === 1 ? clip(c, lines[i], X1 - X0 - 48) : lines[i], X0 + (i ? 48 : 0), ny);
      ny += 64;
    }
  }

  // footer
  c.fillStyle = ink;
  c.globalAlpha = 0.55;
  c.font = '700 26px Nunito';
  c.fillText('made with Promodoro 🍅  ·  focus at your own pace', X0, H - 50);
  c.globalAlpha = 1;
}

export function ShareWeekSheet({ data, onClose }: { data: Omit<WeekPageData, 'showNames'>; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  const [showNames, setShowNames] = useState(false);
  const settings = useSettings();
  const hasFriends = data.people.some((p) => !p.me);
  useEffect(() => {
    setReady(false);
    if (ref.current) void renderWeekPage(ref.current, { ...data, showNames }).then(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showNames, settings.theme]);

  const save = async () => {
    const png = ref.current!.toDataURL('image/png').split(',')[1];
    const path = await platform().saveBinary(`promodoro-week-${data.week}.png`, 'image/png', png);
    if (path) toast({ text: 'Page saved', tone: 'success' });
  };

  return (
    <Sheet open onClose={onClose} title="Share this week" wide>
      <canvas ref={ref} className="mx-auto w-full max-w-[420px] rounded-note border border-rule shadow-note" style={{ aspectRatio: `${W}/${H}` }} />
      {hasFriends && (
        <div className="mx-auto mt-2 max-w-[420px]">
          <Toggle checked={showNames} onChange={setShowNames} label="Show friends' nicknames" hint="Off shows just their initial, since a shared picture can travel beyond your circle." />
        </div>
      )}
      <div className="mt-3 flex justify-center">
        <button className="btn-primary" disabled={!ready} onClick={() => void save()}>
          <Download size={18} /> {platform().kind === 'android' ? 'Share image' : 'Save image'}
        </button>
      </div>
    </Sheet>
  );
}
