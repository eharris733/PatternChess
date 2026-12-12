// Week 2 batch: 14 cold-open shorts that each ask the viewer something in the
// first frame (concepts and captions: marketing/social/week2-concepts.md).
//
// Where the content comes from, so nobody has to trust a caption:
// - three ratings: real blunder positions from PatternChess games, the move is
//   the top choice of the Maia-1100 / 1500 / 1900 net (public/maia), and every
//   verdict is native Stockfish at depth 21+;
// - take it or leave it: positions where several PatternChess players made the
//   same losing move (aggregate counts only, never who);
// - guess the Elo: two real games with the names left out;
// - World Championship: Sindarov vs Gukesh, 2026, from the official
//   Lichess broadcast PGN, turning points found with Stockfish.
import { coinFlip, type Ev, type Expr, type Video, type Who } from './videos.ts';

const RED = '#E0241B';
const GOLD = '#F2C230';
const GREEN = '#2FBF4A';

/** Moves played back to back, `step` seconds apart. */
function run(t0: number, step: number, line: string): Ev[] {
  return line.split(' ').map((san, i) => ({ t: +(t0 + i * step).toFixed(2), k: 'move', san }) as Ev);
}

const COMMENT_SUB = 'TRAIN YOUR OWN BLUNDERS FREE\nPATTERNCHESS.COM';

// --- A. Same position, three ratings ---------------------------------------------

interface Tier {
  rating: number;
  who: Who;
  say: string;
  san: string;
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
  threat: [string, string][];
  tiers: [Tier, Tier, Tier];
}): Video {
  const SEG = 5.2;
  const ev: Ev[] = [
    { t: 0, k: 'caption', dur: 2.3, text: 'SAME POSITION. *3 RATINGS.*' },
    { t: 0, k: 'badge', dur: 2.3, text: `${o.toMove} TO MOVE. WHAT DO YOU PLAY?` },
    ...o.threat.map(([from, to]) => ({ t: 0.5, k: 'arrow', dur: 1.8, from, to, color: RED }) as Ev),
  ];
  o.tiers.forEach((tr, i) => {
    const T = +(2.4 + i * SEG).toFixed(2);
    if (i > 0) ev.push({ t: T, k: 'set', fen: o.fen });
    ev.push({ t: T, k: 'badge', dur: SEG - 0.05, text: `RATED ${tr.rating}`, who: tr.who, color: tr.best ? GOLD : '#FFFFFF' });
    ev.push({ t: T + 0.05, k: 'bubble', dur: 1.7, who: tr.who, expr: 'smug', text: tr.say });
    ev.push({ t: T + 1.1, k: 'move', san: tr.san, sfx: tr.best ? 'ding' : 'squeak' });
    if (tr.best) {
      for (const [from, to] of tr.arrows ?? []) ev.push({ t: T + 1.3, k: 'arrow', dur: 3.6, from, to, color: GREEN });
      ev.push({ t: T + 1.5, k: 'stamp', dur: 1.2, text: tr.verdict, color: GREEN, size: 140, sfx: 'airhorn' });
      ev.push({ t: T + 1.5, k: 'punch', amt: 0.1 });
      ev.push({ t: T + 2.0, k: 'caption', dur: SEG - 2.1, text: tr.why });
    } else {
      ev.push({ t: T + 2.0, k: 'move', san: tr.reply!, sfx: 'boom' });
      ev.push({ t: T + 2.0, k: 'shake', dur: 0.5, amp: 16 });
      if (i === 0) ev.push({ t: T + 2.0, k: 'impact' });
      for (const [from, to] of tr.arrows ?? []) ev.push({ t: T + 2.1, k: 'arrow', dur: 2.9, from, to, color: RED });
      ev.push({ t: T + 2.3, k: 'stamp', dur: 1.1, text: tr.verdict, color: RED, size: 140 });
      ev.push({ t: T + 2.6, k: 'caption', dur: SEG - 2.7, text: tr.why });
    }
  });
  const end = +(2.4 + 3 * SEG).toFixed(2);
  ev.push({ t: end, k: 'set', fen: o.fen });
  ev.push({ t: end, k: 'caption', dur: 1.7, text: 'WHICH ONE *ARE YOU?*' });
  ev.push({ t: end, k: 'note', dur: 1.7, text: 'MOVES: MAIA, TRAINED ON HUMAN GAMES' });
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
    endAt: end + 1.7,
    duration: end + 4.5,
    end: { title: 'WHICH MOVE DID YOU PICK?', cta: 'COMMENT YOUR MOVE', sub: 'PLAY THE VILLAINS FREE\nPATTERNCHESS.COM' },
    events: ev,
  };
}

// Rook attacked: move it (-2.9), trade first (-1.1), or counterattack (+1.5).
const threeRook = threeRatings({
  id: 'w2-01-three-rook',
  villain: 'clown-with-the-crown',
  color: '#A3242B',
  fen: 'r1b2rk1/pp1n2pp/1qn1N3/3pp3/1b1P4/3B1N2/PP1B1PPP/R2Q1RK1 b - - 0 13',
  toMove: 'BLACK',
  threat: [['e6', 'f8']],
  tiers: [
    { rating: 1100, who: 'en-purrsant', say: 'My rook is attacked. I move it.', san: 'Re8', reply: 'Bxh7+', verdict: 'BLUNDER', why: '*Bxh7+!* THE ATTACK IS ON', arrows: [['h7', 'g8']] },
    { rating: 1500, who: 'two-knights', say: 'Trade first. Think later.', san: 'Bxd2', reply: 'Nxf8', verdict: 'MISTAKE', why: '*Nxf8.* DOWN THE EXCHANGE' },
    { rating: 1900, who: 'clown-with-the-crown', say: 'Attacked? I attack two things back.', san: 'e4', verdict: 'BEST MOVE', best: true, why: '*e4!* FORKS TWO PIECES', arrows: [['e4', 'd3'], ['e4', 'f3']] },
  ],
});

// The e-file: develop (-5.9), take the knight (-3.8), or hit the queen (0.1).
const threePin = threeRatings({
  id: 'w2-02-three-pin',
  villain: 'smothered-mate',
  color: '#2A2A2A',
  fen: 'r2qk1nr/p3bppp/2p5/8/4N3/5N2/PPbBQPPP/R4RK1 b kq - 3 14',
  toMove: 'BLACK',
  threat: [['e2', 'e8']],
  tiers: [
    { rating: 1100, who: 'poisoned-pawn', say: 'Develop a piece. Always.', san: 'Nf6', reply: 'Nxf6+', verdict: 'BLUNDER', why: '*Nxf6+!* THE e-FILE RIPS OPEN', arrows: [['e2', 'e7']] },
    { rating: 1500, who: 'rookler', say: 'Take the knight. Problem solved.', san: 'Bxe4', reply: 'Qxe4', verdict: 'STILL LOST', why: '*Qxe4.* THE PIN NEVER LEFT', arrows: [['e4', 'e7']] },
    { rating: 1900, who: 'smothered-mate', say: 'Your queen is the problem. I hit it.', san: 'Bd3', verdict: 'ONLY MOVE', best: true, why: '*Bd3!* HITS THE QUEEN. HOLDS.', arrows: [['d3', 'e2']] },
  ],
});

// A pawn to win back: cxd5 (-3.6), castle (-1.4), or Nxd5 (+0.6).
const threeKnight = threeRatings({
  id: 'w2-03-three-knight',
  villain: 'queen-octopus',
  color: '#5B3A7A',
  fen: 'r2qk2r/pp3pbp/2p2np1/3Pn3/6P1/2NBB2P/PPP1QP2/R3K2R b KQkq - 0 12',
  toMove: 'BLACK',
  threat: [['e2', 'e8']],
  tiers: [
    { rating: 1100, who: 'en-purrsant', say: 'Pawn takes pawn. Easy.', san: 'cxd5', reply: 'Bb5+', verdict: 'BLUNDER', why: '*Bb5+!* THE KING IS STUCK', arrows: [['b5', 'e8']] },
    { rating: 1500, who: 'two-knights', say: 'Castle first. Safety.', san: 'O-O', reply: 'dxc6', verdict: 'MISTAKE', why: '*dxc6.* THE PAWN NEVER COMES BACK' },
    { rating: 1900, who: 'queen-octopus', say: 'Knight takes. With tempo.', san: 'Nxd5', verdict: 'BEST MOVE', best: true, why: '*Nxd5!* PAWN BACK, PIECES OUT' },
  ],
});

// --- B. Take it or leave it --------------------------------------------------------

function takeIt(o: {
  id: string;
  villain: string;
  color: string;
  /** Moves from the starting position to the question. */
  setup: string;
  setupStep: number;
  question: string;
  hint: [string, string];
  /** What real players did, on screen once the countdown ends. */
  fell: string;
  note: string;
  bait: string;
  /** The punishment: move, optional caption / stamp / bubble. */
  punish: { san: string; gap?: number; caption?: string; stamp?: string; bubble?: string; arrows?: [string, string][]; big?: boolean }[];
  fixFen: string;
  fixSan: string;
  fixText: string;
  fixArrow?: [string, string];
  endTitle: string;
}): Video {
  const n = o.setup.split(' ').length;
  const asked = +(0.25 + n * o.setupStep + 0.25).toFixed(2);
  const ev: Ev[] = [
    { t: 0, k: 'caption', dur: asked + 3.5, text: o.question },
    ...run(0.25, o.setupStep, o.setup),
    { t: asked, k: 'arrow', dur: 3.4, from: o.hint[0], to: o.hint[1], color: GOLD },
    { t: asked, k: 'choice', dur: 3.5, count: 3, a: 'YES', b: 'NO', reveal: 'a' },
  ];
  let t = +(asked + 3.5).toFixed(2);
  ev.push({ t, k: 'caption', dur: 1.5, text: o.fell });
  ev.push({ t, k: 'note', dur: 1.5, text: o.note });
  ev.push({ t: t + 0.15, k: 'move', san: o.bait, sfx: 'cash' });
  t += 1.5;
  for (const p of o.punish) {
    ev.push({ t, k: 'move', san: p.san, sfx: p.big ? ['boom', 'clash'] : undefined });
    if (p.big) {
      ev.push({ t, k: 'impact' });
      ev.push({ t, k: 'shake', dur: 0.6, amp: 20 });
    }
    for (const [from, to] of p.arrows ?? []) ev.push({ t: t + 0.05, k: 'arrow', dur: 1.4, from, to, color: RED });
    if (p.caption) ev.push({ t: t + 0.05, k: 'caption', dur: (p.gap ?? 0.8) + 0.5, text: p.caption });
    if (p.stamp) {
      ev.push({ t: t + 0.1, k: 'stamp', dur: 1.2, text: p.stamp, color: RED, size: 140 });
      ev.push({ t, k: 'flash', color: RED });
    }
    if (p.bubble) ev.push({ t: t + 0.2, k: 'bubble', dur: 1.5, who: 'villain', expr: 'smug', text: p.bubble });
    t = +(t + (p.gap ?? 0.8)).toFixed(2);
  }
  t = +(t + 0.9).toFixed(2);
  const mateAt = t;
  ev.push({ t, k: 'set', fen: o.fixFen });
  ev.push({ t, k: 'caption', dur: 2.4, text: o.fixText });
  ev.push({ t: t + 0.6, k: 'move', san: o.fixSan, sfx: 'ding' });
  if (o.fixArrow) ev.push({ t: t + 0.8, k: 'arrow', dur: 1.6, from: o.fixArrow[0], to: o.fixArrow[1], color: GREEN });
  ev.push({ t: t + 0.9, k: 'stamp', dur: 1.0, text: 'SAFE', color: GREEN, size: 130 });
  const endAt = +(t + 2.4).toFixed(2);
  return {
    id: o.id,
    villain: o.villain,
    villainName: '',
    color: o.color,
    orientation: 'black',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    mateAt,
    endAt,
    duration: +(endAt + 2.8).toFixed(2),
    end: { title: o.endTitle, cta: 'COMMENT YES OR NO', sub: COMMENT_SUB },
    events: ev,
  };
}

// 22 players answered the early queen raid with g6: Qxe5+ wins the rook.
const takeG6 = takeIt({
  id: 'w2-04-take-g6',
  villain: 'queen-octopus',
  color: '#5B3A7A',
  setup: 'e4 e5 Qh5',
  setupStep: 0.4,
  question: 'KICK THE QUEEN WITH *g6?*',
  hint: ['g7', 'g6'],
  fell: '*22 PLAYERS* PLAYED IT',
  note: 'REAL PATTERNCHESS GAMES',
  bait: 'g6',
  punish: [
    { san: 'Qxe5+', gap: 1.6, caption: '*FORK.* KING AND ROOK', arrows: [['e5', 'e8'], ['e5', 'h8']], big: true, bubble: 'Thank you for the rook.' },
    { san: 'Qe7', gap: 0.7 },
    { san: 'Qxh8', gap: 0.8, stamp: 'ROOK GONE' },
  ],
  fixFen: 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2',
  fixSan: 'Nc6',
  fixText: 'THE FIX: *Nc6.* GUARD e5 FIRST.',
  fixArrow: ['c6', 'e5'],
  endTitle: 'WOULD YOU HAVE KICKED THE QUEEN?',
});

// The e4 pawn looks free after 3.c3: Qa4+ picks up the knight.
const takePawn = takeIt({
  id: 'w2-05-take-pawn',
  villain: 'poisoned-pawn',
  color: '#2F7A3A',
  setup: 'e4 d6 Nf3 Nf6 c3',
  setupStep: 0.32,
  question: 'FREE PAWN ON e4. *TAKE IT?*',
  hint: ['f6', 'e4'],
  fell: 'REAL PLAYERS *TOOK IT*',
  note: '4 PLAYERS IN PATTERNCHESS GAMES',
  bait: 'Nxe4',
  punish: [
    { san: 'Qa4+', gap: 1.6, caption: '*CHECK.* AND THE KNIGHT.', arrows: [['a4', 'e8'], ['a4', 'e4']], big: true, bubble: 'Every free pawn has thorns.' },
    { san: 'Nc6', gap: 0.7 },
    { san: 'Qxe4', gap: 0.8, stamp: 'KNIGHT GONE' },
  ],
  fixFen: 'rnbqkb1r/ppp1pppp/3p1n2/8/4P3/2P2N2/PP1P1PPP/RNBQKB1R b KQkq - 0 3',
  fixSan: 'e5',
  fixText: 'THE FIX: LEAVE IT. *PLAY e5.*',
  endTitle: 'WOULD YOU HAVE TAKEN IT?',
});

// Fried Liver: 7...Kg8 walks into a queen sacrifice and mate.
const takeKing = takeIt({
  id: 'w2-06-take-king',
  villain: 'smothered-mate',
  color: '#2A2A2A',
  setup: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+',
  setupStep: 0.22,
  question: 'CHECK. *RUN TO g8?*',
  hint: ['f7', 'g8'],
  fell: 'REAL PLAYERS *RAN*',
  note: '4 PLAYERS IN PATTERNCHESS GAMES',
  bait: 'Kg8',
  punish: [
    { san: 'Qxd5+', gap: 1.3, caption: 'A *QUEEN SACRIFICE?*', arrows: [['d5', 'g8']], big: true, bubble: "Let's talk about your king's future." },
    { san: 'Qxd5', gap: 0.9, caption: 'FREE QUEEN *LOL*' },
    { san: 'Bxd5+', gap: 0.8 },
    { san: 'Be6', gap: 0.8, caption: 'BLOCKED IT. *FINE.*' },
    { san: 'Bxe6#', gap: 0.9, stamp: 'CHECKMATE', big: true },
  ],
  fixFen: 'r1bq1b1r/ppp2kpp/2n5/3np3/2B5/5Q2/PPPP1PPP/RNB1K2R b KQ - 1 7',
  fixSan: 'Ke6',
  fixText: 'THE FIX: *Ke6.* YES, FORWARD.',
  fixArrow: ['e6', 'd5'],
  endTitle: 'WOULD YOU HAVE RUN?',
});

// --- C. Guess the Elo ----------------------------------------------------------------

function guessElo(o: { id: string; villain: string; color: string; mateAt: number; reveal: string; big: string; shock: string; events: Ev[] }): Video {
  const R = o.mateAt + 1.7;
  return {
    id: o.id,
    villain: o.villain,
    villainName: '',
    color: o.color,
    orientation: 'white',
    introTwist: '',
    layout: 'board',
    coldOpen: true,
    mateAt: R,
    endAt: R + 2.6,
    duration: R + 5.4,
    end: { title: 'DID YOU GUESS IT?', cta: 'COMMENT YOUR GUESS', sub: 'REAL GAME. NAMES LEFT OUT.\nPATTERNCHESS.COM' },
    events: [
      { t: 0, k: 'caption', dur: 2.0, text: 'GUESS THE *ELO*' },
      { t: 0, k: 'badge', dur: R, text: 'ELO: #' },
      ...o.events,
      { t: o.mateAt, k: 'caption', dur: 1.7, text: 'SO... *WHAT ELO?*', sfx: 'riser' },
      { t: R, k: 'badge', dur: 2.6, text: o.reveal, color: GOLD },
      { t: R, k: 'stamp', dur: 1.0, text: o.big, color: GOLD, size: 190, sfx: ['boom', 'airhorn'] },
      { t: R, k: 'impact' },
      { t: R + 1.1, k: 'react', dur: 1.5, who: 'hero', expr: 'shocked', text: o.shock },
    ],
  };
}

// 529 vs 571: a hanging queen nobody takes, a free bishop ignored, a fork answered with a5.
const elo550 = guessElo({
  id: 'w2-07-elo-hanging-queen',
  villain: 'pawnguin',
  color: '#1F6F8B',
  mateAt: 16.8,
  reveal: '529 vs 571',
  big: '529',
  shock: 'BOTH UNDER 600',
  events: [
    ...run(0.4, 0.3, 'e4 e5 Qh5 Nc6 Bc4 Nh6'),
    { t: 2.5, k: 'move', san: 'g4' },
    { t: 3.0, k: 'move', san: 'g6' },
    { t: 3.7, k: 'move', san: 'Qh4', sfx: 'boing' },
    { t: 3.75, k: 'caption', dur: 1.5, text: 'QUEEN *HANGING*' },
    { t: 3.8, k: 'arrow', dur: 1.4, from: 'd8', to: 'h4', color: RED },
    { t: 3.8, k: 'glow', dur: 1.4, squares: ['h4'], color: RED },
    { t: 5.3, k: 'move', san: 'd5', sfx: 'squeak' },
    { t: 5.35, k: 'caption', dur: 1.4, text: "...BLACK *DIDN'T TAKE IT*" },
    { t: 5.4, k: 'pow', dur: 0.8, text: '??', at: 'd5', color: GOLD },
    { t: 6.8, k: 'move', san: 'g5' },
    { t: 7.4, k: 'move', san: 'Ng8', sfx: 'squeak' },
    { t: 7.45, k: 'caption', dur: 1.4, text: 'FREE BISHOP. *IGNORED.*' },
    { t: 7.5, k: 'arrow', dur: 1.3, from: 'd5', to: 'c4', color: RED },
    { t: 8.9, k: 'caption', dur: 2.6, text: 'IT GETS *WORSE*' },
    ...run(8.9, 0.42, 'exd5 Nce7 Nf3 h5 Nxe5 f6 d6 Qxd6'),
    { t: 12.4, k: 'move', san: 'Nf7', sfx: 'boom' },
    { t: 12.4, k: 'shake', dur: 0.5, amp: 16 },
    { t: 12.45, k: 'caption', dur: 1.2, text: 'FORK: *QUEEN AND ROOK*' },
    { t: 12.5, k: 'arrow', dur: 1.1, from: 'f7', to: 'd6', color: RED },
    { t: 12.5, k: 'arrow', dur: 1.1, from: 'f7', to: 'h8', color: RED },
    { t: 13.7, k: 'move', san: 'a5', sfx: 'honk' },
    { t: 13.75, k: 'caption', dur: 1.1, text: 'BLACK PLAYED *a5*' },
    { t: 13.8, k: 'pow', dur: 0.8, text: '??', at: 'a5', color: GOLD },
    { t: 14.9, k: 'move', san: 'Nxd6+', sfx: ['boom', 'cash'] },
    { t: 14.9, k: 'impact' },
    { t: 15.5, k: 'move', san: 'cxd6' },
    { t: 15.9, k: 'move', san: 'Bb5+' },
    { t: 15.95, k: 'caption', dur: 0.85, text: 'BLACK *RESIGNED*' },
  ],
});

// 1550 vs 1609: a Danish Gambit, two piece sacrifices, then a mate in one walked into.
const elo1550 = guessElo({
  id: 'w2-08-elo-all-in',
  villain: 'clown-with-the-crown',
  color: '#A3242B',
  mateAt: 16.6,
  reveal: '1550 vs 1609',
  big: '1550',
  shock: 'NOT 600. 1550.',
  events: [
    ...run(0.4, 0.27, 'e4 e5 d4 exd4 c3 Nc6 Bc4 dxc3 Nf3 cxb2 Bxb2'),
    { t: 2.0, k: 'caption', dur: 1.7, text: 'GAMBIT: *TWO PAWNS* GONE' },
    ...run(3.8, 0.4, 'Qe7 O-O Qb4'),
    { t: 5.3, k: 'move', san: 'Bxf7+', sfx: ['boom', 'cash'] },
    { t: 5.3, k: 'shake', dur: 0.5, amp: 16 },
    { t: 5.35, k: 'caption', dur: 1.5, text: 'SACS THE *BISHOP*' },
    ...run(6.2, 0.5, 'Kxf7 Ne5+ Ke8 Ba3 Qd4 Qh5+ g6'),
    { t: 9.9, k: 'move', san: 'Nxg6', sfx: ['boom', 'cash'] },
    { t: 9.9, k: 'shake', dur: 0.5, amp: 16 },
    { t: 9.95, k: 'caption', dur: 1.5, text: 'SACS THE *KNIGHT*' },
    ...run(10.7, 0.5, 'hxg6 Qxg6+ Kd8'),
    { t: 12.3, k: 'move', san: 'Bxf8' },
    { t: 12.35, k: 'caption', dur: 1.2, text: '*ALL IN*' },
    { t: 12.9, k: 'move', san: 'Qe5' },
    { t: 13.7, k: 'move', san: 'Bg7', sfx: 'squeak' },
    { t: 13.75, k: 'caption', dur: 1.1, text: 'ATTACKS THE *ROOK...*' },
    { t: 14.2, k: 'arrow', dur: 0.7, from: 'e5', to: 'h2', color: RED },
    { t: 14.3, k: 'zoom', dur: 0.6, at: 'h2', scale: 1.4 },
    { t: 14.9, k: 'move', san: 'Qxh2#', sfx: ['boom', 'clash'] },
    { t: 14.9, k: 'impact' },
    { t: 14.9, k: 'flash', color: RED },
    { t: 14.9, k: 'shake', dur: 0.8, amp: 24 },
    { t: 14.95, k: 'stamp', dur: 1.1, text: 'CHECKMATE', color: RED },
    { t: 15.0, k: 'caption', dur: 1.5, text: '*MATE IN ONE.* WALKED INTO IT.' },
  ],
});

// --- D. World Championship 2026 --------------------------------------------------------

const WC_END_SUB = 'TRAIN YOUR TACTICS FREE\nPATTERNCHESS.COM';

// Game 12, after 33.Bf2: Sindarov's 33...Qe2+ ended the last decisive game (0-1).
const wcGame12: Video = {
  id: 'w2-09-wc-game12',
  villain: 'rookler',
  villainName: '',
  color: '#1E3A8A',
  orientation: 'black',
  introTwist: '',
  layout: 'board',
  coldOpen: true,
  startFen: '1k2r3/1ppbrpR1/p2pq3/7p/2PB1b1P/1PPB1P2/P1K2Q2/7R w - - 2 32',
  mateAt: 14.4,
  endAt: 17.0,
  duration: 19.8,
  end: { title: 'DID YOU SEE THE QUEEN SAC?', cta: 'COMMENT YES OR NO', sub: WC_END_SUB, hero: true },
  events: [
    { t: 0, k: 'caption', dur: 2.7, text: 'WORLD CHAMPIONSHIP. *GAME 12.*' },
    { t: 0, k: 'badge', dur: 6.3, text: 'SINDAROV 6 – 5 GUKESH' },
    { t: 0.7, k: 'move', san: 'Qg2' },
    { t: 1.3, k: 'move', san: 'c5' },
    { t: 1.9, k: 'move', san: 'Bf2' },
    { t: 2.8, k: 'caption', dur: 3.5, text: 'SINDAROV TO MOVE. *SEE IT?*' },
    { t: 3.0, k: 'choice', dur: 3.3, count: 3, a: 'I SEE IT', b: 'NO IDEA' },
    { t: 6.3, k: 'move', san: 'Qe2+', sfx: ['boom', 'clash'] },
    { t: 6.3, k: 'impact' },
    { t: 6.3, k: 'flash', color: GOLD },
    { t: 6.3, k: 'shake', dur: 0.7, amp: 20 },
    { t: 6.35, k: 'stamp', dur: 1.2, text: 'QUEEN SACRIFICE', color: GOLD, size: 120 },
    { t: 6.4, k: 'caption', dur: 2.0, text: 'SINDAROV: *Qe2+!!*' },
    { t: 6.5, k: 'arrow', dur: 1.8, from: 'd3', to: 'e2', color: RED },
    { t: 8.4, k: 'caption', dur: 1.6, text: 'SINDAROV WINS. *0–1.*' },
    { t: 8.4, k: 'badge', dur: 1.6, text: 'SINDAROV 7 – 5 GUKESH', color: GOLD },
    { t: 10.0, k: 'badge', dur: 4.4, text: 'WHY? IF THE BISHOP TAKES...' },
    { t: 10.2, k: 'move', san: 'Bxe2', sfx: 'cash' },
    { t: 10.9, k: 'move', san: 'Rxe2+', sfx: 'boom' },
    { t: 11.6, k: 'move', san: 'Kd1' },
    { t: 12.3, k: 'move', san: 'Bf5', sfx: 'boom' },
    { t: 12.35, k: 'caption', dur: 2.0, text: 'FOUR PIECES ON *ONE KING*' },
    { t: 12.4, k: 'arrow', dur: 1.9, from: 'e2', to: 'f2', color: RED },
    { t: 12.4, k: 'arrow', dur: 1.9, from: 'f5', to: 'c2', color: RED },
    { t: 14.4, k: 'caption', dur: 2.5, text: 'ONE DRAW LATER: *CHAMPION*' },
    { t: 14.4, k: 'badge', dur: 2.5, text: 'FINAL: 7.5 – 5.5', color: GOLD },
  ],
};

// Game 5: a queen trade in a level position (engine 0.00) that lost a rook ending.
const WC5_FEN = '3rk3/5p1p/p3p1pP/1p1qP1P1/P1p5/2P1QPK1/1P6/R7 b - - 0 31';
const wcGame5: Video = {
  id: 'w2-10-wc-game5',
  villain: 'rookler',
  villainName: '',
  color: '#1E3A8A',
  orientation: 'black',
  introTwist: '',
  layout: 'board',
  coldOpen: true,
  startFen: '3rk3/5p1p/p3p1pP/1p1qP1P1/P1p5/2P1Q1K1/1P3P2/R7 w - - 1 31',
  mateAt: 15.9,
  endAt: 18.4,
  duration: 21.2,
  end: { title: 'WOULD YOU HAVE TRADED?', cta: 'COMMENT YES OR NO', sub: WC_END_SUB, hero: true },
  events: [
    { t: 0, k: 'caption', dur: 2.5, text: 'WORLD CHAMPIONSHIP. *GAME 5.*' },
    { t: 0, k: 'badge', dur: 2.5, text: 'MATCH SCORE: 2 – 2' },
    { t: 0.9, k: 'move', san: 'f3' },
    { t: 2.6, k: 'caption', dur: 3.6, text: 'GUKESH: *TRADE QUEENS?*' },
    { t: 2.6, k: 'badge', dur: 3.6, text: 'ENGINE: 0.00' },
    { t: 2.8, k: 'arrow', dur: 3.3, from: 'd5', to: 'd2', color: GOLD },
    { t: 2.8, k: 'choice', dur: 3.4, count: 3, a: 'YES', b: 'NO', reveal: 'a' },
    { t: 6.2, k: 'caption', dur: 1.7, text: 'THE WORLD CHAMPION SAID *YES*' },
    { t: 6.35, k: 'move', san: 'Qd2', sfx: 'squeak' },
    ...run(7.6, 0.5, 'Qxd2 Rxd2 axb5 axb5'),
    { t: 7.9, k: 'caption', dur: 1.8, text: 'QUEENS OFF. *LOOKS EQUAL.*' },
    { t: 9.7, k: 'caption', dur: 1.3, text: 'BUT THE ROOK *GETS IN*' },
    { t: 9.7, k: 'move', san: 'Ra8+', sfx: 'alarm' },
    { t: 10.3, k: 'move', san: 'Ke7' },
    { t: 11.0, k: 'move', san: 'Rh8', sfx: 'boom' },
    { t: 11.0, k: 'shake', dur: 0.5, amp: 16 },
    { t: 11.05, k: 'caption', dur: 2.3, text: 'THE h7 PAWN *FALLS*' },
    { t: 11.1, k: 'arrow', dur: 1.4, from: 'h8', to: 'h7', color: RED },
    { t: 11.9, k: 'move', san: 'Rd8' },
    { t: 12.6, k: 'move', san: 'Rxh7', sfx: ['cash', 'boom'] },
    { t: 12.6, k: 'flash', color: RED },
    { t: 12.65, k: 'stamp', dur: 1.1, text: 'LOST', color: RED },
    { t: 12.65, k: 'badge', dur: 3.2, text: 'ENGINE: WHITE +3.1', color: RED },
    { t: 14.0, k: 'caption', dur: 1.8, text: 'SINDAROV WINS. *3 – 2.*' },
    { t: 15.9, k: 'set', fen: WC5_FEN },
    { t: 15.9, k: 'caption', dur: 2.4, text: 'THE DRAW: *...bxa4*' },
    { t: 15.9, k: 'badge', dur: 2.4, text: 'ENGINE: 0.00' },
    { t: 16.5, k: 'move', san: 'bxa4', sfx: 'ding' },
    { t: 16.8, k: 'stamp', dur: 1.0, text: 'EQUAL', color: GREEN, size: 130 },
  ],
};

// --- E. Control: last week's trap format, minus the 3.4 s intro, plus the fix ----------

const CUT = 3.4;
const trapCold: Video = {
  ...coinFlip,
  id: 'w2-11-trap-two-knights',
  coldOpen: true,
  mateAt: coinFlip.mateAt - CUT,
  endAt: 16.3,
  duration: 19.1,
  events: [
    ...coinFlip.events.map((e) => ({ ...e, t: +(e.t - CUT).toFixed(2) }) as Ev),
    { t: 13.9, k: 'set', fen: 'rnbqkb1r/pppp1ppp/5n2/4N3/4P3/8/PPPP1PPP/RNBQKB1R b KQkq - 0 3' },
    { t: 13.9, k: 'caption', dur: 2.4, text: 'THE FIX: *3...d6* FIRST' },
    { t: 14.5, k: 'move', san: 'd6', sfx: 'ding' },
    { t: 14.7, k: 'arrow', dur: 1.6, from: 'd6', to: 'e5', color: GREEN },
    { t: 14.8, k: 'stamp', dur: 1.0, text: 'SAFE', color: GREEN, size: 130 },
  ],
};

// --- F. Lists ---------------------------------------------------------------------------

function listVideo(o: {
  id: string;
  color: string;
  title: string;
  count: number;
  items: { n: number; dur: number; title: string; body?: string; stat?: string; bar?: number; expr?: Expr }[];
  outro: string;
  outroDur: number;
  end: Video['end'];
}): Video {
  const ev: Ev[] = [];
  let t = 0.3;
  for (const it of o.items) {
    ev.push({ t: +t.toFixed(2), k: 'item', ...it });
    t += it.dur;
  }
  ev.push({ t: +t.toFixed(2), k: 'react', dur: o.outroDur, who: 'hero', expr: 'smug', text: o.outro });
  const endAt = +(t + o.outroDur).toFixed(2);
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
    listCount: o.count,
    mateAt: endAt,
    endAt,
    duration: +(endAt + 3.0).toFixed(2),
    end: o.end,
    events: ev,
  };
}

// Elliot's script; the caption carries the full wording.
const top5 = listVideo({
  id: 'w2-12-top5-not-improving',
  color: '#1E3A8A',
  title: "5 WAYS YOU'RE *NOT* GETTING BETTER AT CHESS",
  count: 5,
  items: [
    { n: 5, dur: 6.2, title: 'WATCHING VIDEOS WITHOUT PLAYING ALONG', body: "Creators know a lot. But if you don't play the moves yourself, none of it sticks." },
    { n: 4, dur: 6.2, title: 'BULLET UNDER 2000', body: 'Bullet trains instincts and mouse speed. Under 2000, it mostly trains your mistakes.', expr: 'shocked' },
    { n: 3, dur: 6.2, title: 'PLAYING WITHOUT INCREMENT', body: 'You lose a third of every game: the endgame turns into premove chaos.' },
    { n: 2, dur: 5.6, title: 'SOLVING RANDOM PUZZLES', body: 'Ten puzzles a day, and you never go back to the ones you missed.' },
    { n: 1, dur: 7.4, title: 'ONLY USING GAME REVIEW', body: 'It hands you the answer before you look for it. Find your own idea first. Then check the engine.', expr: 'shocked' },
  ],
  outro: 'I BUILT A FREE TRAINER AROUND THE FIX. IT GOT ME TO 2370 BLITZ.',
  outroDur: 3.4,
  end: { title: 'WANT MY FULL GUIDE?', cta: "COMMENT 'BLUNDER'", sub: 'FREE TRAINER\nPATTERNCHESS.COM', hero: true },
});

// Motif counts over 89,928 engine-flagged blunders from 37,277 games (D1, 2026-12-12).
const TOP = 30071;
const top10 = listVideo({
  id: 'w2-13-top10-blunders',
  color: '#A3242B',
  title: 'THE 10 MOST COMMON BLUNDERS IN *37,277* REAL GAMES',
  count: 10,
  items: [
    { n: 10, dur: 2.3, title: "DIDN'T TAKE A FREE PIECE", stat: '5,489 TIMES', bar: 5489 / TOP },
    { n: 9, dur: 2.3, title: 'MISSED A PIN', stat: '5,532 TIMES', bar: 5532 / TOP },
    { n: 8, dur: 2.3, title: 'WALKED INTO A PIN', stat: '6,104 TIMES', bar: 6104 / TOP },
    { n: 7, dur: 2.3, title: 'TRAPPED PIECES', stat: '6,509 TIMES', bar: 6509 / TOP },
    { n: 6, dur: 2.3, title: 'MISSED A FORK', stat: '7,337 TIMES', bar: 7337 / TOP },
    { n: 5, dur: 2.3, title: 'WALKED INTO A FORK', stat: '10,496 TIMES', bar: 10496 / TOP },
    { n: 4, dur: 2.4, title: 'MISSED A DISCOVERED ATTACK', stat: '10,820 TIMES', bar: 10820 / TOP },
    { n: 3, dur: 2.6, title: 'WALKED INTO A DISCOVERED ATTACK', stat: '11,352 TIMES', bar: 11352 / TOP, expr: 'shocked' },
    { n: 2, dur: 3.0, title: 'LEFT A PIECE HANGING', stat: '16,965 TIMES', bar: 16965 / TOP, expr: 'shocked' },
    { n: 1, dur: 4.4, title: 'MISSED THE QUIET DEFENSIVE MOVE', stat: '30,071 TIMES', bar: 1, body: 'No tactic to find. One calm move held. They played another.', expr: 'shocked' },
  ],
  outro: 'WHICH ONE IS YOURS?',
  outroDur: 1.8,
  end: { title: 'WHICH ONE IS YOURS?', cta: 'COMMENT YOUR NUMBER', sub: 'FIND YOURS FREE\nPATTERNCHESS.COM', hero: true },
});

// Draft ranking from the Top 5 script's opinions: Elliot to confirm every row.
const tierList: Video = {
  id: 'w2-14-tier-list',
  villain: 'pawnguin',
  villainName: '',
  color: '#2A2A2A',
  orientation: 'white',
  introTwist: '',
  layout: 'tier',
  coldOpen: true,
  listTitle: 'WAYS TO GET BETTER AT CHESS, *RANKED*',
  tiers: [
    { id: 'S', color: '#FF7F7F' },
    { id: 'A', color: '#FFBF7F' },
    { id: 'B', color: '#FFDF7F' },
    { id: 'C', color: '#BFFF7F' },
    { id: 'D', color: '#7FBFFF' },
  ],
  mateAt: 23.0,
  endAt: 23.0,
  duration: 26.0,
  end: { title: 'WHAT DID I GET WRONG?', cta: 'COMMENT YOUR S TIER', sub: 'FREE TRAINER\nPATTERNCHESS.COM', hero: true },
  events: [
    ...(
      [
        ['B', 'Random puzzles'],
        ['C', 'Watching videos'],
        ['D', 'Bullet under 2000'],
        ['A', 'Increment games'],
        ['C', 'Game review button'],
        ['B', 'Opening study'],
        ['D', 'No-increment blitz'],
        ['A', 'Self-analysis first'],
        ['S', 'Drilling your own blunders'],
      ] as const
    ).map(([tier, text], i) => ({ t: +(0.6 + i * 2.2).toFixed(2), k: 'place', tier, text }) as Ev),
    { t: 20.8, k: 'react', dur: 2.2, who: 'hero', expr: 'smug', text: 'S TIER: YOUR OWN BLUNDERS, UNTIL THEY STICK' },
  ],
};

export const WEEK2: Video[] = [
  threeRook, threePin, threeKnight,
  takeG6, takePawn, takeKing,
  elo550, elo1550,
  wcGame12, wcGame5,
  trapCold,
  top5, top10, tierList,
];
