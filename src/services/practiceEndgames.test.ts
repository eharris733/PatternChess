import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import { playoutStartProblem, terminalState } from '../chess/adjudication';
import { classifyEndgameType } from '../chess/endgameType';
import { PRACTICE_POSITIONS, practiceOrder, practiceScenarios } from './practiceEndgames';

describe('practice endgames', () => {
  it('every position is playable, typed, named and unique', () => {
    expect(new Set(PRACTICE_POSITIONS.map((p) => p.id)).size).toBe(PRACTICE_POSITIONS.length);
    for (const p of PRACTICE_POSITIONS) {
      const color = p.color as 'white' | 'black';
      expect(playoutStartProblem(p.fen, color), p.id).toBeNull();
      expect(terminalState(p.fen, color), p.id).toBeNull();
      expect(classifyEndgameType(p.fen), p.id).toBe(p.type);
      if (p.name) expect(en, p.id).toHaveProperty([`eg.practice.${p.name}`]);
    }
  });

  it('a run takes due ones first, then new ones, then the soonest', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    const list = practiceScenarios([
      { position_id: PRACTICE_POSITIONS[0].id, next_drill_at: '2026-12-25T00:00:00Z' },
      { position_id: PRACTICE_POSITIONS[2].id, next_drill_at: '2026-12-18T00:00:00Z' },
    ]);
    const order = practiceOrder(list, now).map((s) => s.practice?.positionId);
    expect(order[0]).toBe(PRACTICE_POSITIONS[2].id);
    expect(order[1]).toBe(PRACTICE_POSITIONS[1].id);
    expect(order.at(-1)).toBe(PRACTICE_POSITIONS[0].id);
  });
});
