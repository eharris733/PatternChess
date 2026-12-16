// Chess edits (render.ts). Each one copies the structure of the chess Shorts that
// broke out (Chessy "GENIUS TRAP" 5M, "Would you?" 2.6M, "Cheat code opening"
// 1.9M): told from the winner's side, a quoted taunt on screen from frame one,
// moves on the beat, labels on the key moves, mate with a skull. The sound is
// picked in the app when posting; `sound` names it and gives its beat grid
// (beats.ts on a clip of it). Every line is checked with chess.js + Stockfish.

export type Badge = '??' | '!!' | '#' | 'skull' | '½';

/** A trending sound: its name in the apps, the viral chess Short it comes from, and its beat grid. */
export interface Sound {
  name: string;
  /** Beat grid measured with beats.ts on `ref`'s audio. */
  bpm: number;
  firstBeat: number;
  /** The most-viewed chess Short using it: YouTube's "Use this sound" source, and the preview audio. */
  ref: string;
  /** Why it was picked, shown in the posting note. */
  proof: string;
}

/** The words of the posts; posts.ts adds the pitch, the hashtags and the sound note. */
export interface PostCopy {
  /** First line on every platform and the YouTube title stem. */
  hook: string;
  /** The trap in one or two sentences, with the moves. */
  story: string;
  /** The opening's (or theme's) hashtag, without '#'. */
  tag: string;
  /** Replaces the trap pitch, the closing question and the hashtags after `tag` (formats other than traps). */
  pitch?: string;
  ask?: string;
  tags?: [string, string, string];
  /** A comment to post and pin: the answer of a puzzle that has none in the video. */
  pin?: string;
}

/** What posting needs, whatever the format. */
export interface Clip {
  id: string;
  sound: Sound;
  post: PostCopy;
}

export interface Edit {
  id: string;
  /** Trending sound to add in the app, and its beat grid (first beat, tempo). */
  sound: Sound;
  orientation: 'white' | 'black';
  /** Board colours; default 'brand' (PatternChess cream + gold). */
  palette?: 'brand' | 'pink' | 'ice' | 'mint';
  /** The quoted taunt; *word* is the coloured keyword. One word per half beat. */
  quote: string;
  quoteBeatsPerWord?: number;
  /** Beat of the quote's second word (the first is on screen from frame one). */
  quoteStartBeat?: number;
  /** Beat at which the quote leaves. */
  quoteEndBeat: number;
  /** Beat of the first move. */
  startBeat: number;
  /** Default beats between moves. */
  beatsPerMove: number;
  /** Moves; `beats` = beats until the next move. */
  moves: { san: string; beats?: number; rewind?: number }[];
  /** Start position; default the opening one. A move's `rewind` puts this position back that many beats before it. */
  fen?: string;
  /** Plies whose square stays lit, in turning colours, with the pieces taken there lined up above the board. */
  trail?: number[];
  labels?: { ply: number; at: string; text: string; beats?: number }[];
  arrows?: { ply: number; from: string; to: string; color?: 'red' | 'yellow' | 'teal'; beats?: number }[];
  badges?: { ply: number; at: string; kind: Badge; beats?: number }[];
  glows?: { ply: number; squares: string[]; color?: 'red' | 'teal'; beats?: number }[];
  /** Camera pushes in on a square for a few beats. */
  focus?: { ply: number; at: string; beats?: number; scale?: number }[];
  /** Cuts to a real 3D shot (scene3d.ts) when a ply lands: the brilliant, or the mate (glowColor red). */
  cutaways?: { ply: number; beats: number; delayBeats?: number; focus?: string; glow?: string; glowColor?: 'teal' | 'red'; rings?: string[]; orbit?: number }[];
  /** The camera changes angle every N moves. */
  cutEvery?: number;
  seed?: number;
  holdBeats?: number;
  post: PostCopy;
}

/** Beat grids from beats.ts on the reference clips (bpm to 0.1, first beat to the ms). */
const GODS_PLAN: Sound = { name: "God's Plan · Drake", bpm: 131.9, firstBeat: 0.009, ref: 'fHriZt4yMhY', proof: 'Chessy\'s "GENIUS TRAP" (5.0M views) and two more of their 1.9M+ edits' };
const WHOS_LOVIN: Sound = { name: "Who's Lovin' You (neverbadagain Hoodtrap Remix) · Jackson 5", bpm: 81, firstBeat: 0.395, ref: 'wxkk_GGUrn4', proof: '"Bro Thought It Was Free" (3.1M views) and "development is better" (4.5M)' };
const TAKA: Sound = { name: 'TAKA LA DENTRO · SEKIMANE, shonci & Mc Gw', bpm: 89.1, firstBeat: 0.058, ref: 'FJgWd_VQrJ8', proof: '"Insane Queen Sac" (2.3M views)' };
const AURA: Sound = { name: 'Aura Farming · Mustafa Saboori', bpm: 110.51, firstBeat: 0.035, ref: '4xxVb2dFeYA', proof: '3 chess trap edits this month, the top one 1.0M views' };
const WHAT_IVE_DONE: Sound = { name: "What I've Done · Linkin Park", bpm: 120.19, firstBeat: 0.313, ref: '12EBouhpYXU', proof: '"Bro thought it\'s a checkmate" (4.0M views, posted twice)' };
const ORDINARY: Sound = { name: 'My Ordinary Life (Sped Up) · 10X', bpm: 116.2, firstBeat: 0.116, ref: 'sOQtW6coSiQ', proof: 'the top chess sound this month: 8 viral edits on 5 channels, 8.9M views' };

const m = (line: string, beats: Record<number, number> = {}) =>
  line.split(' ').map((san, i) => (beats[i] !== undefined ? { san, beats: beats[i] } : { san }));

// 1. Stafford Gambit, from Black's side: the "free queen" is the trap.
//    1.e4 e5 2.Nf3 Nf6 3.Nxe5 Nc6 4.Nxc6 dxc6 5.d3 Bc5 6.Bg5?? Nxe4! 7.Bxd8 Bxf2+ 8.Ke2 Bg4#
const stafford: Edit = {
  id: 'e1-stafford',
  sound: GODS_PLAN,
  orientation: 'black',
  quote: '"you hung your *queen* 🤡"',
  quoteEndBeat: 10,
  startBeat: 2,
  beatsPerMove: 1,
  //            0  1  2   3   4    5   6    7    8  9   10  11   12   13    14  15
  moves: m('e4 e5 Nf3 Nf6 Nxe5 Nc6 Nxc6 dxc6 d3 Bc5 Bg5 Nxe4 Bxd8 Bxf2+ Ke2 Bg4#', { 4: 2, 7: 2, 9: 2, 10: 3, 11: 3, 12: 2 }),
  labels: [
    { ply: 4, at: 'e5', text: 'free pawn' },
    { ply: 10, at: 'g5', text: 'pinned', beats: 3 },
    { ply: 11, at: 'e4', text: 'queen sac', beats: 3 },
    { ply: 12, at: 'd8', text: 'free queen' },
    { ply: 15, at: 'g4', text: 'checkmate', beats: 5 },
  ],
  arrows: [
    { ply: 10, from: 'g5', to: 'd8', color: 'yellow', beats: 3 },
    { ply: 11, from: 'c5', to: 'f2', color: 'red', beats: 3 },
    { ply: 13, from: 'f2', to: 'e1', color: 'red', beats: 1 },
    { ply: 15, from: 'g4', to: 'e2', color: 'red', beats: 5 },
  ],
  badges: [
    { ply: 11, at: 'e4', kind: '!!', beats: 3 },
    { ply: 12, at: 'd8', kind: '??', beats: 2 },
    { ply: 15, at: 'g4', kind: '#' },
    { ply: 15, at: 'e2', kind: 'skull' },
  ],
  glows: [{ ply: 11, squares: ['d8'], color: 'teal', beats: 3 }],
  cutaways: [{ ply: 11, beats: 2.6, rings: ['d8'] }],
  focus: [{ ply: 15, at: 'e2', beats: 5, scale: 1.6 }],
  holdBeats: 5,
  post: {
    hook: 'He really thought the queen was free 💀',
    story: 'The Stafford Gambit trap Eric Rosen made famous: 6.Bg5?? Nxe4! 7.Bxd8 Bxf2+ 8.Ke2 Bg4#',
    tag: 'staffordgambit',
  },
};

// 2. Owen Defence, from White's side: 6...Nf6?? "wins" the queen into mate.
//    1.e4 b6 2.d4 Bb7 3.Bd3 f5 4.exf5 Bxg2 5.Qh5+ g6 6.fxg6 Nf6?? 7.gxh7+! Nxh5 8.Bg6#
const owen: Edit = {
  id: 'e2-owen',
  sound: WHOS_LOVIN,
  orientation: 'white',
  quote: '"take the *queen*. i dare you 🤡"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 5,
  startBeat: 1,
  beatsPerMove: 0.5,
  //        0  1  2  3   4   5  6    7    8    9  10   11  12    13   14
  moves: m('e4 b6 d4 Bb7 Bd3 f5 exf5 Bxg2 Qh5+ g6 fxg6 Nf6 gxh7+ Nxh5 Bg6#', { 6: 1, 7: 1, 8: 1, 9: 1, 10: 1, 11: 1.5, 12: 2.5, 13: 1.5 }),
  labels: [
    { ply: 7, at: 'g2', text: 'free pawn' },
    { ply: 11, at: 'f6', text: 'attacks the queen', beats: 1.5 },
    { ply: 12, at: 'h7', text: 'queen sac', beats: 2.5 },
    { ply: 13, at: 'h5', text: 'free queen' },
    { ply: 14, at: 'g6', text: 'checkmate', beats: 4 },
  ],
  arrows: [
    { ply: 11, from: 'f6', to: 'h5', color: 'yellow', beats: 1.5 },
    { ply: 12, from: 'h5', to: 'e8', color: 'red', beats: 2.5 },
    { ply: 14, from: 'g6', to: 'e8', color: 'red', beats: 4 },
  ],
  badges: [
    { ply: 12, at: 'h7', kind: '!!', beats: 2.5 },
    { ply: 13, at: 'h5', kind: '??', beats: 1.5 },
    { ply: 14, at: 'g6', kind: '#' },
    { ply: 14, at: 'e8', kind: 'skull' },
  ],
  glows: [{ ply: 12, squares: ['g6'], color: 'teal', beats: 2.5 }],
  cutaways: [{ ply: 12, beats: 2, rings: ['g6'] }],
  focus: [{ ply: 14, at: 'e8', beats: 4, scale: 1.6 }],
  holdBeats: 4,
  post: {
    hook: 'He took the queen and got mated by a bishop 💀',
    story: 'The Owen Defence trap: 6...Nf6?? attacks the queen, but 7.gxh7+! gives it away on purpose. 7...Nxh5 8.Bg6#',
    tag: 'chesstraps',
  },
};

// 3. Scandinavian, from White's side: Black takes both rooks, then 13.Qxc6+!! bxc6 14.Ba6#.
const scandi: Edit = {
  id: 'e3-scandi-rooks',
  sound: TAKA,
  orientation: 'white',
  quote: '"take *both* rooks. go on 🤡"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 4.5,
  startBeat: 1,
  beatsPerMove: 0.33,
  //        0  1  2    3    4   5   6  7  8   9   10  11 12  13   14   15  16  17  18 19    20   21    22  23   24    25   26
  moves: m('e4 d5 exd5 Qxd5 Nc3 Qa5 d4 c6 Nf3 Bg4 Bf4 e6 h3 Bxf3 Qxf3 Bb4 Be2 Nd7 a3 O-O-O axb4 Qxa1+ Kd2 Qxh1 Qxc6+ bxc6 Ba6#', { 18: 0.67, 19: 1, 20: 1, 21: 1, 22: 1, 23: 1.5, 24: 2.5, 25: 1.5 }),
  labels: [
    { ply: 20, at: 'b4', text: 'free bishop?' },
    { ply: 21, at: 'a1', text: 'free rook' },
    { ply: 23, at: 'h1', text: 'another one' , beats: 1.5 },
    { ply: 24, at: 'c6', text: 'queen sac', beats: 2.5 },
    { ply: 25, at: 'c6', text: 'free queen' },
    { ply: 26, at: 'a6', text: 'checkmate', beats: 4 },
  ],
  arrows: [
    { ply: 24, from: 'e2', to: 'a6', color: 'teal', beats: 2.5 },
    { ply: 26, from: 'a6', to: 'c8', color: 'red', beats: 4 },
  ],
  badges: [
    { ply: 24, at: 'c6', kind: '!!', beats: 2.5 },
    { ply: 23, at: 'h1', kind: '??', beats: 1.5 },
    { ply: 26, at: 'a6', kind: '#' },
    { ply: 26, at: 'c8', kind: 'skull' },
  ],
  cutaways: [{ ply: 24, beats: 2, rings: ['a6'] }],
  focus: [{ ply: 26, at: 'c8', beats: 4, scale: 1.6 }],
  cutEvery: 3,
  holdBeats: 4,
  post: {
    hook: 'He took both rooks. Then this happened 💀',
    story: 'A Scandinavian trap: Black grabs the a1 and h1 rooks, and 13.Qxc6+!! bxc6 14.Ba6# ends it.',
    tag: 'scandinaviandefense',
  },
};

// 4. Fishing Pole, from Black's side: 4...Ng4 5.h3 h5! 6.hxg4?? hxg4 opens the h-file.
const fishing: Edit = {
  id: 'e4-fishing-pole',
  sound: AURA,
  orientation: 'black',
  quote: '"never take the *knight* 🎣"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 6,
  startBeat: 1,
  beatsPerMove: 0.5,
  //        0  1  2   3   4   5   6   7   8  9  10   11   12  13  14 15 16 17
  moves: m('e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Ng4 h3 h5 hxg4 hxg4 Ne1 Qh4 f3 g3 d4 Qh2#', { 7: 1, 8: 1, 9: 2.5, 10: 1.5, 11: 1.5, 12: 1, 13: 1.5, 14: 1, 15: 1, 16: 1 }),
  labels: [
    { ply: 8, at: 'h3', text: 'kick the knight' },
    { ply: 9, at: 'h5', text: 'ignores it', beats: 2.5 },
    { ply: 10, at: 'g4', text: 'free knight' , beats: 1.5 },
    { ply: 11, at: 'g4', text: 'h-file is open', beats: 1.5 },
    { ply: 15, at: 'g3', text: 'blocked?' },
    { ply: 17, at: 'h2', text: 'checkmate', beats: 4 },
  ],
  arrows: [
    { ply: 11, from: 'h8', to: 'h2', color: 'red', beats: 1.5 },
    { ply: 13, from: 'h4', to: 'h2', color: 'yellow', beats: 1.5 },
    { ply: 17, from: 'h2', to: 'g1', color: 'red', beats: 4 },
  ],
  badges: [
    { ply: 9, at: 'h5', kind: '!!', beats: 2.5 },
    { ply: 10, at: 'g4', kind: '??', beats: 1.5 },
    { ply: 17, at: 'h2', kind: '#' },
    { ply: 17, at: 'g1', kind: 'skull' },
  ],
  glows: [{ ply: 9, squares: ['g4'], color: 'teal', beats: 2.5 }],
  cutaways: [{ ply: 9, beats: 2, rings: ['g4'] }],
  focus: [{ ply: 17, at: 'g1', beats: 4, scale: 1.6 }],
  holdBeats: 4,
  post: {
    hook: 'Never take this knight 🎣',
    story: 'The Fishing Pole trap: 4...Ng4 5.h3 h5! and 6.hxg4?? hxg4 opens the h-file. The queen comes to h2 and it is mate.',
    tag: 'ruylopez',
  },
};

// 5. Siberian Trap, from Black's side: 9.h3?? Nd4! 10.Nxd4 Qh2#.
const siberian: Edit = {
  id: 'e5-siberian',
  sound: WHAT_IVE_DONE,
  orientation: 'black',
  quote: '"you always play *h3* here 💀"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 6,
  startBeat: 1,
  beatsPerMove: 0.5,
  //        0  1  2  3    4  5    6    7   8   9  10  11  12  13  14  15  16 17  18   19
  moves: m('e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 e6 Bc4 Qc7 O-O Nf6 Qe2 Ng4 h3 Nd4 Nxd4 Qh2#', { 14: 1, 15: 2, 16: 2, 17: 3, 18: 2 }),
  labels: [
    { ply: 15, at: 'g4', text: 'eyes h2', beats: 2 },
    { ply: 16, at: 'h3', text: 'kick the knight', beats: 2 },
    { ply: 17, at: 'd4', text: 'knight sac', beats: 3 },
    { ply: 18, at: 'd4', text: 'free knight' },
    { ply: 19, at: 'h2', text: 'checkmate', beats: 4 },
  ],
  arrows: [
    { ply: 15, from: 'c7', to: 'h2', color: 'yellow', beats: 2 },
    { ply: 17, from: 'd4', to: 'e2', color: 'red', beats: 3 },
    { ply: 19, from: 'h2', to: 'g1', color: 'red', beats: 4 },
  ],
  badges: [
    { ply: 16, at: 'h3', kind: '??', beats: 2 },
    { ply: 17, at: 'd4', kind: '!!', beats: 3 },
    { ply: 19, at: 'h2', kind: '#' },
    { ply: 19, at: 'g1', kind: 'skull' },
  ],
  glows: [{ ply: 17, squares: ['e2'], color: 'teal', beats: 3 }],
  cutaways: [{ ply: 17, beats: 2.2, rings: ['e2'] }],
  focus: [{ ply: 19, at: 'g1', beats: 4, scale: 1.6 }],
  holdBeats: 4,
  post: {
    hook: 'You always play h3 here 💀',
    story: 'The Siberian Trap in the Smith-Morra: 9.h3?? Nd4! hits the queen, and 10.Nxd4 Qh2# ends it.',
    tag: 'sicilian',
  },
};

// 6. Kieninger Trap (Budapest), from Black's side: 6.a3?? Ngxe5! 7.axb4?? Nd3#.
const kieninger: Edit = {
  id: 'e6-kieninger',
  sound: ORDINARY,
  orientation: 'black',
  quote: '"bro took the *bishop* 💀"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 5,
  startBeat: 1,
  beatsPerMove: 0.5,
  //        0  1   2  3  4    5   6   7   8   9    10   11  12 13    14   15
  moves: m('d4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4 Nd3#', { 9: 1, 10: 1, 11: 1.5, 12: 1.5, 13: 3, 14: 2 }),
  labels: [
    { ply: 9, at: 'b4', text: 'pin', beats: 1 },
    { ply: 12, at: 'a3', text: 'kick the bishop', beats: 1.5 },
    { ply: 13, at: 'e5', text: 'ignores it', beats: 3 },
    { ply: 14, at: 'b4', text: 'free bishop' },
    { ply: 15, at: 'd3', text: 'smothered mate', beats: 4 },
  ],
  arrows: [
    { ply: 11, from: 'e7', to: 'e1', color: 'yellow', beats: 1.5 },
    { ply: 13, from: 'e5', to: 'd3', color: 'teal', beats: 3 },
    { ply: 15, from: 'd3', to: 'e1', color: 'red', beats: 4 },
  ],
  badges: [
    { ply: 13, at: 'e5', kind: '!!', beats: 3 },
    { ply: 14, at: 'b4', kind: '??', beats: 2 },
    { ply: 15, at: 'd3', kind: '#' },
    { ply: 15, at: 'e1', kind: 'skull' },
  ],
  glows: [{ ply: 13, squares: ['d3'], color: 'teal', beats: 3 }],
  cutaways: [{ ply: 13, beats: 2.2, rings: ['d3'] }],
  focus: [{ ply: 15, at: 'e1', beats: 4, scale: 1.6 }],
  holdBeats: 4,
  post: {
    hook: 'He took the free bishop. Smothered mate 💀',
    story: 'The Kieninger Trap in the Budapest Gambit: 7...Ngxe5! leaves the bishop hanging, and 8.axb4?? Nd3# is smothered mate.',
    tag: 'budapestgambit',
  },
};

// 7. From's Gambit, from Black's side: 4.Nc3?? Qh4+ 5.g3 Qxg3+!! 6.hxg3 Bxg3#.
const froms: Edit = {
  id: 'e7-froms',
  sound: GODS_PLAN,
  orientation: 'black',
  quote: '"you opened with *f4?* 🤡"',
  quoteBeatsPerWord: 0.5,
  quoteEndBeat: 6,
  startBeat: 2,
  beatsPerMove: 1,
  //        0  1  2    3  4    5    6   7    8  9     10   11
  moves: m('f4 e5 fxe5 d6 exd6 Bxd6 Nc3 Qh4+ g3 Qxg3+ hxg3 Bxg3#', { 2: 1.5, 4: 1.5, 6: 2, 7: 2, 8: 2, 9: 3, 10: 2 }),
  labels: [
    { ply: 2, at: 'e5', text: 'free pawn' },
    { ply: 4, at: 'd6', text: 'another one' },
    { ply: 7, at: 'h4', text: 'check', beats: 2 },
    { ply: 9, at: 'g3', text: 'queen sac', beats: 3 },
    { ply: 10, at: 'g3', text: 'free queen' },
    { ply: 11, at: 'g3', text: 'checkmate', beats: 5 },
  ],
  arrows: [
    { ply: 7, from: 'h4', to: 'e1', color: 'red', beats: 2 },
    { ply: 9, from: 'd6', to: 'g3', color: 'teal', beats: 3 },
    { ply: 11, from: 'g3', to: 'e1', color: 'red', beats: 5 },
  ],
  badges: [
    { ply: 6, at: 'c3', kind: '??', beats: 2 },
    { ply: 9, at: 'g3', kind: '!!', beats: 3 },
    { ply: 11, at: 'g3', kind: '#' },
    { ply: 11, at: 'e1', kind: 'skull' },
  ],
  cutaways: [{ ply: 9, beats: 2.6, rings: ['d6'] }],
  focus: [{ ply: 11, at: 'e1', beats: 5, scale: 1.6 }],
  holdBeats: 5,
  post: {
    hook: 'Never open with f4 💀',
    story: "From's Gambit against 1.f4: 4.Nc3?? Qh4+ 5.g3 Qxg3+!! and 6.hxg3 Bxg3# is mate.",
    tag: 'birdsopening',
  },
};

export const EDITS: Edit[] = [stafford, owen, scandi, fishing, siberian, kieninger, froms];
