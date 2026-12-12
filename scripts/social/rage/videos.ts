// Beat sheets for the Checkham City rage shorts. Times are absolute seconds.
// Every video shares: hero intro 0–2.2 s, VS splash 2.2–3.4 s, the game, then
// the "SAVE CHECKHAM CITY / LINK IN BIO" end card from `endAt`. A `coldOpen`
// video (week2.ts) skips the intro and splash: its first frame is the hook.
import type { SfxKind } from './sfx.ts';

export type Expr = 'neutral' | 'smug' | 'shocked';
/** The hero, the video's villain, or any portrait id ("pawnguin"). */
export type Who = 'hero' | 'villain' | (string & {});
export type At = string | [number, number]; // a square ("e5") or canvas x,y

interface Base { t: number; sfx?: SfxKind | SfxKind[] }
export type Ev = Base & (
  | { k: 'move'; san: string }
  | { k: 'bubble'; dur: number; who: Who; text: string; expr?: Expr }
  | { k: 'caption'; dur: number; text: string }
  | { k: 'stamp'; dur: number; text: string; color?: string; size?: number; y?: number }
  | { k: 'pow'; dur: number; text: string; at: At; color?: string }
  | { k: 'react'; dur: number; who: Who; expr: Expr; text?: string }
  | { k: 'zoom'; dur: number; at: At; scale: number; cut?: boolean }
  | { k: 'punch'; amt?: number }
  | { k: 'shake'; dur: number; amp: number }
  | { k: 'impact' }
  | { k: 'flash'; color: string }
  | { k: 'glow'; dur: number; squares: string[]; color: string }
  | { k: 'arrow'; dur: number; from: string; to: string; color?: string }
  | { k: 'meter'; value: number }
  | { k: 'counter'; value: number }
  | { k: 'chat'; who: Who; text: string; note?: string }
  | { k: 'typing'; dur: number }
  | { k: 'expr'; who: Who; expr: Expr }
  | { k: 'grey'; dur: number }
  | { k: 'confetti' }
  | { k: 'coin'; dur: number; face: 'HEADS' | 'TAILS'; label: string }
  | { k: 'sfx' }
  // --- week 2 formats
  /** Puts the board back on a position (three ratings, "the fix"); `orient` turns the board from then on. */
  | { k: 'set'; fen: string; orient?: 'white' | 'black' }
  /** A pill above the board. `#` runs spin through random digits; `who` adds a portrait. */
  | { k: 'badge'; dur: number; text: string; color?: string; who?: Who }
  /** Two answer buttons under the board with a countdown of `count` s; `reveal` lights one up after it. */
  | { k: 'choice'; dur: number; count: number; a: string; b: string; reveal?: 'a' | 'b' }
  /** A small line under the board (sources, credits). */
  | { k: 'note'; dur: number; text: string }
  /** One entry of a list video. `bar` (0–1) draws a share bar under `stat`. */
  | { k: 'item'; dur: number; n: number; title: string; body?: string; stat?: string; bar?: number; expr?: Expr }
  /** Drops a chip into a tier-list row. */
  | { k: 'place'; tier: string; text: string }
);

export interface Video {
  id: string;
  villain: string; // portrait id
  villainName: string;
  color: string;
  orientation: 'white' | 'black';
  introTwist: string;
  layout: 'board' | 'chat' | 'list' | 'tier';
  /** No hero intro or VS splash: the video starts on its hook at t = 0. */
  coldOpen?: boolean;
  /** The board's first position (default: the starting position). */
  startFen?: string;
  /** The standing headline of a list or tier-list video. */
  listTitle?: string;
  /** A line under the headline while a list video's hook is up (who is talking). */
  listSub?: string;
  /** How many entries a list video counts through (for the progress pips). */
  listCount?: number;
  /** Tier-list rows, top to bottom. */
  tiers?: { id: string; color: string }[];
  /** Tier list in the top half only: a plate to talk over (green-screen effect). */
  plate?: boolean;
  /** Seconds a tier chip stays big before it drops into its row (default 0.9). */
  tierShow?: number;
  /** Times to export as still slides with `--stills` (carousel / photo mode). */
  stills?: number[];
  /** End-card words (default: SAVE CHECKHAM CITY / LINK IN BIO). `hero` shows Bishopman alone. */
  end?: { title: string; cta: string; sub?: string; hero?: boolean };
  meter?: boolean;
  counterLabel?: string;
  mateAt: number;
  endAt: number;
  duration: number;
  events: Ev[];
}

const RED = '#E0241B';
const GOLD = '#F2C230';
const GREEN = '#2FBF4A';

/** Moves played back to back, `step` seconds apart. */
function run(t0: number, step: number, line: string): Ev[] {
  return line.split(' ').map((san, i) => ({ t: t0 + i * step, k: 'move', san }) as Ev);
}

// 1. The pawn is free (it is not free). Blackburne–Shilling trap.
const freePawn: Video = {
  id: '1-free-pawn',
  villain: 'poisoned-pawn',
  villainName: 'POISONED PAWN',
  color: '#2F7A3A',
  orientation: 'white',
  introTwist: '(he took the free pawn)',
  layout: 'board',
  meter: true,
  mateAt: 14.2,
  endAt: 17.0,
  duration: 19.6,
  events: [
    { t: 3.4, k: 'caption', dur: 2.0, text: 'POV: THE PAWN IS *FREE*' },
    ...run(3.5, 0.28, 'e4 e5 Nf3 Nc6 Bc4 Nd4'),
    { t: 5.3, k: 'bubble', dur: 1.7, who: 'villain', expr: 'smug', text: 'Have a pawn. No strings attached.' },
    { t: 5.4, k: 'glow', dur: 1.0, squares: ['e5'], color: GOLD },
    { t: 5.6, k: 'pow', dur: 0.8, text: 'FREE?!', at: 'e5', color: GOLD, sfx: 'boing' },
    { t: 6.4, k: 'move', san: 'Nxe5', sfx: 'cash' },
    { t: 6.4, k: 'zoom', dur: 0.55, at: 'e5', scale: 1.7, cut: true },
    { t: 6.4, k: 'caption', dur: 0.9, text: 'FREE PAWN *LOL*' },
    { t: 7.3, k: 'move', san: 'Qg5', sfx: 'squeak' },
    { t: 7.3, k: 'meter', value: 15 },
    { t: 7.35, k: 'arrow', dur: 1.0, from: 'g5', to: 'g2', color: RED },
    { t: 7.35, k: 'arrow', dur: 1.0, from: 'g5', to: 'e5', color: RED },
    { t: 7.4, k: 'caption', dur: 1.0, text: "SHE'S HITTING MY KNIGHT *AND* G2??" },
    { t: 8.4, k: 'move', san: 'Nxf7', sfx: 'airhorn' },
    { t: 8.4, k: 'meter', value: 0 },
    { t: 8.4, k: 'punch', amt: 0.12 },
    { t: 8.45, k: 'pow', dur: 0.8, text: 'FORK!!', at: 'f7', color: GOLD },
    { t: 8.45, k: 'glow', dur: 0.8, squares: ['d8', 'h8'], color: GOLD },
    { t: 8.5, k: 'caption', dur: 1.3, text: "FORK. I'M A *GENIUS*" },
    { t: 8.8, k: 'react', dur: 0.75, who: 'hero', expr: 'smug', text: 'GENIUS', sfx: 'whoosh' },
    { t: 9.8, k: 'move', san: 'Qxg2', sfx: ['boom'] },
    { t: 9.8, k: 'impact' },
    { t: 9.8, k: 'zoom', dur: 0.5, at: 'g2', scale: 1.8, cut: true },
    { t: 9.8, k: 'meter', value: 45 },
    { t: 9.8, k: 'caption', dur: 1.1, text: '*WAIT*' },
    { t: 10.3, k: 'bubble', dur: 1.2, who: 'villain', expr: 'smug', text: 'Pruned.' },
    { t: 11.0, k: 'move', san: 'Rf1' },
    { t: 11.0, k: 'caption', dur: 0.6, text: "IT'S FINE" },
    { t: 11.6, k: 'move', san: 'Qxe4+', sfx: ['alarm', 'boom'] },
    { t: 11.6, k: 'shake', dur: 0.5, amp: 18 },
    { t: 11.6, k: 'meter', value: 75 },
    { t: 11.6, k: 'caption', dur: 1.2, text: '*WAIT WAIT WAIT*' },
    { t: 11.7, k: 'bubble', dur: 1.2, who: 'villain', expr: 'smug', text: 'Feel that sting?' },
    { t: 12.8, k: 'move', san: 'Be2', sfx: 'squeak' },
    { t: 12.8, k: 'meter', value: 82 },
    { t: 12.8, k: 'caption', dur: 1.4, text: "BLOCKED IT. *I'M FINE.*" },
    { t: 12.4, k: 'sfx', sfx: 'riser' },
    { t: 13.4, k: 'zoom', dur: 0.8, at: 'f3', scale: 1.45 },
    { t: 14.2, k: 'move', san: 'Nf3#', sfx: ['boom', 'clash'] },
    { t: 14.2, k: 'impact' },
    { t: 14.2, k: 'flash', color: RED },
    { t: 14.2, k: 'meter', value: 100 },
    { t: 14.2, k: 'shake', dur: 0.9, amp: 26 },
    { t: 14.25, k: 'stamp', dur: 1.2, text: 'CHECKMATE', color: RED },
    { t: 14.3, k: 'glow', dur: 2.6, squares: ['e1', 'f3'], color: RED },
    { t: 15.0, k: 'react', dur: 0.9, who: 'villain', expr: 'smug', text: 'COMPOSTED.', sfx: ['whoosh', 'babbleHigh'] },
    { t: 15.6, k: 'sfx', sfx: 'trombone' },
    { t: 15.9, k: 'grey', dur: 1.1 },
    { t: 15.9, k: 'react', dur: 1.1, who: 'hero', expr: 'shocked', text: 'TOOK 3 FREE THINGS. LOST 1 KING.' },
  ],
};

// 2. The 5 stages of grief, but you just took a queen. Légal's mate.
const fiveStages: Video = {
  id: '2-five-stages',
  villain: 'rookler',
  villainName: 'THE ROOKLER',
  color: '#3E7D3A',
  orientation: 'black',
  introTwist: '(he took the free queen)',
  layout: 'board',
  mateAt: 13.4,
  endAt: 17.2,
  duration: 19.8,
  events: [
    { t: 3.4, k: 'caption', dur: 2.4, text: 'POV: YOU ARE ABOUT TO WIN A *QUEEN*' },
    ...run(3.5, 0.3, 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6'),
    { t: 5.9, k: 'move', san: 'Nxe5', sfx: 'whoosh' },
    { t: 5.95, k: 'zoom', dur: 0.6, at: 'd1', scale: 1.75, cut: true },
    { t: 5.95, k: 'pow', dur: 0.9, text: 'FREE QUEEN', at: 'd1', color: GOLD, sfx: 'ding' },
    { t: 5.95, k: 'caption', dur: 1.6, text: 'HE LEFT HIS *QUEEN*??' },
    { t: 6.4, k: 'bubble', dur: 1.9, who: 'villain', expr: 'smug', text: "A riddle: what's worth 9 points and costs you everything?" },
    { t: 7.6, k: 'move', san: 'Bxd1', sfx: ['cash', 'airhorn'] },
    { t: 7.6, k: 'punch', amt: 0.14 },
    { t: 7.65, k: 'stamp', dur: 1.3, text: 'STAGE 0: GREED', color: GOLD, size: 130, y: 360 },
    { t: 7.9, k: 'react', dur: 0.8, who: 'hero', expr: 'smug', text: '+9', sfx: 'whoosh' },
    { t: 9.0, k: 'move', san: 'Bxf7+', sfx: 'bonk' },
    { t: 9.0, k: 'shake', dur: 0.3, amp: 12 },
    { t: 9.05, k: 'stamp', dur: 1.4, text: 'STAGE 1: DENIAL', color: '#7FB3FF', size: 120, y: 360 },
    { t: 9.1, k: 'pow', dur: 0.8, text: 'CHECK', at: 'f7', color: GOLD },
    { t: 9.4, k: 'bubble', dur: 1.0, who: 'hero', expr: 'neutral', text: "It's just a check." },
    { t: 10.5, k: 'move', san: 'Ke7', sfx: 'slide' },
    { t: 10.55, k: 'stamp', dur: 1.5, text: 'STAGE 2: BARGAINING', color: '#C59BFF', size: 104, y: 360 },
    { t: 10.8, k: 'bubble', dur: 1.2, who: 'hero', expr: 'neutral', text: 'If I just walk away...' },
    { t: 12.0, k: 'sfx', sfx: 'riser' },
    { t: 12.4, k: 'zoom', dur: 1.0, at: 'e7', scale: 1.5 },
    { t: 13.4, k: 'move', san: 'Nd5#', sfx: ['boom', 'alarm'] },
    { t: 13.4, k: 'impact' },
    { t: 13.4, k: 'flash', color: RED },
    { t: 13.4, k: 'shake', dur: 1.0, amp: 28 },
    { t: 13.45, k: 'stamp', dur: 1.3, text: 'STAGE 3: ANGER', color: RED, size: 130, y: 360 },
    { t: 13.9, k: 'react', dur: 1.0, who: 'hero', expr: 'shocked', text: 'I HAD THEIR QUEEN', sfx: ['whoosh', 'scratch'] },
    { t: 15.0, k: 'glow', dur: 2.0, squares: ['d5', 'f7', 'e5'], color: GOLD },
    { t: 15.0, k: 'grey', dur: 2.2 },
    { t: 15.0, k: 'sfx', sfx: 'trombone' },
    { t: 15.0, k: 'stamp', dur: 2.1, text: 'STAGE 4: ACCEPTANCE', color: '#BBBBBB', size: 100, y: 360 },
    { t: 15.3, k: 'bubble', dur: 1.1, who: 'hero', expr: 'shocked', text: '3 minor pieces. I had their QUEEN.' },
    { t: 16.4, k: 'bubble', dur: 0.8, who: 'villain', expr: 'smug', text: 'Elementary.' },
  ],
};

// 3. Smothered Mate is typing... Caro-Kann trap, DM thread.
const typing: Video = {
  id: '3-smothered-typing',
  villain: 'smothered-mate',
  villainName: 'SMOTHERED MATE',
  color: '#2A2A2A',
  orientation: 'black',
  introTwist: '(he opened his DMs)',
  layout: 'chat',
  mateAt: 12.6,
  endAt: 17.0,
  duration: 19.6,
  events: [
    { t: 3.45, k: 'chat', who: 'villain', text: "Sit down. We're going to talk about your king's future." },
    ...run(4.3, 0.28, 'e4 c6 d4 d5'),
    { t: 5.4, k: 'chat', who: 'hero', text: 'caro-kann. solid. safe. boring.' },
    ...run(6.2, 0.28, 'Nc3 dxe4 Nxe4 Nd7'),
    { t: 7.3, k: 'chat', who: 'villain', text: 'Cosy in there?' },
    { t: 8.2, k: 'move', san: 'Qe2', sfx: 'boing' },
    { t: 8.2, k: 'zoom', dur: 0.5, at: 'e2', scale: 1.8, cut: true },
    { t: 8.25, k: 'pow', dur: 0.7, text: '??', at: 'e2', color: GOLD },
    { t: 8.7, k: 'chat', who: 'hero', text: 'lol why is his queen on e2' },
    { t: 9.6, k: 'chat', who: 'hero', text: 'developing. textbook.' },
    { t: 9.9, k: 'move', san: 'Ngf6' },
    { t: 9.95, k: 'pow', dur: 0.7, text: 'TEXTBOOK', at: 'f6', color: GREEN, sfx: 'ding' },
    { t: 10.5, k: 'typing', dur: 2.0 },
    { t: 10.5, k: 'sfx', sfx: 'riser' },
    { t: 10.6, k: 'zoom', dur: 2.0, at: 'e8', scale: 1.55 },
    { t: 12.6, k: 'move', san: 'Nd6#', sfx: ['boom', 'clash'] },
    { t: 12.6, k: 'impact' },
    { t: 12.6, k: 'flash', color: RED },
    { t: 12.6, k: 'shake', dur: 0.8, amp: 24 },
    { t: 12.65, k: 'stamp', dur: 1.2, text: 'SMOTHERED', color: RED, size: 150, y: 640 },
    { t: 12.7, k: 'glow', dur: 3.0, squares: ['d8', 'f8', 'd7', 'e7', 'f7'], color: RED },
    { t: 13.4, k: 'chat', who: 'villain', text: 'Your own pieces kept your king nice and cosy.' },
    { t: 14.3, k: 'react', dur: 1.1, who: 'hero', expr: 'shocked', text: 'MOVE 6.', sfx: ['whoosh', 'scratch'] },
    { t: 14.6, k: 'sfx', sfx: 'trombone' },
    { t: 15.6, k: 'chat', who: 'hero', text: '...', note: 'Read 11:58 PM' },
  ],
};

// 4. He gave up everything. Anderssen–Kieseritzky, London 1851.
const immortal: Video = {
  id: '4-clown-immortal',
  villain: 'clown-with-the-crown',
  villainName: 'THE CLOWN WITH THE CROWN',
  color: '#A3242B',
  orientation: 'white',
  introTwist: '(he was up two rooks)',
  layout: 'board',
  counterLabel: "CLOWN'S MATERIAL",
  mateAt: 15.0,
  endAt: 17.4,
  duration: 20.0,
  events: [
    { t: 3.4, k: 'caption', dur: 2.6, text: 'THE CLOWN IS ABOUT TO *SACRIFICE EVERYTHING*' },
    { t: 3.4, k: 'counter', value: 0 },
    { t: 3.5, k: 'bubble', dur: 2.3, who: 'villain', expr: 'smug', text: 'Let me give you everything... and you still lose.' },
    ...run(3.5, 0.12, 'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6 Nf3 Qh6 d3 Nh5 Nh4 Qg5 Nf5 c6 g4 Nf6'),
    { t: 6.0, k: 'move', san: 'Rg1' },
    { t: 6.25, k: 'move', san: 'cxb5', sfx: 'honk' },
    { t: 6.25, k: 'counter', value: -3 },
    { t: 6.3, k: 'pow', dur: 0.7, text: '-3', at: 'b5', color: GOLD },
    { t: 6.4, k: 'bubble', dur: 1.3, who: 'villain', expr: 'smug', text: 'Ha! A bishop! I love bishops.' },
    ...run(6.8, 0.18, 'h4 Qg6 h5 Qg5 Qf3 Ng8 Bxf4 Qf6 Nc3 Bc5 Nd5 Qxb2'),
    { t: 9.1, k: 'move', san: 'Bd6', sfx: 'boing' },
    { t: 9.1, k: 'caption', dur: 1.5, text: 'HE IS HANGING *BOTH ROOKS*' },
    { t: 9.15, k: 'arrow', dur: 0.5, from: 'c5', to: 'g1', color: RED },
    { t: 9.6, k: 'move', san: 'Bxg1', sfx: ['honk', 'cash'] },
    { t: 9.6, k: 'counter', value: -8 },
    { t: 9.6, k: 'zoom', dur: 0.4, at: 'g1', scale: 1.7, cut: true },
    { t: 9.65, k: 'pow', dur: 0.7, text: '-5', at: 'g1', color: GOLD },
    { t: 10.0, k: 'bubble', dur: 1.0, who: 'villain', expr: 'smug', text: 'Take it! Take everything!' },
    { t: 10.6, k: 'move', san: 'e5' },
    { t: 11.0, k: 'move', san: 'Qxa1+', sfx: ['honk', 'cash'] },
    { t: 11.0, k: 'counter', value: -13 },
    { t: 11.0, k: 'zoom', dur: 0.4, at: 'a1', scale: 1.7, cut: true },
    { t: 11.05, k: 'pow', dur: 0.7, text: '-5', at: 'a1', color: GOLD },
    { t: 11.1, k: 'caption', dur: 1.2, text: 'BISHOPMAN IS UP *TWO ROOKS*' },
    { t: 11.3, k: 'react', dur: 0.7, who: 'hero', expr: 'smug', text: 'EASY', sfx: 'whoosh' },
    ...run(12.2, 0.25, 'Ke2 Na6 Nxg7+ Kd8'),
    { t: 13.4, k: 'move', san: 'Qf6+', sfx: 'airhorn' },
    { t: 13.4, k: 'zoom', dur: 0.45, at: 'f6', scale: 1.7, cut: true },
    { t: 13.4, k: 'caption', dur: 1.4, text: 'AND NOW THE *QUEEN*' },
    { t: 13.9, k: 'move', san: 'Nxf6', sfx: ['honk', 'honk'] },
    { t: 13.9, k: 'counter', value: -22 },
    { t: 13.95, k: 'pow', dur: 0.7, text: '-9', at: 'f6', color: GOLD },
    { t: 14.1, k: 'bubble', dur: 0.8, who: 'villain', expr: 'smug', text: 'Knock knock.' },
    { t: 14.2, k: 'sfx', sfx: 'riser' },
    { t: 15.0, k: 'move', san: 'Be7#', sfx: ['boom', 'airhorn'] },
    { t: 15.0, k: 'impact' },
    { t: 15.0, k: 'flash', color: GOLD },
    { t: 15.0, k: 'shake', dur: 0.8, amp: 24 },
    { t: 15.0, k: 'confetti' },
    { t: 15.05, k: 'stamp', dur: 1.3, text: 'STILL WON', color: GOLD, size: 170 },
    { t: 15.1, k: 'glow', dur: 2.2, squares: ['d8', 'e7', 'd6', 'f6', 'd5'], color: RED },
    { t: 16.0, k: 'react', dur: 1.3, who: 'villain', expr: 'smug', text: "YOU'RE THE PUNCHLINE", sfx: ['whoosh', 'honk'] },
    { t: 16.2, k: 'sfx', sfx: 'trombone' },
  ],
};

// 5. En Purrsant: she only steals loose pieces. Englund Gambit trap.
const catBurglar: Video = {
  id: '5-en-purrsant',
  villain: 'en-purrsant',
  villainName: 'EN PURRSANT',
  color: '#5B3A7A',
  orientation: 'white',
  introTwist: '(he left the b2 pawn alone)',
  layout: 'board',
  counterLabel: 'SWIPED BY THE CAT',
  mateAt: 14.8,
  endAt: 17.6,
  duration: 20.2,
  events: [
    { t: 3.4, k: 'caption', dur: 2.0, text: 'SHE ONLY STEALS *LOOSE* PIECES' },
    { t: 3.4, k: 'counter', value: 0 },
    { t: 3.5, k: 'bubble', dur: 1.8, who: 'villain', expr: 'smug', text: 'Purr. Leave a piece hanging. I dare you.' },
    ...run(3.5, 0.3, 'd4 e5 dxe5 Nc6 Nf3 Qe7'),
    { t: 5.4, k: 'caption', dur: 0.9, text: "SHE'S DOWN A PAWN. *EASY.*" },
    { t: 6.3, k: 'move', san: 'Bf4' },
    { t: 6.4, k: 'bubble', dur: 1.0, who: 'hero', expr: 'smug', text: 'Defending my pawn. Big brain.' },
    { t: 7.4, k: 'move', san: 'Qb4+', sfx: ['squeak', 'alarm'] },
    { t: 7.45, k: 'arrow', dur: 1.0, from: 'b4', to: 'b2', color: RED },
    { t: 7.45, k: 'pow', dur: 0.7, text: 'POUNCE', at: 'b4', color: GOLD },
    { t: 7.5, k: 'caption', dur: 1.0, text: 'CHECK *AND* B2??' },
    { t: 8.4, k: 'move', san: 'Bd2' },
    { t: 9.0, k: 'move', san: 'Qxb2', sfx: 'cash' },
    { t: 9.0, k: 'zoom', dur: 0.5, at: 'b2', scale: 1.8, cut: true },
    { t: 9.0, k: 'counter', value: 1 },
    { t: 9.05, k: 'pow', dur: 0.8, text: 'SWIPED', at: 'b2', color: GOLD },
    { t: 9.4, k: 'bubble', dur: 0.8, who: 'villain', expr: 'smug', text: 'Swiped.' },
    { t: 10.2, k: 'move', san: 'Bc3', sfx: 'airhorn' },
    { t: 10.2, k: 'caption', dur: 1.2, text: 'TRAPPED HER QUEEN. *GENIUS.*' },
    { t: 10.25, k: 'glow', dur: 1.0, squares: ['b2'], color: GOLD },
    { t: 10.5, k: 'react', dur: 0.7, who: 'hero', expr: 'smug', text: 'TRAPPED', sfx: 'whoosh' },
    { t: 11.5, k: 'move', san: 'Bb4', sfx: 'boing' },
    { t: 11.55, k: 'pow', dur: 0.7, text: '??', at: 'b4', color: GOLD },
    { t: 11.55, k: 'caption', dur: 0.8, text: '*WAIT*' },
    { t: 12.3, k: 'move', san: 'Qd2', sfx: 'squeak' },
    { t: 12.4, k: 'bubble', dur: 0.7, who: 'hero', expr: 'neutral', text: "I'll just... trade?" },
    { t: 13.0, k: 'move', san: 'Bxc3', sfx: 'cash' },
    { t: 13.0, k: 'counter', value: 2 },
    { t: 13.05, k: 'pow', dur: 0.6, text: 'SWIPED', at: 'c3', color: GOLD },
    { t: 13.6, k: 'sfx', sfx: 'riser' },
    { t: 13.8, k: 'move', san: 'Qxc3' },
    { t: 13.8, k: 'caption', dur: 1.0, text: "OK. *I'M FINE.*" },
    { t: 13.95, k: 'zoom', dur: 0.85, at: 'c1', scale: 1.5 },
    { t: 14.8, k: 'move', san: 'Qc1#', sfx: ['boom', 'clash', 'meow'] },
    { t: 14.8, k: 'impact' },
    { t: 14.8, k: 'flash', color: RED },
    { t: 14.8, k: 'shake', dur: 0.9, amp: 26 },
    { t: 14.8, k: 'counter', value: 3 },
    { t: 14.85, k: 'stamp', dur: 1.0, text: 'CHECKMATE', color: RED },
    { t: 14.9, k: 'glow', dur: 2.6, squares: ['e1', 'c1'], color: RED },
    { t: 15.6, k: 'react', dur: 0.9, who: 'villain', expr: 'smug', text: 'THE CAT ALWAYS GETS THE CREAM', sfx: ['whoosh', 'meow'] },
    { t: 16.0, k: 'sfx', sfx: 'trombone' },
    { t: 16.5, k: 'grey', dur: 1.1 },
    { t: 16.5, k: 'react', dur: 1.1, who: 'hero', expr: 'shocked', text: 'SHE STOLE MY KING' },
  ],
};

// 6. Queen Octopus: eight arms, one square. Scholar's mate.
const octopus: Video = {
  id: '6-queen-octopus',
  villain: 'queen-octopus',
  villainName: 'QUEEN OCTOPUS',
  color: '#6B2D5C',
  orientation: 'black',
  introTwist: '(he attacked the queen)',
  layout: 'board',
  mateAt: 13.4,
  endAt: 17.4,
  duration: 20.0,
  events: [
    { t: 3.4, k: 'caption', dur: 2.0, text: 'BISHOPMAN VS *EIGHT ARMS*' },
    { t: 3.5, k: 'bubble', dur: 2.0, who: 'villain', expr: 'smug', text: 'Eight arms. Count them while you still can.' },
    { t: 4.0, k: 'move', san: 'e4' },
    { t: 4.4, k: 'move', san: 'e5' },
    { t: 4.9, k: 'move', san: 'Bc4' },
    { t: 5.3, k: 'move', san: 'Nc6' },
    { t: 6.0, k: 'move', san: 'Qh5', sfx: ['bloop', 'boing'] },
    { t: 6.0, k: 'zoom', dur: 0.5, at: 'h5', scale: 1.8, cut: true },
    { t: 6.05, k: 'pow', dur: 0.7, text: 'TENTACLE', at: 'h5', color: GOLD },
    { t: 6.5, k: 'arrow', dur: 1.6, from: 'h5', to: 'f7', color: '#B04BC9' },
    { t: 6.6, k: 'arrow', dur: 1.5, from: 'h5', to: 'h7', color: '#B04BC9' },
    { t: 6.7, k: 'arrow', dur: 1.4, from: 'h5', to: 'e5', color: '#B04BC9' },
    { t: 6.5, k: 'caption', dur: 1.5, text: "SHE'S ATTACKING *THREE THINGS*" },
    { t: 8.0, k: 'bubble', dur: 1.3, who: 'hero', expr: 'smug', text: "Easy. I'll attack the queen." },
    { t: 9.4, k: 'move', san: 'Nf6', sfx: 'airhorn' },
    { t: 9.45, k: 'pow', dur: 0.6, text: 'GENIUS', at: 'f6', color: GREEN },
    { t: 9.7, k: 'react', dur: 0.8, who: 'hero', expr: 'smug', text: 'ATTACKING THE QUEEN', sfx: 'whoosh' },
    { t: 10.6, k: 'bubble', dur: 1.3, who: 'villain', expr: 'smug', text: 'Seven arms to spare.' },
    { t: 10.6, k: 'arrow', dur: 2.0, from: 'h5', to: 'f7', color: RED },
    { t: 10.8, k: 'arrow', dur: 1.8, from: 'c4', to: 'f7', color: RED },
    { t: 10.8, k: 'glow', dur: 2.4, squares: ['f7'], color: RED },
    { t: 11.0, k: 'caption', dur: 1.4, text: 'F7 IS DEFENDED BY... *THE KING*' },
    { t: 12.0, k: 'sfx', sfx: 'riser' },
    { t: 12.4, k: 'zoom', dur: 1.0, at: 'f7', scale: 1.6 },
    { t: 13.4, k: 'move', san: 'Qxf7#', sfx: ['boom', 'clash', 'bloop'] },
    { t: 13.4, k: 'impact' },
    { t: 13.4, k: 'flash', color: RED },
    { t: 13.4, k: 'shake', dur: 0.9, amp: 26 },
    { t: 13.45, k: 'stamp', dur: 1.1, text: "SCHOLAR'S MATE", color: RED, size: 150 },
    { t: 13.5, k: 'glow', dur: 3.0, squares: ['e8', 'f7'], color: RED },
    { t: 14.1, k: 'react', dur: 0.9, who: 'villain', expr: 'smug', text: 'SQUEEZED.', sfx: ['whoosh', 'bloop'] },
    { t: 14.7, k: 'sfx', sfx: 'trombone' },
    { t: 15.0, k: 'grey', dur: 2.4 },
    { t: 15.0, k: 'react', dur: 1.3, who: 'hero', expr: 'shocked', text: 'MOVE 4.' },
    { t: 16.4, k: 'bubble', dur: 1.0, who: 'villain', expr: 'smug', text: 'The tide always comes in.' },
  ],
};

// 7. Pawnguin: the pawn racket. Lasker Trap (Albin Countergambit).
const pawnRacket: Video = {
  id: '7-pawnguin',
  villain: 'pawnguin',
  villainName: 'PAWNGUIN',
  color: '#2B4C7E',
  orientation: 'white',
  introTwist: '(it was just a pawn)',
  layout: 'board',
  mateAt: 16.0,
  endAt: 18.2,
  duration: 20.8,
  events: [
    { t: 3.4, k: 'caption', dur: 1.8, text: 'ONE PAWN. *ZERO* WORRIES.' },
    { t: 3.6, k: 'bubble', dur: 2.0, who: 'villain', expr: 'smug', text: 'Every pawn wants to be a queen. I make sure they pay me first.' },
    ...run(3.6, 0.3, 'd4 d5 c4 e5 dxe5'),
    { t: 5.2, k: 'move', san: 'd4', sfx: 'wak' },
    { t: 5.25, k: 'pow', dur: 0.6, text: 'WAK', at: 'd4', color: GOLD },
    { t: 5.6, k: 'caption', dur: 0.9, text: 'HE GAVE ME A *PAWN*' },
    { t: 6.0, k: 'move', san: 'e3' },
    { t: 6.4, k: 'move', san: 'Bb4+' },
    { t: 6.8, k: 'move', san: 'Bd2' },
    { t: 7.4, k: 'move', san: 'dxe3', sfx: 'wak' },
    { t: 7.4, k: 'zoom', dur: 0.45, at: 'e3', scale: 1.8, cut: true },
    { t: 7.45, k: 'pow', dur: 0.6, text: 'WAK', at: 'e3', color: GOLD },
    { t: 8.0, k: 'caption', dur: 1.0, text: 'FREE BISHOP. *HE HUNG IT.*' },
    { t: 8.0, k: 'arrow', dur: 0.8, from: 'd2', to: 'b4', color: GREEN },
    { t: 8.8, k: 'move', san: 'Bxb4', sfx: 'cash' },
    { t: 9.0, k: 'react', dur: 0.7, who: 'hero', expr: 'smug', text: '+3', sfx: 'whoosh' },
    { t: 10.0, k: 'move', san: 'exf2+', sfx: ['wak', 'alarm'] },
    { t: 10.0, k: 'shake', dur: 0.4, amp: 14 },
    { t: 10.05, k: 'pow', dur: 0.7, text: 'WAK WAK', at: 'f2', color: GOLD },
    { t: 10.3, k: 'bubble', dur: 1.1, who: 'villain', expr: 'smug', text: "Mind the umbrella. It's loaded. With pawns." },
    { t: 11.4, k: 'move', san: 'Ke2' },
    { t: 11.4, k: 'caption', dur: 1.5, text: 'WHERE IS THIS PAWN *GOING*' },
    { t: 11.9, k: 'sfx', sfx: 'riser' },
    { t: 12.2, k: 'zoom', dur: 0.9, at: 'g1', scale: 1.6 },
    { t: 13.2, k: 'move', san: 'fxg1=N+', sfx: ['boom', 'wak'] },
    { t: 13.2, k: 'impact' },
    { t: 13.2, k: 'shake', dur: 0.6, amp: 20 },
    { t: 13.25, k: 'stamp', dur: 1.1, text: 'IT BECAME A KNIGHT', color: GOLD, size: 120 },
    { t: 13.3, k: 'glow', dur: 1.0, squares: ['g1', 'e2'], color: RED },
    { t: 14.4, k: 'move', san: 'Rxg1' },
    { t: 14.4, k: 'caption', dur: 0.9, text: "TOOK IT. *I'M FINE.*" },
    { t: 15.2, k: 'move', san: 'Bg4+', sfx: ['boom', 'alarm'] },
    { t: 15.2, k: 'impact' },
    { t: 15.25, k: 'arrow', dur: 1.0, from: 'g4', to: 'd1', color: RED },
    { t: 15.25, k: 'stamp', dur: 0.8, text: 'SKEWERED', color: RED, size: 150 },
    { t: 15.6, k: 'move', san: 'Ke1' },
    { t: 16.0, k: 'move', san: 'Bxd1', sfx: ['cash', 'boom'] },
    { t: 16.0, k: 'flash', color: RED },
    { t: 16.0, k: 'shake', dur: 0.6, amp: 22 },
    { t: 16.05, k: 'pow', dur: 0.5, text: 'WAK WAK WAK', at: 'd1', color: GOLD },
    { t: 16.4, k: 'react', dur: 0.8, who: 'villain', expr: 'smug', text: 'THANK YOU FOR YOUR DONATION', sfx: ['whoosh', 'wak'] },
    { t: 16.9, k: 'sfx', sfx: 'trombone' },
    { t: 17.2, k: 'grey', dur: 1.0 },
    { t: 17.2, k: 'react', dur: 1.0, who: 'hero', expr: 'shocked', text: 'LOST MY QUEEN TO A PAWN' },
  ],
};

// 8. Two Knights flips a coin every move. Bishopman copies him (Petrov trap).
export const coinFlip: Video = {
  id: '8-two-knights',
  villain: 'two-knights',
  villainName: 'TWO KNIGHTS',
  color: '#555555',
  orientation: 'black',
  introTwist: '(he copied every move)',
  layout: 'board',
  mateAt: 14.2,
  endAt: 17.2,
  duration: 19.8,
  events: [
    { t: 3.4, k: 'caption', dur: 1.8, text: 'HE FLIPS A *COIN* EVERY MOVE' },
    { t: 3.5, k: 'bubble', dur: 2.0, who: 'villain', expr: 'smug', text: 'Heads, I play it safe. Tails, I play it wild.' },
    { t: 3.6, k: 'coin', dur: 1.0, face: 'HEADS', label: 'PLAY IT SAFE' },
    { t: 4.2, k: 'move', san: 'e4' },
    { t: 4.6, k: 'move', san: 'e5' },
    { t: 4.9, k: 'coin', dur: 0.9, face: 'HEADS', label: 'PLAY IT SAFE' },
    { t: 5.5, k: 'move', san: 'Nf3' },
    { t: 5.9, k: 'move', san: 'Nf6' },
    { t: 5.9, k: 'caption', dur: 1.3, text: "COPY HIS MOVES. *CAN'T LOSE.*" },
    { t: 6.2, k: 'coin', dur: 0.9, face: 'TAILS', label: 'PLAY IT WILD' },
    { t: 6.8, k: 'move', san: 'Nxe5', sfx: 'honk' },
    { t: 7.3, k: 'move', san: 'Nxe4', sfx: 'cash' },
    { t: 7.3, k: 'caption', dur: 1.0, text: 'COPIED *AGAIN*' },
    { t: 7.6, k: 'react', dur: 0.7, who: 'hero', expr: 'smug', text: 'BIG BRAIN', sfx: 'whoosh' },
    { t: 8.5, k: 'coin', dur: 0.9, face: 'HEADS', label: 'PLAY IT SAFE' },
    { t: 9.1, k: 'move', san: 'Qe2', sfx: 'boing' },
    { t: 9.1, k: 'caption', dur: 1.0, text: 'WHY IS HIS QUEEN ON E2?' },
    { t: 10.0, k: 'bubble', dur: 1.0, who: 'hero', expr: 'neutral', text: "My knight's attacked. I'll retreat." },
    { t: 10.6, k: 'move', san: 'Nf6', sfx: 'squeak' },
    { t: 10.65, k: 'pow', dur: 0.6, text: '??', at: 'f6', color: GOLD },
    { t: 11.2, k: 'sfx', sfx: 'riser' },
    { t: 11.4, k: 'coin', dur: 1.2, face: 'TAILS', label: 'PLAY IT WILD' },
    { t: 11.6, k: 'zoom', dur: 0.9, at: 'e8', scale: 1.5 },
    { t: 12.6, k: 'move', san: 'Nc6+', sfx: ['boom', 'clash'] },
    { t: 12.6, k: 'impact' },
    { t: 12.6, k: 'shake', dur: 0.7, amp: 22 },
    { t: 12.65, k: 'arrow', dur: 1.2, from: 'e2', to: 'e8', color: RED },
    { t: 12.65, k: 'arrow', dur: 1.2, from: 'c6', to: 'd8', color: RED },
    { t: 12.65, k: 'stamp', dur: 1.0, text: 'DISCOVERED CHECK', color: RED, size: 120 },
    { t: 12.7, k: 'glow', dur: 1.4, squares: ['e8', 'd8'], color: RED },
    { t: 13.6, k: 'move', san: 'Be7' },
    { t: 13.6, k: 'caption', dur: 0.6, text: 'HAVE TO BLOCK' },
    { t: 14.2, k: 'move', san: 'Nxd8', sfx: ['cash', 'airhorn'] },
    { t: 14.2, k: 'impact' },
    { t: 14.2, k: 'flash', color: RED },
    { t: 14.2, k: 'zoom', dur: 0.5, at: 'd8', scale: 1.8, cut: true },
    { t: 14.25, k: 'pow', dur: 0.6, text: '-9', at: 'd8', color: GOLD },
    { t: 14.8, k: 'react', dur: 0.8, who: 'villain', expr: 'smug', text: 'HEADS I WIN, TAILS YOU LOSE', sfx: ['whoosh', 'babble'] },
    { t: 15.5, k: 'sfx', sfx: 'trombone' },
    { t: 15.8, k: 'grey', dur: 1.4 },
    { t: 15.8, k: 'react', dur: 1.3, who: 'hero', expr: 'shocked', text: 'I COPIED HIM' },
  ],
};

export const VIDEOS: Video[] = [freePawn, fiveStages, typing, immortal, catBurglar, octopus, pawnRacket, coinFlip];
