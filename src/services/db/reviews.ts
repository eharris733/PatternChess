import { rpc } from '../../lib/api';
import { track } from '../../lib/analytics';
import type { ReviewClass } from '../../review/reviewLogic';

// Server side: functions/_shared/rpc/reviews.ts (`reviews.*`).

export interface ReviewAnswer {
  ply: number;
  answer: ReviewClass;
  verdict: ReviewClass;
  /** The "what would you play?" move (UCI) and whether it held, when asked. */
  better?: { uci: string; ok: boolean } | null;
}

export interface SavedReview {
  game_id: string;
  answers: ReviewAnswer[];
  score: number;
  max_score: number;
  completed_at: string;
}

export interface ReviewCandidate {
  game_id: string;
  opponent: string;
  played_at: string;
  platform: string;
}

export function saveReview(gameId: string, answers: ReviewAnswer[], score: number, maxScore: number): Promise<{ ok: true }> {
  track('game_review_completed', { score, max_score: maxScore });
  return rpc('reviews.save', { gameId, answers, score, maxScore });
}

export function getReview(gameId: string): Promise<SavedReview | null> {
  return rpc<SavedReview | null>('reviews.get', { gameId });
}

export function getReviewCandidate(): Promise<ReviewCandidate | null> {
  return rpc<ReviewCandidate | null>('reviews.candidate');
}
