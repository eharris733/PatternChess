import { describe, expect, it, vi } from 'vitest';
import type { Blunder } from '../models/blunder';
import type { GameRecord } from '../models/gameRecord';
import type { EndgameScenario } from '../models/endgameScenario';

vi.mock('./supabaseService', () => ({ supabaseService: {} }));

import { attachSeverity, deriveScenarioCandidates } from './endgameScenarioService';

function makeGame(overrides: Partial<GameRecord>): GameRecord {
  return {
    id: 'g1',
    platform: 'lichess',
    username: 'me',
    opponent: 'them',
    pgn: '',
    timeControl: '600+0',
    rated: true,
    result: '0-1',
    playedAt: null,
    createdAt: new Date('2026-01-01'),
    analyzedAt: new Date('2026-01-02'),
    eco: null,
    openingName: null,
    openingFamily: null,
    openingClassifiedAt: null,
    userColor: 'white',
    userRating: 1500,
    opponentRating: 1500,
    clockPerPly: null,
    totalPlies: 60,
    parsedMetadataAt: null,
    ...overrides,
  };
}

function makeBlunder(overrides: Partial<Blunder>): Blunder {
  return {
    id: 'b1',
    gameId: 'g1',
    fen: '8/8/4k3/8/8/4K3/4P3/8 w - - 0 40',
    moveNumber: 40,
    playedMove: 'e3d3',
    correctMoves: [{ move: 'e3e4', eval: 500 }],
    evalBefore: 500,
    evalAfter: 0,
    evalSwing: 30,
    sideToMove: 'white',
    cycleNumber: 0,
    lastDrilledAt: null,
    nextDrillAt: null,
    timesCorrect: 0,
    timesAttempted: 0,
    lastDrillFailed: false,
    createdAt: new Date('2026-01-02'),
    phase: 'endgame',
    solutionLine: null,
    motifs: [],
    kind: 'tactic',
    drillData: null,
    analysisDepth: null,
    ...overrides,
  };
}

describe('deriveScenarioCandidates', () => {
  it('flags a winning endgame blunder in a lost game as a dropped win', () => {
    // +500cp -> win% well above 75
    const out = deriveScenarioCandidates([makeGame({ result: '0-1' })], [makeBlunder({})]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      gameId: 'g1',
      deservedResult: 'win',
      actualResult: 'loss',
      startFen: makeBlunder({}).fen,
    });
  });

  it('flags a winning endgame blunder in a drawn game as a dropped win', () => {
    const out = deriveScenarioCandidates(
      [makeGame({ result: '1/2-1/2' })],
      [makeBlunder({})],
    );
    expect(out).toHaveLength(1);
    expect(out[0].deservedResult).toBe('win');
    expect(out[0].actualResult).toBe('draw');
  });

  it('flags a +1 to +3 endgame blunder only in lost games (dropped draw)', () => {
    const better = makeBlunder({ evalBefore: 180 });
    expect(deriveScenarioCandidates([makeGame({ result: '0-1' })], [better])[0].deservedResult).toBe('draw');
    // A draw from +1.8 isn't a sure half point missed.
    expect(deriveScenarioCandidates([makeGame({ result: '1/2-1/2' })], [better])).toHaveLength(0);
  });

  it('skips anything that was not over +1.00 for the user', () => {
    for (const evalBefore of [100, 40, 0, -150]) {
      const b = makeBlunder({ evalBefore });
      expect(deriveScenarioCandidates([makeGame({ result: '0-1' })], [b])).toHaveLength(0);
    }
  });

  it('skips already-losing positions and won games', () => {
    const losing = makeBlunder({ evalBefore: -400 });
    expect(deriveScenarioCandidates([makeGame({ result: '0-1' })], [losing])).toHaveLength(0);
    expect(deriveScenarioCandidates([makeGame({ result: '1-0' })], [makeBlunder({})])).toHaveLength(0);
  });

  it('takes the FIRST qualifying blunder per game in move order', () => {
    const later = makeBlunder({ id: 'b-late', moveNumber: 50, fen: '8/8/8/4k3/8/4K3/4P3/8 w - - 0 50' });
    const earlier = makeBlunder({ id: 'b-early', moveNumber: 42 });
    const out = deriveScenarioCandidates([makeGame({})], [later, earlier]);
    expect(out).toHaveLength(1);
    expect(out[0].blunderId).toBe('b-early');
  });

  it('normalizes chess.com per-player result codes', () => {
    const g = makeGame({ platform: 'chess.com', result: 'timeout' }); // user timed out -> loss
    expect(deriveScenarioCandidates([g], [makeBlunder({})])).toHaveLength(1);
  });

  it('skips games with unknown user color', () => {
    const g = makeGame({ userColor: null });
    expect(deriveScenarioCandidates([g], [makeBlunder({})])).toHaveLength(0);
  });
});

describe('attachSeverity', () => {
  function makeScenario(overrides: Partial<EndgameScenario>): EndgameScenario {
    return {
      id: 's1',
      gameId: 'g1',
      blunderId: 'b1',
      startFen: makeBlunder({}).fen,
      userColor: 'white',
      deservedResult: 'win',
      actualResult: 'loss',
      status: 'pending',
      attempts: 0,
      lastPlayedAt: null,
      createdAt: new Date('2026-01-02'),
      verifiedAt: null,
      retiredAt: null,
      verifyEvalCp: null,
      cycleNumber: 0,
      timesCorrect: 0,
      timesAttempted: 0,
      lastDrillFailed: false,
      lastDrilledAt: null,
      nextDrillAt: null,
      ...overrides,
    };
  }

  it('joins the source blunder swing onto the scenario', () => {
    const out = attachSeverity([makeScenario({})], [makeBlunder({ evalSwing: 38 })]);
    expect(out[0].severity).toBe(38);
  });

  it('falls back to winning chances lost when the stored swing is zero', () => {
    // +500 -> ~85% before, 0 -> 50% after: roughly 35% lost.
    const out = attachSeverity(
      [makeScenario({})],
      [makeBlunder({ evalSwing: 0, evalBefore: 500, evalAfter: 0 })],
    );
    expect(out[0].severity).toBeGreaterThan(25);
  });

  it('yields null severity when the source blunder row is gone', () => {
    expect(attachSeverity([makeScenario({ blunderId: null })], [makeBlunder({})])[0].severity).toBeNull();
    expect(attachSeverity([makeScenario({ blunderId: 'missing' })], [makeBlunder({})])[0].severity).toBeNull();
  });
});

describe('isTrainableScenario', () => {
  it('uses the verified eval when there is one, else the sync eval', async () => {
    const { isTrainableScenario } = await import('../models/endgameScenario');
    const verified = new Date();
    expect(isTrainableScenario({ verifiedAt: verified, verifyEvalCp: 150 })).toBe(true);
    expect(isTrainableScenario({ verifiedAt: verified, verifyEvalCp: 80, startEvalCp: 400 })).toBe(false);
    expect(isTrainableScenario({ verifiedAt: null, verifyEvalCp: null, startEvalCp: 90 })).toBe(false);
    expect(isTrainableScenario({ verifiedAt: null, verifyEvalCp: null, startEvalCp: 260 })).toBe(true);
    expect(isTrainableScenario({ verifiedAt: null, verifyEvalCp: null })).toBe(true);
  });
});
