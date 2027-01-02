// A player's knight face from their saved avatar (`profiles.avatar`), for the
// 32×32 knight in src/lib/armoryArt.ts. Unknown or missing parts fall back to
// the plain look. This is the Worker's copy of `knightFace` in
// src/lib/knightFace.ts on the Baron branches: use that one once it is on main.

import type { Cheeks, Eyewear, EyeStyle, FacialHair, HairStyle, Hex, KnightFace, MouthStyle } from '../../../../src/lib/armoryArt';
import { AVATAR_OPTIONS, defaultAvatar } from '../../../../src/lib/avatar';

/** [main, shade] */
const SKIN: Record<string, [Hex, Hex]> = {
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
};
const HAIR: Record<string, [Hex, Hex]> = {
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
const HAIR_STYLES: readonly HairStyle[] = ['short', 'spiky', 'long', 'bob', 'curly', 'mohawk', 'bun', 'none', 'flowing', 'ringlets', 'ponytail', 'braid', 'pigtails', 'updo', 'buzz', 'afro', 'sidepart'];
const EYES: readonly EyeStyle[] = ['dots', 'wide', 'sleepy', 'wink', 'lashes'];
const MOUTHS: readonly MouthStyle[] = ['smile', 'grin', 'flat', 'open', 'lips', 'pout'];
const FACIAL_HAIR: readonly FacialHair[] = ['none', 'stubble', 'moustache', 'beard', 'goatee'];
const EYEWEAR: readonly Eyewear[] = ['none', 'glasses', 'shades', 'eyepatch'];
const CHEEKS: readonly Cheeks[] = ['none', 'blush', 'freckles', 'mark'];

const pick = <T extends string>(list: readonly T[], v: unknown, otherwise: T): T => (list.includes(v as T) ? (v as T) : otherwise);

/** `a` moved `t` of the way toward `b`. */
function mix(a: Hex, b: Hex, t: number): Hex {
  const ch = (h: Hex, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** The face and background colour of a stored avatar, or the player's generated one. */
export function faceOf(stored: string | null, userId: string): { face: KnightFace; ground: Hex } {
  let parts: Record<string, unknown> | null = null;
  try {
    parts = stored ? (JSON.parse(stored) as Record<string, unknown> | null) : null;
  } catch {
    /* an unreadable avatar counts as none */
  }
  const p: Record<string, unknown> = parts && typeof parts === 'object' ? parts : { ...defaultAvatar(userId) };
  const [skin, skinShade] = SKIN[String(p.skin)] ?? SKIN.s2;
  const [hair, hairShade] = HAIR[String(p.hairColor)] ?? HAIR.brown;
  const cheeks = pick(CHEEKS, p.cheeks, 'none');
  return {
    face: {
      skin,
      skinShade,
      hair,
      hairShade,
      hairStyle: pick(HAIR_STYLES, p.hair, 'short'),
      eyes: pick(EYES, p.eyes, 'dots'),
      mouth: pick(MOUTHS, p.mouth, 'smile'),
      facialHair: pick(FACIAL_HAIR, p.facialHair, 'none'),
      eyewear: pick(EYEWEAR, p.accessory, 'none'),
      ...(cheeks === 'none' ? {} : { cheeks, blush: mix(skin, '#E8406E', 0.45), freckle: mix(skinShade, '#5A2E14', 0.45) }),
    },
    ground: AVATAR_OPTIONS.background.find((o) => o.id === p.background)?.color ?? '#E9D8B4',
  };
}
