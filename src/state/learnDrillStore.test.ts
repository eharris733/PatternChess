import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from '@mliebelt/pgn-parser';
import { chapterFromGame, type ParsedGame } from '../learn/pgnToTree';
import { countChapterMoments, countMoments, decisionCounts, missedToReplay, setLessonEngine, useLearnDrillStore, withoutMove } from './learnDrillStore';

// White learner. Intro beat; 1.e4 (quiz, with a sound comment-only sideline
// 1.d4 and a marked trap 1.f3); 1...c5 commented (beat); 2.Nf3 (quiz, note).
const PGN = `[Event "t"]
{ [%ts 0:05] Welcome. }
1. e4 ( 1. d4 { Fine too. } ) ( 1. f3 $6 { Weakens the king. } ) c5 { [%ts 1:00] The Sicilian. }
2. Nf3 { Develop. } Nc6 3. d4 *`;

const chapter = chapterFromGame(
  (parse(PGN, { startRule: 'games' }) as unknown as ParsedGame[])[0],
  0,
);
const s = () => useLearnDrillStore.getState();

describe('learnDrillStore beats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    s().start(chapter);
  });
  afterEach(() => {
    s().reset();
    vi.useRealTimers();
  });

  it('counts intro, learner moves and commented opponent moves', () => {
    expect(countMoments(chapter)).toBe(5); // intro, e4, c5 note, Nf3, d4
  });

  it('opens on the intro and waits for Continue', () => {
    expect(s().phase).toBe('explain');
    expect(s().message).toBe('Welcome.');
    expect(s().messageTs).toBe(5);
    s().play('e2e4');
    expect(s().path).toHaveLength(0);
    s().next();
    expect(s().phase).toBe('yourMove');
    expect(s().momentsDone).toBe(1);
  });

  it('nudges a sound comment-only sideline without counting a miss', () => {
    s().next();
    s().play('d2d4');
    expect(s().phase).toBe('yourMove');
    expect(s().path).toHaveLength(0);
    expect(s().totalMisses).toBe(0);
    expect(s().message).toBe('Fine too.');
    expect(s().aside).toBe('Good move. Now find the main move.');
  });

  it('rejects a marked trap with its comment', () => {
    s().next();
    s().play('f2f3');
    expect(s().totalMisses).toBe(1);
    expect(s().message).toBe('Weakens the king.');
  });

  it('pauses on a commented opponent move, then on the learner note', () => {
    s().next();
    s().play('e2e4');
    expect(s().momentsDone).toBe(2);
    vi.runAllTimers();
    expect(s().phase).toBe('explain');
    expect(s().message).toBe('The Sicilian.');
    expect(s().messageTs).toBe(60);
    s().next();
    expect(s().momentsDone).toBe(3);
    s().play('g1f3');
    expect(s().phase).toBe('explain');
    expect(s().message).toBe('Develop.');
    s().next();
    expect(s().momentsDone).toBe(4); // the note doesn't count twice
    vi.runAllTimers();
    s().play('d2d4');
    expect(s().phase).toBe('done');
    expect(s().momentsDone).toBe(5);
  });
});

// Variation runs. White learner. Main: 1.e4 e5 2.Nf3 Nc6 3.Bb5 (last note).
// Opponent sidelines: 1...c5 (commented, answered by 2.Nf3 with an accepted
// alternative 2.Nc3 that runs on) and 2...d6 (commented, no continuation).
const RUNS_PGN = `[Event "runs"]
1. e4 e5 ( 1... c5 { [%ts 2:00] The Sicilian instead. } 2. Nf3 ( 2. Nc3 Nc6 3. g3 g6 4. Bg2 ) d6 3. d4 ) 2. Nf3 Nc6 ( 2... d6 { [%ts 3:00] Philidor. } ) 3. Bb5 { [%ts 1:30] The Spanish. } *`;

const runsChapter = chapterFromGame(
  (parse(RUNS_PGN, { startRule: 'games' }) as unknown as ParsedGame[])[0],
  0,
);

describe('learnDrillStore runs', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    s().start(runsChapter, { runs: true });
  });
  afterEach(() => {
    s().reset();
    vi.useRealTimers();
  });

  it('enumerates the main line and each opponent sideline', () => {
    expect(s().runs.map((r) => r.path.map((n) => n.san).join(' '))).toEqual(['', 'e4 c5', 'e4 e5 Nf3 d6']);
    // Main: e4, Nf3, Bb5 = 3. Sicilian run: note + Nf3 + d4 = 3. Philidor: note = 1.
    expect(countChapterMoments(runsChapter, true)).toBe(7);
    expect(s().momentsTotal).toBe(7);
  });

  it('pauses on the final learner note before the done screen', () => {
    s().play('e2e4');
    vi.advanceTimersByTime(500);
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().play('f1b5');
    expect(s().phase).toBe('explain');
    expect(s().message).toBe('The Spanish.');
    s().next();
    expect(s().phase).toBe('done');
    expect(s().momentsDone).toBe(3);
  });

  it('replays to a sideline, shows its note, then drills the answer', () => {
    s().play('e2e4');
    vi.advanceTimersByTime(500);
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().play('f1b5');
    s().next();
    expect(s().nextRun()).toBe(true);
    expect(s().phase).toBe('replay');
    vi.advanceTimersByTime(2000);
    expect(s().phase).toBe('explain');
    expect(s().message).toBe('The Sicilian instead.');
    expect(s().messageTs).toBe(120);
    s().next();
    expect(s().phase).toBe('yourMove');
    expect(s().momentsDone).toBe(4);
    // The accepted alternative 2.Nc3 runs on (3.g3, 4.Bg2): two moments left
    // instead of Nf3's one (3.d4), so the total grows by one.
    s().play('b1c3');
    expect(s().momentsTotal).toBe(8);
    vi.advanceTimersByTime(500);
    s().play('g2g3');
    vi.advanceTimersByTime(500);
    s().play('f1g2');
    expect(s().phase).toBe('done');
    expect(s().momentsDone).toBe(7);
  });

  it('a sideline with no continuation is a note, then the run is done', () => {
    s().nextRun();
    s().nextRun();
    vi.advanceTimersByTime(3000);
    expect(s().message).toBe('Philidor.');
    s().next();
    expect(s().phase).toBe('done');
    expect(s().nextRun()).toBe(false);
  });

  it('without runs a chapter is just its main line', () => {
    s().start(runsChapter);
    expect(s().runs).toHaveLength(1);
    expect(s().nextRun()).toBe(false);
  });
});

describe('learnDrillStore refutations (course lessons)', () => {
  // White learner: 1.Rd1 is the move; 1.f4? hangs the queen to ...Bxg2+, and
  // the author wrote the refutation under it.
  const REFUTE_PGN = `[Event "t"]
[SetUp "1"]
[FEN "4r1k1/pb3pp1/1p2p2p/2p3b1/8/5PP1/PPP3QP/2R4K w - - 0 1"]
1. Rd1 ( 1. f4 $4 { [%ts 5:21] What you're missing is the sniper bishop on b7. } 1... Bxg2+ 2. Kxg2 ) ( 1. Rf1 $2 ) *`;
  const ch = chapterFromGame((parse(REFUTE_PGN, { startRule: 'games' }) as unknown as ParsedGame[])[0], 0);
  const flush = () => vi.waitFor(() => expect(s().refutation?.pending ?? false).toBe(false));

  afterEach(() => {
    setLessonEngine(null);
    s().reset();
  });

  it('plays the authored refutation under a marked move, with its note', () => {
    s().start(ch, { runs: true, refute: true });
    s().play('f3f4');
    expect(s().phase).toBe('refute');
    expect(s().totalMisses).toBe(1);
    expect(s().message).toMatch(/sniper bishop/);
    expect(s().messageTs).toBe(321);
    const r = s().refutation!;
    expect(r.wrong.san).toBe('f4');
    expect(r.moves.map((m) => m.san)).toEqual(['Bxg2+', 'Kxg2']);
    expect(r.fromEngine).toBe(false);
    expect(r.engineText).toBe('Black wins the queen.');
    expect(s().feedback).toEqual({ kind: 'covered', san: 'f4' });
    s().retry();
    expect(s().phase).toBe('yourMove');
    expect(s().refutation).toBeNull();
    // Back to the position with no answer shown; the copy stays until the next move.
    expect(s().shapes).toEqual([]);
    expect(s().feedback).toEqual({ kind: 'covered', san: 'f4' });
  });

  it('asks the engine about a marked move with no line under it', async () => {
    setLessonEngine({
      analyse: async (fen) => (fen.startsWith('4r1k1/pb3pp1') && fen.includes(' w ') ? { cp: 500, pv: ['c1d1'] } : { cp: 300, pv: ['g5f4', 'g3f4'] }),
    });
    s().start(ch, { runs: true, refute: true });
    s().play('c1f1');
    expect(s().refutation?.pending).toBe(true);
    await flush();
    expect(s().refutation?.fromEngine).toBe(true);
    expect(s().refutation?.moves.map((m) => m.san)).toEqual(['Bf4', 'gxf4']);
    expect(s().totalMisses).toBe(1);
  });

  it('accepts an off-tree move the engine rates as good, without a miss', async () => {
    setLessonEngine({ analyse: async () => ({ cp: 0, pv: [] }) });
    s().start(ch, { runs: true, refute: true });
    s().play('c1e1');
    await vi.waitFor(() => expect(s().refutation?.good).toBe(true));
    expect(s().phase).toBe('refute');
    expect(s().totalMisses).toBe(0);
    expect(s().currentMissed).toBe(false);
    expect(s().feedback).toMatchObject({ kind: 'good', san: 'Re1', main: ch.moves[0].san });
    // The creator's move is played and the lesson goes on.
    s().retry();
    expect(s().path[0].id).toBe(ch.moves[0].id);
    expect(s().totalMisses).toBe(0);
  });

  it('refutes a bad off-tree move with the engine line and a plain sentence', async () => {
    setLessonEngine({
      analyse: async (fen) =>
        fen.includes(' w ') ? { cp: 600, pv: ['c1d1'] } : { cp: 900, pv: ['b7g2', 'h1g2'] },
    });
    s().start(ch, { runs: true, refute: true });
    s().play('g2f2'); // Qf2: walks off, but say the engine hates it
    await flush();
    expect(s().phase).toBe('refute');
    expect(s().totalMisses).toBe(1);
    expect(s().message).toBeNull();
    expect(s().refutation?.engineText).toMatch(/winning chances|wins/);
  });

  it('without an engine, still answers an off-tree miss and counts it', () => {
    s().start(ch, { runs: true, refute: true });
    s().play('c1e1');
    expect(s().phase).toBe('refute');
    expect(s().refutation?.pending).toBe(false);
    expect(s().totalMisses).toBe(1);
  });
});

describe('learnDrillStore lesson mode (counters, hints, replay, tree)', () => {
  // White learner, runs: 1.e4 (main; 1.d4 is the creator's other good move,
  // 1.f3?! is covered and not recommended) e5 2.Nf3 (main) Nc6 3.Bb5; the
  // opponent sideline 1...c5 is its own line, answered by 2.Nf3.
  const LESSON_PGN = `[Event "t"]
1. e4 ( 1. d4 { Fine too. } d5 ) ( 1. f3 $6 { Weakens the king. } e5 ) e5 ( 1... c5 { The Sicilian. } 2. Nf3 ) 2. Nf3 Nc6 3. Bb5 *`;
  const lesson = chapterFromGame((parse(LESSON_PGN, { startRule: 'games' }) as unknown as ParsedGame[])[0], 0);
  const counts = () => decisionCounts(s());
  const finishMain = () => {
    s().play('e2e4');
    vi.advanceTimersByTime(500);
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().play('f1b5');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    s().start(lesson, { runs: true, refute: true });
  });
  afterEach(() => {
    s().reset();
    vi.useRealTimers();
  });

  it('notes never stop play: they stay until your next move', () => {
    finishMain();
    expect(s().nextRun()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(s().phase).toBe('yourMove');
    expect(s().notes.map((n) => n.text)).toEqual(['The Sicilian.']);
    s().play('g1f3');
    expect(s().notes).toEqual([]);
    expect(s().phase).toBe('done');
  });

  it('opens at the place it was left: mid-line, at the next line, or at the start', () => {
    s().start(lesson, { runs: true, refute: true, found: 2 });
    expect(s().path.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(s().phase).toBe('yourMove');
    expect(counts()).toEqual({ todo: 2, missed: 0, correct: 2 });
    // Every move of the main line found: the Sicilian line is next.
    s().start(lesson, { runs: true, refute: true, found: 3 });
    expect(s().runIndex).toBe(1);
    expect(s().path.map((n) => n.san)).toEqual(['e4', 'c5']);
    expect(s().notes.map((n) => n.text)).toEqual(['The Sicilian.']);
    // More than there is (the lesson was edited since): from the top.
    s().start(lesson, { runs: true, refute: true, found: 99 });
    expect(s().path).toHaveLength(0);
    expect(s().phase).toBe('yourMove');
  });

  it('a lesson left halfway reopens on the last note on the way there, never an empty panel (audit 4.5)', () => {
    const pgn = `[Event "t"]
1. e4 e5 { Black mirrors. } 2. Nf3 Nc6 3. Bb5 *`;
    const c = chapterFromGame((parse(pgn, { startRule: 'games' }) as unknown as ParsedGame[])[0], 0);
    s().start(c, { runs: true, refute: true, found: 2 });
    expect(s().path.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(s().notes.map((n) => n.text)).toEqual(['Black mirrors.']);
  });

  it('counts the learner decisions of every line as To do', () => {
    // Main line: e4, Nf3, Bb5. Sicilian line: Nf3.
    expect(s().decisionsTotal).toBe(4);
    expect(counts()).toEqual({ todo: 4, missed: 0, correct: 0 });
  });

  it('a first-try move is Correct; a hint, even the first one, makes it Missed', () => {
    s().play('e2e4');
    expect(counts()).toEqual({ todo: 3, missed: 0, correct: 1 });
    vi.advanceTimersByTime(500);
    s().hint();
    // Missed at once, before the move is found.
    expect(counts()).toEqual({ todo: 2, missed: 1, correct: 1 });
    expect(s().hintLevel).toBe(1);
    expect(s().feedback).toEqual({ kind: 'hint', level: 1 });
    expect(s().shapes).toEqual([{ orig: 'g1', brush: 'yellow' }]);
    s().hint();
    expect(s().feedback).toEqual({ kind: 'hint', level: 2 });
    expect(s().shapes).toEqual([{ orig: 'g1', dest: 'f3', brush: 'yellow' }]);
    s().hint(); // no third level
    expect(s().hintLevel).toBe(2);
    s().play('g1f3');
    expect(counts()).toEqual({ todo: 2, missed: 1, correct: 1 });
  });

  it("the creator's other good move counts: the main move is played and the lesson goes on", () => {
    s().play('d2d4');
    expect(s().phase).toBe('refute');
    expect(s().refutation?.good).toBe(true);
    expect(s().feedback).toEqual({ kind: 'good', san: 'd4', main: 'e4' });
    expect(s().message).toBe('Fine too.');
    s().retry();
    expect(s().path.map((n) => n.san)).toEqual(['e4']);
    expect(counts()).toEqual({ todo: 3, missed: 0, correct: 1 });
  });

  it('a covered move counts as Missed; two misses go back to the position without the answer', () => {
    s().play('f2f3');
    expect(s().feedback).toEqual({ kind: 'covered', san: 'f3' });
    s().retry();
    s().play('f2f3');
    s().retry();
    expect(s().phase).toBe('yourMove');
    expect(s().shapes).toEqual([]);
    expect(s().aside).toBeNull();
    s().play('e2e4');
    expect(counts()).toEqual({ todo: 3, missed: 1, correct: 0 });
  });

  it('the third miss gives the answer: an arrow, then the move plays and counts as missed', () => {
    s().play('f2f3');
    s().retry();
    s().play('f2f3');
    s().retry();
    s().play('f2f3');
    // The third miss says so: no "Try again".
    expect(s().feedback).toEqual({ kind: 'covered', san: 'f3', last: true });
    s().retry();
    expect(s().phase).toBe('answer');
    expect(s().feedback).toEqual({ kind: 'answer', san: 'e4' });
    expect(s().shapes).toEqual([{ orig: 'e2', dest: 'e4', brush: 'green' }]);
    expect(s().path).toHaveLength(0);
    // The board isn't yours while the answer shows.
    s().play('d2d4');
    expect(s().phase).toBe('answer');
    vi.advanceTimersByTime(1200);
    expect(s().path.map((n) => n.san)).toEqual(['e4']);
    expect(counts()).toEqual({ todo: 3, missed: 1, correct: 0 });
    vi.advanceTimersByTime(500);
    expect(s().phase).toBe('yourMove');
    expect(s().missesHere).toBe(0);
    // The answered decision is one to replay.
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().play('f1b5');
    s().nextRun();
    vi.advanceTimersByTime(2000);
    s().next();
    s().play('g1f3');
    expect(s().phase).toBe('done');
    expect(missedToReplay(s()).map((p) => p.length)).toEqual([0]);
  });

  it('a good-too move after a miss stays a miss', () => {
    s().play('f2f3');
    s().retry();
    s().play('d2d4');
    s().retry();
    expect(s().path.map((n) => n.san)).toEqual(['e4']);
    expect(counts()).toEqual({ todo: 3, missed: 1, correct: 0 });
  });

  it('a replay gives the answer after three misses too', () => {
    s().play('e2e4');
    vi.advanceTimersByTime(500);
    s().hint();
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().play('f1b5');
    s().nextRun();
    vi.advanceTimersByTime(2000);
    s().next();
    s().play('g1f3');
    expect(s().replayMissed()).toBe(true);
    for (let i = 0; i < 3; i++) {
      s().play('b1c3');
      s().retry();
    }
    expect(s().phase).toBe('answer');
    expect(s().feedback).toEqual({ kind: 'answer', san: 'Nf3' });
    vi.advanceTimersByTime(1200 + 700);
    expect(s().phase).toBe('done');
    expect(counts()).toEqual({ todo: 0, missed: 1, correct: 0 });
  });

  it('reveals a move only once played, and its alternatives once it is found', () => {
    expect(s().revealed.size).toBe(0);
    const [e4, d4, f3] = lesson.moves;
    s().play('e2e4');
    expect(s().revealed.has(e4.id)).toBe(true);
    // The creator's other lines under 1.e4, with their continuations.
    expect(s().revealed.has(d4.id)).toBe(true);
    expect(s().revealed.has(d4.children[0].id)).toBe(true);
    expect(s().revealed.has(f3.id)).toBe(true);
    vi.advanceTimersByTime(500);
    const [e5, c5] = e4.children;
    expect(s().revealed.has(e5.id)).toBe(true);
    // 1...c5 is a line still to come: hidden until it starts.
    expect(s().revealed.has(c5.id)).toBe(false);
    expect(s().revealed.has(e5.children[0].id)).toBe(false); // 2.Nf3 not found yet
    finishMain();
    expect(s().nextRun()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(s().revealed.has(c5.id)).toBe(true);
  });

  it('replays just the missed decisions, then counts the replay', () => {
    s().play('f2f3'); // miss on 1.e4
    s().retry();
    s().play('e2e4');
    vi.advanceTimersByTime(500);
    s().play('g1f3');
    vi.advanceTimersByTime(500);
    s().hint(); // miss on 3.Bb5
    s().play('f1b5');
    s().nextRun();
    vi.advanceTimersByTime(2000);
    s().next(); // the Sicilian note
    s().play('g1f3');
    expect(s().phase).toBe('done');
    expect(decisionCounts(s())).toEqual({ todo: 0, missed: 2, correct: 2 });
    // The whole chapter shows in the tree at the end.
    expect(s().revealed.size).toBeGreaterThanOrEqual(9);

    expect(s().replayMissed()).toBe(true);
    expect(s().phase).toBe('yourMove');
    expect(s().path).toHaveLength(0); // the 1.e4 decision
    expect(counts()).toEqual({ todo: 2, missed: 0, correct: 0 });
    s().play('e2e4');
    expect(counts()).toEqual({ todo: 1, missed: 0, correct: 1 });
    vi.advanceTimersByTime(700);
    expect(s().phase).toBe('yourMove');
    expect(s().path.map((n) => n.san)).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    s().hint();
    s().play('f1b5');
    vi.advanceTimersByTime(700);
    expect(s().phase).toBe('done');
    expect(counts()).toEqual({ todo: 0, missed: 1, correct: 1 });
    // Again: only the one still missed.
    expect(s().replayMissed()).toBe(true);
    expect(counts()).toEqual({ todo: 1, missed: 0, correct: 0 });
  });

  it('nothing to replay after a clean chapter', () => {
    finishMain();
    s().nextRun();
    vi.advanceTimersByTime(2000);
    s().next();
    s().play('g1f3');
    expect(s().phase).toBe('done');
    expect(s().replayMissed()).toBe(false);
  });
});

describe('a note never gives the move away', () => {
  it('drops only the sentences that name it', () => {
    expect(withoutMove('The king is stuck. Now Nxd2 wins it.', 'Nxd2+')).toBe('The king is stuck.');
    expect(withoutMove('Bd2 is the main line.', 'd2')).toBe('Bd2 is the main line.');
    expect(withoutMove('White goes e4.', 'e4')).toBe('');
  });

  it('holds the sentence back until the move is played, then shows all of it', () => {
    vi.useFakeTimers();
    const ch = chapterFromGame(
      (parse('[Event "t"]\n{ [%ts 0:05] Take the centre. I always go e4. }\n1. e4 e5 2. Nf3 *', { startRule: 'games' }) as unknown as ParsedGame[])[0],
      0,
    );
    s().start(ch, { runs: true, refute: true });
    vi.runOnlyPendingTimers();
    expect(s().phase).toBe('yourMove');
    expect(s().notes.map((n) => n.text)).toEqual(['Take the centre.']);
    s().play('e2e4');
    expect(s().notes.map((n) => n.text)).toContain('Take the centre. I always go e4.');
    s().reset();
    vi.useRealTimers();
  });
});

describe('learnDrillStore mates the lesson did not write down', () => {
  // White learner, K+Q v K: the lesson plays 1.Qb7 Kf8 2.Qf7#. 1.Qa8# and
  // 1.Qg7# mate at once; 1.Qe7 mates in 2 like 1.Qb7.
  const MATE_PGN = `[Event "t"]
[SetUp "1"]
[FEN "6k1/Q7/6K1/8/8/8/8/8 w - - 0 1"]
1. Qb7 Kf8 2. Qf7# *`;
  const MATE1_PGN = `[Event "t"]
[SetUp "1"]
[FEN "6k1/Q7/6K1/8/8/8/8/8 w - - 0 1"]
1. Qg7# *`;
  const parseCh = (pgn: string) => chapterFromGame((parse(pgn, { startRule: 'games' }) as unknown as ParsedGame[])[0], 0);
  /** Mate in 2 from the start; after 1.Qb7 Black is mated in 1; after 1.Qe7 as given. */
  const engine = (afterQe7: number) => ({
    analyse: async (fen: string) =>
      fen.startsWith('6k1/Q7/') ? { cp: 9998, pv: [] } : fen.startsWith('6k1/1Q6/') ? { cp: -9999, pv: [] } : { cp: afterQe7, pv: [] },
  });

  afterEach(() => {
    setLessonEngine(null);
    s().reset();
  });

  it('keeps an unwritten mate in one on the board as the learner\u2019s own move', () => {
    s().start(parseCh(MATE1_PGN), { runs: true, refute: true });
    s().play('a7a8');
    expect(s().phase).toBe('done');
    expect(s().path.at(-1)?.san).toBe('Qa8#');
    expect(s().totalMisses).toBe(0);
    expect(s().decisionLog.map((d) => d.result)).toEqual(['ok']);
  });

  it('says so when an off-tree move mates as fast as the lesson\u2019s, then plays the lesson\u2019s move', async () => {
    setLessonEngine(engine(-9999));
    s().start(parseCh(MATE_PGN), { runs: true, refute: true });
    s().play('a7e7');
    await vi.waitFor(() => expect(s().refutation?.good).toBe(true));
    expect(s().feedback).toEqual({ kind: 'good', san: 'Qe7', main: 'Qb7', mateIn: 2 });
    expect(s().totalMisses).toBe(0);
    s().retry();
    expect(s().path[0].san).toBe('Qb7');
  });

  it('a slower mate is good too, without the mate wording', async () => {
    setLessonEngine(engine(-9998));
    s().start(parseCh(MATE_PGN), { runs: true, refute: true });
    s().play('a7e7');
    await vi.waitFor(() => expect(s().refutation?.good).toBe(true));
    expect(s().feedback).toEqual({ kind: 'good', san: 'Qe7', main: 'Qb7' });
  });
});
