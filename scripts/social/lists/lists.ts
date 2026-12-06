// Tier lists and top-5 countdowns, voiced by Elliot. One source for both the
// recording script (`render.ts --scripts`) and the video: each item is revealed
// when its `cue` is heard in the transcript of the recording, and a tier item
// drops into its row when the word "tier" follows.
//
// Read the lines as written, but ad-libs are fine: captions come from what was
// actually said, and an item whose cue isn't heard is placed by time instead.

export type Tier = 'S' | 'A' | 'B' | 'C' | 'D';
export type Backdrop = 'sunburst' | 'halftone' | 'stripes' | 'grid' | 'checker';

export interface ListItem {
  /** On-screen label (short: two lines at most). */
  name: string;
  /** Word or words (in order) that introduce the item in the recording. */
  cue: string;
  tier?: Tier; // tier lists
  rank?: number; // top 5: 1 = best
  /** What to say, for the recording script. */
  line: string;
}

export interface List {
  id: string;
  kind: 'tier' | 'top5';
  /** Title bar text; *word* = gold. */
  title: string;
  /** Badge on the cover card. */
  badge: string;
  color: string; // background
  backdrop: Backdrop;
  hook: string; // opening line(s), for the script
  items: ListItem[]; // in speaking order
  outro: string;
  caption: string; // post caption for Buffer
}

export const LISTS: List[] = [
  {
    id: 'tools-tier',
    kind: 'tier',
    title: 'CHESS TRAINING *TOOLS*',
    badge: 'TIER LIST',
    color: '#1E3A8A',
    backdrop: 'sunburst',
    hook: "Most chess training is really entertainment. Let's rank the tools.",
    items: [
      { name: 'Watching streamers', cue: 'streamers', tier: 'D', line: "Watching streamers. Fun, but you're not the one thinking. D tier." },
      { name: 'Puzzle rush', cue: 'rush', tier: 'C', line: "Puzzle rush. You're training speed on patterns you already know. C tier." },
      { name: 'Opening courses', cue: 'opening courses', tier: 'C', line: "Opening courses. Fun to study, but your opponents won't follow the script. C tier." },
      { name: 'Daily puzzles', cue: 'daily', tier: 'B', line: 'Daily puzzles. Good habit, but random positions. B tier.' },
      { name: 'Engine review', cue: 'engine', tier: 'B', line: 'Engine review. It tells you what went wrong, not why. B tier.' },
      { name: 'Endgame drills', cue: 'endgame', tier: 'A', line: "Endgame drills. Boring, and they win you games you'd draw. A tier." },
      { name: 'Drilling your own mistakes', cue: 'own mistakes', tier: 'S', line: 'Drilling your own mistakes, again and again until they stick. These are the positions you actually get wrong. S tier.' },
    ],
    outro: "That last one is why I built PatternChess. What's in your S tier?",
    caption: 'Ranking chess training tools. Drilling your own mistakes is S tier for a reason. What would you put at the top?',
  },
  {
    id: 'review-top5',
    kind: 'top5',
    title: 'HOW TO *REVIEW* A GAME',
    badge: 'TOP 5',
    color: '#2F7A3A',
    backdrop: 'halftone',
    hook: "Turning on the engine isn't a game review. Here are five ways that actually work.",
    items: [
      { name: 'Note how you felt', cue: 'felt', rank: 5, line: 'Number five: write down how you felt. Time trouble and tilt cost games too.' },
      { name: 'Review your wins too', cue: 'wins', rank: 4, line: 'Number four: review your wins too. Your opponent missed things, and so did you.' },
      { name: 'Find the turning point', cue: 'turning', rank: 3, line: "Number three: find the turning point. One move, not every inaccuracy." },
      { name: 'Guess before the engine', cue: 'guess', rank: 2, line: "Number two: guess before the engine. Write what you were thinking, then check it." },
      { name: 'Drill your mistakes', cue: 'drill', rank: 1, line: "Number one: drill your mistakes until you'd never make them again. A review you never revisit is just a replay." },
    ],
    outro: 'That last one is what PatternChess does with your games. Link in bio.',
    caption: 'Five ways to review a chess game that actually make you better. Which one do you skip?',
  },
  {
    id: 'traps-tier',
    kind: 'tier',
    title: 'OPENING *TRAPS*',
    badge: 'TIER LIST',
    color: '#9B1C1C',
    backdrop: 'stripes',
    hook: "Not every opening trap is worth learning. Let's rank the famous ones.",
    items: [
      { name: "Scholar's Mate", cue: 'scholar', tier: 'C', line: "Scholar's Mate. Everyone knows it, and the early queen gets chased. C tier." },
      { name: 'Englund Gambit trap', cue: 'englund', tier: 'C', line: 'The Englund Gambit trap. They have to get greedy twice. C tier.' },
      { name: 'Blackburne Shilling', cue: 'blackburne', tier: 'B', line: 'The Blackburne Shilling. Hilarious when it works, a lost pawn when it doesn\'t. B tier.' },
      { name: 'Elephant Trap', cue: 'elephant', tier: 'B', line: 'The Elephant Trap. White grabs the pinned knight and loses a piece. B tier.' },
      { name: 'Lasker Trap', cue: 'lasker', tier: 'A', line: 'The Lasker Trap. A pawn promotes to a knight. Pure style. A tier.' },
      { name: 'Caro-Kann smothered mate', cue: 'caro', tier: 'A', line: 'The Caro-Kann smothered mate. Knight d6, checkmate on move six. A tier.' },
      { name: 'Petrov copycat', cue: 'petrov', tier: 'S', line: 'The Petrov copycat. Copying your opponent is the most natural thing in the world, and it loses the queen. S tier.' },
    ],
    outro: 'We turned these into villains you can play. Link in bio.',
    caption: 'Ranking the famous opening traps. Which one got you?',
  },
  {
    id: 'improve-top5',
    kind: 'top5',
    title: 'WAYS TO *IMPROVE*',
    badge: 'TOP 5',
    color: '#6B21A8',
    backdrop: 'grid',
    hook: "Stuck at the same rating for months? It's probably not your openings.",
    items: [
      { name: 'Play longer games', cue: 'longer', rank: 5, line: 'Number five: play longer games. You can\'t learn to think in thirty seconds.' },
      { name: 'Endgames before openings', cue: 'endgames', rank: 4, line: 'Number four: endgames before openings. Every game has an ending.' },
      { name: 'Calculate puzzles fully', cue: 'calculate', rank: 3, line: 'Number three: calculate puzzles all the way before you move. Guessing teaches you nothing.' },
      { name: 'Review every loss', cue: 'loss', rank: 2, line: 'Number two: review every loss, the same day.' },
      { name: 'Fix the same mistakes', cue: 'same mistakes', rank: 1, line: 'Number one: fix the same mistakes. You don\'t make a hundred kinds of blunder. You make five, over and over.' },
    ],
    outro: 'PatternChess finds your five. Link in bio.',
    caption: 'Five ways to actually get better at chess, ranked. What helped you most?',
  },
  {
    id: 'mindset-tier',
    kind: 'tier',
    title: 'CHESS *MINDSETS*',
    badge: 'TIER LIST',
    color: '#B45309',
    backdrop: 'checker',
    hook: "Your mindset costs you more rating than your openings. Let's rank them.",
    items: [
      { name: '"One more game" on tilt', cue: 'one more', tier: 'D', line: '"One more game" right after a bad loss. D tier.' },
      { name: 'Blaming the opening', cue: 'blaming', tier: 'D', line: 'Blaming the opening. You lost on move thirty. D tier.' },
      { name: 'Checking rating every game', cue: 'checking', tier: 'C', line: 'Checking your rating after every game. C tier.' },
      { name: 'Playing on when worse', cue: 'playing on', tier: 'B', line: 'Playing on in a worse position. People blunder back. B tier.' },
      { name: 'Play the board, not the rating', cue: 'board', tier: 'A', line: 'Play the board, not the rating. A tier.' },
      { name: 'Blunder check every move', cue: 'blunder check', tier: 'A', line: 'Blunder check every move. Checks, captures, threats. A tier.' },
      { name: 'Every loss is a lesson', cue: 'lesson', tier: 'S', line: 'Every loss is a lesson, if you go back and learn it. S tier.' },
    ],
    outro: "What's your worst chess habit? Be honest.",
    caption: 'Ranking chess mindsets. Which one are you guilty of?',
  },
];
