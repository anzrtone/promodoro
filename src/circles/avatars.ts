/**
 * Friends avatars: a preset picture on a colour, never an upload. An avatar is a short id like "pomo-beret.3"
 * or "fox.1": a few bytes inside the encrypted entry, drawn on each phone from art the app already ships.
 * Unknown ids (a newer app, a tampered entry) fall back to plain Pomo.
 */
import { ACCESSORY_IDS, type AccessoryId } from '@/db/settings';

export const AVATAR_COLORS = ['#FCE1E1', '#FFF1C2', '#DDF1E4', '#DCEBFA', '#EDE3FA', '#FDE4CF', '#E9E4DA', '#D6F0F0'] as const;

export const AVATAR_EMOJI: Record<string, string> = {
  fox: '🦊',
  cat: '🐱',
  owl: '🦉',
  frog: '🐸',
  bear: '🐻',
  panda: '🐼',
  bunny: '🐰',
  turtle: '🐢',
  octopus: '🐙',
  hedgehog: '🦔',
  sprout: '🌱',
  star: '⭐',
  moon: '🌙',
  books: '📚',
  coffee: '☕',
  headphones: '🎧',
};

export const DEFAULT_AVATAR = 'pomo.0';

export type Avatar = { kind: 'pomo'; outfit: AccessoryId; color: string } | { kind: 'emoji'; emoji: string; color: string };

const isOutfit = (v: string): v is AccessoryId => (ACCESSORY_IDS as string[]).includes(v);

/** Every avatar picture, in picker order: Pomo in each outfit, then the emoji. */
export const AVATAR_PICTURES: string[] = [...ACCESSORY_IDS.map((o) => (o === 'none' ? 'pomo' : `pomo-${o}`)), ...Object.keys(AVATAR_EMOJI)];

/** Keep only a known picture and colour; anything else becomes the default. */
export function cleanAvatar(v: unknown): string {
  if (typeof v !== 'string') return DEFAULT_AVATAR;
  const m = v.match(/^([a-z-]{1,24})\.([0-7])$/);
  return m && AVATAR_PICTURES.includes(m[1]) ? v : DEFAULT_AVATAR;
}

export function readAvatar(id: string): Avatar {
  const [pic, c] = cleanAvatar(id).split('.');
  const color = AVATAR_COLORS[Number(c)] ?? AVATAR_COLORS[0];
  if (pic === 'pomo') return { kind: 'pomo', outfit: 'none', color };
  if (pic.startsWith('pomo-') && isOutfit(pic.slice(5))) return { kind: 'pomo', outfit: pic.slice(5) as AccessoryId, color };
  return { kind: 'emoji', emoji: AVATAR_EMOJI[pic] ?? '🍅', color };
}

export const avatarId = (picture: string, color: number) => cleanAvatar(`${picture}.${color}`);
export const avatarParts = (id: string) => {
  const [picture, c] = cleanAvatar(id).split('.');
  return { picture, color: Number(c) };
};
