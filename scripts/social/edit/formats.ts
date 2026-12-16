// The breakout formats that aren't opening traps (tools/shorts-outliers playbook),
// with our own positions, words and drawings:
//   puzzle     a still board, "Find mate in 1", no answer ("2000+ can solve it" 1.0M, "Can you find it ?" 786K)
//   story      the losing king talks while the won game is thrown away ("You stalemated it" 2.1M, 792× its channel)
//   scorecard  a terrible game report with one good number ("At least I got a brilliant move" 4.8M)
// and, on the trap renderer (render.ts), two Edits from a set position:
//   windmill   one piece eats the board ("When the Knight Takes the Whole Kingdom" 1.2M, 332×)
//   only move  the obvious move fails, rewind, the only move wins ("Can You Stop This Pawn?" 566K, 112×)
// Silent like the edits: the sound is added in the app.

// Data only, no packages: schedule.ts runs in CI without an install. The
// drawing is in painters.ts.

import { EDITS, type Clip, type Edit, type Sound } from './videos.ts';

export interface Puzzle extends Clip {
  kind: 'puzzle';
  fen: string;
  /** Header lines; *word* is gold. */
  header: [string, string];
  /** Squares of the last move, shaded. */
  last?: [string, string];
  seconds: number;
  /** The only mating move (checked in the tests, never shown). */
  answer: string;
}

export interface Story extends Clip {
  kind: 'story';
  fen: string;
  moves: { san: string; beat: number }[];
  /** What the black king says, from a beat on; *word* is gold. */
  lines: { beat: number; text: string; mood: 'scared' | 'stunned' | 'smug' }[];
  /** Beat the board dims at. */
  dimBeat: number;
  endBeat: number;
}

export interface Scorecard extends Clip {
  kind: 'scorecard';
  title: string;
  players: [string, string];
  /** The first row is the one good number the arrow points at. */
  rows: { label: string; mine: string; theirs: string; tone: 'good' | 'bad' | 'plain' }[];
  endBeat: number;
}

export type Format = Puzzle | Story | Scorecard;

const AURA: Sound = { name: 'Aura Farming · Mustafa Saboori', bpm: 110.51, firstBeat: 0.035, ref: '4xxVb2dFeYA', proof: 'the same kind of puzzle, "2000+ can solve it" (1.0M views), and two more' };
const ET: Sound = { name: 'E.T. · Toy-Box', bpm: 140.15, firstBeat: 0.319, ref: 'iUJhhfBUh-0', proof: '7 chess Shorts this month, 9.0M views together' };
const SKYFALL: Sound = { name: 'Skyfall · Adele', bpm: 123.9, firstBeat: 0.183, ref: 'RZGe_oSC_3M', proof: 'the video this format comes from, "When the Knight Takes the Whole Kingdom" (1.2M views)' };
const STRESS: Sound = { name: 'Stress Relief · late night drive home', bpm: 96.6, firstBeat: 0.035, ref: 'W36X9Fq_r14', proof: '3 chess edits this month, 3.9M views together' };
const ORDINARY: Sound = { name: 'My Ordinary Life (Sped Up) · 10X', bpm: 116.2, firstBeat: 0.116, ref: 'sOQtW6coSiQ', proof: 'the video this format comes from, "At least I got a brilliant move" (4.8M views)' };

const PUZZLE_PITCH = 'PatternChess finds the mates and blunders you missed in your own Lichess and Chess.com games and drills them until you see them every time.';
const PUZZLE_TAGS: [string, string, string] = ['chesstactics', 'checkmate', 'chessgame'];

export const FORMATS: Format[] = [
  {
    kind: 'puzzle',
    id: 'f1-in-check',
    sound: AURA,
    fen: '2r5/6R1/7p/3NPp2/1n4K1/7Q/8/6k1 w - - 0 1',
    header: ['You\'re in check. Find *mate* in 1', '(white to move)'],
    last: ['f6', 'f5'],
    seconds: 10,
    answer: 'Kf3#',
    post: {
      hook: '5 checks, only one is mate 🧠',
      story: 'White is in check from the f5 pawn and has mate in 1. Five king moves give check. Only one ends the game.',
      tag: 'chesspuzzle',
      tags: PUZZLE_TAGS,
      pitch: PUZZLE_PITCH,
      ask: 'Which square? Answer in the comments.',
      pin: 'Answer: 1.Kf3#. The king steps off the g-file so the g7 rook gives check, and from f3 it takes f2 away. After every other check Black escapes with Kf2.',
    },
  },
  {
    kind: 'puzzle',
    id: 'f2-bodyguards',
    sound: AURA,
    fen: 'nqqqrnbr/pppknppp/rrpnqrnn/pppnnpnr/N5N1/8/6K1/8 w - - 0 1',
    header: ['31 bodyguards. *Mate* in 1', '(white to move)'],
    seconds: 10,
    answer: 'Nxc5#',
    post: {
      hook: '31 bodyguards and it\'s still mate in 1 💀',
      story: 'The black king has 31 bodyguards. White has two knights. There is a mate in 1, and only one.',
      tag: 'chesspuzzle',
      tags: PUZZLE_TAGS,
      pitch: PUZZLE_PITCH,
      ask: 'Can you find it?',
      pin: 'Answer: 1.Nxc5#. The king is boxed in by its own army, and none of the 31 can take the knight on c5. The other three knight checks all get captured.',
    },
  },
  {
    kind: 'story',
    id: 'f3-stalemate',
    sound: STRESS,
    fen: 'k7/8/8/8/8/8/2Q2R1Q/3K2QR w - - 0 1',
    moves: [{ san: 'Qc8+', beat: 2 }, { san: 'Ka7', beat: 7 }, { san: 'Qc6', beat: 12 }],
    lines: [
      { beat: 0, text: '3 queens. 2 rooks. tell my pawns I *loved* them', mood: 'scared' },
      { beat: 7, text: 'one square left. *one.*', mood: 'scared' },
      { beat: 12.5, text: 'wait.', mood: 'stunned' },
      { beat: 15, text: 'he had *15* ways to checkmate me', mood: 'stunned' },
      { beat: 20, text: 'and he picked *stalemate* 😎', mood: 'smug' },
    ],
    dimBeat: 12.5,
    endBeat: 27,
    post: {
      hook: '15 ways to checkmate. He chose stalemate 😭',
      story: 'Three queens, two rooks, 15 different mates in 1 on the board, and he played the one queen move that leaves the king with no squares and no check. Draw.',
      tag: 'stalemate',
      tags: ['chessmemes', 'checkmate', 'chessgame'],
      pitch: 'PatternChess finds the won games you threw away on Lichess and Chess.com and drills those positions until you finish them.',
      ask: 'Have you ever done this?',
    },
  },
  {
    kind: 'scorecard',
    id: 'f6-scorecard',
    sound: ORDINARY,
    title: 'GAME REPORT',
    players: ['me', 'him'],
    rows: [
      { label: 'Brilliant moves', mine: '1', theirs: '388', tone: 'good' },
      { label: 'Queens hung', mine: '14', theirs: '0', tone: 'bad' },
      { label: 'Bishops I didn\'t see', mine: '96', theirs: '0', tone: 'bad' },
      { label: 'Moves played in panic', mine: '412', theirs: '0', tone: 'bad' },
      { label: 'Mouse slips (allegedly)', mine: '27', theirs: '0', tone: 'bad' },
      { label: 'Same blunder again', mine: '1,847', theirs: '0', tone: 'bad' },
      { label: 'Accuracy', mine: '2.3%', theirs: '99.8%', tone: 'plain' },
      { label: 'Played like a', mine: '100', theirs: '3100', tone: 'plain' },
    ],
    endBeat: 20,
    post: {
      hook: 'nobody talk to me about the other 2,396 moves 😌',
      story: 'One brilliant move. We don\'t discuss the rest of the report.',
      tag: 'chessmemes',
      tags: ['brilliantmove', 'chessgame', 'chessplayer'],
      pitch: 'If "same blunder again" is the row that hurts, PatternChess finds the mistakes you keep repeating in your own Lichess and Chess.com games and drills them until they stop.',
      ask: 'What\'s your worst row?',
    },
  },
];

const m = (line: string, beats: Record<number, number> = {}) =>
  line.split(' ').map((san, i) => (beats[i] !== undefined ? { san, beats: beats[i] } : { san }));

// A real game from 1925 (Moscow), from 25.Bf6!!: the queen is given up, then the
// rook takes everything with check, bishop and rook in turns.
const windmill: Edit = {
  id: 'f4-windmill',
  sound: SKYFALL,
  orientation: 'white',
  fen: 'r3rnk1/pb3pp1/3pp2p/1q4BQ/1P1P4/4N1R1/P4PPP/4R1K1 w - - 4 25',
  quote: '"take my *queen*. i\'ll take everything 🌪️"',
  quoteEndBeat: 5.6,
  startBeat: 6,
  beatsPerMove: 1,
  //        0   1    2     3   4     5   6    7   8     9   10   11  12   13  14
  moves: m('Bf6 Qxh5 Rxg7+ Kh8 Rxf7+ Kg8 Rg7+ Kh8 Rxb7+ Kg8 Rg7+ Kh8 Rg5+ Kh7 Rxh5', { 0: 5, 1: 3, 2: 2, 3: 2, 4: 2, 8: 2, 12: 2, 13: 2 }),
  trail: [2, 4, 8, 14],
  labels: [
    { ply: 0, at: 'f6', text: 'queen sac', beats: 5 },
    { ply: 1, at: 'h5', text: 'free queen?', beats: 3 },
    { ply: 2, at: 'g7', text: 'check', beats: 2 },
    { ply: 4, at: 'f7', text: 'check', beats: 2 },
    { ply: 6, at: 'g7', text: 'check', beats: 1 },
    { ply: 8, at: 'b7', text: 'check', beats: 2 },
    { ply: 10, at: 'g7', text: 'check', beats: 1 },
    { ply: 12, at: 'g5', text: 'check', beats: 2 },
    { ply: 14, at: 'h5', text: 'queen back', beats: 6 },
  ],
  arrows: [
    { ply: 0, from: 'g3', to: 'g7', color: 'red', beats: 5 },
    { ply: 3, from: 'f6', to: 'h8', color: 'red', beats: 2 },
    { ply: 13, from: 'g5', to: 'h5', color: 'red', beats: 2 },
  ],
  badges: [
    { ply: 0, at: 'f6', kind: '!!', beats: 5 },
    { ply: 14, at: 'h5', kind: '!!' },
  ],
  cutaways: [{ ply: 0, beats: 4 }],
  focus: [{ ply: 14, at: 'f5', beats: 6, scale: 1.2 }],
  cutEvery: 2,
  seed: 3,
  holdBeats: 6,
  post: {
    hook: 'He gave up his queen and the rook ate everything 🌪️',
    story: 'The windmill, from a real game in 1925: 25.Bf6!! Qxh5 26.Rxg7+ and the rook takes g7, f7 and b7 with check, then comes back for the queen.',
    tag: 'windmill',
    tags: ['chesstactics', 'brilliantmove', 'chessgame'],
    pitch: 'PatternChess finds the tactics you missed in your own Lichess and Chess.com games and drills them until you see them at the board.',
    ask: 'Would you have seen it coming?',
  },
};

// The Saavedra position (1895), from its last choice: a queen is stalemate, a rook wins.
const onlyMove: Edit = {
  id: 'f5-only-move',
  sound: ET,
  orientation: 'white',
  fen: '8/2P5/8/8/3r4/8/2K5/k7 w - - 0 1',
  quote: '"just make a *queen* 👑"',
  quoteEndBeat: 5.5,
  startBeat: 6,
  beatsPerMove: 3,
  //  c8=Q  Rc4+  Qxc4 (stalemate)  ⟲  c8=R!!  Ra4  Kb3
  moves: [
    { san: 'c8=Q', beats: 4 }, { san: 'Rc4+', beats: 3 }, { san: 'Qxc4', beats: 10 },
    { san: 'c8=R', beats: 7, rewind: 3 }, { san: 'Ra4', beats: 4 }, { san: 'Kb3' },
  ],
  labels: [
    { ply: 0, at: 'c8', text: 'new queen', beats: 4 },
    { ply: 1, at: 'c4', text: 'free rook?', beats: 3 },
    { ply: 2, at: 'c4', text: 'stalemate. draw', beats: 7 },
    { ply: 3, at: 'c8', text: 'make a ROOK', beats: 6 },
    { ply: 4, at: 'a4', text: 'blocks the a-file', beats: 4 },
    { ply: 5, at: 'b3', text: 'mate or the rook', beats: 9 },
  ],
  arrows: [
    { ply: 3, from: 'c8', to: 'a8', color: 'red', beats: 7 },
    { ply: 5, from: 'c8', to: 'c1', color: 'red', beats: 9 },
    { ply: 5, from: 'b3', to: 'a4', color: 'yellow', beats: 9 },
  ],
  badges: [
    { ply: 2, at: 'c4', kind: '??', beats: 7 },
    { ply: 2, at: 'a1', kind: '½', beats: 7 },
    { ply: 3, at: 'c8', kind: '!!', beats: 7 },
    { ply: 5, at: 'b3', kind: '!!' },
  ],
  cutaways: [{ ply: 3, beats: 5 }],
  focus: [{ ply: 2, at: 'c3', beats: 7, scale: 1.25 }, { ply: 5, at: 'c4', beats: 7, scale: 1.15 }],
  cutEvery: 1,
  seed: 5,
  holdBeats: 7,
  post: {
    hook: 'Never make a queen here 💀',
    story: 'The most famous underpromotion in chess: 1.c8=Q? Rc4+! 2.Qxc4 is stalemate. 1.c8=R!! Ra4 2.Kb3 threatens Rc1# and the rook, and White wins.',
    tag: 'endgame',
    tags: ['chesspuzzle', 'chesstactics', 'chessgame'],
    pitch: 'PatternChess finds the won endgames you let slip on Lichess and Chess.com and has you play them out until you win them.',
    ask: 'Would you have made a queen?',
  },
};

export const SET_POSITION_EDITS: Edit[] = [windmill, onlyMove];

/** Everything that can be scheduled: trap edits and the other formats. */
export const CLIPS: (Edit | Format)[] = [...EDITS, ...SET_POSITION_EDITS, ...FORMATS];

/** The words on screen, for the review page. */
export function onScreen(e: Edit | Format): string {
  const s = !('kind' in e) ? e.quote : e.kind === 'puzzle' ? e.header.join(' ') : e.kind === 'story' ? e.lines.map((l) => l.text).join(' / ') : `${e.title}: ${e.rows.map((r) => `${r.label} ${r.mine}`).join(', ')}`;
  return s.replace(/\*/g, '');
}
