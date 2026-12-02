// Holdout group (feature 14): a stable slice of players (HOLDOUT_PCT, default
// 5%, 0 disables) never gets reminder-kind emails. The send path still logs
// the would-be email (email_sends.holdout = 1, nothing sent), so
// admin.emailStats can compare their return rate with everyone else's, and
// the rules see the same send history either way.
//
// Membership is hash32('holdout:' + userId) % 100 < pct: stable across runs,
// independent of the variant picks. Raising the percentage only adds players.

import { hash32 } from './hash';
import type { EmailKind } from './templates/types';

/** Kinds the holdout group never receives. welcome, confirm, weekly_report and milestone always go out. */
export const HOLDOUT_KINDS: readonly EmailKind[] = [
  'ready',
  'streak_at_risk',
  'daily_plan',
  'winback',
  'streak_saved',
  'lesson_open',
];

export const DEFAULT_HOLDOUT_PCT = 5;

/** HOLDOUT_PCT var → 0–100 (unset or invalid = the default). */
export function holdoutPct(v: string | undefined): number {
  if (v === undefined || v.trim() === '') return DEFAULT_HOLDOUT_PCT;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : DEFAULT_HOLDOUT_PCT;
}

export function inHoldoutGroup(userId: string, pct: number): boolean {
  return pct > 0 && hash32(`holdout:${userId.toLowerCase()}`) % 100 < pct;
}

/** This send is held back: a reminder kind for a holdout player. */
export function isHeldOut(kind: EmailKind, userId: string, pct: number): boolean {
  return HOLDOUT_KINDS.includes(kind) && inHoldoutGroup(userId, pct);
}
