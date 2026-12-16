/**
 * Week cards: study with friends with no server at all. A card is a short signed line to paste into a group
 * chat. The device's own Ed25519 public key travels inside it, so a card checks itself, and a friend's newer card
 * replaces their older one. Nobody else can make a card under your key.
 *
 *   PMD1.<payload: base64url JSON { v, n, w, t, r, k, av, dt, dr, ns, lg, b }>.<signature: base64url>
 *
 * `av` and the week's detail (dt, dr, ns, lg, b, sj) arrived later; cards without them still read fine.
 */
import nacl from 'tweetnacl';
import type { StoredWeekCard } from '@/db/settings';
import { addDays } from '@/engine/time';
import { cleanAvatar } from './avatars';
import { cleanDetail, MAX_NICK, type WeekDetail } from './entry';

export interface WeekCard extends WeekDetail {
  v: 1;
  /** Avatar id. */
  av: string;
  /** Nickname. */
  n: string;
  /** Monday of the week (YYYY-MM-DD). */
  w: string;
  /** Timed minutes. */
  t: number;
  /** Recovered minutes. */
  r: number;
  /** Public key (base64url). */
  k: string;
}

const PREFIX = 'PMD1';
const enc = new TextEncoder();
const dec = new TextDecoder();

export const toB64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

export function newCardKey(): { pub: string; secret: string } {
  const pair = nacl.sign.keyPair();
  return { pub: toB64url(pair.publicKey), secret: toB64url(pair.secretKey) };
}

export function makeCard(
  key: { pub: string; secret: string },
  data: { nick: string; week: string; timedMin: number; recoveredMin: number; avatar?: string; detail?: WeekDetail },
): string {
  const d = data.detail;
  const card: WeekCard = {
    v: 1,
    n: data.nick.slice(0, MAX_NICK),
    w: data.week,
    t: data.timedMin,
    r: data.recoveredMin,
    k: key.pub,
    av: cleanAvatar(data.avatar),
    dt: d?.dt ?? [0, 0, 0, 0, 0, 0, 0],
    dr: d?.dr ?? [0, 0, 0, 0, 0, 0, 0],
    ns: d?.ns ?? 0,
    lg: d?.lg ?? 0,
    b: d?.b ?? 0,
    sj: d?.sj ?? [],
  };
  const payload = enc.encode(JSON.stringify(card));
  const sig = nacl.sign.detached(payload, fromB64url(key.secret));
  return `${PREFIX}.${toB64url(payload)}.${toB64url(sig)}`;
}

/** Finds a card anywhere in pasted text (chat apps add names, times and line breaks around it). */
export function readCard(text: string): WeekCard | null {
  const m = text.match(/PMD1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const payload = fromB64url(m[1]);
    const card = JSON.parse(dec.decode(payload)) as Partial<WeekCard>;
    if (card.v !== 1 || typeof card.k !== 'string' || typeof card.w !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(card.w)) return null;
    const pub = fromB64url(card.k);
    if (pub.length !== 32 || !nacl.sign.detached.verify(payload, fromB64url(m[2]), pub)) return null;
    const min = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(Math.round(v), 7 * 24 * 60)) : 0);
    const nick = typeof card.n === 'string' ? card.n.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, MAX_NICK) : '';
    return { ...cleanDetail(card), v: 1, av: cleanAvatar(card.av), n: nick || 'Friend', w: card.w, t: min(card.t), r: min(card.r), k: card.k };
  } catch {
    return null;
  }
}

/** Add a card to the kept list: newer cards from the same key replace older ones; anything before last week goes. */
export function keepCard(cards: StoredWeekCard[], card: WeekCard, week: string, now = Date.now()): { cards: StoredWeekCard[]; result: 'added' | 'updated' | 'older' | 'stale' } {
  const oldest = addDays(week, -7);
  const kept = cards.filter((c) => c.week >= oldest);
  // Older than last week, or dated after next week (no real clock is that far ahead): not kept.
  if (card.w < oldest || card.w > addDays(week, 7)) return { cards: kept, result: 'stale' };
  const existing = kept.find((c) => c.key === card.k);
  if (existing && existing.week > card.w) return { cards: kept, result: 'older' };
  const next: StoredWeekCard = {
    key: card.k,
    nick: card.n,
    week: card.w,
    timedMin: card.t,
    recoveredMin: card.r,
    addedAt: now,
    avatar: card.av,
    dt: card.dt,
    dr: card.dr,
    ns: card.ns,
    lg: card.lg,
    b: card.b,
    sj: card.sj,
  };
  return { cards: [...kept.filter((c) => c.key !== card.k), next], result: existing ? 'updated' : 'added' };
}

export const pruneCards = (cards: StoredWeekCard[], week: string) => cards.filter((c) => c.week >= addDays(week, -7));
