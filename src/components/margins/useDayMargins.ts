/** A day's sessions, Margins lines and unlogged gaps, live from the database (and the running timers today). */
import { useMemo } from 'react';
import { useCachedLiveQuery } from '@/hooks/useCachedLiveQuery';
import { db as mainDb, type PromodoroDB } from '@/db/schema';
import { dayStart, DAY, MINUTE, today } from '@/engine/time';
import { findGaps } from '@/engine/timeline';
import { snapshot } from '@/engine/timer';
import { usePromodoroEngine } from '@/hooks/usePromodoroEngine';

export function useDayMargins(day: string, db: PromodoroDB = mainDb) {
  const from = dayStart(day);
  const to = from + DAY;
  const sessions = useCachedLiveQuery(
    `margins:${db.name}:sessions:${day}`,
    () => db.sessions.where('end').above(from).filter((s) => s.start < to && !s.deleted && !s.bulk).toArray(),
    [db, from, to],
    [],
  );
  const jots = useCachedLiveQuery(`margins:${db.name}:jots:${day}`, () => db.jots.where('day').equals(day).sortBy('ts'), [db, day], []);
  const { timers, now } = usePromodoroEngine();
  const isToday = day === today();
  const minute = Math.floor(now / MINUTE);
  const gaps = useMemo(() => {
    const live = isToday ? timers.filter((t) => t.phase !== 'side').map((t) => ({ start: t.createdAt - snapshot(t, now).recoveredMs, end: now })) : [];
    const blocks = [...sessions.filter((s) => s.phase !== 'side'), ...live];
    return findGaps(blocks, { start: from, end: to }, { now: isToday ? now : undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, isToday, minute, timers.length, from, to]);
  return { from, to, sessions, jots, gaps, isToday };
}

/** The unlogged gap a moment falls in, if any. */
export const gapAt = (gaps: Array<{ start: number; end: number }>, t: number) => gaps.find((g) => t >= g.start && t <= g.end);
