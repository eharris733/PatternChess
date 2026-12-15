import { getStockfish } from '../hooks/useStockfish';
import type { LessonEngine } from '../state/learnDrillStore';

/** Time per search when the lesson player checks a wrong move (the position and the move are two searches). */
const LESSON_MOVETIME_MS = 900;

/** The lesson drill's engine: the shared analysis singleton, a short timed search, side-to-move score + PV. */
export const stockfishLessonEngine: LessonEngine = {
  analyse: async (fen) => {
    const sf = await getStockfish();
    const ev = await sf.evaluatePositionTimed(fen, LESSON_MOVETIME_MS, 6);
    return { cp: ev.scoreCp, pv: ev.principalVariation };
  },
};
