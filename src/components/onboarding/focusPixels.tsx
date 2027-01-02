import { sprite, spritePixels, type Palette } from '../../lib/armoryArt';
import { PixelRuns } from '../journey/pixels';
import { BlunderIcon } from '../vault/vaultPixels';
import type { FocusArea } from '../../lib/onboardingQuestions';

/**
 * A pixel picture for each "What do you want to work on?" choice
 * (walkthrough P4), in the journey's sprite format (src/lib/armoryArt.ts:
 * ink outline 'O', gold g/h/G, ivory v). All original, drawn here in code.
 */

/** Openings: an open book. */
const BOOK = sprite('focus-book', [
  '............',
  '.OOOO..OOOO.',
  'OppppOOppppO',
  'OplllOOlllpO',
  'OppppOOppppO',
  'OplllOOlllpO',
  'OppppOOppppO',
  'OplllOOlllpO',
  'OppppOOppppO',
  'OOOOOOOOOOOO',
  '.aaaaaaaaaa.',
  '............',
]);

/** Endgames: a king, the piece that matters most at the end. */
const KING = sprite('focus-king', [
  '.....OO.....',
  '....OggO....',
  '.....OO.....',
  '...OOOOOO...',
  '..OvvvvvvO..',
  '...OvvvvO...',
  '...OvvvvO...',
  '....OvvO....',
  '...OvvvvO...',
  '..OvvvvvvO..',
  '.OvvvvvvvvO.',
  '.OOOOOOOOOO.',
]);

/** Tactics: a lightning bolt. */
const BOLT = sprite('focus-bolt', [
  '......OOOO..',
  '.....OyyyO..',
  '....OyyyO...',
  '...OyyyO....',
  '..OyyyyOOO..',
  '.OyyyyyyyO..',
  '..OOOyyyO...',
  '....OyyO....',
  '...OyyO.....',
  '..OyyO......',
  '..OyO.......',
  '..OO........',
]);

/** Converting: a trophy, a winning position turned into a win. */
const TROPHY = sprite('focus-trophy', [
  '..OOOOOOOO..',
  'OOOGgggggOOO',
  'O.OGgggggO.O',
  'O.OGgggggO.O',
  '.OOGgggghOO.',
  '...OgggghO..',
  '....OgghO...',
  '.....OgO....',
  '.....OgO....',
  '....OOOOO...',
  '...OhhhhhO..',
  '...OOOOOOO..',
]);

/** Defending: a shield with a gold cross. */
const SHIELD = sprite('focus-shield', [
  '.OOOOOOOOOO.',
  '.OaaaaaaaaO.',
  '.OaaaggaaaO.',
  '.OaggggggaO.',
  '.OaaaggaaaO.',
  '.OaaaggaaaO.',
  '..OaaggaaO..',
  '..OaaggaaO..',
  '...OaggaO...',
  '....OaaO....',
  '.....OO.....',
  '............',
]);

const PAPER: Palette = { p: '#F3E6C4', l: '#8A7A5A', a: '#7A4A22' };
const STEEL: Palette = { a: '#5B7FB5' };

const PX = {
  openings: spritePixels(BOOK, PAPER),
  endgames: spritePixels(KING, {}),
  tactics: spritePixels(BOLT, {}),
  converting: spritePixels(TROPHY, {}),
  defending: spritePixels(SHIELD, STEEL),
} as const;

export function FocusPicture({ area, className }: { area: FocusArea; className?: string }) {
  if (area === 'blunders') return <BlunderIcon className={className} />;
  const px = PX[area];
  return <PixelRuns runs={px.runs} size={px.size} className={className} />;
}
