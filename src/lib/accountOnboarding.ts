import type { UserProfile } from '../models/userProfile';

/**
 * A real account's first-run questions (2026-12-19): a direct sign-up gets the
 * same /start questions as a landing guest. They count as done once an answer
 * is saved on the profile, or the plan was reached in this browser (every
 * question can be skipped, which saves nothing).
 */
const key = (userId: string) => `pc:onboarded:${userId}`;

export function markQuestionsDone(userId: string): void {
  try {
    localStorage.setItem(key(userId), '1');
  } catch {
    // storage blocked: asked again only while the account has no games
  }
}

export function questionsDone(profile: Pick<UserProfile, 'id' | 'onboardingAnswers'>): boolean {
  if (profile.onboardingAnswers) return true;
  try {
    return localStorage.getItem(key(profile.id)) === '1';
  } catch {
    return false;
  }
}

/**
 * Might the questions still be ahead? Then the first import waits for the time
 * controls they pick (AuthProvider checks the account really has no games).
 */
export function mayAwaitQuestions(
  profile: Pick<UserProfile, 'id' | 'onboardingAnswers' | 'lastSyncedLichessAt' | 'lastSyncedChesscomAt'>,
  isGuest: boolean,
): boolean {
  return !isGuest && !profile.lastSyncedLichessAt && !profile.lastSyncedChesscomAt && !questionsDone(profile);
}
