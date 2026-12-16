/** Margins: writing, editing and deleting lines (docs/margins-journal.md). Lines sync like notes. */
import { db } from './schema';
import { localDay, uid } from '@/engine/time';
import type { Jot, JotKind, Mood } from '@/engine/types';
import { award } from '@/features/stickers';

export interface NewJot {
  ts: number;
  text: string;
  kind?: JotKind;
  mood?: Mood;
  next?: string;
  nextTomorrow?: boolean;
  /** Written inside an unlogged gap (earns "Wrote it down"). */
  inGap?: boolean;
}

export async function addJot(j: NewJot): Promise<string> {
  const id = uid('j');
  const row: Jot = {
    id,
    ts: j.ts,
    day: localDay(j.ts),
    text: j.text,
    kind: j.kind ?? 'jot',
    createdAt: Date.now(),
    ...(j.mood ? { mood: j.mood } : {}),
    ...(j.next ? { next: j.next, ...(j.nextTomorrow ? { nextTomorrow: true } : {}) } : {}),
  };
  await db.jots.put(row);
  void award('first-margin');
  if (j.inGap) void award('wrote-it-down');
  if (row.kind === 'close') void award('closed-the-page');
  return id;
}

export async function updateJot(id: string, patch: Partial<Pick<Jot, 'text' | 'mood' | 'next' | 'nextTomorrow' | 'ts'>>): Promise<void> {
  const cur = await db.jots.get(id);
  if (!cur) return;
  const next: Jot = { ...cur, ...patch };
  if (patch.ts !== undefined) next.day = localDay(patch.ts);
  if (!next.next) {
    delete next.next;
    delete next.nextTomorrow;
  }
  if (!next.mood) delete next.mood;
  await db.jots.put(next);
}

export const deleteJot = (id: string) => db.jots.delete(id);

/** Settings → Margins → Delete all margins. Deletes travel to synced devices as tombstones. */
export async function deleteAllJots(): Promise<number> {
  const ids = await db.jots.toCollection().primaryKeys();
  await db.jots.bulkDelete(ids);
  return ids.length;
}
