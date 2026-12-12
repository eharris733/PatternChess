// Week 2 batch: 14 cold-open shorts that each ask the viewer something in the
// first frame (concepts and captions: marketing/social/week2-concepts.md).
//
// Pacing (v2, after the first drafts read as too fast): one idea on screen at a
// time, every caption held for its word count (`hold`), a plain move every
// 1.1 s or slower, a key move alone for 2.5 s or more. No speech bubbles.
//
// Where the content comes from, so nobody has to trust a caption:
// - three ratings: real blunder positions from PatternChess games, the move is
//   the top choice of the Maia-1100 / 1500 / 1900 net (public/maia), and every
//   verdict is native Stockfish at depth 21+;
// - take it or leave it: positions where several PatternChess players made the
//   same losing move (aggregate counts only, never who);
// - guess the Elo: two real games with the names left out;
// - World Championship: Sindarov vs Gukesh, 2026, from the official
//   Lichess broadcast PGN, turning points found with Stockfish;
// - most common blunders: motif counts over every engine-flagged blunder, one
//   real anonymous position per motif, each checked with Stockfish at depth 20+.
import { Chess } from 'chess.js';
import { coinFlip, type Ev, type Expr, type Video, type Who } from './videos.ts';

const RED = '#E0241B';
const GOLD = '#F2C230';
const GREEN = '#2FBF4A';

/** Seconds between two plain moves. */
const PLY = 1.1;

/** Seconds a line needs on screen: about three words a second, never under 1.8 s. */
function hold(text: string): number {
  const words = text.replace(/\*/g, '').trim().split(/\s+/).length;
  return +Math.max(1.8, 0.9 + 0.34 * words).toFixed(2);
}

/** The position after `line` (SAN, space separated) from `fen` (default: the start). */
function fenAfter(line: string, fen?: string): string {
  const c = fen ? new Chess(fen) : new Chess();
  for (const san of line.split(' ')) c.move(san);
  return c.fen();
}

type EvBody = Ev extends infer E ? (E extends Ev ? Omit<E, 't'> : never) : never;

/** A timeline built one beat at a time, so two captions never overlap by accident. */
function seq(t0 = 0) {
  const ev: Ev[] = [];
  let t = t0;
  const api = {
    ev,
    get t() {
      return +t.toFixed(2);
    },
    /** An event `dt` seconds from the cursor; the cursor stays. */
    add(e: EvBody, dt = 0) {
      ev.push({ ...e, t: +(t + dt).toFixed(2) } as Ev);
      return api;
    },
    /** A caption held long enough to read (plus `extra`); the cursor moves past it. */
    say(text: string, extra = 0) {
      const dur = hold(text) + extra;
      ev.push({ t: +t.toFixed(2), k: 'caption', dur, text });
      t += dur;
      return api;
    },
    /** A move; the cursor moves on by `gap`. */
    move(san: string, gap = PLY) {
      ev.push({ t: +t.toFixed(2), k: 'move', san });
      t += gap;
      return api;
    },
    wait(s: number) {
      t += s;
      return api;
    },
  };
  return api;
}

const COMMENT_SUB = 'TRAIN YOUR OWN BLUNDERS FREE\nPATTERNCHESS.COM';

// --- A. Same position, three ratings ---------------------------------------------

interface Tier {
  rating: number;
  who: Who;
  san: string;
  /** What the move is trying to do, in three or four words. */
  idea: string;
  /** The engine's answer, when the move is a mistake. */
  reply?: string;
  verdict: string;
  best?: boolean;
  why: string;
  arrows?: [string, string][];
}

function threeRatings(o: {
  id: string;
  villain: string;
  color: string;
  fen: string;
  toMove: 'WHITE' | 'BLACK';
  hook: string;
  threat: [string, string][];
  /** One plain line under the board that says what is going on. */
  threatNote: string;
  tiers: [Tier, Tier, Tier];
  end: { title: string; cta: string };
}): Video {
  const HOOK = 4.4;
  const s = seq();
  s.add({ k: 'caption', dur: HOOK, text: o.hook });
  s.add({ k: 'badge', dur: HOOK, text: `${o.toMove} TO MOVE. PICK YOUR MOVE.` });
  for (const [from, to] of o.threat) s.add({ k: 'arrow', dur: HOOK - 0.9, from, to, color: RED }, 0.9);
  s.add({ k: 'note', dur: HOOK - 0.9, text: o.threatNote }, 0.9);
  s.wait(HOOK);
  o.tiers.forEach((tr, i) => {
    if (i > 0) s.add({ k: 'set', fen: o.fen });
    const intro = `WHAT *${tr.rating}* PLAYS`;
    const moveLine = `*${tr.san}* ${tr.idea}`;
    const seg = 1.5 + hold(moveLine) + hold(tr.why) + 0.8;
    s.add({ k: 'badge', dur: seg, text: `RATED ${tr.rating}`, who: tr.who });
    s.add({ k: 'caption', dur: 1.5, text: intro });
    s.wait(1.5);
    s.move(tr.san, 0);
    s.say(moveLine);
    if (tr.best) {
      for (const [from, to] of tr.arrows ?? []) s.add({ k: 'arrow', dur: hold(tr.why) + 0.8, from, to, color: GREEN });
      s.add({ k: 'badge', dur: hold(tr.why) + 0.8, text: `${tr.rating}: ${tr.verdict}`, who: tr.who, color: GREEN, sfx: 'ding' });
    } else {
      s.move(tr.reply!, 0);
      s.add({ k: 'shake', dur: 0.3, amp: 8 });
      for (const [from, to] of tr.arrows ?? []) s.add({ k: 'arrow', dur: hold(tr.why) + 0.6, from, to, color: RED }, 0.2);
      s.add({ k: 'badge', dur: hold(tr.why) + 0.3, text: `${tr.rating}: ${tr.verdict}`, who: tr.who, color: RED }, 0.5);
    }
    s.say(tr.why, 0.8);
  });
  const end = s.t;
  s.add({ k: 'set', fen: o.fen });
  s.add({ k: 'note', dur: 3.2, text: 'Moves: Maia, an AI trained on human games' });
  s.say('WHICH ONE *WERE YOU?*', 1.4);
  return {
    id: o.id,
    villain: o.villain,
    villainName: '',
    color: o.color,
    orientation: o.toMove === 'WHITE' ? 'white' : 'black',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    startFen: o.fen,
    mateAt: end,
    endAt: s.t,
    duration: +(s.t + 3.6).toFixed(2),
    end: { ...o.end, sub: 'PLAY THE VILLAINS FREE\nPATTERNCHESS.COM' },
    events: s.ev,
  };
}

// Rook attacked: move it (-2.9), trade first (-1.1), or counterattack (+1.5).
const threeRook = threeRatings({
  id: 'w2-01-three-rook',
  villain: 'clown-with-the-crown',
  color: '#A3242B',
  fen: 'r1b2rk1/pp1n2pp/1qn1N3/3pp3/1b1P4/3B1N2/PP1B1PPP/R2Q1RK1 b - - 0 13',
  toMove: 'BLACK',
  hook: 'I CAN GUESS YOUR RATING FROM *ONE MOVE*',
  threat: [['e6', 'f8']],
  threatNote: 'The knight attacks your rook',
  tiers: [
    { rating: 1100, who: 'en-purrsant', san: 'Re8', idea: 'MOVES THE ROOK', reply: 'Bxh7+', verdict: 'BLUNDER', why: '*Bxh7+!* KING UNDER ATTACK', arrows: [['h7', 'g8']] },
    { rating: 1500, who: 'two-knights', san: 'Bxd2', idea: 'TRADES FIRST', reply: 'Nxf8', verdict: 'MISTAKE', why: '*Nxf8.* ROOK GONE ANYWAY' },
    { rating: 1900, who: 'clown-with-the-crown', san: 'e4', idea: 'ATTACKS BACK', verdict: 'BEST MOVE', best: true, why: 'THE PAWN *FORKS* TWO PIECES', arrows: [['e4', 'd3'], ['e4', 'f3']] },
  ],
  end: { title: 'DID I GUESS IT?', cta: 'COMMENT YOUR RATING' },
});

// The e-file: develop (-5.9), take the knight (-3.8), or hit the queen (0.1).
const threePin = threeRatings({
  id: 'w2-02-three-pin',
  villain: 'smothered-mate',
  color: '#2A2A2A',
  fen: 'r2qk1nr/p3bppp/2p5/8/4N3/5N2/PPbBQPPP/R4RK1 b kq - 3 14',
  toMove: 'BLACK',
  hook: 'TELL ME YOUR RATING *WITHOUT TELLING ME*',
  threat: [['e2', 'e8']],
  threatNote: 'The queen is lined up with your king',
  tiers: [
    { rating: 1100, who: 'poisoned-pawn', san: 'Nf6', idea: 'DEVELOPS A PIECE', reply: 'Nxf6+', verdict: 'BLUNDER', why: '*Nxf6+!* THE FILE RIPS OPEN', arrows: [['e2', 'e7']] },
    { rating: 1500, who: 'rookler', san: 'Bxe4', idea: 'TAKES THE KNIGHT', reply: 'Qxe4', verdict: 'STILL LOST', why: '*Qxe4.* THE PIN NEVER LEFT', arrows: [['e4', 'e7']] },
    { rating: 1900, who: 'smothered-mate', san: 'Bd3', idea: 'HITS THE QUEEN', verdict: 'ONLY MOVE', best: true, why: 'QUEEN MUST MOVE. *IT HOLDS.*', arrows: [['d3', 'e2']] },
  ],
  end: { title: 'WHICH MOVE DID YOU PICK?', cta: 'COMMENT YOUR MOVE' },
});

// A pawn to win back: cxd5 (-3.6), castle (-1.4), or Nxd5 (+0.6).
const threeKnight = threeRatings({
  id: 'w2-03-three-knight',
  villain: 'queen-octopus',
  color: '#5B3A7A',
  fen: 'r2qk2r/pp3pbp/2p2np1/3Pn3/6P1/2NBB2P/PPP1QP2/R3K2R b KQkq - 0 12',
  toMove: 'BLACK',
  hook: '1100 vs 1500 vs 1900. *SAME POSITION.*',
  threat: [['d5', 'c6']],
  threatNote: 'You are a pawn down. Win it back?',
  tiers: [
    { rating: 1100, who: 'en-purrsant', san: 'cxd5', idea: 'PAWN TAKES PAWN', reply: 'Bb5+', verdict: 'BLUNDER', why: '*Bb5+!* THE KING IS STUCK', arrows: [['b5', 'e8']] },
    { rating: 1500, who: 'two-knights', san: 'O-O', idea: 'CASTLES FIRST', reply: 'dxc6', verdict: 'MISTAKE', why: '*dxc6.* THE PAWN STAYS LOST' },
    { rating: 1900, who: 'queen-octopus', san: 'Nxd5', idea: 'KNIGHT TAKES', verdict: 'BEST MOVE', best: true, why: 'PAWN BACK. *PIECES ACTIVE.*' },
  ],
  end: { title: 'WHICH MOVE DID YOU PICK?', cta: 'COMMENT YOUR MOVE' },
});

// --- B. Take it or leave it --------------------------------------------------------

function takeIt(o: {
  id: string;
  villain: string;
  color: string;
  startFen: string;
  /** The opponent's last move, played under the hook so the position has a story. */
  lead?: string;
  hook: string;
  context: string;
  hints: [string, string][];
  a: string;
  b: string;
  /** What real players did, on screen once the countdown ends. */
  fell: string;
  note: string;
  bait: string;
  /** The punishment, one move at a time. */
  punish: { san: string; caption?: string; arrows?: [string, string][]; big?: boolean }[];
  fixFen: string;
  fixSan: string;
  fixText: string;
  fixArrow?: [string, string];
  end: { title: string; cta: string };
}): Video {
  const ASK = 2.6, COUNT = 5;
  const s = seq();
  s.add({ k: 'caption', dur: ASK + COUNT + 0.4, text: o.hook });
  s.add({ k: 'badge', dur: ASK + COUNT + 0.4, text: o.context });
  if (o.lead) s.add({ k: 'move', san: o.lead }, 1.0);
  s.wait(ASK);
  for (const [from, to] of o.hints) s.add({ k: 'arrow', dur: COUNT + 0.3, from, to, color: GOLD });
  s.add({ k: 'choice', dur: COUNT + 0.4, count: COUNT, a: o.a, b: o.b, reveal: 'a' });
  s.wait(COUNT + 0.4);
  s.add({ k: 'note', dur: hold(o.fell) + 0.8, text: o.note });
  s.add({ k: 'move', san: o.bait }, 0.8);
  s.say(o.fell, 0.8);
  for (const p of o.punish) {
    const gap = p.caption ? hold(p.caption) + 0.5 : 1.4;
    s.add({ k: 'move', san: p.san });
    if (p.big) {
      s.add({ k: 'flash', color: RED });
      s.add({ k: 'shake', dur: 0.4, amp: 12 });
    }
    for (const [from, to] of p.arrows ?? []) s.add({ k: 'arrow', dur: gap - 0.4, from, to, color: RED }, 0.35);
    if (p.caption) s.add({ k: 'caption', dur: gap - 0.1, text: p.caption }, 0.1);
    s.wait(gap);
  }
  s.wait(0.6);
  const mateAt = s.t;
  s.add({ k: 'set', fen: o.fixFen });
  s.add({ k: 'move', san: o.fixSan, sfx: 'ding' }, 1.5);
  if (o.fixArrow) s.add({ k: 'arrow', dur: hold(o.fixText), from: o.fixArrow[0], to: o.fixArrow[1], color: GREEN }, 2.0);
  s.add({ k: 'badge', dur: hold(o.fixText) + 0.2, text: 'SAFE', color: GREEN }, 2.0);
  s.say(o.fixText, 2.2);
  return {
    id: o.id,
    villain: o.villain,
    villainName: '',
    color: o.color,
    orientation: 'black',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    startFen: o.startFen,
    mateAt,
    endAt: s.t,
    duration: +(s.t + 3.6).toFixed(2),
    end: { ...o.end, sub: COMMENT_SUB },
    events: s.ev,
  };
}

// 22 players answered the early queen raid with g6: Qxe5+ wins the rook.
const takeG6 = takeIt({
  id: 'w2-04-take-g6',
  villain: 'queen-octopus',
  color: '#5B3A7A',
  startFen: fenAfter('e4 e5'),
  lead: 'Qh5',
  hook: 'POV: THE QUEEN COMES OUT ON *MOVE 2*',
  context: 'KICK IT WITH g6?',
  hints: [['g7', 'g6']],
  a: 'YES',
  b: 'NO',
  fell: '*22 PLAYERS* PLAYED g6',
  note: 'Counted in real PatternChess games',
  bait: 'g6',
  punish: [
    { san: 'Qxe5+', caption: '*FORK.* KING AND ROOK.', arrows: [['e5', 'e8'], ['e5', 'h8']], big: true },
    { san: 'Qe7' },
    { san: 'Qxh8', caption: 'THE ROOK IS *GONE*' },
  ],
  fixFen: fenAfter('e4 e5 Qh5'),
  fixSan: 'Nc6',
  fixText: 'GUARD THE PAWN FIRST: *Nc6*',
  fixArrow: ['c6', 'e5'],
  end: { title: 'WOULD YOU HAVE PLAYED g6?', cta: 'COMMENT YES OR NO' },
});

// The e4 pawn looks free after 3.c3: Qa4+ picks up the knight.
const takePawn = takeIt({
  id: 'w2-05-take-pawn',
  villain: 'poisoned-pawn',
  color: '#2F7A3A',
  startFen: fenAfter('e4 d6 Nf3 Nf6'),
  lead: 'c3',
  hook: "FREE PAWN. *YOU'D TAKE IT, RIGHT?*",
  context: 'MOVE 3. BLACK TO PLAY.',
  hints: [['f6', 'e4']],
  a: 'TAKE IT',
  b: 'LEAVE IT',
  fell: 'REAL PLAYERS *TOOK IT*',
  note: '4 players in PatternChess games',
  bait: 'Nxe4',
  punish: [
    { san: 'Qa4+', caption: '*CHECK.* AND THE KNIGHT HANGS.', arrows: [['a4', 'e8'], ['a4', 'e4']], big: true },
    { san: 'Nc6' },
    { san: 'Qxe4', caption: 'A KNIGHT FOR *ONE PAWN*' },
  ],
  fixFen: fenAfter('e4 d6 Nf3 Nf6 c3'),
  fixSan: 'e5',
  fixText: 'LEAVE IT. *PLAY e5.*',
  end: { title: 'WOULD YOU HAVE TAKEN IT?', cta: 'COMMENT TAKE OR LEAVE' },
});

// Fried Liver: 7...Kg8 walks into a queen sacrifice and mate.
const FRIED = fenAfter('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7');
const takeKing = takeIt({
  id: 'w2-06-take-king',
  villain: 'smothered-mate',
  color: '#2A2A2A',
  startFen: FRIED,
  lead: 'Qf3+',
  hook: 'CHECK. *RUN BACK* OR *WALK FORWARD?*',
  context: 'YOU ARE A KNIGHT UP',
  hints: [['f7', 'g8'], ['f7', 'e6']],
  a: 'BACK',
  b: 'FORWARD',
  fell: 'REAL PLAYERS *RAN BACK*',
  note: '4 players in PatternChess games',
  bait: 'Kg8',
  punish: [
    { san: 'Qxd5+', caption: 'A *QUEEN SACRIFICE?*', arrows: [['d5', 'g8']], big: true },
    { san: 'Qxd5', caption: 'FREE QUEEN. *SURE.*' },
    { san: 'Bxd5+', caption: 'CHECK *AGAIN*', arrows: [['d5', 'g8']] },
    { san: 'Be6', caption: 'BLOCK IT...' },
    { san: 'Bxe6#', caption: '*MATE.* THE SAFE SQUARE LOST.', big: true },
  ],
  fixFen: fenAfter('Qf3+', FRIED),
  fixSan: 'Ke6',
  fixText: 'THE MOVE: *Ke6.* YES, FORWARD.',
  fixArrow: ['e6', 'd5'],
  end: { title: 'BACK OR FORWARD?', cta: 'COMMENT WHAT YOU PICKED' },
});

// --- C. Guess the Elo ----------------------------------------------------------------

function guessElo(o: {
  id: string;
  villain: string;
  color: string;
  startFen: string;
  hook: string;
  reveal: string;
  big: string;
  shock: string;
  /** The clues, built on a timeline that starts under the hook. */
  build: (s: ReturnType<typeof seq>) => void;
}): Video {
  const HOOK = 3.6;
  const s = seq();
  s.add({ k: 'caption', dur: HOOK, text: o.hook });
  o.build(s);
  const mateAt = s.t;
  s.say('SO... *WHAT ELO?*', 1.2);
  const R = s.t;
  s.add({ k: 'badge', dur: 4.0, text: o.reveal, color: GOLD });
  s.add({ k: 'stamp', dur: 1.3, text: o.big, color: GOLD, size: 190, sfx: 'ding' });
  s.add({ k: 'react', dur: 2.4, who: 'hero', expr: 'shocked', text: o.shock }, 1.6);
  return {
    id: o.id,
    villain: o.villain,
    villainName: '',
    color: o.color,
    orientation: 'white',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    startFen: o.startFen,
    mateAt,
    endAt: R + 4.0,
    duration: +(R + 7.6).toFixed(2),
    end: { title: 'DID YOU GUESS IT?', cta: 'COMMENT YOUR GUESS', sub: 'REAL GAME. NAMES LEFT OUT.\nPATTERNCHESS.COM' },
    events: [{ t: 0, k: 'badge', dur: R, text: 'GUESS THE ELO: #' }, ...s.ev],
  };
}

// 529 vs 571: a hanging queen nobody takes, a free bishop ignored, a fork answered with a5.
const G550 = 'e4 e5 Qh5 Nc6 Bc4 Nh6 g4 g6 Qh4 d5 g5 Ng8 exd5 Nce7 Nf3 h5 Nxe5 f6 d6 Qxd6';
const elo550 = guessElo({
  id: 'w2-07-elo-hanging-queen',
  villain: 'pawnguin',
  color: '#1F6F8B',
  startFen: fenAfter(G550.split(' ').slice(0, 8).join(' ')),
  hook: 'THE QUEEN HANGS. *NOBODY NOTICES.*',
  reveal: '529 vs 571',
  big: '529',
  shock: 'BOTH UNDER 600',
  build: (s) => {
    s.add({ k: 'move', san: 'Qh4' }, 1.3);
    s.add({ k: 'arrow', dur: 4.4, from: 'd8', to: 'h4', color: RED }, 2.0);
    s.add({ k: 'glow', dur: 4.4, squares: ['h4'], color: RED }, 2.0);
    s.wait(3.6);
    s.say('CLUE 1: A *FREE QUEEN*', 0.4);
    s.add({ k: 'move', san: 'd5' });
    s.add({ k: 'pow', dur: 1.4, text: '??', at: 'd5', color: GOLD }, 0.5);
    s.say('BLACK PLAYS *d5* INSTEAD', 0.4);
    s.add({ k: 'arrow', dur: 5.2, from: 'd5', to: 'c4', color: RED });
    s.say('CLUE 2: A *FREE BISHOP*', 0.3);
    s.move('g5', 1.2).move('Ng8', 0.1);
    s.say('*NOBODY* TAKES IT', 0.5);
    s.add({ k: 'set', fen: fenAfter(G550) });
    s.say('A FEW MOVES LATER...');
    s.add({ k: 'move', san: 'Nf7' });
    s.add({ k: 'arrow', dur: 5.4, from: 'f7', to: 'd6', color: RED }, 0.5);
    s.add({ k: 'arrow', dur: 5.4, from: 'f7', to: 'h8', color: RED }, 0.5);
    s.say('CLUE 3: *FORK.* QUEEN AND ROOK.', 0.3);
    s.add({ k: 'move', san: 'a5' });
    s.add({ k: 'pow', dur: 1.4, text: '??', at: 'a5', color: GOLD }, 0.5);
    s.say('BLACK PLAYS *a5*', 0.5);
    s.add({ k: 'move', san: 'Nxd6+' });
    s.add({ k: 'shake', dur: 0.4, amp: 12 });
    s.say('THE QUEEN IS *GONE*', 0.5);
  },
});

// 1550 vs 1609: a Danish Gambit, two piece sacrifices, then a mate in one walked into.
const G1550 = 'e4 e5 d4 exd4 c3 Nc6 Bc4 dxc3 Nf3 cxb2 Bxb2 Qe7 O-O Qb4 Bxf7+ Kxf7 Ne5+ Ke8 Ba3 Qd4 Qh5+ g6';
const cut = (line: string, n: number) => line.split(' ').slice(0, n).join(' ');
const elo1550 = guessElo({
  id: 'w2-08-elo-all-in',
  villain: 'clown-with-the-crown',
  color: '#A3242B',
  startFen: fenAfter(cut(G1550, 10)),
  hook: 'GUESS THE ELO. *YOU WILL GUESS TOO LOW.*',
  reveal: '1550 vs 1609',
  big: '1550',
  shock: 'NOT 600. 1550.',
  build: (s) => {
    s.add({ k: 'move', san: 'Bxb2' }, 1.3);
    s.wait(3.6);
    s.say('CLUE 1: *2 PAWNS* GIVEN AWAY', 0.3);
    s.add({ k: 'set', fen: fenAfter(cut(G1550, 14)) });
    s.wait(1.2);
    s.add({ k: 'move', san: 'Bxf7+' });
    s.add({ k: 'shake', dur: 0.4, amp: 12 });
    s.say('CLUE 2: SACS THE *BISHOP*', 0.5);
    s.add({ k: 'set', fen: fenAfter(G1550) });
    s.say('A FEW CHECKS LATER...');
    s.add({ k: 'move', san: 'Nxg6' });
    s.add({ k: 'shake', dur: 0.4, amp: 12 });
    s.say('CLUE 3: SACS THE *KNIGHT*', 0.5);
    s.add({ k: 'caption', dur: 4 * PLY - 0.2, text: '*ALL IN* ON THE ATTACK' }, PLY);
    s.move('hxg6').move('Qxg6+').move('Kd8').move('Bxf8');
    s.add({ k: 'move', san: 'Qe5' });
    s.add({ k: 'arrow', dur: 5.6, from: 'e5', to: 'h2', color: RED }, 0.6);
    s.say('BLACK THREATENS *MATE ON h2*', 0.4);
    s.add({ k: 'move', san: 'Bg7' });
    s.add({ k: 'pow', dur: 1.4, text: '??', at: 'g7', color: GOLD }, 0.5);
    s.say('CLUE 4: WHITE *IGNORES IT*', 0.5);
    s.add({ k: 'move', san: 'Qxh2#' });
    s.add({ k: 'flash', color: RED });
    s.add({ k: 'shake', dur: 0.5, amp: 14 });
    s.say('*CHECKMATE.* MISSED MATE IN 1.', 0.6);
  },
});

// --- D. World Championship 2026 --------------------------------------------------------

const WC_END_SUB = 'TRAIN YOUR TACTICS FREE\nPATTERNCHESS.COM';

function boardVideo(o: Pick<Video, 'id' | 'villain' | 'color' | 'orientation' | 'startFen' | 'end'>, mateAt: number, s: ReturnType<typeof seq>): Video {
  return {
    ...o,
    villainName: '',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    mateAt,
    endAt: s.t,
    duration: +(s.t + 3.6).toFixed(2),
    events: s.ev,
  };
}

// Game 12, after 33.Bf2: Sindarov's 33...Qe2+ ended the last decisive game (0-1).
const WC12_FEN = fenAfter('Qg2 c5', '1k2r3/1ppbrpR1/p2pq3/7p/2PB1b1P/1PPB1P2/P1K2Q2/7R w - - 2 32');
const wcGame12 = (() => {
  const s = seq();
  s.add({ k: 'caption', dur: 4.4, text: 'THIS MOVE *DECIDED* THE WORLD CHAMPIONSHIP' });
  s.add({ k: 'badge', dur: 13.2, text: 'GAME 12. SINDAROV 6 – 5 GUKESH' });
  s.add({ k: 'move', san: 'Bf2' }, 1.3);
  s.wait(4.4);
  s.add({ k: 'caption', dur: 5.4, text: 'BLACK TO MOVE. *FIND IT.*' });
  s.add({ k: 'choice', dur: 5.4, count: 5, a: 'FOUND IT', b: 'NO IDEA' });
  s.wait(5.4);
  s.add({ k: 'move', san: 'Qe2+' });
  s.add({ k: 'flash', color: GOLD });
  s.add({ k: 'shake', dur: 0.5, amp: 14 });
  s.add({ k: 'arrow', dur: 2.4, from: 'd3', to: 'e2', color: RED }, 1.0);
  s.say('*Qe2+!!* A QUEEN SACRIFICE', 0.8);
  s.add({ k: 'badge', dur: 4 * 1.3 + 3.6, text: 'IF THE BISHOP TAKES...' });
  s.wait(0.6);
  s.move('Bxe2', 1.3).move('Rxe2+', 1.3).move('Kd1', 1.3).move('Bf5', 0.1);
  s.add({ k: 'arrow', dur: 3.2, from: 'e2', to: 'f2', color: RED }, 0.4);
  s.add({ k: 'arrow', dur: 3.2, from: 'f5', to: 'c2', color: RED }, 0.4);
  s.say('FOUR PIECES ON *ONE KING*', 1.0);
  const mateAt = s.t;
  s.add({ k: 'set', fen: fenAfter('Bf2 Qe2+', WC12_FEN) });
  s.add({ k: 'badge', dur: 3.0, text: 'SINDAROV 7 – 5 GUKESH', color: GOLD });
  s.say('SINDAROV WINS. *0–1.*', 0.8);
  s.add({ k: 'badge', dur: 3.2, text: 'FINAL: 7.5 – 5.5', color: GOLD });
  s.say('ONE DRAW LATER: *WORLD CHAMPION*', 0.6);
  return boardVideo(
    { id: 'w2-09-wc-game12', villain: 'rookler', color: '#1E3A8A', orientation: 'black', startFen: WC12_FEN, end: { title: 'DID YOU FIND IT?', cta: 'COMMENT YES OR NO', sub: WC_END_SUB, hero: true } },
    mateAt,
    s,
  );
})();

// Game 5: a queen trade in a level position (engine 0.00) that lost a rook ending.
const WC5_START = '3rk3/5p1p/p3p1pP/1p1qP1P1/P1p5/2P1Q1K1/1P3P2/R7 w - - 1 31';
const wcGame5 = (() => {
  const s = seq();
  s.add({ k: 'caption', dur: 4.4, text: 'THE WORLD CHAMPION GOT THIS *WRONG*. WILL YOU?' });
  s.add({ k: 'badge', dur: 4.4, text: 'GAME 5. MATCH TIED 2 – 2.' });
  s.add({ k: 'move', san: 'f3' }, 1.3);
  s.wait(4.4);
  s.add({ k: 'caption', dur: 5.4, text: 'BLACK TO MOVE: *TRADE QUEENS?*' });
  s.add({ k: 'badge', dur: 5.4, text: 'ENGINE: 0.00 (EQUAL)' });
  s.add({ k: 'arrow', dur: 5.3, from: 'd5', to: 'd2', color: GOLD });
  s.add({ k: 'choice', dur: 5.4, count: 5, a: 'YES', b: 'NO', reveal: 'a' });
  s.wait(5.4);
  s.add({ k: 'move', san: 'Qd2' }, 0.8);
  s.say('GUKESH SAID *YES*', 0.6);
  s.add({ k: 'caption', dur: 4 * 1.2 - 0.2, text: 'QUEENS OFF. *LOOKS EQUAL.*' }, 0.1);
  s.move('Qxd2', 1.2).move('Rxd2', 1.2).move('axb5', 1.2).move('axb5', 1.2);
  s.add({ k: 'caption', dur: 2.5, text: 'BUT THE ROOK *GETS IN*' }, 0.1);
  s.move('Ra8+', 1.3).move('Ke7', 1.3);
  s.add({ k: 'caption', dur: 3.8, text: 'THE h7 PAWN *FALLS*' }, 0.1);
  s.add({ k: 'arrow', dur: 2.4, from: 'h8', to: 'h7', color: RED }, 0.5);
  s.move('Rh8', 1.4).move('Rd8', 1.3).move('Rxh7', 1.2);
  s.add({ k: 'badge', dur: 3.2, text: 'ENGINE: WHITE +3.1', color: RED });
  s.say('*LOST.* SINDAROV LEADS 3 – 2.', 0.6);
  const mateAt = s.t;
  s.add({ k: 'set', fen: fenAfter('f3', WC5_START) });
  s.add({ k: 'badge', dur: 4.0, text: 'ENGINE: 0.00 (EQUAL)', color: GREEN });
  s.add({ k: 'move', san: 'bxa4', sfx: 'ding' }, 1.4);
  s.say('THE DRAW WAS *...bxa4*', 1.8);
  return boardVideo(
    { id: 'w2-10-wc-game5', villain: 'rookler', color: '#1E3A8A', orientation: 'black', startFen: WC5_START, end: { title: 'WOULD YOU HAVE TRADED?', cta: 'COMMENT YES OR NO', sub: WC_END_SUB, hero: true } },
    mateAt,
    s,
  );
})();

// --- E. Control: last week's trap format, minus the 3.4 s intro, slowed, plus the fix ---

const CUT = 3.4;
const SLOW = 1.6;
const slow = (t: number) => +((t - CUT) * SLOW).toFixed(2);
const TRAP_FIX = slow(17.1) + 0.3;
const trapCold: Video = {
  ...coinFlip,
  id: 'w2-11-trap-two-knights',
  coldOpen: true,
  mateAt: slow(coinFlip.mateAt),
  endAt: TRAP_FIX + 4.6,
  duration: TRAP_FIX + 8.2,
  end: { title: 'DID YOU COPY TOO?', cta: 'COMMENT YES OR NO', sub: COMMENT_SUB },
  events: [
    ...coinFlip.events.map((e, i) => {
      const out = { ...e, t: slow(e.t) } as Ev;
      if ('dur' in out) out.dur = +(out.dur * SLOW).toFixed(2);
      if (Array.isArray(out.sfx)) out.sfx = out.sfx.filter((k) => k !== 'airhorn');
      // the first caption is the hook now
      if (i === 0 && out.k === 'caption') Object.assign(out, { t: 0, dur: 4.0, text: 'CHESS HACK: *COPY EVERY MOVE*' });
      return out;
    })
      // one idea at a time: the hook, the moves, the punishment (no coin, no speech bubbles)
      .filter((e) => e.k !== 'bubble' && e.k !== 'coin'),
    { t: TRAP_FIX, k: 'set', fen: fenAfter('e4 e5 Nf3 Nf6 Nxe5') },
    { t: TRAP_FIX, k: 'caption', dur: 4.6, text: 'STOP COPYING: *3...d6* FIRST' },
    { t: TRAP_FIX + 1.5, k: 'move', san: 'd6', sfx: 'ding' },
    { t: TRAP_FIX + 2.0, k: 'arrow', dur: 2.6, from: 'd6', to: 'e5', color: GREEN },
    { t: TRAP_FIX + 2.0, k: 'badge', dur: 2.6, text: 'SAFE', color: GREEN },
  ],
};

// --- F. Lists ---------------------------------------------------------------------------

function listVideo(o: {
  id: string;
  color: string;
  title: string;
  /** Who is talking, under the headline while the hook is up. */
  sub?: string;
  count: number;
  items: { n: number; title: string; body: string; expr?: Expr }[];
  outro: string;
  end: Video['end'];
}): Video {
  const ev: Ev[] = [];
  // the headline stands alone first: it is the hook
  let t = 2.4;
  for (const it of o.items) {
    // title alone (1.1 s), body types in (1.1 s), then reading time
    const dur = +(2.2 + hold(it.body) + 0.9).toFixed(2);
    ev.push({ t: +t.toFixed(2), k: 'item', dur, ...it });
    t += dur;
  }
  const outroDur = hold(o.outro) + 1.0;
  ev.push({ t: +t.toFixed(2), k: 'react', dur: outroDur, who: 'hero', expr: 'smug', text: o.outro });
  const endAt = +(t + outroDur).toFixed(2);
  return {
    id: o.id,
    villain: 'pawnguin',
    villainName: '',
    color: o.color,
    orientation: 'white',
    introTwist: '',
    layout: 'list',
    coldOpen: true,
    listTitle: o.title,
    listSub: o.sub,
    listCount: o.count,
    mateAt: endAt,
    endAt,
    duration: +(endAt + 3.6).toFixed(2),
    end: o.end,
    events: ev,
  };
}

// Elliot's script, cut to one short line per habit; the post caption carries the full wording.
const top5 = listVideo({
  id: 'w2-12-top5-not-improving',
  color: '#1E3A8A',
  title: 'STUCK AT YOUR RATING? *STOP DOING THESE 5.*',
  sub: 'FROM A *2370* BLITZ PLAYER',
  count: 5,
  items: [
    { n: 5, title: 'WATCHING WITHOUT PLAYING ALONG', body: "If you don't play the moves yourself, nothing sticks." },
    { n: 4, title: 'BULLET UNDER 2000', body: 'It trains speed. And your mistakes.', expr: 'shocked' },
    { n: 3, title: 'NO INCREMENT', body: 'You skip a third of the game. Endgames turn into premove chaos.' },
    { n: 2, title: 'RANDOM PUZZLES', body: 'Ten a day, and you never revisit the ones you missed.' },
    { n: 1, title: 'ONLY USING GAME REVIEW', body: 'You get the answer before you look for it. Think first, then check.', expr: 'shocked' },
  ],
  outro: 'I BUILT A FREE TRAINER AROUND THE FIX. IT TOOK ME TO *2370* BLITZ.',
  end: { title: 'WANT MY FULL GUIDE?', cta: "COMMENT 'BLUNDER'", sub: 'FREE TRAINER\nPATTERNCHESS.COM', hero: true },
});

// --- G. The 10 most common blunders, one real example each ---------------------------------
// Motif counts over 89,928 engine-flagged blunders from 37,277 games (D1, 2026-12-12).

interface BlunderSlide {
  n: number;
  title: string;
  times: string;
  fen: string;
  /** The move the player made. */
  played: string;
  /** What punished it (`allowed`), or the move that was there instead (`missed`). */
  line: string[];
  missed?: boolean;
  arrows: [string, string][];
  explain: string;
}

/** Seconds one blunder gets: the position, the mistake, the answer, then time to read. */
const SLIDE = 6.4;

function blunderVideo(slides: BlunderSlide[]): Video {
  const HOOK = 4.0;
  const s = seq();
  const stills: number[] = [2.0];
  const side = (fen: string) => (fen.split(' ')[1] === 'w' ? 'White' : 'Black');
  s.add({ k: 'caption', dur: HOOK, text: 'THE #1 BLUNDER IS *NOT A HANGING PIECE*' });
  s.add({ k: 'badge', dur: HOOK, text: 'WE CHECKED 37,277 REAL GAMES' });
  s.add({ k: 'note', dur: HOOK, text: 'The 10 most common blunders, each with a real example' });
  s.wait(HOOK);
  for (const b of slides) {
    const who = side(b.fen);
    // the player who errs sits at the bottom
    s.add({ k: 'set', fen: b.fen, orient: who === 'White' ? 'white' : 'black' });
    s.add({ k: 'caption', dur: SLIDE, text: `#${b.n} ${b.title}` });
    s.add({ k: 'badge', dur: SLIDE, text: b.times, color: b.n === 1 ? GOLD : '#FFFFFF' });
    s.add({ k: 'note', dur: 1.5, text: `${who} to move` });
    s.add({ k: 'move', san: b.played }, 1.5);
    s.add({ k: 'note', dur: 1.9, text: `${who} played ${b.played}` }, 1.5);
    if (b.missed) {
      // back to the position: the move that was there
      s.add({ k: 'set', fen: b.fen }, 2.9);
      s.add({ k: 'move', san: b.line[0], sfx: 'ding' }, 3.4);
      for (const [from, to] of b.arrows) s.add({ k: 'arrow', dur: SLIDE - 4.0, from, to, color: GREEN }, 3.9);
    } else {
      s.add({ k: 'move', san: b.line[0] }, 3.0);
      s.add({ k: 'shake', dur: 0.3, amp: 8 }, 3.0);
      for (const [from, to] of b.arrows) s.add({ k: 'arrow', dur: SLIDE - 3.6, from, to, color: RED }, 3.5);
    }
    s.add({ k: 'note', dur: SLIDE - 3.4, text: b.explain }, 3.4);
    stills.push(+(s.t + SLIDE - 0.3).toFixed(2));
    s.wait(SLIDE);
  }
  const mateAt = s.t;
  s.add({ k: 'react', dur: 3.2, who: 'hero', expr: 'smug', text: 'WHICH ONE IS *YOURS?*' });
  s.wait(3.2);
  return {
    id: 'w2-13-top10-blunders',
    villain: 'pawnguin',
    villainName: '',
    color: '#A3242B',
    orientation: 'white',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    startFen: slides[0].fen,
    mateAt,
    endAt: s.t,
    duration: +(s.t + 3.6).toFixed(2),
    stills: [...stills, +(s.t + 2.5).toFixed(2)],
    end: { title: 'WHICH ONE IS YOURS?', cta: 'COMMENT YOUR NUMBER', sub: 'FIND YOURS FREE\nPATTERNCHESS.COM', hero: true },
    events: s.ev,
  };
}

// One real, anonymous position per motif (move 6 to 20), every line checked with
// Stockfish 16 at depth 22. The quiet-move tag marks a blunder whose best move was
// neither a capture nor a check; one blunder can carry several tags.
const BLUNDERS: BlunderSlide[] = [
  { n: 10, title: 'FREE PIECE. *NOT TAKEN.*', times: '5,489 TIMES', fen: 'r1b2rk1/2p2pp1/p4q1p/1p1n4/8/P2P4/BPP2PPP/RN1Q1RK1 w - - 0 15', played: 'Nc3', line: ['Bxd5'], missed: true, arrows: [['a2', 'd5']], explain: 'Missed: Bxd5 wins a knight for free' },
  { n: 9, title: 'MISSED A *PIN*', times: '5,532 TIMES', fen: 'r1bqk2r/pppp1ppp/2nb1n2/8/2P5/2Q1PN2/PP3PPP/RNB1KB1R b KQkq - 4 6', played: 'O-O', line: ['Bb4'], missed: true, arrows: [['b4', 'e1']], explain: 'Missed: Bb4 pins the queen to the king' },
  { n: 8, title: 'WALKED INTO A *PIN*', times: '6,104 TIMES', fen: '2k2b2/pp5r/4pnp1/3rN2p/3n1B2/3P4/PPP2P2/RN2R1K1 w - - 2 20', played: 'Nxg6', line: ['Rg7'], arrows: [['g7', 'g1']], explain: 'Rg7 pins the knight to the king' },
  { n: 7, title: 'A *TRAPPED* PIECE', times: '6,509 TIMES', fen: 'r4rk1/pp2b1pp/1qn1p3/5p1b/3P4/P1N1PN1P/1P2B1P1/R2Q1RK1 b - - 0 15', played: 'Qxb2', line: ['Na4'], arrows: [['a4', 'b2']], explain: 'Na4: the queen has no way out' },
  { n: 6, title: 'MISSED A *FORK*', times: '7,337 TIMES', fen: 'r1bqk2r/pp2bppp/2p5/4N1P1/2P1P3/3B4/PP5P/RN1QK2R b KQkq - 0 12', played: 'Qd4', line: ['Qa5+'], missed: true, arrows: [['a5', 'e1'], ['a5', 'e5']], explain: 'Missed: Qa5+ hits the king and the knight' },
  { n: 5, title: 'WALKED INTO A *FORK*', times: '10,496 TIMES', fen: 'rn1q1rk1/pb2ppbp/1p1p2p1/3N4/2BNPP2/8/PPP3PP/R2Q1RK1 b - - 0 12', played: 'Qc8', line: ['Nxe7+'], arrows: [['e7', 'g8'], ['e7', 'c8']], explain: 'Nxe7+ forks the king and the queen' },
  { n: 4, title: 'MISSED A *DISCOVERED ATTACK*', times: '10,820 TIMES', fen: 'r2qk2r/pppb4/4p2p/3p2p1/3b4/2NB4/PPP2PPP/R2Q1RK1 w kq - 0 13', played: 'Qg4', line: ['Bg6+'], missed: true, arrows: [['g6', 'e8'], ['d1', 'd4']], explain: 'Missed: Bg6+ is check, and the queen takes on d4' },
  { n: 3, title: 'ALLOWED A *DISCOVERED ATTACK*', times: '11,352 TIMES', fen: 'r1bq1rk1/pp3ppp/3b1p2/3p4/8/5N1P/PPP2PP1/R1BQ1RK1 w - - 0 12', played: 'Qxd5', line: ['Bh2+'], arrows: [['h2', 'g1'], ['d8', 'd5']], explain: 'Bh2+ is check, and the queen behind it wins the queen' },
  { n: 2, title: 'LEFT A PIECE *HANGING*', times: '16,965 TIMES', fen: 'r1bqr1k1/1p1n1ppp/2pb1p2/p7/3P1B2/3B1P2/PPPQN1PP/2KR3R b - - 0 11', played: 'a4', line: ['Bxd6'], arrows: [['f4', 'd6']], explain: 'The bishop on d6 was attacked and undefended' },
  { n: 1, title: 'MISSED THE *QUIET MOVE*', times: '30,071 TIMES', fen: 'r1b2rk1/p1p2pp1/1p1bp2p/3Pq3/P1P5/4BB2/5PPP/R2Q1RK1 w - - 2 16', played: 'Bd4', line: ['Qxh2#'], arrows: [['e5', 'h2'], ['d6', 'h2']], explain: 'Qxh2 is mate. Only the quiet g3 stopped it.' },
];
const top10 = BLUNDERS.length ? blunderVideo(BLUNDERS) : null;

// --- H. Tier list: a plate to talk over ---------------------------------------------------
// The list sits in the top half; the bottom half is empty for the person talking
// (recorded over the plate with the green-screen effect, script in week2-concepts.md).
// Draft ranking from the Top 5 script's opinions: Elliot to confirm every row.

/** Seconds per item: the chip is big while it is being talked about, then drops into its row. */
const TIER_SLOT = 5;
const TIER_ITEMS = [
  ['C', 'Game review button'],
  ['D', 'Bullet under 2000'],
  ['B', 'Random puzzles'],
  ['C', 'Watching videos'],
  ['A', 'Increment games'],
  ['B', 'Opening study'],
  ['D', 'No-increment blitz'],
  ['A', 'Self-analysis first'],
  ['S', 'Drilling your own blunders'],
] as const;
const TIER_START = 3.0;
const TIER_DONE = TIER_START + TIER_ITEMS.length * TIER_SLOT;
const tierList: Video = {
  id: 'w2-14-tier-list',
  villain: 'pawnguin',
  villainName: '',
  color: '#2A2A2A',
  orientation: 'white',
  introTwist: '',
  layout: 'tier',
  plate: true,
  tierShow: TIER_SLOT - 1.2,
  coldOpen: true,
  listTitle: "I'M 2370. I RANKED HOW YOU *TRAIN.*",
  tiers: [
    { id: 'S', color: '#FF7F7F' },
    { id: 'A', color: '#FFBF7F' },
    { id: 'B', color: '#FFDF7F' },
    { id: 'C', color: '#BFFF7F' },
    { id: 'D', color: '#7FBFFF' },
  ],
  mateAt: TIER_DONE + 4.5,
  // no end card: the plate ends on the full list and the comment prompt
  endAt: TIER_DONE + 4.5,
  duration: TIER_DONE + 4.5,
  stills: [TIER_START + 2, TIER_DONE + 2],
  events: [
    ...TIER_ITEMS.map(([tier, text], i) => ({ t: TIER_START + i * TIER_SLOT, k: 'place', tier, text }) as Ev),
    { t: TIER_DONE + 0.5, k: 'caption', dur: 4.0, text: 'WHAT DID I GET *WRONG?* COMMENT.' },
  ],
};

export const WEEK2: Video[] = [
  threeRook, threePin, threeKnight,
  takeG6, takePawn, takeKing,
  elo550, elo1550,
  wcGame12, wcGame5,
  trapCold,
  top5,
  ...(top10 ? [top10] : []),
  tierList,
];
