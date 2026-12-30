/**
 * One knight = your avatar (2026-12-29, Baron round 2): the knight's face
 * (src/lib/armoryArt.ts `KnightFace`) comes from the player's avatar parts
 * (src/lib/avatar.ts, `profiles.avatar`), so the face they built shows on
 * the sidebar, the profile, leaderboards and share cards, under whatever gear
 * the knight wears. Pure data, shared by the client, the share canvas and the
 * server (which never stores a face: it is always derived from the avatar).
 *
 * The 16×16 portrait's clothes, hats and outfit colours have no place on the
 * knight (its armory dresses it); its story skins, wings and crowns became
 * armory items (src/lib/equipment.ts `earned`), and its eyewear stays on the
 * face.
 */
import { AVATAR_OPTIONS, resolveAvatar, type AvatarPart, type AvatarParts } from './avatar';
import {
  bustPixels,
  knightPixels,
  type Cheeks,
  type Eyewear,
  type EyeStyle,
  type FacialHair,
  type HairStyle,
  type Hex,
  type KnightFace,
  type Loadout,
  type MouthStyle,
  type PixelRun,
} from './armoryArt';

/**
 * Skin tones as [main, shade] (the avatar's swatch is the main tone). s1–s6
 * are the originals and never change; the rest came on 2026-12-30.
 */
export const SKIN_TONES: Record<string, [Hex, Hex]> = {
  s1: ['#F8D9C0', '#E2B89A'],
  s2: ['#EEC19E', '#D49C76'],
  s3: ['#D9A27A', '#BC8460'],
  s4: ['#B97D55', '#97603E'],
  s5: ['#8D5A3B', '#6E4329'],
  s6: ['#5E3B27', '#45291A'],
  s7: ['#FCE4D8', '#EDBFB0'],
  s8: ['#C9A26E', '#A2804C'],
  s9: ['#D08E52', '#AA6D36'],
  s10: ['#6E4126', '#522D18'],
  s11: ['#4A2C1B', '#341D10'],
  orc: ['#7FAF5A', '#5A8A3C'],
  frost: ['#86AEDC', '#5E86B8'],
  lilac: ['#B89CDA', '#9076B8'],
  stone: ['#9C9C95', '#74746D'],
  ghost: ['#DCE8E4', '#AFC2BD'],
  demon: ['#C8473A', '#962C22'],
  gilded: ['#E8C25A', '#B48E2C'],
};

/** Hair as [main, shade]; black is lifted off the ink so the outline still reads. */
export const HAIR_TONES: Record<string, [Hex, Hex]> = {
  black: ['#2F2724', '#1C1612'],
  brown: ['#5B3A22', '#3E2716'],
  auburn: ['#8E3B1E', '#5E2512'],
  blond: ['#E2B84F', '#A8842E'],
  grey: ['#A9A9A4', '#77776F'],
  white: ['#F2F0EA', '#C9C6BC'],
  blue: ['#3A6FD0', '#24488E'],
  pink: ['#E070A8', '#A84A7A'],
  ginger: ['#C5602A', '#8E3F18'],
  strawberry: ['#E59A6A', '#B66E45'],
  platinum: ['#EDE3C0', '#C2B48A'],
  red: ['#C8242E', '#86121A'],
  purple: ['#8A4FC8', '#5C318E'],
  teal: ['#2AA39A', '#196C66'],
  green: ['#4FAE4A', '#327530'],
};

const HAIR_STYLES: ReadonlySet<string> = new Set<HairStyle>([
  'short',
  'spiky',
  'long',
  'bob',
  'curly',
  'mohawk',
  'bun',
  'none',
  'flowing',
  'ringlets',
  'ponytail',
  'braid',
  'pigtails',
  'updo',
  'buzz',
  'afro',
  'sidepart',
]);
const EYES: ReadonlySet<string> = new Set<EyeStyle>(['dots', 'wide', 'sleepy', 'wink', 'lashes']);
const MOUTHS: ReadonlySet<string> = new Set<MouthStyle>(['smile', 'grin', 'flat', 'open', 'lips', 'pout']);
const FACIAL_HAIR: ReadonlySet<string> = new Set<FacialHair>(['none', 'stubble', 'moustache', 'beard', 'goatee']);
const CHEEKS: ReadonlySet<string> = new Set<Cheeks>(['none', 'blush', 'freckles', 'mark']);

/** `a` moved `t` of the way toward `b` (both #rrggbb). */
function mix(a: Hex, b: Hex, t: number): Hex {
  const ch = (h: Hex, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Avatar accessories the knight's face shows (the rest are hats or crowns; see equipment.ts). */
export const FACE_EYEWEAR: readonly Eyewear[] = ['none', 'glasses', 'shades', 'eyepatch'];

/** The knight's face for an avatar. */
export function knightFace(parts: AvatarParts): KnightFace {
  const [skin, skinShade] = SKIN_TONES[parts.skin] ?? SKIN_TONES.s2;
  const [hair, hairShade] = HAIR_TONES[parts.hairColor] ?? HAIR_TONES.brown;
  return {
    skin,
    skinShade,
    hair,
    hairShade,
    hairStyle: (HAIR_STYLES.has(parts.hair) ? parts.hair : 'short') as HairStyle,
    eyes: (EYES.has(parts.eyes) ? parts.eyes : 'dots') as EyeStyle,
    mouth: (MOUTHS.has(parts.mouth) ? parts.mouth : 'smile') as MouthStyle,
    facialHair: (parts.facialHair && FACIAL_HAIR.has(parts.facialHair) ? parts.facialHair : 'none') as FacialHair,
    eyewear: ((FACE_EYEWEAR as readonly string[]).includes(parts.accessory) ? parts.accessory : 'none') as Eyewear,
    ...(parts.cheeks && parts.cheeks !== 'none' && CHEEKS.has(parts.cheeks)
      ? { cheeks: parts.cheeks as Cheeks, blush: mix(skin, '#E8406E', 0.45), freckle: mix(skinShade, '#5A2E14', 0.45) }
      : {}),
  };
}

/** The bust's ground when no banner shows: the avatar's background colour. */
export function faceGround(parts: AvatarParts): Hex {
  return AVATAR_OPTIONS.background.find((o) => o.id === parts.background)?.color ?? '#E9D8B4';
}

/** The face from a stored avatar (or the player's generated default, seeded by their id). */
export function faceFor(stored: unknown, seed: string): { face: KnightFace; ground: Hex; parts: AvatarParts } {
  const parts = resolveAvatar(stored, seed);
  return { face: knightFace(parts), ground: faceGround(parts), parts };
}

/**
 * The Face picker's parts (/profile#look), in order. `accessory` shows only
 * its eyewear (FACE_EYEWEAR) and is labelled Eyewear there.
 */
export const FACE_PICKER_PARTS: readonly AvatarPart[] = ['skin', 'hair', 'hairColor', 'eyes', 'mouth', 'cheeks', 'facialHair', 'accessory', 'background'];

/** The options the Face picker offers for a part. */
export function facePickerOptions(part: AvatarPart) {
  const all = AVATAR_OPTIONS[part];
  return part === 'accessory' ? all.filter((o) => (FACE_EYEWEAR as readonly string[]).includes(o.id)) : all;
}

/** English names of every Face picker choice: the `faceOption` label family, keyed `<part>-<id>`. */
export const FACE_OPTION_LABEL: Record<string, string> = Object.fromEntries(
  FACE_PICKER_PARTS.flatMap((p) => facePickerOptions(p).map((o) => [`${p}-${o.id}`, o.label])),
);

export function faceOptionId(part: AvatarPart, id: string): string {
  return `${part}-${id}`;
}

/** The whole knight in `loadout` with this avatar's face. */
export function knightWithFace(loadout: Loadout, parts: AvatarParts): PixelRun[] {
  return knightPixels(loadout, knightFace(parts));
}

/** A Baron's bust ground when no banner shows (the dark of the Baron portrait). */
export const BARON_GROUND: Hex = '#2A1A12';

/**
 * The bust (head and shoulders) in `loadout` with this avatar's face. Its
 * ground is the shown banner, else the Baron dark for a Baron, else the
 * avatar's background colour.
 */
export function bustWithFace(loadout: Loadout, parts: AvatarParts, baron = false): { runs: PixelRun[]; size: number } {
  return bustPixels(loadout, knightFace(parts), baron ? BARON_GROUND : faceGround(parts));
}
