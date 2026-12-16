/**
 * Margins UI state: which day's page or jot sheet is open, so any screen can open them
 * (a timeline tick, The page, Up next, the Jot button, the prompts).
 */
import { useSyncExternalStore } from 'react';
import type { JotKind } from '@/engine/types';

export interface JotDraft {
  /** When the line is about; defaults to now. */
  ts?: number;
  kind?: JotKind;
  /** Prompt shown above the box ("Good morning! First line of the day?"). */
  prompt?: string;
  /** Prefill. */
  text?: string;
}

interface State {
  /** The day's page: YYYY-MM-DD, and the line or session to scroll to. */
  page: { day: string; focusId?: string } | null;
  jot: JotDraft | null;
}

let state: State = { page: null, jot: null };
const subs = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

export const openDayPage = (day: string, focusId?: string) => set({ page: { day, focusId } });
export const closeDayPage = () => set({ page: null });
export const openJot = (draft: JotDraft = {}) => set({ jot: draft });
export const closeJot = () => set({ jot: null });

export function useMarginsUi(): State {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => state,
  );
}
