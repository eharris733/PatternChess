// Shared email types: the contract between the facts loaders (src/facts/),
// the rules (src/rules/), the copy pools (src/copy/) and the templates
// (src/templates/kinds/). See workers/notifier/README.md for which feature
// fills which field. Every feature field is optional: a template must render
// a correct email without it.

import type { JourneyFacts } from '../../../../src/lib/journeyFacts';
import type { BoardImageOptions } from '../board/url';

export const FROM_ADDRESS = 'elliot@patternchess.com';
export const FROM_NAME = 'Elliot from PatternChess';

/** Every email the notifier can send (email_sends.kind; 0013 adds the last four). */
export const EMAIL_KINDS = [
  'welcome',
  'ready',
  'streak_at_risk',
  'daily_plan',
  'weekly_report',
  'confirm',
  'winback',
  'milestone',
  'streak_saved',
  'lesson_open',
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

/**
 * Emails sent outside the outbox and email_sends (their own once-only log):
 * supporter_thanks (supporterThanks.ts, logged in supporter_thanks).
 */
export type DirectEmailKind = 'supporter_thanks';

/** Email languages (profiles.locale; NULL = 'en'). */
export const LOCALES = ['en', 'es', 'pt'] as const;
export type Locale = (typeof LOCALES)[number];

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v);
}

// --- feature payloads ---------------------------------------------------------

/** Feature 1: one of the player's own positions, shown as a board image with a deep link. */
export interface FeaturedPosition {
  /** blunders.id: the drill the deep link opens. */
  blunderId: string;
  /** Position before the player's move (blunders.fen). */
  fen: string;
  /** The move the player made in the game, SAN (blunders.played_move). */
  playedSan: string;
  /** The engine's best move, SAN, when known (never shown before the reveal). */
  bestSan?: string | null;
  /** Full-move number of the position (blunders.move_number). */
  moveNumber: number;
  /** Side to move = the player's side. */
  sideToMove: 'white' | 'black';
  /** YYYY-MM-DD the game was played (games.played_at), null for unknown. */
  gameDate: string | null;
  /** Human time-control label, e.g. 'Blitz 3+2'; null when unknown. */
  timeControl: string | null;
  /** Opening name of the game, when classified (games.opening_name). */
  openingName?: string | null;
  /** Board orientation for the image (normally = sideToMove). */
  orientation: 'white' | 'black';
}

/** One step of today's plan with what it requires and what's waiting. */
export interface PlanStepFacts {
  /** What today requires (the daily goal for the step). */
  goal: number;
  /** What's in the queue now (due count). */
  due: number;
  /** Done so far today (the player's local date), as the app counts it; absent = unknown (0). */
  today?: number;
}

/** Feature 5: the full daily plan, same steps and order as the app's DailyHabitCard. */
export interface PlanFacts {
  positions: PlanStepFacts;
  openings: PlanStepFacts;
  endgames: PlanStepFacts;
  /** Today's course lesson for a followed course, null when none is open. */
  lesson: {
    courseTitle: string;
    day: number;
    title: string;
    slug: string;
    /** A lesson of this course was finished today (the step is done; `day` is the one finished). */
    doneToday?: boolean;
  } | null;
  games: { goal: number };
  /** The plan's goals in the player's order (a removed goal is missing). Optional for older fixtures: the default order. */
  order?: ('train' | 'openings' | 'endgames' | 'lesson' | 'play')[];
}

/** Week-over-week comparison values (last week's numbers for each report stat). */
export interface ReportPrevious {
  solved: number;
  attempted: number;
  minutes: number;
  activeDays: number;
  newlyMastered: number;
  gamesPlayed: number;
}

/** Feature 6: the richer weekly report. */
export interface ReportDelta {
  /** The same stats for the week before. */
  previous: ReportPrevious;
  /** Path rungs climbed this week (src/lib/progression.ts PATH_RUNGS). */
  rungsClimbed: number;
  /** The next rung's lifetime position count (null at the top of the path). */
  nextRungAt?: number | null;
  /** Positions to go until the next rung (null at the top). */
  toNextRung?: number | null;
  /**
   * The motif drilled most this week (display label, MOTIF_LABEL) with its
   * first-try success; positions last drilled in each week (facts/reportMath.ts).
   */
  motifSuccess: { motif: string; solved: number; attempted: number; prevSolved: number; prevAttempted: number } | null;
  /** The position giving the most trouble: failed this week, most lifetime misses. */
  toughest: { blunderId: string; fen: string; misses: number } | null;
  /** Personal-best ids beaten this week (facts/reportMath.ts PERSONAL_BEST_IDS). */
  personalBests: string[];
}

/** Feature 9: the latest games. */
export interface RecentGames {
  gamesYesterday: number;
  blundersYesterday: number;
  /** Rating now and a week ago in the most-played time control (null = unknown). */
  ratingNow: number | null;
  ratingWeekAgo: number | null;
  /** That time control's label ('blitz', 'rapid', …). */
  timeControl: string | null;
}

/** Feature 11: streak details for smarter streak copy and the freeze notice. */
export interface StreakFacts {
  /** profiles.longest_streak_days. */
  longest: number;
  /** Streak length at which the next freeze is earned (next multiple of 7), null at the cap. */
  nextFreezeAt: number | null;
  /** Local date a streak freeze was spent to save the streak (YYYY-MM-DD), null = none recently. */
  freezeUsedOn: string | null;
  /** Missed days that spend covered (profiles.streak_freeze_spent_days); set with freezeUsedOn. */
  freezeDays?: number;
}

/** Feature 4: the win-back sequence for lapsed players. */
export interface WinbackFacts {
  step: 1 | 2 | 3 | 4;
  /** Days since the last training. */
  daysAway: number;
  /** Positions due now. */
  queueNow: number;
  /** Positions that were due on the day they stopped. */
  queueWhenLeft: number;
  /** Positions one successful review away from mastered. */
  nearMastery: number;
  /** Of those, how many are due now. */
  nearMasteryDue?: number;
  /** New positions from games played since they stopped. */
  newSinceLeft?: number;
  /** Positions mastered so far (cycle >= 4, any kind). */
  mastered?: number;
}

/** Feature 7: a milestone worth an email. */
export interface MilestoneFacts {
  /** Stable id, also the dedupe key suffix: 'first-mastered', 'path-rung-50', 'streak-30', 'ach-<id>'. */
  id: string;
  kind: 'first-mastered' | 'path-rung' | 'streak' | 'rare-achievement';
  /** Short display label ('30-day streak'). */
  label: string;
  /** One supporting sentence/fact. */
  detail: string;
  /** Share of players holding it (rare achievements), 0–100. */
  rarityPct?: number | null;
  /** The number behind it: streak days, positions trained (path rung), positions mastered. */
  count?: number;
  /** The next one to aim for (next rung, next streak milestone); null = none. */
  nextAt?: number | null;
  /** Rare achievements: the app's title and description (src/lib/achievements.ts). */
  title?: string;
  description?: string;
  /** first-mastered: the position itself (shown as a board). */
  position?: {
    blunderId: string;
    fen: string;
    sideToMove: 'white' | 'black';
    playedSan: string;
    moveNumber: number;
    /** Successful first-attempt reviews it took (blunders.times_correct). */
    timesCorrect: number;
    openingName: string | null;
  };
}

/** Feature 12: the course lesson that just opened. */
export interface LessonFacts {
  courseTitle: string;
  creatorName: string;
  day: number;
  title: string;
  takeaway: string;
  /** Mistakes from the player's own games on the lesson's idea. */
  matchingMistakes: number;
  /** Course slug (link: /courses/<slug>/<day>). */
  slug: string;
  /** The creator's channel, for the credit line. */
  creatorUrl?: string;
  /** How the mistakes line names the idea (src/lib/courseDrill.ts courseMistakesLabel). */
  mistakesScope?: 'opening' | 'pattern' | 'endgames' | 'phase-opening' | 'phase-middlegame' | 'phase-endgame';
  /** Days in the course. */
  totalDays?: number;
}

/** Feature 3: the weekly report's personal note (email_notes). */
export interface NoteFacts {
  body: string;
  source: 'claude' | 'template';
}

export interface NearbyEvents {
  stateName: string;
  items: Array<{ title: string; when: string; where: string; url: string }>;
  /** The state's page on events.patternchess.com. */
  seeAllUrl: string;
}

export interface WeeklyReport {
  solved: number;
  attempted: number;
  minutes: number;
  activeDays: number;
  newlyMastered: number;
  gamesPlayed: number;
  eloChange: number | null;
  leaderboardRank: number | null;
  /** Display label (MOTIF_LABEL), not the id. */
  topMotif: string | null;
}

// --- EmailData ----------------------------------------------------------------

export interface EmailData {
  firstName: string | null;
  /** Current streak (0 when lapsed). */
  streak: number;
  /** Banked streak freezes (0–2). */
  streakFreezes: number;
  /** Trained on each of the last 7 local days, oldest first (today last). */
  last7: boolean[];
  /** Positions due now (openings excluded, as in the daily plan). */
  dueNow: number;
  positionsGoal: number;
  gamesGoal: number;
  /** Blunders from games synced since the last email. */
  freshBlunders: number;
  /** Total Elo gained by all PatternChess players (landing_stats). */
  communityElo: number;
  /** weekly_report (and previews): this week's numbers. */
  report?: WeeklyReport;
  /** weekly_report only: OTB tournaments in the player's saved region (listings, no pitch). */
  nearbyEvents?: NearbyEvents;

  // Rendering context (always set by toEmailData).
  /** Email language (profiles.locale, default 'en'); copy falls back to 'en'. */
  locale: Locale;
  /** Local ISO day of week, 1 = Monday … 7 = Sunday (feature 10). */
  localDow: number;
  /** `<userId>|<local date>`; the copy engine mixes in kind and slot (copy/variants.ts). */
  variantSeed: string;
  /** The variant id this player got last time for this kind (email_sends.variant), to avoid repeats. */
  lastVariant?: string | null;
  /** Preview only: force slot variants, e.g. 's2.o1' (unknown or unrenderable ids are ignored). */
  variantOverride?: string | null;

  // Feature payloads (src/facts/*), all optional.
  /** Feature 1: today's most overdue position. */
  featured?: FeaturedPosition;
  /** Feature 5: the full plan. */
  plan?: PlanFacts;
  /** Feature 6: week-over-week report extras. */
  reportDelta?: ReportDelta;
  /** Feature 9: the latest games. */
  recent?: RecentGames;
  /** Feature 11: streak details. */
  streakFacts?: StreakFacts;
  /** Feature 4: win-back step data. */
  winback?: WinbackFacts;
  /** Feature 7: the milestone being celebrated. */
  milestone?: MilestoneFacts;
  /** Feature 12: the lesson that opened. */
  lesson?: LessonFacts;
  /** Feature 3: the weekly report's personal note. */
  note?: NoteFacts;
  /** Audit 3.7: estate rent waiting and gold to the next jump. */
  journey?: JourneyFacts;
}

/** The feature payload fields filled by content loaders (src/facts/index.ts). */
export type ContentFields = Pick<
  EmailData,
  'featured' | 'plan' | 'reportDelta' | 'recent' | 'streakFacts' | 'winback' | 'milestone' | 'lesson' | 'note' | 'journey'
>;
export type ContentField = keyof ContentFields;

// --- links --------------------------------------------------------------------

/**
 * Short names for tracked links (email_clicks.link). Add a key here when a
 * template needs a new destination; keep them short and stable, they are
 * the per-link stats.
 */
export const LINK_KEYS = [
  'train',
  'dashboard',
  'drill',
  'plan',
  'openings',
  'endgames',
  'lesson',
  'course',
  'profile',
  'pause',
  'report',
  'path',
  'achievements',
  'discord',
  'other',
] as const;
export type LinkKey = (typeof LINK_KEYS)[number];

export interface EmailLinks {
  /** Tracked /training link (key 'train'). */
  train: string;
  /** Tracked /dashboard link (key 'dashboard'). */
  dashboard: string;
  /** No-login settings page (/settings?t=<token>); never tracked. */
  settings: string;
  /** RFC 8058 one-click endpoint; also used in the List-Unsubscribe header. */
  unsubscribe: string;
  confirm?: string;
  /**
   * A link into the app: `path` is an app path with optional query
   * ('/training?b=<id>'); utm params are added. Tracked through the Worker's
   * /r/ redirect when the send has an id (links.ts), direct otherwise
   * (previews, dry runs, samples).
   */
  app(key: LinkKey, path: string): string;
  /** This Worker's public origin. */
  email: string;
  /** A signed board image URL for this position (board/url.ts boardImageUrl). */
  board(fen: string, opts: BoardImageOptions): string;
  /** email_sends.id of this send, null when untracked. */
  sendId: number | null;
}

export interface RenderedEmail {
  subject: string;
  /** Inbox preview line. */
  preheader: string;
  html: string;
  text: string;
  /** Combined copy variant id ('daily_plan:s3.o1.c2'), logged to email_sends.variant; null = no variants. */
  variant: string | null;
  /**
   * false = never set Reply-To on this email. Otherwise the send path adds
   * Reply-To: REPLY_TO when that Worker var is set (feature 13).
   */
  replyTo?: boolean;
}
