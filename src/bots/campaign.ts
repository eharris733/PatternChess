import type { Blunder } from '../models/blunder';

/**
 * The campaign (2027-01-01, feedback B3): /play is The Lord of the Board, one
 * road of duels, and before each duel a short tactics stop of the player's
 * own positions ("tactics as you go, and then you play the bully"). The stop
 * runs on /training (a `blunderIds` focus with `campaignStop`), which marks it
 * done; the duel opens after that. Pure except for the done list, which lives
 * in localStorage (like the path's seen marks): a duel already played counts
 * as done everywhere, so a new device never asks again for a road walked.
 */

export const CAMPAIGN_PATH = '/play/lord-of-the-board';

/** Positions in one tactics stop. */
export const STOP_POSITIONS = 3;

/**
 * How a challenger's tactics stop stands:
 * - `todo`: positions are waiting; the duel opens once they're trained.
 * - `done`: trained, or the duel was already played.
 * - `skip`: nothing to train (signed out, no positions yet, or today's free
 *   positions are used up): the duel is open straight away.
 */
export type StopStatus = 'todo' | 'done' | 'skip';

export interface StopInput {
  signedIn: boolean;
  /** Stops trained on this device. */
  doneStops: ReadonlySet<string>;
  /** The duel has a record (won, lost or drawn before). */
  played: boolean;
  /** Tactic positions the stop could drill now. */
  available: number;
  /** Today's free positions are used up. */
  limitReached: boolean;
}

export function stopStatus(botId: string, s: StopInput): StopStatus {
  if (!s.signedIn) return 'skip';
  if (s.played || s.doneStops.has(botId)) return 'done';
  if (s.available === 0 || s.limitReached) return 'skip';
  return 'todo';
}

/**
 * The positions a stop drills: the player's due tactic positions first (the
 * training queue's order), topped up with the soonest upcoming ones, never
 * an opening or endgame drill. At most `n`.
 */
export function pickStopPositions(due: readonly Blunder[], upcoming: readonly Blunder[], n = STOP_POSITIONS): string[] {
  const out: string[] = [];
  for (const b of [...due, ...upcoming]) {
    if (out.length >= n) break;
    if (b.kind !== 'tactic' || out.includes(b.id)) continue;
    out.push(b.id);
  }
  return out;
}

const key = (userId: string) => `pc:campaign-stops:${userId}`;

export function readDoneStops(userId: string | null | undefined): Set<string> {
  if (!userId) return new Set();
  try {
    const v = JSON.parse(localStorage.getItem(key(userId)) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

const listeners = new Set<() => void>();
export function onDoneStopsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function markStopDone(userId: string, botId: string): void {
  const done = readDoneStops(userId);
  if (done.has(botId)) return;
  done.add(botId);
  try {
    localStorage.setItem(key(userId), JSON.stringify([...done]));
  } catch {
    /* private mode: the stop asks again next visit */
  }
  for (const fn of listeners) fn();
}
