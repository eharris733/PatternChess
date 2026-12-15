import { describe, expect, it } from 'vitest';
import { formatClock, isFillerNote, matchNote, noteSquares, parseClock, quoteMatch, spokenSan, uncoveredBoardTalk, type TranscriptSegment } from './transcriptMatch';

const segs: TranscriptSegment[] = [
  { start: 100, end: 108, text: 'after D takes e4 white captures now black once again can' },
  { start: 108, end: 116, text: 'branch out but the main move is Bishop to F 5 challenging the knight' },
  { start: 300, end: 308, text: 'the pawn structure tells you the plan so learn it well' },
];

describe('transcriptMatch', () => {
  it('parses and formats clocks', () => {
    expect(parseClock('2:46')).toBe(166);
    expect(parseClock('1:02:03')).toBe(3723);
    expect(parseClock('90')).toBe(90);
    expect(formatClock(166)).toBe('2:46');
    expect(formatClock(3723)).toBe('1:02:03');
  });

  it('finds squares in prose and SAN', () => {
    expect(noteSquares('After 3...dxe4 4.Nxe4 Bf5 the bishop eyes c2.').sort()).toEqual(['c2', 'e4', 'f5']);
  });

  it('passes a note whose square is spoken nearby, including "F 5"', () => {
    const m = matchNote('4...Bf5 hits the knight.', 110, segs);
    expect(m.ok).toBe(true);
    expect(m.matched).toContain('f5');
  });

  it('fails a note whose squares are not spoken near its timestamp', () => {
    expect(matchNote('Now 5.h4 threatens h5.', 110, segs).ok).toBe(false);
    // Right words, wrong moment.
    expect(matchNote('4...Bf5 hits the knight.', 600, segs).ok).toBe(false);
  });

  it('matches square-free notes on content words', () => {
    expect(matchNote('The structure tells you the plan.', 302, segs).ok).toBe(true);
    expect(matchNote('Develop quickly and castle early.', 302, segs).ok).toBe(false);
  });
});

describe('isFillerNote', () => {
  it('flags notes that only name the move', () => {
    for (const n of ['Knight to f3.', '...Ke7.', 'White castles.', 'The bishop retreats to h7.', 'Black takes on d4.', 'The most common continuation.']) {
      expect(isFillerNote(n), n).toBe(true);
    }
  });
  it('keeps notes that say why', () => {
    for (const n of ['Pinning the knight to the king.', 'Take it. Draw.', 'h4 threatens to trap the bishop with h5.', 'Black takes on d4, opening the c-file.']) {
      expect(isFillerNote(n), n).toBe(false);
    }
  });
});

describe('uncoveredBoardTalk', () => {
  const line = (start: number, text: string): TranscriptSegment => ({ start, end: start + 4, text });
  const segs = [
    line(10, 'welcome back, today we talk about pins'),
    line(40, 'here white plays e4, black answers e 5 and the knight on f3 comes out'),
    line(200, 'next position: the bishop on b5 pins the knight on c6 to the king on e8'),
    line(215, 'so d4 hits it again'),
    line(400, 'the rook goes to d1, and later a 7'),
  ];
  const clip = { start: 0, end: 500 };

  it('flags board talk with no lesson moment nearby', () => {
    const gaps = uncoveredBoardTalk(segs, [35], clip);
    expect(gaps.map((g) => [g.from, g.to])).toEqual([[200, 215]]);
    expect(gaps[0].squares).toEqual(expect.arrayContaining(['b5', 'c6', 'e8', 'd4']));
  });

  it('is covered by a moment shortly after, or up to a minute before', () => {
    expect(uncoveredBoardTalk(segs, [35, 210], clip)).toEqual([]);
    expect(uncoveredBoardTalk(segs, [35, 160], clip)).toEqual([]);
    expect(uncoveredBoardTalk(segs, [35, 130], clip)).toHaveLength(1);
  });

  it('ignores a passing mention, talk outside the clip, and waived stretches', () => {
    // 400: two squares only.
    expect(uncoveredBoardTalk(segs, [35], { start: 0, end: 100 })).toEqual([]);
    expect(uncoveredBoardTalk(segs, [35], clip, {}, [{ from: 190, to: 220 }])).toEqual([]);
    expect(uncoveredBoardTalk(segs, [], { start: 300, end: null })).toEqual([]);
  });
});

describe('quoteMatch', () => {
  // From Dr. Can's "Stop hanging pieces" transcript (auto captions).
  const can: TranscriptSegment[] = [
    { start: 304, end: 312, text: 'safe and occupies the open file. White is winning in this position. What was wrong with the move F4? Looks like a multi-purpose move, right?' },
    { start: 312, end: 321, text: 'I attack your bishop with tempo. Then maybe I can move my rook and so on and so on. What you\'re missing again is the lurking bishop, fianto' },
    { start: 321, end: 329, text: 'bishop, sniper bishop on B7. And you\'re missing this alignment between the bishop and your queen on G2. Another board' },
    { start: 236, end: 244, text: 'mate, right? It also looks like a mate to me at first sight until you see the sniper bishop on B1. Also, most beginners, they' },
    { start: 244, end: 252, text: 'vision exercise as well to enlarge your vision. Zoom out, look at the entire board before making your moves. Queen takes G6.' },
  ];

  it('reads SAN as speech', () => {
    expect(spokenSan('1. Qxg6+ Bxg6 2. exd5 O-O')).toMatch(/queen g6 +bishop g6 +e d5 +castles/);
    expect(spokenSan('1...Rd1')).toContain('rook d1');
  });

  it('passes a verbatim quote', () => {
    const m = quoteMatch('What you\'re missing again is the lurking bishop, sniper bishop on b7.', 312, can);
    expect(m.ok).toBe(true);
    expect(m.score).toBeGreaterThan(0.95);
  });

  it('passes a trimmed quote with a cut, a fixed mis-hearing and an insertion', () => {
    const m = quoteMatch(
      'Looks like a multi-purpose move… What you\'re missing is the lurking bishop, the fianchetto bishop on b7, and this alignment between [it] and your queen on g2.',
      305,
      can,
    );
    expect(m.ok).toBe(true);
    expect(m.inserted).toBe(1);
  });

  it('reads a spelled-out square as the square', () => {
    const john: TranscriptSegment[] = [{ start: 717, end: 725, text: 'rook e four check would not be a bad move too' }];
    expect(quoteMatch('Re4 check would not be a bad move too.', 717, john).score).toBe(1);
  });

  it('passes SAN against spoken moves', () => {
    expect(quoteMatch('Zoom out, look at the entire board before making your moves. Qxg6.', 244, can).ok).toBe(true);
  });

  it('fails a third-person paraphrase', () => {
    const m = quoteMatch(
      'Can points out that f4 looks multi-purpose, but it opens the long diagonal for the b7 bishop, so the queen on g2 falls.',
      305,
      can,
    );
    expect(m.ok).toBe(false);
    expect(m.unmatched).toContain('points');
  });

  it('fails a note padded with too many inserted words', () => {
    const m = quoteMatch('[Here White has a queen for two bishops and should keep the rook safe] Zoom out, look at the entire board.', 244, can);
    expect(m.ok).toBe(false);
  });
});
