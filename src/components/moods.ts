import type { Mood } from '@/engine/types';

/** The four moods used by the wrap-up and Margins. */
export const MOODS: Array<{ id: Mood; face: string; label: string }> = [
  { id: 'great', face: '😊', label: 'great' },
  { id: 'good', face: '🙂', label: 'good' },
  { id: 'meh', face: '😐', label: 'meh' },
  { id: 'tough', face: '😮‍💨', label: 'tough' },
];

export const moodFace = (m?: Mood) => MOODS.find((x) => x.id === m)?.face;
