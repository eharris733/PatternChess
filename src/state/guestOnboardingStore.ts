import { create } from 'zustand';
import type { DemoPlatform } from '../services/landingDemoService';
import type { TimeControlCategory } from '../services/chessApiService';
import type { TimeControlRating } from '../services/playerRatings';
import type { FocusArea } from '../lib/onboardingQuestions';
import type { CommitmentPreset } from '../lib/dailyGoal';

/**
 * The web onboarding after the landing username (2026-12-16): one question
 * per screen while the games load. Kept in sessionStorage so a reload stays
 * on the same step. `/start` renders it; the guest account is created when
 * the time controls are picked (the scan starts then). A direct sign-up takes
 * the same questions (2026-12-19, `beginAccount`), after a "Where do you
 * play?" screen when the account has no username yet.
 */
export type OnboardingStep = 'site' | 'tc' | 'target' | 'minutes' | 'focus' | 'plan';
const QUESTION_STEPS: OnboardingStep[] = ['tc', 'target', 'minutes', 'focus', 'plan'];

/** The steps this player goes through, for the segments on top. */
export function onboardingSteps(asksSite: boolean): OnboardingStep[] {
  return asksSite ? ['site', ...QUESTION_STEPS] : QUESTION_STEPS;
}

export interface GuestOnboardingState {
  /** The real account answering; null for a landing guest. */
  userId: string | null;
  /** The account had no username, so "Where do you play?" came first. */
  asksSite: boolean;
  platform: DemoPlatform | null;
  username: string | null;
  step: OnboardingStep;
  ratings: TimeControlRating[] | null;
  picked: TimeControlCategory[];
  target: number | null;
  level: CommitmentPreset;
  focus: FocusArea[];
  /** The guest account exists and its import has started. */
  started: boolean;
  /** The plan reveal was left for the first drill. */
  finished: boolean;
}

interface Actions {
  begin: (platform: DemoPlatform, username: string) => void;
  /** A real account starts (or resumes) the questions; `known` skips the username screen. */
  beginAccount: (userId: string, known: { platform: DemoPlatform; username: string } | null) => void;
  patch: (p: Partial<GuestOnboardingState>) => void;
  clear: () => void;
}

const KEY = 'pc:guest-onboarding';

const EMPTY: GuestOnboardingState = {
  userId: null,
  asksSite: false,
  platform: null,
  username: null,
  step: 'tc',
  ratings: null,
  picked: [],
  target: null,
  level: 'regular',
  focus: [],
  started: false,
  finished: false,
};

function load(): GuestOnboardingState {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const v = JSON.parse(raw) as Partial<GuestOnboardingState>;
    return { ...EMPTY, ...v };
  } catch {
    return EMPTY;
  }
}

function save(s: GuestOnboardingState): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage blocked: a reload starts the questions over
  }
}

function pick(s: GuestOnboardingState & Actions): GuestOnboardingState {
  const { userId, asksSite, platform, username, step, ratings, picked, target, level, focus, started, finished } = s;
  return { userId, asksSite, platform, username, step, ratings, picked, target, level, focus, started, finished };
}

export const useGuestOnboardingStore = create<GuestOnboardingState & Actions>((set, get) => ({
  ...(typeof window === 'undefined' ? EMPTY : load()),
  begin: (platform, username) => {
    set({ ...EMPTY, platform, username });
    save(pick(get()));
  },
  beginAccount: (userId, known) => {
    const s = get();
    if (s.userId === userId && !s.finished) return;
    set({ ...EMPTY, userId, asksSite: !known, step: known ? 'tc' : 'site', ...(known ?? {}) });
    save(pick(get()));
  },
  patch: (p) => {
    set(p);
    save(pick(get()));
  },
  clear: () => {
    set(EMPTY);
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // nothing to clear
    }
  },
}));

/** A guest who started the questions and hasn't reached the first drill: the landing page sends it back to /start. */
export function onboardingInProgress(s: Pick<GuestOnboardingState, 'username' | 'finished'>): boolean {
  return !!s.username && !s.finished;
}
