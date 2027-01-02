import clsx from 'clsx';
import { INK, sprite, spritePixels, type Palette, type Sprite } from '../../lib/armoryArt';
import { BRILLIANT_HEX } from '../../review/moveClassStyle';
import { PixelRuns } from '../journey/pixels';
import type { Outcome } from './vaultHelpers';

/**
 * The Vault's pixel art (Baron B5, 2027-01-01): the castle's records drawn in
 * the journey's sprite format (src/lib/armoryArt.ts — ink outline 'O', gold
 * g/h/G from BASE_PALETTE). All original, drawn here in code.
 */

/** The estates' wooden frame colour (EstatesPanel). */
export const VAULT_FRAME = '#7A5A2E';
/** The journey's parchment (armoryArt `parchment`, JourneyNudge). */
export const PARCHMENT = '#EFE4C8';

const WOOD: Palette = { a: '#9A6A3C', b: '#6E4826', c: '#C08A55' };

/** The records chest: a wooden coffer with a gold band and lock. */
const CHEST = sprite('chest', [
  '................',
  '..OOOOOOOOOOOO..',
  '.OccccccccccccO.',
  '.OaaaaaaaaaaaaO.',
  '.ObaaaaaaaaaabO.',
  'OOOOOOOOOOOOOOOO',
  'OgggggOGGOgggggO',
  'OOOOOOOggOOOOOOO',
  'OaaaaaOhhOaaaaaO',
  'ObaaaaaOOaaaaabO',
  'OaaaaaaaaaaaaaaO',
  'ObaaaaaaaaaaaabO',
  'OaaaaaaaaaaaaaaO',
  'OggggggggggggggO',
  'OOOOOOOOOOOOOOOO',
  '................',
]);

/** Chronicle: a scroll with two rolled ends and lines of writing. */
const SCROLL = sprite('scroll', [
  '.OOOOOOOOOO.',
  'OqqqqqqqqqqO',
  '.OOOOOOOOOO.',
  '..OppppppO..',
  '..OplllppO..',
  '..OppppppO..',
  '..OpllllpO..',
  '..OppppppO..',
  '..OplllppO..',
  '.OOOOOOOOOO.',
  'OqqqqqqqqqqO',
  '.OOOOOOOOOO.',
]);

/** Blunders: a sword snapped in two, the tip knocked away. */
const BROKEN_SWORD = sprite('broken-sword', [
  '.........Oca',
  '........OcaO',
  '........OaO.',
  '......O..O..',
  '.O...OcO....',
  'OgO.OcaO....',
  '.OgOcaO.....',
  '..OgaO......',
  '.OnOhO......',
  'OnO.OhO.....',
  'gO...O......',
  'O...........',
]);

/** Brilliant: a cut gem in the review's brilliant teal. */
const GEM = sprite('gem', [
  '...OOOOOO...',
  '..OwcccccO..',
  '.OwcccccccO.',
  'OOOOOOOOOOOO',
  '.OacccccaaO.',
  '..OacccaaO..',
  '...OaccaO...',
  '....OcaO....',
  '.....OO.....',
]);

/** Mastered: a gold crown with two red stones. */
const CROWN = sprite('crown', [
  'O....OO....O',
  'OO..OGGO..OO',
  'OgO.OggO.OgO',
  'OggOOggOOggO',
  'OggggggggggO',
  'OggzggggzggO',
  'OggggggggggO',
  'OhhhhhhhhhhO',
  'OOOOOOOOOOOO',
]);

const SCROLL_PALETTE: Palette = { p: '#F4EAD0', q: '#C9A86A', l: VAULT_FRAME };
const SWORD_PALETTE: Palette = { a: '#8C939B', c: '#E4E9EE', n: '#6E4826' };
const GEM_PALETTE: Palette = { c: BRILLIANT_HEX, a: '#0A5466' };

const CHEST_PX = spritePixels(CHEST, WOOD);
const SCROLL_PX = spritePixels(SCROLL, SCROLL_PALETTE);
const SWORD_PX = spritePixels(BROKEN_SWORD, SWORD_PALETTE);
const GEM_PX = spritePixels(GEM, GEM_PALETTE);
const CROWN_PX = spritePixels(CROWN, {});

type IconProps = { className?: string; title?: string };

export function VaultChest({ className, title }: IconProps) {
  return <PixelRuns runs={CHEST_PX.runs} size={CHEST_PX.size} className={className} title={title} />;
}
export function ChronicleIcon({ className, title }: IconProps) {
  return <PixelRuns runs={SCROLL_PX.runs} size={SCROLL_PX.size} className={className} title={title} />;
}
export function BlunderIcon({ className, title }: IconProps) {
  return <PixelRuns runs={SWORD_PX.runs} size={SWORD_PX.size} className={className} title={title} />;
}
export function BrilliantIcon({ className, title }: IconProps) {
  return <PixelRuns runs={GEM_PX.runs} size={GEM_PX.size} className={className} title={title} />;
}
export function MasteredIcon({ className, title }: IconProps) {
  return <PixelRuns runs={CROWN_PX.runs} size={CROWN_PX.size} className={className} title={title} />;
}

// ─── Result shields: the game's outcome as a heraldic shield ────────────────

const SHIELD_ROWS = [
  'OOOOOOOOOOOO',
  'OccccccccccO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  'OcaaaaaaaabO',
  '.OcaaaaaabO.',
  '..OcaaaabO..',
  '...OcaabO...',
  '....OOOO....',
];

/** 5×5 marks in 'w', stamped at (3, 3). W / L / D as on the old ResultBadge. */
const SHIELD_MARK: Record<Outcome | 'unknown', readonly string[]> = {
  win: ['w...w', 'w...w', 'w.w.w', 'w.w.w', '.w.w.'],
  loss: ['w....', 'w....', 'w....', 'w....', 'wwwww'],
  draw: ['wwww.', 'w...w', 'w...w', 'w...w', 'wwww.'],
  unknown: ['.....', '.....', 'wwwww', '.....', '.....'],
};

const SHIELD_METAL: Record<Outcome | 'unknown', Palette> = {
  win: { a: '#3F9A4D', b: '#2C6E37', c: '#6CC07A' },
  loss: { a: '#C8341C', b: '#8E2413', c: '#E8664F' },
  draw: { a: '#8C939B', b: '#5E656D', c: '#B8BEC4' },
  unknown: { a: '#8C939B', b: '#5E656D', c: '#B8BEC4' },
};

function shieldSprite(kind: Outcome | 'unknown'): Sprite {
  const mark = SHIELD_MARK[kind];
  const rows = SHIELD_ROWS.map((row, y) => {
    const m = mark[y - 3];
    if (!m) return row;
    const cells = row.split('');
    for (let x = 0; x < m.length; x++) if (m[x] !== '.') cells[3 + x] = m[x];
    return cells.join('');
  });
  return sprite(`shield-${kind}`, rows);
}

const SHIELD_PX = Object.fromEntries(
  (['win', 'loss', 'draw', 'unknown'] as const).map((k) => [k, spritePixels(shieldSprite(k), { ...SHIELD_METAL[k], w: '#FFFFFF' })]),
) as Record<Outcome | 'unknown', ReturnType<typeof spritePixels>>;

export function ResultShield({ outcome, className, title }: { outcome: Outcome | null; className?: string; title?: string }) {
  const px = SHIELD_PX[outcome ?? 'unknown'];
  return <PixelRuns runs={px.runs} size={px.size} className={className} title={title} />;
}

// ─── Bunting: the pennant string across the top of the Vault's header ─────

const PENNANT = ['OOOOOO', 'OaaaaO', '.OaaO.', '..OO..'];
const PENNANT_COLORS = ['#B0302A', '#2F4FA0', '#E4B842'];
/** One pixel in screen px. */
const BUNT_PX = 3;

/** A repeating string of red, blue and gold pennants, full width. */
export function Bunting({ className }: { className?: string }) {
  const unit = PENNANT[0].length + 1; // a gap pixel between pennants
  const w = unit * PENNANT_COLORS.length * BUNT_PX;
  const h = PENNANT.length * BUNT_PX;
  return (
    <svg aria-hidden="true" className={clsx('block w-full', className)} height={h} shapeRendering="crispEdges">
      <defs>
        <pattern id="vault-bunting" width={w} height={h} patternUnits="userSpaceOnUse">
          {PENNANT_COLORS.flatMap((color, i) =>
            PENNANT.flatMap((row, y) =>
              row.split('').flatMap((ch, x) =>
                ch === '.' ? [] : [<rect key={`${i}-${y}-${x}`} x={(i * unit + x) * BUNT_PX} y={y * BUNT_PX} width={BUNT_PX} height={BUNT_PX} fill={ch === 'O' ? INK : color} />],
              ),
            ),
          )}
          {/* The string the pennants hang from runs through the gaps too. */}
          {PENNANT_COLORS.map((_, i) => (
            <rect key={`gap-${i}`} x={(i * unit + unit - 1) * BUNT_PX} y={0} width={BUNT_PX} height={BUNT_PX} fill={INK} />
          ))}
        </pattern>
      </defs>
      <rect width="100%" height={h} fill="url(#vault-bunting)" />
    </svg>
  );
}
