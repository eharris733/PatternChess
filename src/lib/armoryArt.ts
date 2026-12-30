/**
 * Pixel art for the knight's journey (Baron plan, phase 3): the 32×32 knight
 * in layers, the equipment that dresses it, the 12 rank badges and the
 * estates. Pure data + functions, like src/lib/avatar.ts: every sprite is a
 * grid of letters, each letter a colour *role* (outline, main metal, shade,
 * highlight, trim, emblem…), so one shape serves several materials. The
 * React components, the share canvas and the review sheet
 * (scripts/render-armory-sheet.ts) all draw from here.
 *
 * Grid letters: '.' is transparent. Every other letter is looked up in the
 * palette the part is drawn with (BASE_PALETTE + the item's material).
 */

export type Hex = string;
export type Palette = Record<string, Hex>;

/** A sprite: equal-width rows, validated at load so a typo can't ship. */
export interface Sprite {
  w: number;
  h: number;
  rows: readonly string[];
}

export function sprite(name: string, rows: readonly string[]): Sprite {
  const w = rows[0]?.length ?? 0;
  rows.forEach((r, i) => {
    if (r.length !== w) throw new Error(`armoryArt: ${name} row ${i} is ${r.length} wide, expected ${w}: "${r}"`);
  });
  return { w, h: rows.length, rows };
}

export const INK = '#1C1612';

/** Colours every part may use. Materials add a/b/c (main/shade/light) and t/u (trim). */
export const BASE_PALETTE: Palette = {
  O: INK,
  w: '#FFFFFF',
  g: '#E4B842',
  h: '#A87F1E',
  G: '#FFE48A',
  f: '#F08A24',
  y: '#FFD34D',
  z: '#C8341C',
  // Ivory (horns, bone).
  v: '#EDE3CC',
};

/** Metals and cloths: a = main, b = shade, c = highlight. */
export const MATERIALS = {
  rags: { a: '#A88B62', b: '#7E6544', c: '#C9AE84' },
  leather: { a: '#8A5A34', b: '#63401F', c: '#B07A4C' },
  padded: { a: '#C9B48A', b: '#9C875F', c: '#E3D2AC' },
  wood: { a: '#9A6A3C', b: '#6E4826', c: '#C08A55' },
  iron: { a: '#8C939B', b: '#5E656D', c: '#B8BEC4' },
  steel: { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE' },
  obsidian: { a: '#3B4250', b: '#252A34', c: '#5E6878' },
  gilded: { a: '#E4B842', b: '#A87F1E', c: '#FFE48A' },
  scholar: { a: '#3E5C9A', b: '#2A3F6E', c: '#6A88C4' },
  // Story gear (The Lord of the Board, 2026-12-29): the old avatar skins' colours.
  ivory: { a: '#F4F1E6', b: '#D8D2BF', c: '#FFFFFF' },
  oath: { a: '#8E98A3', b: '#5E6670', c: '#B9C1CA' },
  fallen: { a: '#6E1414', b: '#4A0D0D', c: '#8E2A22' },
  // The Princess Gown (2026-12-30).
  rose: { a: '#D9708F', b: '#A84B68', c: '#F4A9BF' },
} as const satisfies Record<string, { a: Hex; b: Hex; c: Hex }>;
export type Material = keyof typeof MATERIALS;

/** Trims (t = main, u = shade) and emblems (e). */
const TRIM = {
  rope: { t: '#C9A86A', u: '#8E733F' },
  leather: { t: '#6B4424', u: '#4A2E17' },
  iron: { t: '#6E757D', u: '#4A5057' },
  gold: { t: '#E4B842', u: '#A87F1E' },
  crimson: { t: '#B0302A', u: '#7A1E1A' },
  night: { t: '#240808', u: '#120404' },
} as const;
export type Trim = keyof typeof TRIM;

/** Cloak / tabard cloth: r = main, q = shade. */
const CLOTH = {
  hedge: { r: '#4F7A3A', q: '#355426' },
  brown: { r: '#7A5534', q: '#553A22' },
  royal: { r: '#2F4FA0', q: '#1F356E' },
  blood: { r: '#8E1C1C', q: '#5E1010' },
  ember: { r: '#C8341C', q: '#8E2010' },
  hunter: { r: '#2F5A3A', q: '#1E3D27' },
  ivory: { r: '#F4F1E6', q: '#D8D2BF' },
  violet: { r: '#5B2A86', q: '#3E1C5E' },
  /** Gems on the tiaras (a helm's r/q). */
  rose: { r: '#E0507E', q: '#A8345A' },
  ruby: { r: '#C8243A', q: '#8A1426' },
} as const;
export type Cloth = keyof typeof CLOTH;

// ─── The body ────────────────────────────────────────────────────────────────

export const KNIGHT_GRID = 32;

/** Skin (s, k = shade) and hair (n, m) for the bare head; eyes are ink. The default face's colours. */
export const SKIN: Palette = { s: '#EEC19E', k: '#D49C76', n: '#5B3A22', m: '#3E2716', e: INK };

// ─── The face (2026-12-29: the player's avatar parts, src/lib/knightFace.ts) ──

export type HairStyle =
  | 'short'
  | 'spiky'
  | 'long'
  | 'bob'
  | 'curly'
  | 'mohawk'
  | 'bun'
  | 'none'
  // 2026-12-30: longer and more varied styles (the long ones reach the shoulders).
  | 'flowing'
  | 'ringlets'
  | 'ponytail'
  | 'braid'
  | 'pigtails'
  | 'updo'
  | 'buzz'
  | 'afro'
  | 'sidepart';
export type EyeStyle = 'dots' | 'wide' | 'sleepy' | 'wink' | 'lashes';
export type MouthStyle = 'smile' | 'grin' | 'flat' | 'open' | 'lips' | 'pout';
export type FacialHair = 'none' | 'stubble' | 'moustache' | 'beard' | 'goatee';
export type Eyewear = 'none' | 'glasses' | 'shades' | 'eyepatch';
export type Cheeks = 'none' | 'blush' | 'freckles' | 'mark';

/** The knight's face: colours and the shape of each feature. */
export interface KnightFace {
  skin: Hex;
  skinShade: Hex;
  hair: Hex;
  hairShade: Hex;
  hairStyle: HairStyle;
  eyes: EyeStyle;
  mouth: MouthStyle;
  facialHair: FacialHair;
  eyewear: Eyewear;
  /** Blush, freckles or a beauty mark (absent = none). */
  cheeks?: Cheeks;
  /** The blush and freckle colours (from the skin; see src/lib/knightFace.ts). */
  blush?: Hex;
  freckle?: Hex;
}

/** Lip colour for the lips and pout mouths: a rose that reads on every skin tone. */
export const LIP = { l: '#D4587C', j: '#9E3556' } as const;

/** The face before a player picks theirs (the original knight's). */
export const DEFAULT_FACE: KnightFace = {
  skin: SKIN.s,
  skinShade: SKIN.k,
  hair: SKIN.n,
  hairShade: SKIN.m,
  hairStyle: 'short',
  eyes: 'dots',
  mouth: 'flat',
  facialHair: 'none',
  eyewear: 'none',
};

/**
 * The head is drawn on a 14-wide, 20-tall canvas at (9, 1): the bald head
 * below (rows 0–13; rows 14–19 lie over the shoulders, where only long hair
 * draws), then overlays for the cheeks, facial hair, mouth, eyes, eyewear and
 * hair. In an overlay
 * '.' keeps what is under it and '_' clears the pixel.
 */
const HEAD_X = 9;
const HEAD_Y = 1;
const HEAD_BASE = [
  '..............',
  '..............',
  '....OOOOOO....',
  '...OssssssO...',
  '..OssssssssO..',
  '..OssssssssO..',
  '.OssssssssssO.',
  '.OssssssssssO.',
  '.OssssssssssO.',
  '.OssssssssssO.',
  '.OksssssssskO.',
  '..OssssssssO..',
  '...OssssssO...',
  '....OOOOOO....',
  // Below the chin, over the shoulders: only long hair draws here.
  '..............',
  '..............',
  '..............',
  '..............',
  '..............',
  '..............',
];

/** An overlay from its rows (top first); rows not given keep everything. */
function overlay(name: string, from: number, rows: readonly string[]): string[] {
  const out = Array<string>(HEAD_BASE.length).fill('..............');
  rows.forEach((r, i) => {
    if (r.length !== 14) throw new Error(`armoryArt: ${name} overlay row ${i} is ${r.length} wide`);
    out[from + i] = r;
  });
  return out;
}

const HAIR_OVERLAY: Record<HairStyle, string[]> = {
  short: overlay('short', 3, ['....nnnnnn....', '...nnnnnnnn...', '...n......n...', '..n........n..']),
  spiky: overlay('spiky', 1, [
    '...O..O..O....',
    '...OnOOnOOnO..',
    '...OnnnnnnnO..',
    '...nnnnnnnn...',
    '...nm.nm..n...',
    '..n........n..',
  ]),
  long: overlay('long', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '.OnnnnssnnnnO.',
    'Onn........nnO',
    'Onn........nnO',
    'Onm........mnO',
    'Onm........mnO',
    'Onm........mnO',
    'On..........nO',
    'Onm........mnO',
    'OOOO......OOOO',
  ]),
  bob: overlay('bob', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '...nnnmnnnn...',
    '..nm......mn..',
    '..n........n..',
    '..n........n..',
    '..m........m..',
    '..m........m..',
  ]),
  curly: overlay('curly', 1, [
    '.....OOOO.....',
    '...OOnnnnOO...',
    '..OnnmnnmnnO..',
    '.OnnnnnnnnnnO.',
    '.Onmn....nmnO.',
    '.Onn......nnO.',
    '..n........n..',
  ]),
  mohawk: overlay('mohawk', 0, ['......OO......', '.....OnnO.....', '......nn......', '......nn......', '......mm......']),
  bun: overlay('bun', 0, [
    '.....OOOO.....',
    '....OnnmnO....',
    '......nn......',
    '....nnnnnn....',
    '...nnnnnnnn...',
    '...n......n...',
    '..n........n..',
  ]),
  none: overlay('none', 0, []),
  flowing: overlay('flowing', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '.OnnnnnmnnnnO.',
    'Onm........mnO',
    'Onn........nnO',
    'Onm........mnO',
    'Onn........nnO',
    'Onm........mnO',
    'Onn........nnO',
    'Onm........mnO',
    'Onnn......nnnO',
    'Onmn......nmnO',
    'Onnn......nnnO',
    'Onmn......nmnO',
    '.Onn......nnO.',
    '..On......nO..',
    '...O......O...',
  ]),
  ringlets: overlay('ringlets', 1, [
    '.....OOOO.....',
    '...OOnnnnOO...',
    '..OnnmnnmnnO..',
    '.OnnnnnnnnnnO.',
    '.Onmn....nmnO.',
    'Onn........nnO',
    'Onm........mnO',
    'Omn........nmO',
    'Onn........nnO',
    'Onm........mnO',
    'Omn........nmO',
    'Onn........nnO',
    'Onmn......nmnO',
    'Omnn......nnmO',
    'Onnm......mnnO',
    'Onmn......nmnO',
    '.OnO......OnO.',
    '..O........O..',
  ]),
  ponytail: overlay('ponytail', 2, [
    '...........OO.',
    '....nnnnnnOnnO',
    '...nnnnnnnnOlO',
    '...nm.....nOnO',
    '..n.........nO',
    '............nO',
    '............mO',
    '............nO',
    '...........nmO',
    '..........nnnO',
    '..........nmnO',
    '..........OnnO',
    '...........OnO',
    '............O.',
  ]),
  braid: overlay('braid', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '..nnnnnnnmnn..',
    '.Onnm.....mn..',
    '.Onn.......n..',
    '.Onm.......m..',
    '.Onn..........',
    '.Omn..........',
    '.Onm..........',
    '.Omn..........',
    'OnmnO.........',
    'OmnmO.........',
    'OnmnO.........',
    '.OlO..........',
    '.OnO..........',
    '..O...........',
  ]),
  pigtails: overlay('pigtails', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '..nnm....mnn..',
    '..n........n..',
    '..............',
    'OO..........OO',
    'On..........nO',
    'Ol..........lO',
    'Onn........nnO',
    'Onmn......nmnO',
    'Onnn......nnnO',
    '.Onm......mnO.',
    '.Onn......nnO.',
    '..On......nO..',
    '...O......O...',
  ]),
  updo: overlay('updo', 0, [
    '.....OOOO.....',
    '...OOnmnmOO...',
    '..OmnmnmnmnO..',
    '...nnnnnnnn...',
    '...nnnnnnnn...',
    '...n......n...',
    '..n........n..',
  ]),
  buzz: overlay('buzz', 3, ['....mmmmmm....', '...mnmnmnmm...', '...m......m...']),
  afro: overlay('afro', 0, [
    '...OOOOOOOO...',
    '..OnnnmnnnnO..',
    '.OnnmnnnnmnnO.',
    'OnnnnnnnnnnnnO',
    'OnmnnnnnnnnmnO',
    'Onnnn....nnnnO',
    'Onmn......nmnO',
    'Onnn......nnnO',
    '.Onm......mnO.',
    '.OO........OO.',
  ]),
  sidepart: overlay('sidepart', 3, [
    '....nnnnnn....',
    '...nnnnnnnn...',
    '...nmnnnnnnn..',
    '..n.....mnnn..',
    '..n........n..',
  ]),
};

const EYES_OVERLAY: Record<EyeStyle, string[]> = {
  dots: overlay('dots', 7, ['....e....e....', '....e....e....']),
  wide: overlay('wide', 7, ['...we...we....', '...ee...ee....']),
  sleepy: overlay('sleepy', 7, ['...kk...kk....', '...ee...ee....']),
  wink: overlay('wink', 7, ['....e.........', '....e...ee....']),
  lashes: overlay('lashes', 7, ['...ee....ee...', '....e....e....']),
};

const MOUTH_OVERLAY: Record<MouthStyle, string[]> = {
  smile: overlay('smile', 10, ['.....O..O.....', '......OO......']),
  grin: overlay('grin', 11, ['.....OwwO.....', '......OO......']),
  flat: overlay('flat', 11, ['......OO......']),
  open: overlay('open', 11, ['......OO......', '......OO......']),
  lips: overlay('lips', 10, ['.....ljjl.....', '......ll......']),
  pout: overlay('pout', 10, ['......jj......', '......ll......']),
};

const CHEEKS_OVERLAY: Record<Cheeks, string[]> = {
  none: overlay('none', 0, []),
  blush: overlay('blush', 9, ['..xx......xx..']),
  freckles: overlay('freckles', 9, ['..i.i....i.i..', '...i......i...']),
  mark: overlay('mark', 10, ['..........e...']),
};

const FACIAL_HAIR_OVERLAY: Record<FacialHair, string[]> = {
  none: overlay('none', 0, []),
  stubble: overlay('stubble', 10, ['..............', '...k.k..k.k...', '....kkkkkk....']),
  moustache: overlay('moustache', 10, ['....mnnnnm....']),
  beard: overlay('beard', 9, ['..n........n..', '..nn......nn..', '...nnn..nnn...', '....nnnnnn....']),
  goatee: overlay('goatee', 10, ['.....mnnm.....', '..............', '.....nnnn.....']),
};

const EYEWEAR_OVERLAY: Record<Eyewear, string[]> = {
  none: overlay('none', 0, []),
  glasses: overlay('glasses', 6, ['...OOO..OOO...', '...O.OOOO.O...', '...OOO..OOO...']),
  shades: overlay('shades', 7, ['..OOOOOOOOOO..', '...wOO..wOO...']),
  eyepatch: overlay('eyepatch', 6, ['.O.....OOOO.O.', '.......OOOO...', '........OO....']),
};

function applyOverlay(head: string[][], o: readonly string[]): void {
  o.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      head[y][x] = ch === '_' ? '.' : ch;
    }
  });
}

/** Helms the hair shows under (the rest cover it, so it is drawn short and stays inside the head). */
const HAIR_SHOWS_UNDER: ReadonlySet<string> = new Set(['kettle', 'circlet', 'tiara', 'queen']);

/**
 * Long styles that spill out under a covering helm: their rows below the
 * chin (head row 13 on) still lie over the shoulders.
 */
const SPILLS_UNDER_HELM: ReadonlySet<HairStyle> = new Set(['flowing', 'ringlets', 'ponytail', 'braid', 'pigtails']);
const SPILL_FROM_ROW = 13;

/** The head sprite for a face. `helm` (the shown helm's shape) tucks long hair away under helms that cover it. */
export function headSprite(face: KnightFace, helm: string | null = null): Sprite {
  const head = HEAD_BASE.map((r) => [...r]);
  const covered = helm != null && !HAIR_SHOWS_UNDER.has(helm) && face.hairStyle !== 'none';
  const style = covered ? 'short' : face.hairStyle;
  applyOverlay(head, CHEEKS_OVERLAY[face.cheeks ?? 'none']);
  applyOverlay(head, FACIAL_HAIR_OVERLAY[face.facialHair]);
  applyOverlay(head, MOUTH_OVERLAY[face.mouth]);
  applyOverlay(head, EYES_OVERLAY[face.eyes]);
  applyOverlay(head, EYEWEAR_OVERLAY[face.eyewear]);
  applyOverlay(head, HAIR_OVERLAY[style]);
  if (covered && SPILLS_UNDER_HELM.has(face.hairStyle))
    applyOverlay(head, HAIR_OVERLAY[face.hairStyle].map((r, y) => (y >= SPILL_FROM_ROW ? r : '..............')));
  return sprite('head', head.map((r) => r.join('')));
}

/** The palette a face paints with (skin also colours the hands). */
export function facePalette(face: KnightFace): Palette {
  return { s: face.skin, k: face.skinShade, n: face.hair, m: face.hairShade, e: INK, ...LIP, x: face.blush ?? face.skinShade, i: face.freckle ?? face.skinShade };
}

/** Legs + boots: p/P = trousers, a/b/c = boots. */
const LEGS = sprite('legs', [
  '.OpppOOpppO.',
  '.OpppOOpppO.',
  '.OPppOOPppO.',
  '.OaacOOaacO.',
  '.OabaOOabaO.',
  'OaabaOOaabaO',
  'OOOOO..OOOOO',
]);

const SABATONS = sprite('sabatons', [
  '.OpppOOpppO.',
  '.OpppOOpppO.',
  '.OccaOOccaO.',
  '.OcabOOcabO.',
  '.ObabOObabO.',
  'OcaabOOcaabO',
  'OOOOO..OOOOO',
]);

// ─── Torsos (18×9 at 7,15): five columns of arm, eight of body, five of arm ──

/** Builds a torso: each row is left arm (5) + body (8) + right arm (5). */
function torso(name: string, body: readonly string[], plate = false): Sprite {
  const L = plate
    ? ['..OOO', '.OccO', 'OccaO', 'OcabO', 'OaabO', 'OaabO', 'ObbbO', '.OO.O', '....O']
    : ['...OO', '..Oaa', '.OaaO', 'OaabO', 'OaabO', 'OaabO', 'OsskO', '.OO.O', '....O'];
  const R = plate
    ? ['OOO..', 'OccO.', 'OaccO', 'ObacO', 'ObaaO', 'ObaaO', 'ObbbO', 'O.OO.', 'O....']
    : ['OO...', 'aaO..', 'OaaO.', 'ObaaO', 'ObaaO', 'ObaaO', 'OkssO', 'O.OO.', 'O....'];
  const rows = ['OOOOOOOO', ...body, 'OOOOOOOO'];
  return sprite(name, rows.map((b, i) => L[i] + b + R[i]));
}

const TORSO = {
  tunic: torso('tunic', ['aaaaaaaa', 'aaaaaaaa', 'aaaaaaaa', 'acaaaaca', 'tttttttt', 'aaaaaaaa', 'baaaaaab']),
  gambeson: torso('gambeson', ['acacacac', 'abababab', 'abababab', 'abababab', 'tttttttt', 'abababab', 'baaaaaab']),
  hauberk: torso('hauberk', ['acacacac', 'cacacaca', 'acacacac', 'cacacaca', 'tttttttt', 'acacacac', 'bacacacb']),
  cuirass: torso('cuirass', ['acccaaab', 'accaaaab', 'acaaaaab', 'aaaaaaab', 'tttttttt', 'abaaaaab', 'baaaaaab'], true),
  /** Plate under a cloth tabard (r/q) with a rook (e) on the chest. */
  tabard: torso('tabard', ['rrrrrrrr', 'rereerer', 'reeeeeer', 'rreeeerr', 'rreeeerr', 'reeeeeer', 'qrrrrrrq'], true),
  /** Heavy plate with a red slash. */
  juggernaut: torso('juggernaut', ['accaaaab', 'acaaaaab', 'zzzzzzzz', 'aaaaaaab', 'tttttttt', 'abaaaaab', 'baaaaaab'], true),
  /** Gilded plate with a flame on the breastplate. */
  radiant: torso('radiant', ['accayaab', 'accfyaab', 'acfyfaab', 'aazfzaab', 'tttttttt', 'abaaaaab', 'baaaaaab'], true),
  /** A long robe with a trim stripe down the front (the story's Angelic and Fallen robes). */
  robe: torso('robe', ['acattaab', 'aaattaab', 'aaattaab', 'aaattaab', 'aattttab', 'aaattaab', 'baattaab']),
  /**
   * A gown (2026-12-30): puffed sleeves, a laced bodice, a sash and a skirt
   * that flares over the legs to the ankles, so the boots just show.
   */
  gown: sprite('gown', [
    '...OOOOssssOOOO...',
    '..OcaOOssssOOacO..',
    '.OcaaOaOssOaOaacO.',
    'OaabOaaattaaaObaaO',
    'OaabObaattaabObaaO',
    'OaabOttttttttObaaO',
    'OsskOacaaaaabOkssO',
    '.OOOcabaaaababOOO.',
    '...OcabaaaababO...',
    '..OcaabaaaabaabO..',
    '..OcaabaaaabaabO..',
    '.OcaaabaaaabaaabO.',
    '.OttttttttttttttO.',
    '.OOOOOOOOOOOOOOOO.',
  ]),
} as const;
export type TorsoShape = keyof typeof TORSO;

// ─── Helms (drawn over the head) ─────────────────────────────────────────────

interface Placed {
  sprite: Sprite;
  x: number;
  y: number;
}

const HELM: Record<string, Placed> = {
  hood: {
    x: 9,
    y: 2,
    sprite: sprite('hood', [
      '....OOOOOO....',
      '...OaaaaaaO...',
      '..OaaaaaaaaO..',
      '.OaaOOOOOOaaO.',
      '.Oaa......aaO.',
      '.Oab......baO.',
      '.Oab......baO.',
      '.Oab......baO.',
      '.Oab......baO.',
      '.Oaab....baaO.',
      '.OaaaabbaaaaO.',
      '..OaaaaaaaaO..',
      '...OOOOOOOO...',
    ]),
  },
  kettle: {
    x: 9,
    y: 1,
    sprite: sprite('kettle', [
      '....OOOOOO....',
      '...OccaaaaO...',
      '..OcaaaaaaaO..',
      '..OaaaaaaabO..',
      '..OttttttttO..',
      'OaaaaaaaaaaaaO',
      'OOOOOOOOOOOOOO',
    ]),
  },
  coif: {
    x: 9,
    y: 2,
    sprite: sprite('coif', [
      '....OOOOOO....',
      '...OcacacaO...',
      '..OacacacacO..',
      '.OcaOOOOOOcaO.',
      '.Oac......acO.',
      '.Oca......caO.',
      '.Oac......acO.',
      '.Oca......caO.',
      '.Oac......acO.',
      '.Ocac....cacO.',
      '.OacacacacacO.',
      '..OcacacacaO..',
      '...OOOOOOOO...',
    ]),
  },
  greathelm: {
    x: 9,
    y: 2,
    sprite: sprite('greathelm', [
      '...OOOOOOOO...',
      '..OcccaaaaaO..',
      '.OccaaaaaaabO.',
      '.OcaaaatbaabO.',
      '.OcaaaatbaabO.',
      '.OaOOOOOOOObO.',
      '.OcaaaatbaabO.',
      '.OcaaOaOaOabO.',
      '.OcaaOaOaOabO.',
      '.OcaaaaaaaabO.',
      '.ObaaaaaaaabO.',
      '..ObbbbbbbbO..',
      '...OOOOOOOO...',
    ]),
  },
  /** Great helm with a cloth plume (r/q). */
  plumed: {
    x: 9,
    y: 0,
    sprite: sprite('plumed', [
      '.....OOOO.....',
      '....OrrrqO....',
      '...OOOOOOOO...',
      '..OcccaaaaaO..',
      '.OccaaaaaaabO.',
      '.OcaaaatbaabO.',
      '.OaOOOOOOOObO.',
      '.OcaaaatbaabO.',
      '.OcaaOaOaOabO.',
      '.OcaaOaOaOabO.',
      '.OcaaaaaaaabO.',
      '.ObaaaaaaaabO.',
      '..ObbbbbbbbO..',
      '...OOOOOOOO...',
    ]),
  },
  /** Horned great helm, wider than the head. */
  horned: {
    x: 5,
    y: 0,
    sprite: sprite('horned', [
      'O..................O',
      'OO................OO',
      'OvO...OOOOOOOO...OvO',
      '.Ov..OcccaaaaaO..vO.',
      '.Ov.OccaaaaaaabO.vO.',
      '..O.OcaaaatbaabO.O..',
      '....OaOzOOOOzObO....',
      '....OcaaaatbaabO....',
      '....OcaaOaOaOabO....',
      '....OcaaOaOaOabO....',
      '....OcaaaaaaaabO....',
      '....ObaaaaaaaabO....',
      '.....ObbbbbbbbO.....',
      '......OOOOOOOO......',
    ]),
  },
  /** Gilded crown helm with a flame plume. */
  crowned: {
    x: 9,
    y: 0,
    sprite: sprite('crowned', [
      '......yf......',
      '..Og.OyfO.gO..',
      '..OgOggggOgO..',
      '..OggggggggO..',
      '..OOOOOOOOOO..',
      '.OcaaaatbaabO.',
      '.OaOOOOOOOObO.',
      '.OcaaaatbaabO.',
      '.OcaaOaOaOabO.',
      '.OcaaOaOaOabO.',
      '.OcaaaaaaaabO.',
      '.ObaaaaaaaabO.',
      '..ObbbbbbbbO..',
      '...OOOOOOOO...',
    ]),
  },
  /** A crown worn on the hair, face and hair still showing (the old avatar crowns). */
  circlet: {
    x: 9,
    y: 1,
    sprite: sprite('circlet', [
      '...O..OO..O...',
      '..OcOOccOOcO..',
      '..OcacaacacO..',
      '..OaaazzaaaO..',
      '..ObbbbbbbbO..',
      '..OOOOOOOOOO..',
    ]),
  },
  /** A tiara (2026-12-30): a thin band with one tall point and a gem (r/q), hair showing. */
  tiara: {
    x: 9,
    y: 1,
    sprite: sprite('tiara', [
      '......OO......',
      '.....OrqO.....',
      '..O.OcrqcO.O..',
      '.OcOcaccacOcO.',
      '.ObbbbbbbbbbO.',
      '..OOOOOOOOOO..',
    ]),
  },
  /** The Queen's Crown (2026-12-30): tall gilded points, a gem in each, hair showing. */
  queen: {
    x: 9,
    y: 0,
    sprite: sprite('queen', [
      '.O....OO....O.',
      '.OO..OccO..OO.',
      '.OcO.OrqO.OcO.',
      '.OcaOcaacOacO.',
      '.OarqaccarqaO.',
      '.ObbbbbbbbbbO.',
      '..OOOOOOOOOO..',
    ]),
  },
};
export type HelmShape = keyof typeof HELM;

// ─── Weapons (right hand; grip over x 23) ────────────────────────────────────

const WEAPON: Record<string, Placed> = {
  club: {
    x: 20,
    y: 11,
    sprite: sprite('club', [
      '..OOO..',
      '.OcaaO.',
      '.OaaaO.',
      '.OabaO.',
      '..OabO.',
      '..OaO..',
      '..OaO..',
      '..OaO..',
      '..OaO..',
      '..OaO..',
      '..OaO..',
      '..OOO..',
    ]),
  },
  shortsword: {
    x: 20,
    y: 9,
    sprite: sprite('shortsword', [
      '...O...',
      '..OcO..',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      'OtttttO',
      'OOOOOOO',
      '..OuO..',
      '..OuO..',
      '..OtO..',
      '...O...',
    ]),
  },
  longsword: {
    x: 20,
    y: 3,
    sprite: sprite('longsword', [
      '...O...',
      '..OcO..',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      '..OcbO.',
      'OtttttO',
      'OOOOOOO',
      '..OuO..',
      '..OuO..',
      '..OuO..',
      '..OtO..',
      '...O...',
    ]),
  },
  /** A spear: a leaf blade on a long haft. */
  spear: {
    x: 21,
    y: 2,
    sprite: sprite('spear', [
      '..O..',
      '.OcO.',
      'OccbO',
      'OcabO',
      'OcabO',
      '.OcO.',
      '.OtO.',
      ...Array<string>(19).fill('.OuO.'),
      '..O..',
    ]),
  },
  /** A wide greatsword: three-pixel blade. */
  greatsword: {
    x: 19,
    y: 1,
    sprite: sprite('greatsword', [
      '....O....',
      '...OcO...',
      '..OccbO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      '..OcabO..',
      'OOtttttOO',
      'OtttttttO',
      'OOOOOOOOO',
      '...OuO...',
      '...OuO...',
      '...OuO...',
      '...OtO...',
      '....O....',
    ]),
  },
  /** The Blade of the Board: a gilded longsword wreathed in flame. */
  flameblade: {
    x: 19,
    y: 0,
    sprite: sprite('flameblade', [
      '....y....',
      '...yfO...',
      '..fyOcOy.',
      '..yOcbOf.',
      '.fzOcbOy.',
      '..fOcbOzf',
      '.yzOcbOf.',
      '..fOcbOy.',
      '.fyOcbOz.',
      '..zOcbOf.',
      '..fOcbOy.',
      '...OcbOz.',
      '..yOcbO..',
      '...OcbO..',
      '...OcbO..',
      '.OgggggO.',
      '.OhhhhhO.',
      '...OuO...',
      '...OuO...',
      '...OuO...',
      '...OgO...',
      '....O....',
    ]),
  },
};
export type WeaponShape = keyof typeof WEAPON;

// ─── Shields (left arm) ──────────────────────────────────────────────────────

const SHIELD: Record<string, Placed> = {
  buckler: {
    x: 3,
    y: 17,
    sprite: sprite('buckler', [
      '..OOOO..',
      '.OccaaO.',
      'OcaaaabO',
      'OaatuabO',
      'OaautabO',
      'ObaaaabO',
      '.ObbbbO.',
      '..OOOO..',
    ]),
  },
  /** Heater shield; e = the emblem (a rook, the order's mark). */
  heater: {
    x: 1,
    y: 15,
    sprite: sprite('heater', [
      'OOOOOOOOOO',
      'OttttttttO',
      'OtaaaaaatO',
      'OteaeeaetO',
      'OteeeeeetO',
      'OtaeeeeatO',
      'OtaeeeeatO',
      'OteeeeeetO',
      'OtaaaaabtO',
      '.OtaaabtO.',
      '..OtabtO..',
      '...OttO...',
      '....OO....',
    ]),
  },
  /** Plain heater with a single stripe (the sellsword's colours). */
  striped: {
    x: 1,
    y: 15,
    sprite: sprite('striped', [
      'OOOOOOOOOO',
      'OttttttttO',
      'OtcaeeaatO',
      'OtaaeeaatO',
      'OtaaeeaatO',
      'OtaaeeaatO',
      'OtaaeeaatO',
      'OtaaeeaatO',
      'OtaaeeabtO',
      '.OtaeebtO.',
      '..OtebtO..',
      '...OttO...',
      '....OO....',
    ]),
  },
  /** A tall tower shield. */
  tower: {
    x: 0,
    y: 13,
    sprite: sprite('tower', [
      'OOOOOOOOOOO',
      'OtttttttttO',
      'OtcaaaaaatO',
      'OtaaaeaaatO',
      'OtaaeeeaatO',
      'OtaeeeeeatO',
      'OtaaeeeaatO',
      'OtaaaeaaatO',
      'OtaaaaaaatO',
      'OtaaaaaaatO',
      'OtaaaaaabtO',
      'OtaaaaaabtO',
      'OtbbbbbbbtO',
      'OtttttttttO',
      'OOOOOOOOOOO',
    ]),
  },
  /** The board itself: a gilded heater with a chequered field. */
  board: {
    x: 1,
    y: 15,
    sprite: sprite('board', [
      'OOOOOOOOOO',
      'OttttttttO',
      'OtOwOwOwtO',
      'OtwOwOwOtO',
      'OtOwOwOwtO',
      'OtwOwOwOtO',
      'OtOwOwOwtO',
      'OtwOwOwOtO',
      'OtOwOwOwtO',
      '.OtwOwOtO.',
      '..OtOwtO..',
      '...OttO...',
      '....OO....',
    ]),
  },
};
export type ShieldShape = keyof typeof SHIELD;

// ─── Cloaks (behind the body, flaring past the arms and between the legs) ──

const CLOAK_BODY = [
  '.....OOOOOOOOOOOOOOOO.....',
  '....OrrrrrrrggrrrrrrrO....',
  '...OqrrrrrrrrrrrrrrrrqO...',
  '...OqrrrrrrrrrrrrrrrrqO...',
  '..OqrrrrrrrrrrrrrrrrrrqO..',
  '..OqrrrrrrrrrrrrrrrrrrqO..',
  '..OqrrrrrrrrrrrrrrrrrrqO..',
  '.OqrrrrrrrrrrrrrrrrrrrrqO.',
  '.OqrrrrrrrrrrrrrrrrrrrrqO.',
  '.OqrrrrrrrrrrrrrrrrrrrrqO.',
  '.OqrrrrrrrrrrrrrrrrrrrrqO.',
  'OqrrrrrrrrrrrrrrrrrrrrrrqO',
  'OqrrrrrrrrrrrrrrrrrrrrrrqO',
];

const CLOAK: Record<string, Placed> = {
  cape: {
    x: 3,
    y: 13,
    sprite: sprite('cape', [...CLOAK_BODY.slice(0, 8), '.OqrqrrrrrrrrrrrrrrrrqrqO.', '.OOOOOOOOOOOOOOOOOOOOOOOO.']),
  },
  cloak: {
    x: 3,
    y: 13,
    sprite: sprite('cloak', [...CLOAK_BODY, 'OqrrrrrrrrrrrrrrrrrrrrrrqO', 'OqrqrrrrrrrrrrrrrrrrrrqrqO', 'OOOOOOOOOOOOOOOOOOOOOOOOOO']),
  },
  /** A cloak whose hem burns. */
  flame: {
    x: 3,
    y: 13,
    sprite: sprite('flamecloak', [
      ...CLOAK_BODY,
      'OqfyfrrfyfrrfyfrrfyfrrfyqO',
      'zfyGyffyGyffyGyffyGyffyGyz',
      '.y.f.y..f.y..f.y..f.y..f..',
    ]),
  },
};
export type CloakShape = keyof typeof CLOAK;

// ─── Auras (particles around the knight) ─────────────────────────────────────

const AURA: Record<string, ReadonlyArray<[number, number, string]>> = {
  embers: [
    [3, 4, 'f'],
    [5, 9, 'y'],
    [2, 13, 'f'],
    [28, 6, 'y'],
    [30, 11, 'f'],
    [27, 2, 'f'],
    [4, 26, 'y'],
    [29, 24, 'f'],
    [1, 19, 'z'],
    [30, 17, 'z'],
  ],
  radiance: [
    [2, 3, 'G'],
    [4, 8, 'g'],
    [1, 14, 'G'],
    [29, 4, 'G'],
    [27, 9, 'g'],
    [30, 15, 'G'],
    [3, 22, 'g'],
    [29, 21, 'g'],
    [6, 1, 'g'],
    [25, 1, 'G'],
  ],
};
/** Wings: an aura drawn as two sprites behind the knight (the story's angel and fallen wings). */
const WING = sprite('wing', [
  'O......',
  'OcO....',
  'OcaO...',
  'OcaaO..',
  'OcaabO.',
  'OcaabbO',
  '.OcabbO',
  '.OcabbO',
  '..OabbO',
  '..OcabO',
  '...OabO',
  '....OO.',
]);
const WING_RIGHT = sprite('wing-right', WING.rows.map((r) => [...r].reverse().join('')));
const WINGS = {
  'angel-wings': { a: '#EEF1F7', b: '#C9D2E3', c: '#FFFFFF' },
  'fallen-wings': { a: '#3A2D3E', b: '#231C26', c: '#6E1E2A' },
} as const;
export type AuraShape = keyof typeof AURA | keyof typeof WINGS;
function isWings(a: AuraShape): a is keyof typeof WINGS {
  return a in WINGS;
}

// ─── Banners (the backdrop) ──────────────────────────────────────────────────

export const BANNERS = {
  parchment: { kind: 'plain', a: '#EFE4C8', b: '#E2D3AE' },
  hedge: { kind: 'stripes', a: '#C9D8B0', b: '#B3C796' },
  board: { kind: 'checks', a: '#EAD9B5', b: '#B88A5A' },
  royal: { kind: 'stripes', a: '#3A5AA8', b: '#2F4A8E' },
  night: { kind: 'stars', a: '#232838', b: '#E4B842' },
  ember: { kind: 'checks', a: '#5A1E14', b: '#3E140D' },
} as const;
export type BannerId = keyof typeof BANNERS;

// ─── Loadouts ────────────────────────────────────────────────────────────────

/** What one knight wears: a shape and a material per slot (null = nothing). */
export interface Loadout {
  helm: { shape: HelmShape; material: Material; trim?: Trim; cloth?: Cloth } | null;
  torso: { shape: TorsoShape; material: Material; trim: Trim; cloth?: Cloth; emblem?: Hex };
  legs: { trousers: Material; boots: Material; plated?: boolean };
  weapon: { shape: WeaponShape; material: Material; trim?: Trim } | null;
  shield: { shape: ShieldShape; material: Material; trim: Trim; emblem?: Hex } | null;
  cloak: { shape: CloakShape; cloth: Cloth } | null;
  aura: AuraShape | null;
  banner: BannerId | null;
}

/** A knight in nothing but rags: what every empty slot falls back to. */
export const BARE_LOADOUT: Loadout = {
  helm: null,
  torso: { shape: 'tunic', material: 'rags', trim: 'rope' },
  legs: { trousers: 'rags', boots: 'leather' },
  weapon: null,
  shield: null,
  cloak: null,
  aura: null,
  banner: 'parchment',
};

/** One horizontal run of same-coloured pixels (as in src/lib/avatar.ts). */
export interface PixelRun {
  x: number;
  y: number;
  w: number;
  color: string;
}

type Grid = string[][];

function blank(size: number): Grid {
  return Array.from({ length: size }, () => Array<string>(size).fill(''));
}

function stamp(grid: Grid, s: Sprite, x0: number, y0: number, palette: Palette): void {
  for (let y = 0; y < s.h; y++) {
    const row = s.rows[y];
    for (let x = 0; x < s.w; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const color = palette[ch];
      if (!color) throw new Error(`armoryArt: no colour for '${ch}'`);
      const gx = x0 + x;
      const gy = y0 + y;
      if (gy >= 0 && gy < grid.length && gx >= 0 && gx < grid.length) grid[gy][gx] = color;
    }
  }
}

function toRuns(grid: Grid): PixelRun[] {
  const runs: PixelRun[] = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (!c) {
        x++;
        continue;
      }
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w++;
      runs.push({ x, y, w, color: c });
      x += w;
    }
  });
  return runs;
}


/** Layers back to front. Stacking them in this order draws the knight. */
export const LAYER_ORDER = ['banner', 'auraBack', 'cloak', 'legs', 'torso', 'head', 'helm', 'shield', 'weapon', 'auraFront'] as const;
export type LayerId = (typeof LAYER_ORDER)[number];

function paintLayer(grid: Grid, l: Loadout, layer: LayerId, face: KnightFace = DEFAULT_FACE): void {
  const skin = facePalette(face);
  const pal = (...parts: Array<Palette | undefined>): Palette => Object.assign({}, BASE_PALETTE, skin, ...parts);
  switch (layer) {
    case 'banner': {
      if (!l.banner) return;
      const b = BANNERS[l.banner];
      const n = grid.length;
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          let c: string = b.a;
          if (b.kind === 'stripes' && Math.floor(x / 4) % 2 === 1) c = b.b;
          if (b.kind === 'checks' && (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 1) c = b.b;
          if (b.kind === 'stars' && (x * 7 + y * 13) % 41 === 0) c = b.b;
          grid[y][x] = c;
        }
      return;
    }
    case 'auraBack':
    case 'auraFront':
      if (!l.aura) return;
      if (isWings(l.aura)) {
        if (layer === 'auraBack') {
          stamp(grid, WING, 1, 7, { ...BASE_PALETTE, ...WINGS[l.aura] });
          stamp(grid, WING_RIGHT, 24, 7, { ...BASE_PALETTE, ...WINGS[l.aura] });
        }
        return;
      }
      for (const [x, y, ch] of AURA[l.aura]) if ((x % 2 === 1) === (layer === 'auraBack')) grid[y][x] = BASE_PALETTE[ch];
      return;
    case 'cloak':
      if (l.cloak) {
        const c = CLOAK[l.cloak.shape];
        stamp(grid, c.sprite, c.x, c.y, pal(CLOTH[l.cloak.cloth]));
      }
      return;
    case 'legs':
      stamp(grid, l.legs.plated ? SABATONS : LEGS, 10, 24, pal(MATERIALS[l.legs.boots], { p: MATERIALS[l.legs.trousers].a, P: MATERIALS[l.legs.trousers].b }));
      return;
    case 'torso':
      stamp(grid, TORSO[l.torso.shape], 7, 15, pal(MATERIALS[l.torso.material], TRIM[l.torso.trim], l.torso.cloth ? CLOTH[l.torso.cloth] : undefined, { e: l.torso.emblem ?? BASE_PALETTE.g }));
      return;
    case 'head':
      stamp(grid, headSprite(face, l.helm?.shape ?? null), HEAD_X, HEAD_Y, pal());
      return;
    case 'helm':
      if (l.helm) {
        const h = HELM[l.helm.shape];
        stamp(grid, h.sprite, h.x, h.y, pal(MATERIALS[l.helm.material], TRIM[l.helm.trim ?? 'iron'], l.helm.cloth ? CLOTH[l.helm.cloth] : CLOTH.royal));
      }
      return;
    case 'shield':
      if (l.shield) {
        const s = SHIELD[l.shield.shape];
        stamp(grid, s.sprite, s.x, s.y, pal(MATERIALS[l.shield.material], TRIM[l.shield.trim], { e: l.shield.emblem ?? BASE_PALETTE.g }));
      }
      return;
    case 'weapon':
      if (l.weapon) {
        const w = WEAPON[l.weapon.shape];
        stamp(grid, w.sprite, w.x, w.y, pal(MATERIALS[l.weapon.material], TRIM[l.weapon.trim ?? 'leather']));
      }
      return;
  }
}

/** The knight, dressed in `loadout` and wearing `face`, as pixel runs on the 32×32 grid. */
export function knightPixels(l: Loadout, face: KnightFace = DEFAULT_FACE): PixelRun[] {
  const grid = blank(KNIGHT_GRID);
  for (const layer of LAYER_ORDER) paintLayer(grid, l, layer, face);
  return toRuns(grid);
}

/** One layer alone on the 32×32 grid, so a page can restack the knight as gear changes. */
export function layerPixels(l: Loadout, layer: LayerId, face: KnightFace = DEFAULT_FACE): PixelRun[] {
  const grid = blank(KNIGHT_GRID);
  paintLayer(grid, l, layer, face);
  return toRuns(grid);
}

/**
 * The bust: head and shoulders, cropped from the 32×32 knight (x 7–24, y 0–17,
 * so every torso fits and a plume keeps its tip). The ground is the shown
 * banner, else `ground` (the face's background colour); null leaves it clear.
 */
export const BUST_BOX = { x: 7, y: 0, size: 18 } as const;
export function bustPixels(l: Loadout, face: KnightFace = DEFAULT_FACE, ground: Hex | null = null): { runs: PixelRun[]; size: number } {
  const grid = blank(KNIGHT_GRID);
  for (const layer of LAYER_ORDER) paintLayer(grid, l, layer, face);
  const { x: x0, y: y0, size } = BUST_BOX;
  const out = blank(size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) out[y][x] = grid[y + y0][x + x0] || (l.banner ? '' : ground ?? '');
  return { runs: toRuns(out), size };
}

/** Which layers a slot draws (an icon shows these alone, cropped). */
export const SLOT_LAYERS: Record<keyof Loadout, readonly LayerId[]> = {
  helm: ['helm'],
  torso: ['torso'],
  legs: ['legs'],
  weapon: ['weapon'],
  shield: ['shield'],
  cloak: ['cloak'],
  aura: ['auraBack', 'legs', 'torso', 'head', 'auraFront'],
  banner: ['banner'],
};

/** One slot's art alone, cropped to its pixels: the item's icon. */
export function itemIconPixels(l: Partial<Loadout>, slot: keyof Loadout): { runs: PixelRun[]; size: number } {
  const only = { ...BARE_LOADOUT, banner: null, ...l } as Loadout;
  const grid = blank(KNIGHT_GRID);
  for (const layer of SLOT_LAYERS[slot]) paintLayer(grid, only, layer);
  if (slot === 'banner') {
    // A banner's icon is a pennant cut from the middle of the field.
    const out = blank(16);
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 12; x++) {
        if (y > 11 && Math.abs(x - 5.5) < (y - 11) * 1.2) continue;
        const c = grid[y + 8][x + 10];
        out[y][x + 2] = x === 0 || x === 11 || y === 0 || (y > 11 && Math.abs(x - 5.5) < (y - 11) * 1.2 + 1) || y === 15 ? INK : c;
      }
    return { runs: toRuns(out), size: 16 };
  }
  let x0 = KNIGHT_GRID, y0 = KNIGHT_GRID, x1 = -1, y1 = -1;
  grid.forEach((row, y) =>
    row.forEach((c, x) => {
      if (!c) return;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }),
  );
  if (x1 < 0) return { runs: [], size: 1 };
  const size = Math.max(x1 - x0 + 1, y1 - y0 + 1) + 2;
  const dx = Math.floor((size - (x1 - x0 + 1)) / 2) - x0;
  const dy = Math.floor((size - (y1 - y0 + 1)) / 2) - y0;
  const out = blank(size);
  grid.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c && y + dy >= 0 && y + dy < size && x + dx >= 0 && x + dx < size) out[y + dy][x + dx] = c;
    }),
  );
  return { runs: toRuns(out), size };
}

/** Any sprite on its own square grid (rank badges, estates). */
export function spritePixels(s: Sprite, palette: Palette): { runs: PixelRun[]; size: number } {
  const size = Math.max(s.w, s.h);
  const grid = blank(size);
  stamp(grid, s, Math.floor((size - s.w) / 2), Math.floor((size - s.h) / 2), { ...BASE_PALETTE, ...palette });
  return { runs: toRuns(grid), size };
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
export const RARITY_COLOR: Record<Rarity, Hex> = {
  common: '#8F8A80',
  uncommon: '#3F9A4D',
  rare: '#3A72C8',
  epic: '#8E44AD',
  legendary: '#E08A1E',
};

// ─── Rank badges (16×16): a shield in the tier's metal with the rank's mark ──

const BADGE = sprite('badge', [
  'OOOOOOOOOOOOOOOO',
  'OccccccccccccccO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  'OcaaaaaaaaaaaabO',
  '.OcaaaaaaaaaabO.',
  '.OcaaaaaaaaaabO.',
  '..OcaaaaaaaabO..',
  '...OcaaaaaabO...',
  '....OOcaabOO....',
  '......OOOO......',
]);

/** Each rank's mark, 8×8, drawn in 'e' on the badge (light pixels in 'w'). */
const MARKS: readonly Sprite[] = [
  // 1 Peasant: a pitchfork
  sprite('m1', ['.e.e.e..', '.e.e.e..', '.eeeee..', '...e....', '...e....', '...e....', '...e....', '...e....']),
  // 2 Page: a scroll
  sprite('m2', ['.eeeeee.', 'ewwwwwwe', '.ewwwwe.', '.ewwwwe.', '.ewwwwe.', '.ewwwwe.', 'ewwwwwwe', '.eeeeee.']),
  // 3 Squire: a buckler
  sprite('m3', ['..eeee..', '.ewwwwe.', 'ewweewwe', 'eweeeewe', 'eweeeewe', 'ewweewwe', '.ewwwwe.', '..eeee..']),
  // 4 Sellsword: a sword through a sprig
  sprite('m4', ['...e....', '...e..w.', '.w.e.ww.', '.wwe.w..', '..we....', '.eeeee..', '...e....', '...e....']),
  // 5 Knight: crossed swords
  sprite('m5', ['e......e', '.e....e.', '..e..e..', '...ee...', '...ee...', '..e..e..', '.w....w.', 'w......w']),
  // 6 Vanguard: the knight's head
  sprite('m6', ['..eee...', '.eweee..', 'eeeeeee.', '...eeee.', '..eeeee.', '.eeeee..', '.eeeee..', 'eeeeeee.']),
  // 7 Banneret: the knight's head under a star
  sprite('m7', ['w..eee..', '.weweee.', 'w.eeeeee', '....eeee', '...eeeee', '..eeeee.', '..eeeee.', '.eeeeeee']),
  // 8 Captain: a banner on a lance
  sprite('m8', ['e.......', 'ewwwww..', 'ewwwwww.', 'ewwwww..', 'ewww....', 'e.......', 'e.......', 'e.......']),
  // 9 Warden: a winged knight
  sprite('m9', ['w.eee..w', 'wweweeew', '.weeeeew', '..weeee.', '..eeeee.', '.eeeee..', '.eeeee..', 'eeeeeee.']),
  // 10 Champion: a laurel round the knight
  sprite('m10', ['w.eee..w', 'w.eweew.', 'weeeeeew', 'w..eeeew', 'w.eeeeew', '.weeeew.', '..wwww..', '.eeeeee.']),
  // 11 Juggernaut: a horned helm
  sprite('m11', ['e......e', 'ee.ee.ee', '.eeeeee.', '.ewwwwe.', '.eeeeee.', '.ee.e.e.', '.eeeeee.', '..eeee..']),
  // 12 Blade of the Board: a flaming sword over a board
  sprite('m12', ['..yey...', '..fef...', '..yew...', 'w.zew.w.', 'ewewewew', 'wewewewe', 'ewewewew', 'wewewewe']),
];

/** Badge metal per rank: bronze → iron → steel → gold → obsidian → flame gold. */
const BADGE_METAL: readonly { a: Hex; b: Hex; c: Hex; e: Hex; w: Hex }[] = [
  { a: '#B98A5A', b: '#8A5E34', c: '#DDB384', e: '#5B3A22', w: '#F2DFC2' },
  { a: '#B98A5A', b: '#8A5E34', c: '#DDB384', e: '#5B3A22', w: '#F2DFC2' },
  { a: '#B98A5A', b: '#8A5E34', c: '#DDB384', e: '#5B3A22', w: '#F2DFC2' },
  { a: '#8C939B', b: '#5E656D', c: '#B8BEC4', e: '#2B2F36', w: '#E4E9EE' },
  { a: '#8C939B', b: '#5E656D', c: '#B8BEC4', e: '#2B2F36', w: '#E4E9EE' },
  { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE', e: '#2F4FA0', w: '#FFFFFF' },
  { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE', e: '#2F4FA0', w: '#FFFFFF' },
  { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE', e: '#2F4FA0', w: '#FFFFFF' },
  { a: '#E4B842', b: '#A87F1E', c: '#FFE48A', e: '#5E3B10', w: '#FFFFFF' },
  { a: '#E4B842', b: '#A87F1E', c: '#FFE48A', e: '#5E3B10', w: '#FFFFFF' },
  { a: '#3B4250', b: '#252A34', c: '#5E6878', e: '#C8341C', w: '#B8BEC4' },
  { a: '#E4B842', b: '#A87F1E', c: '#FFE48A', e: '#3E2716', w: '#FFFFFF' },
];

/** Rank `n`'s badge (1-based). */
export function rankBadgePixels(n: number): { runs: PixelRun[]; size: number } {
  const i = Math.min(Math.max(1, Math.round(n)), MARKS.length) - 1;
  const metal = BADGE_METAL[i];
  const grid = blank(16);
  stamp(grid, BADGE, 0, 0, { ...BASE_PALETTE, ...metal });
  stamp(grid, MARKS[i], 4, 3, { ...BASE_PALETTE, ...metal });
  return { runs: toRuns(grid), size: 16 };
}

// ─── Estates (16×16): passive income on the map ──────────────────────────────

export const ESTATES = [
  {
    id: 'mill',
    name: 'Mill',
    rent: 10,
    sprite: sprite('mill', [
      '.......OO.......',
      '......OwwO......',
      '......OwwO......',
      'OOOO..OwwO..OOOO',
      'OwwwOOOggOOOwwwO',
      'OwwwwwOghOwwwwwO',
      'OOOO.OOggOO.OOOO',
      '.....OOwwOO.....',
      '....OaOwwOaO....',
      '....OaOwwObO....',
      '...OaaOOOOabO...',
      '...OaaaaaaabO...',
      '...OaaaOOaabO...',
      '...OaaaOOaabO...',
      '..OOOOOOOOOOOO..',
      'hhhhhhhhhhhhhhhh',
    ]),
    palette: { a: '#C9B48A', b: '#9C875F', w: '#F2F0EA' },
  },
  {
    id: 'farm',
    name: 'Farm',
    rent: 20,
    sprite: sprite('farm', [
      '.......OO.......',
      '.....OOqqOO.....',
      '...OOqqqqqqOO...',
      '.OOqqqqqqqqqqOO.',
      'OqqqqqqqqqqqqqqO',
      'OOOOOOOOOOOOOOOO',
      '.OrrrrOOOOrrrrO.',
      '.OrrrOwOOwOrrrO.',
      '.OrrrOOwwOOrrrO.',
      '.OrrrOOwwOOrrrO.',
      '.OrrrOwOOwOrrrO.',
      '.OrrrOOOOOOrrrO.',
      '.OOOOOOOOOOOOOO.',
      'gfgfgfgfgfgfgfgf',
      'hghghghghghghghg',
      'hhhhhhhhhhhhhhhh',
    ]),
    palette: { r: '#B0302A', q: '#7A1E1A', w: '#F2F0EA', f: '#C9A86A' },
  },
  {
    id: 'market',
    name: 'Market',
    rent: 40,
    sprite: sprite('market', [
      '................',
      '.OOOOOOOOOOOOOO.',
      'OrwrwrwrwrwrwrwO',
      'OrwrwrwrwrwrwrwO',
      '.OOOOOOOOOOOOOO.',
      '..O..........O..',
      '..O..........O..',
      '..O.OO.OO.OO.O..',
      '..O.Og.Of.Oy.O..',
      'OOOOOOOOOOOOOOOO',
      'OaaaaaaaaaaaaaaO',
      'ObbbbbbbbbbbbbbO',
      'OaaaaaaaaaaaaaaO',
      'OOOOOOOOOOOOOOOO',
      '..O..........O..',
      '..O..........O..',
    ]),
    palette: { a: '#9A6A3C', b: '#6E4826', r: '#2F4FA0', w: '#F2F0EA' },
  },
  {
    id: 'keep',
    name: 'Keep',
    rent: 80,
    sprite: sprite('keep', [
      '.......Og.......',
      '.......Ogrr.....',
      '.......Og.......',
      'O.O.O..Og..O.O.O',
      'OOOOO.OOOO.OOOOO',
      'OcaaOOOcaaOOcaaO',
      'OaabOOaaabOOaabO',
      'OaabOaaOOabOaabO',
      'OaabOaaOOabOaabO',
      'OaabOaaaaabOaabO',
      'OaabOaaaaabOaabO',
      'OaabOaaOOabOaabO',
      'OaabOaOOOObOaabO',
      'OaabOaOOOObOaabO',
      'OOOOOOOOOOOOOOOO',
      'hhhhhhhhhhhhhhhh',
    ]),
    palette: { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE', r: '#2F4FA0' },
  },
] as const;

// ─── Prize icons for map squares (besides items and estates) ─────────────────

export const PRIZE_ICONS = {
  gold: {
    sprite: sprite('purse', [
      '..OOOOOOOO..',
      '.OGgggggghO.',
      '.OhhhhhhhhO.',
      '..OOOOOOOO..',
      '.OGgggggghO.',
      '.OhhhhhhhhO.',
      '..OOOOOOOO..',
      '.OGgggggghO.',
      '.OhhhhhhhhO.',
      '..OOOOOOOO..',
    ]),
    palette: {},
  },
  freeze: {
    sprite: sprite('freeze', [
      '.....c.....',
      '...c.c.c...',
      '....ccc....',
      '.c..cwc..c.',
      '..c.cwc.c..',
      'cccccwccccc',
      '..c.cwc.c..',
      '.c..cwc..c.',
      '....ccc....',
      '...c.c.c...',
      '.....c.....',
    ]),
    palette: { c: '#3E95C4', w: '#BFE6F5' },
  },
  hammer: {
    sprite: sprite('hammer', [
      '.OOOOOOO....',
      'OcaaaaabO...',
      'OaaaaaabO...',
      'ObbbbbbbO...',
      '.OOOuOOO....',
      '....OuO.....',
      '....OuO.....',
      '....OuO.....',
      '....OuO.....',
      '....OuO.....',
      '....OuO.....',
      '.....O......',
    ]),
    palette: { a: '#8C939B', b: '#5E656D', c: '#B8BEC4', u: '#9A6A3C' },
  },
  book: {
    sprite: sprite('book', [
      '.OOOOOOOOOO.',
      'OrrrrrrrrrrO',
      'OrqrrrrrrqrO',
      'OrrrOggOrrrO',
      'OrrrOggOrrrO',
      'OrrrrrrrrrrO',
      'OrqrrrrrrqrO',
      'OrrrrrrrrrrO',
      'OwwwwwwwwwwO',
      '.OOOOOOOOOO.',
    ]),
    palette: { r: '#8E1C1C', q: '#5E1010', w: '#F2F0EA' },
  },
  gate: {
    sprite: sprite('gate', [
      'O.O.O..O.O.O',
      'OOOOOOOOOOOO',
      'OcaaaaaaaabO',
      'OaaOOOOOOabO',
      'OaOddddddObO',
      'OaOdOddOdObO',
      'OaOddddddObO',
      'OaOdOddOdObO',
      'OaOddddddObO',
      'OOOOOOOOOOOO',
    ]),
    palette: { a: '#B9C1CA', b: '#7D8792', c: '#E4E9EE', d: '#7A5534' },
  },
} as const;
