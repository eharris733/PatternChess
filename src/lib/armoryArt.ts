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
} as const satisfies Record<string, { a: Hex; b: Hex; c: Hex }>;
export type Material = keyof typeof MATERIALS;

/** Trims (t = main, u = shade) and emblems (e). */
const TRIM = {
  rope: { t: '#C9A86A', u: '#8E733F' },
  leather: { t: '#6B4424', u: '#4A2E17' },
  iron: { t: '#6E757D', u: '#4A5057' },
  gold: { t: '#E4B842', u: '#A87F1E' },
  crimson: { t: '#B0302A', u: '#7A1E1A' },
} as const;
type Trim = keyof typeof TRIM;

/** Cloak / tabard cloth: r = main, q = shade. */
const CLOTH = {
  hedge: { r: '#4F7A3A', q: '#355426' },
  brown: { r: '#7A5534', q: '#553A22' },
  royal: { r: '#2F4FA0', q: '#1F356E' },
  blood: { r: '#8E1C1C', q: '#5E1010' },
  ember: { r: '#C8341C', q: '#8E2010' },
} as const;
type Cloth = keyof typeof CLOTH;

// ─── The body ────────────────────────────────────────────────────────────────

export const KNIGHT_GRID = 32;

/** Skin (s, k = shade) and hair (n, m) for the bare head; eyes are ink. */
export const SKIN: Palette = { s: '#EEC19E', k: '#D49C76', n: '#5B3A22', m: '#3E2716', e: INK };

const HEAD = sprite('head', [
  '...OOOOOO...',
  '..OnnnnnnO..',
  '.OnnnnnnnnO.',
  '.OnssssssnO.',
  'OnssssssssnO',
  'OssessssessO',
  'OssessssessO',
  'OssssssssssO',
  'OksssssssskO',
  '.OsssOOsssO.',
  '..OssssssO..',
  '...OOOOOO...',
]);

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
export type AuraShape = keyof typeof AURA;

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

function paintBanner(grid: Grid, id: BannerId): void {
  const b = BANNERS[id];
  const n = grid.length;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let c: string = b.a;
      if (b.kind === 'stripes' && Math.floor(x / 4) % 2 === 1) c = b.b;
      if (b.kind === 'checks' && (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 1) c = b.b;
      if (b.kind === 'stars' && (x * 7 + y * 13) % 41 === 0) c = b.b;
      grid[y][x] = c;
    }
}

const pal = (...parts: Array<Palette | undefined>): Palette => Object.assign({}, BASE_PALETTE, SKIN, ...parts);

/** The knight, dressed in `loadout`, as pixel runs on the 32×32 grid. */
export function knightPixels(l: Loadout): PixelRun[] {
  const grid = blank(KNIGHT_GRID);
  if (l.banner) paintBanner(grid, l.banner);
  if (l.aura) for (const [x, y, ch] of AURA[l.aura]) if (x % 2) grid[y][x] = BASE_PALETTE[ch];
  if (l.cloak) {
    const c = CLOAK[l.cloak.shape];
    stamp(grid, c.sprite, c.x, c.y, pal(CLOTH[l.cloak.cloth]));
  }
  stamp(grid, l.legs.plated ? SABATONS : LEGS, 10, 24, pal(MATERIALS[l.legs.boots], { p: MATERIALS[l.legs.trousers].a, P: MATERIALS[l.legs.trousers].b }));
  stamp(
    grid,
    TORSO[l.torso.shape],
    7,
    15,
    pal(MATERIALS[l.torso.material], TRIM[l.torso.trim], l.torso.cloth ? CLOTH[l.torso.cloth] : undefined, { e: l.torso.emblem ?? BASE_PALETTE.g }),
  );
  stamp(grid, HEAD, 10, 3, pal());
  if (l.helm) {
    const h = HELM[l.helm.shape];
    stamp(grid, h.sprite, h.x, h.y, pal(MATERIALS[l.helm.material], TRIM[l.helm.trim ?? 'iron'], l.helm.cloth ? CLOTH[l.helm.cloth] : CLOTH.royal));
  }
  if (l.shield) {
    const s = SHIELD[l.shield.shape];
    stamp(grid, s.sprite, s.x, s.y, pal(MATERIALS[l.shield.material], TRIM[l.shield.trim], { e: l.shield.emblem ?? BASE_PALETTE.g }));
  }
  if (l.weapon) {
    const w = WEAPON[l.weapon.shape];
    stamp(grid, w.sprite, w.x, w.y, pal(MATERIALS[l.weapon.material], TRIM[l.weapon.trim ?? 'leather']));
  }
  if (l.aura) for (const [x, y, ch] of AURA[l.aura]) if (!(x % 2)) grid[y][x] = BASE_PALETTE[ch];
  return toRuns(grid);
}

/** One slot's art alone, cropped to its pixels: the item's icon. */
export function itemIconPixels(l: Partial<Loadout>, slot: keyof Loadout): { runs: PixelRun[]; size: number } {
  const bare: Loadout = { helm: null, torso: { shape: 'tunic', material: 'rags', trim: 'rope' }, legs: { trousers: 'rags', boots: 'leather' }, weapon: null, shield: null, cloak: null, aura: null, banner: null };
  const grid = blank(KNIGHT_GRID);
  const only = { ...bare, ...l } as Loadout;
  const draw = (s: Sprite, x: number, y: number, p: Palette) => stamp(grid, s, x, y, p);
  switch (slot) {
    case 'helm':
      if (only.helm) {
        const h = HELM[only.helm.shape];
        draw(h.sprite, h.x, h.y, pal(MATERIALS[only.helm.material], TRIM[only.helm.trim ?? 'iron'], only.helm.cloth ? CLOTH[only.helm.cloth] : CLOTH.royal));
      }
      break;
    case 'torso':
      draw(TORSO[only.torso.shape], 7, 15, pal(MATERIALS[only.torso.material], TRIM[only.torso.trim], only.torso.cloth ? CLOTH[only.torso.cloth] : undefined, { e: only.torso.emblem ?? BASE_PALETTE.g }));
      break;
    case 'legs':
      draw(only.legs.plated ? SABATONS : LEGS, 10, 24, pal(MATERIALS[only.legs.boots], { p: MATERIALS[only.legs.trousers].a, P: MATERIALS[only.legs.trousers].b }));
      break;
    case 'weapon':
      if (only.weapon) {
        const w = WEAPON[only.weapon.shape];
        draw(w.sprite, w.x, w.y, pal(MATERIALS[only.weapon.material], TRIM[only.weapon.trim ?? 'leather']));
      }
      break;
    case 'shield':
      if (only.shield) {
        const s = SHIELD[only.shield.shape];
        draw(s.sprite, s.x, s.y, pal(MATERIALS[only.shield.material], TRIM[only.shield.trim], { e: only.shield.emblem ?? BASE_PALETTE.g }));
      }
      break;
    case 'cloak':
      if (only.cloak) {
        const c = CLOAK[only.cloak.shape];
        draw(c.sprite, c.x, c.y, pal(CLOTH[only.cloak.cloth]));
      }
      break;
    default:
      break;
  }
  // Crop to the drawn pixels, centred in a square.
  let x0 = KNIGHT_GRID, y0 = KNIGHT_GRID, x1 = -1, y1 = -1;
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }));
  if (x1 < 0) return { runs: [], size: 1 };
  const size = Math.max(x1 - x0 + 1, y1 - y0 + 1) + 2;
  const dx = Math.floor((size - (x1 - x0 + 1)) / 2) - x0;
  const dy = Math.floor((size - (y1 - y0 + 1)) / 2) - y0;
  const out = blank(size);
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (c && y + dy >= 0 && y + dy < size && x + dx >= 0 && x + dx < size) out[y + dy][x + dx] = c;
  }));
  return { runs: toRuns(out), size };
}

/** Any sprite on its own square grid (rank badges, estates). */
export function spritePixels(s: Sprite, palette: Palette): { runs: PixelRun[]; size: number } {
  const size = Math.max(s.w, s.h);
  const grid = blank(size);
  stamp(grid, s, Math.floor((size - s.w) / 2), Math.floor((size - s.h) / 2), { ...BASE_PALETTE, ...palette });
  return { runs: toRuns(grid), size };
}

// ─── The six sets, one per tier of ranks ─────────────────────────────────────

export interface ArmorySet {
  id: string;
  name: string;
  rarity: Rarity;
  /** The rank (1-based, src/lib/ranks.ts) whose rank-up grants the set's first piece. */
  rank: number;
  loadout: Loadout;
}

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export const RARITY_COLOR: Record<Rarity, Hex> = {
  common: '#8F8A80',
  uncommon: '#3F9A4D',
  rare: '#3A72C8',
  epic: '#8E44AD',
  legendary: '#E08A1E',
};

const ROYAL_BLUE = '#2F4FA0';

export const ARMORY_SETS: readonly ArmorySet[] = [
  {
    id: 'rags',
    name: "Peasant's Rags",
    rarity: 'common',
    rank: 1,
    loadout: {
      helm: { shape: 'hood', material: 'rags' },
      torso: { shape: 'tunic', material: 'rags', trim: 'rope' },
      legs: { trousers: 'rags', boots: 'leather' },
      weapon: { shape: 'club', material: 'wood' },
      shield: null,
      cloak: null,
      aura: null,
      banner: 'parchment',
    },
  },
  {
    id: 'hedge',
    name: "Hedge Knight's Kit",
    rarity: 'uncommon',
    rank: 4,
    loadout: {
      helm: { shape: 'kettle', material: 'iron', trim: 'leather' },
      torso: { shape: 'gambeson', material: 'padded', trim: 'leather' },
      legs: { trousers: 'leather', boots: 'leather' },
      weapon: { shape: 'shortsword', material: 'iron' },
      shield: { shape: 'buckler', material: 'wood', trim: 'iron' },
      cloak: { shape: 'cape', cloth: 'hedge' },
      aura: null,
      banner: 'hedge',
    },
  },
  {
    id: 'mercenary',
    name: 'Mercenary Steel',
    rarity: 'rare',
    rank: 5,
    loadout: {
      helm: { shape: 'coif', material: 'iron' },
      torso: { shape: 'hauberk', material: 'iron', trim: 'leather' },
      legs: { trousers: 'leather', boots: 'leather' },
      weapon: { shape: 'longsword', material: 'steel', trim: 'iron' },
      shield: { shape: 'striped', material: 'iron', trim: 'iron', emblem: '#B0302A' },
      cloak: { shape: 'cloak', cloth: 'brown' },
      aura: null,
      banner: 'parchment',
    },
  },
  {
    id: 'order',
    name: 'Order of the Board',
    rarity: 'epic',
    rank: 6,
    loadout: {
      helm: { shape: 'plumed', material: 'steel', trim: 'gold', cloth: 'royal' },
      torso: { shape: 'tabard', material: 'steel', trim: 'gold', cloth: 'royal', emblem: '#E4B842' },
      legs: { trousers: 'steel', boots: 'steel', plated: true },
      weapon: { shape: 'longsword', material: 'steel', trim: 'gold' },
      shield: { shape: 'heater', material: 'scholar', trim: 'gold', emblem: '#E4B842' },
      cloak: { shape: 'cloak', cloth: 'royal' },
      aura: null,
      banner: 'royal',
    },
  },
  {
    id: 'juggernaut',
    name: 'Juggernaut Plate',
    rarity: 'epic',
    rank: 11,
    loadout: {
      helm: { shape: 'horned', material: 'obsidian', trim: 'crimson' },
      torso: { shape: 'juggernaut', material: 'obsidian', trim: 'crimson' },
      legs: { trousers: 'obsidian', boots: 'obsidian', plated: true },
      weapon: { shape: 'greatsword', material: 'steel', trim: 'crimson' },
      shield: { shape: 'tower', material: 'obsidian', trim: 'crimson', emblem: '#B0302A' },
      cloak: { shape: 'cloak', cloth: 'blood' },
      aura: 'embers',
      banner: 'night',
    },
  },
  {
    id: 'blade',
    name: 'Blade of the Board',
    rarity: 'legendary',
    rank: 12,
    loadout: {
      helm: { shape: 'crowned', material: 'gilded', trim: 'gold' },
      torso: { shape: 'radiant', material: 'gilded', trim: 'gold' },
      legs: { trousers: 'gilded', boots: 'gilded', plated: true },
      weapon: { shape: 'flameblade', material: 'steel', trim: 'gold' },
      shield: { shape: 'board', material: 'gilded', trim: 'gold' },
      cloak: { shape: 'flame', cloth: 'ember' },
      aura: 'radiance',
      banner: 'ember',
    },
  },
];

/** Equipment with a gold perk (src/lib/equipment.ts will hold the numbers). */
export const PERK_ITEMS = [
  { id: 'whetstone-blade', name: 'Whetstone Blade', slot: 'weapon', rarity: 'rare', perk: '+10% gold from positions', art: { weapon: { shape: 'longsword', material: 'steel', trim: 'leather' } } },
  { id: 'rook-iron-shield', name: 'Rook-iron Shield', slot: 'shield', rarity: 'rare', perk: '+15% gold from endgames', art: { shield: { shape: 'heater', material: 'iron', trim: 'iron', emblem: '#2B2F36' } } },
  { id: 'scholars-hood', name: "Scholar's Hood", slot: 'helm', rarity: 'uncommon', perk: '+1 gold per opening review', art: { helm: { shape: 'hood', material: 'scholar' } } },
  { id: 'embers', name: 'Embers', slot: 'aura', rarity: 'epic', perk: 'Looks only', art: {} },
] as const satisfies ReadonlyArray<{ id: string; name: string; slot: keyof Loadout; rarity: Rarity; perk: string; art: Partial<Loadout> }>;

void ROYAL_BLUE;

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
  // 4 Hedge Knight: a sword through a sprig
  sprite('m4', ['...e....', '...e..w.', '.w.e.ww.', '.wwe.w..', '..we....', '.eeeee..', '...e....', '...e....']),
  // 5 Mercenary Knight: crossed swords
  sprite('m5', ['e......e', '.e....e.', '..e..e..', '...ee...', '...ee...', '..e..e..', '.w....w.', 'w......w']),
  // 6 Knight: the knight's head
  sprite('m6', ['..eee...', '.eweee..', 'eeeeeee.', '...eeee.', '..eeeee.', '.eeeee..', '.eeeee..', 'eeeeeee.']),
  // 7 Knight-Errant: the knight's head under a star
  sprite('m7', ['w..eee..', '.weweee.', 'w.eeeeee', '....eeee', '...eeeee', '..eeeee.', '..eeeee.', '.eeeeeee']),
  // 8 Knight Banneret: a banner on a lance
  sprite('m8', ['e.......', 'ewwwww..', 'ewwwwww.', 'ewwwww..', 'ewww....', 'e.......', 'e.......', 'e.......']),
  // 9 Exalted Knight: a winged knight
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
