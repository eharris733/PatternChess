// The facts pipeline: which loaders run, and when.
//
//   1. core.ts candidateFacts       one query, every candidate
//   2. DECISION_LOADERS             batched, every candidate, before the rules
//   3. rules (rules/index.ts)       decide one kind per player
//   4. CONTENT_LOADERS              batched, only rows whose kind is listed
//                                   in the loader's `kinds` (all rows in a
//                                   single-user preview), fill EmailData fields
//
// A loader that throws is logged and skipped: features are optional, the
// email still goes out without that field. Register a new loader here once;
// its `kinds` live in its own file.

import type { DecisionExtras } from '../rules/types';
import type { ContentFields } from '../templates/types';
import { loadLastVariants, sentKeysLoader } from './core';
import { featuredLoader } from './featured';
import { journeyLoader } from './journey';
import { lessonLoader, lessonOpenDecisionLoader } from './lesson';
import { milestoneLoader, milestonesDecisionLoader } from './milestones';
import { noteLoader } from './note';
import { planLoader } from './plan';
import { recentLoader } from './recent';
import { reportDeltaLoader } from './report';
import { sendHourLoader } from './sendHour';
import { streakDecisionLoader, streakFactsLoader } from './streak';
import type { CandidateFacts, ContentLoader, DecisionLoader, LoaderRow } from './types';
import { winbackDecisionLoader, winbackLoader } from './winback';

export const DECISION_LOADERS: readonly DecisionLoader[] = [
  sentKeysLoader,
  winbackDecisionLoader,
  milestonesDecisionLoader,
  streakDecisionLoader,
  lessonOpenDecisionLoader,
  sendHourLoader,
] as DecisionLoader[];

export const CONTENT_LOADERS: readonly ContentLoader[] = [
  featuredLoader,
  planLoader,
  reportDeltaLoader,
  recentLoader,
  streakFactsLoader,
  winbackLoader,
  milestoneLoader,
  lessonLoader,
  noteLoader,
  journeyLoader,
] as ContentLoader[];

async function safely<T>(what: string, fn: () => Promise<Map<string, T>>): Promise<Map<string, T>> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[notifier] facts loader ${what} failed`, err);
    return new Map();
  }
}

/** Stage 2: every decision loader over every candidate. */
export async function loadDecisionExtras(
  db: D1Database,
  facts: readonly CandidateFacts[],
  now: Date,
  loaders: readonly DecisionLoader[] = DECISION_LOADERS,
): Promise<Map<string, DecisionExtras>> {
  const out = new Map<string, DecisionExtras>(facts.map((f) => [f.id, {}]));
  if (facts.length === 0) return out;
  const results = await Promise.all(loaders.map((l) => safely(l.field, () => l.load(db, facts, now))));
  loaders.forEach((l, i) => {
    for (const [userId, value] of results[i]) {
      const extras = out.get(userId);
      if (extras) (extras as Record<string, unknown>)[l.field] = value;
    }
  });
  return out;
}

/**
 * Stage 4: the content loaders for these rows. `everything` (single-user
 * previews) runs every loader for every row whatever its kind. Also returns
 * each row's last variant for its kind.
 */
export async function loadContent(
  db: D1Database,
  rows: readonly LoaderRow[],
  now: Date,
  opts: { everything?: boolean; loaders?: readonly ContentLoader[] } = {},
): Promise<{ content: Map<string, Partial<ContentFields>>; lastVariants: Map<string, string> }> {
  const content = new Map<string, Partial<ContentFields>>(rows.map((r) => [r.userId, {}]));
  const loaders = opts.loaders ?? CONTENT_LOADERS;
  if (rows.length === 0) return { content, lastVariants: new Map() };
  const [lastVariants, ...results] = await Promise.all([
    safely('lastVariants', () => loadLastVariants(db, rows)),
    ...loaders.map((l) => {
      const mine = opts.everything ? rows : rows.filter((r) => l.kinds.includes(r.kind));
      return mine.length ? safely(l.field, () => l.load(db, mine, now)) : Promise.resolve(new Map());
    }),
  ]);
  loaders.forEach((l, i) => {
    for (const [userId, value] of results[i] as Map<string, unknown>) {
      const c = content.get(userId);
      if (c) (c as Record<string, unknown>)[l.field] = value;
    }
  });
  return { content, lastVariants };
}
