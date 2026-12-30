/**
 * "Make your knight" (2026-12-30): the first screen a new account sees after
 * sign-up (and the email step, for Lichess sign-ins), before the onboarding
 * questions. It asks for a face once. Done means a saved avatar
 * (`profiles.avatar`; Skip saves the generated default, which looks the same,
 * so the answer follows the account to every device) or, until that save
 * lands, the local mark `pc:knight-made:<uid>`. Accounts made before the step
 * shipped are never sent through it.
 */
export const KNIGHT_STEP_SINCE = '2026-12-30T00:00:00.000Z';

export const knightStepKey = (uid: string) => `pc:knight-made:${uid}`;

export interface KnightStepInput {
  guest: boolean;
  /** The saved avatar JSON (null = never saved). */
  avatar: unknown;
  createdAt: Date | string | null | undefined;
  /** The local mark is set. */
  doneHere: boolean;
}

export function needsKnightStep(p: KnightStepInput): boolean {
  if (p.guest || p.doneHere || p.avatar != null || !p.createdAt) return false;
  const made = new Date(p.createdAt).getTime();
  return Number.isFinite(made) && made >= Date.parse(KNIGHT_STEP_SINCE);
}

export function knightStepDoneHere(uid: string): boolean {
  try {
    return localStorage.getItem(knightStepKey(uid)) === '1';
  } catch {
    return false;
  }
}

export function markKnightStepDone(uid: string): void {
  try {
    localStorage.setItem(knightStepKey(uid), '1');
  } catch {
    // Private mode: the saved avatar still ends it.
  }
}
