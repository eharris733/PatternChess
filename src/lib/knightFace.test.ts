import { describe, expect, it } from 'vitest';
import { AVATAR_OPTIONS, AVATAR_PARTS, KNIGHT_ONLY_PARTS, defaultAvatar, sanitizeAvatar, type AvatarPart, type AvatarParts } from './avatar';
import { BUST_BOX, DEFAULT_FACE, KNIGHT_GRID, knightPixels, type PixelRun } from './armoryArt';
import { ITEMS, itemById, loadoutFor, type Item } from './equipment';
import {
  BARON_GROUND,
  FACE_EYEWEAR,
  FACE_PICKER_PARTS,
  HAIR_TONES,
  SKIN_TONES,
  bustWithFace,
  faceFor,
  faceGround,
  facePickerOptions,
  knightFace,
  knightWithFace,
} from './knightFace';

const BASE: AvatarParts = { ...defaultAvatar('face-test'), skin: 's4', hair: 'curly', hairColor: 'auburn', eyes: 'wink', mouth: 'grin', accessory: 'glasses', background: 'mint' };
const colors = (runs: readonly PixelRun[]) => new Set(runs.map((r) => r.color));
const sig = (runs: readonly PixelRun[]) => runs.map((r) => `${r.x},${r.y},${r.w},${r.color}`).join('|');
const bare = loadoutFor([]);
const fnv = (str: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
};

describe('knightFace', () => {
  it('maps skin, hair, eyes, mouth, facial hair and eyewear from the avatar', () => {
    const face = knightFace({ ...BASE, facialHair: 'beard' });
    expect(face.skin).toBe('#B97D55');
    expect(face.hair).toBe('#8E3B1E');
    expect(face.hairStyle).toBe('curly');
    expect(face.eyes).toBe('wink');
    expect(face.mouth).toBe('grin');
    expect(face.facialHair).toBe('beard');
    expect(face.eyewear).toBe('glasses');
  });

  it('keeps hats and crowns off the face, and falls back on unknown values', () => {
    expect(knightFace({ ...BASE, accessory: 'crown' }).eyewear).toBe('none');
    expect(knightFace({ ...BASE, accessory: 'cap' }).eyewear).toBe('none');
    const odd = knightFace({ ...BASE, skin: 'zz', hair: 'zz', hairColor: 'zz', eyes: 'zz', mouth: 'zz', facialHair: 'zz' });
    expect(odd).toMatchObject({ hairStyle: 'short', eyes: 'dots', mouth: 'smile', facialHair: 'none' });
  });

  it('maps the retired Demon red and Gold skins to a human tone, keeping the rest of the face', () => {
    expect(AVATAR_OPTIONS.skin.map((o) => o.id)).not.toContain('demon');
    expect(AVATAR_OPTIONS.skin.map((o) => o.id)).not.toContain('gilded');
    expect(Object.keys(SKIN_TONES)).not.toContain('demon');
    const saved = { ...BASE, skin: 'demon' };
    const clean = sanitizeAvatar(saved);
    expect(clean).toEqual({ ...BASE, skin: 's4' });
    expect(sanitizeAvatar({ ...BASE, skin: 'gilded' })?.skin).toBe('s9');
    expect(faceFor(saved, 'p').face.skin).toBe(SKIN_TONES.s4[0]);
    // An unparsed avatar with the old id still paints a human tone.
    expect(knightFace(saved as AvatarParts).skin).toBe(SKIN_TONES.s4[0]);
  });

  it('uses the generated default face when nothing is saved', () => {
    const a = faceFor(null, 'player-1');
    expect(a.parts).toEqual(defaultAvatar('player-1'));
    expect(a.face).toEqual(knightFace(defaultAvatar('player-1')));
    expect(a.ground).toBe(faceGround(defaultAvatar('player-1')));
  });

  it('paints the face onto the knight: different avatars give different knights', () => {
    const a = sig(knightWithFace(bare, BASE));
    const b = sig(knightWithFace(bare, { ...BASE, skin: 's1' }));
    expect(a).not.toBe(b);
    expect(colors(knightWithFace(bare, BASE)).has('#B97D55')).toBe(true);
    // The classic knight is still the default face.
    expect(sig(knightPixels(bare))).toBe(sig(knightPixels(bare, DEFAULT_FACE)));
  });

  it('Face picker offers only eyewear for accessories, and every part it lists', () => {
    expect(facePickerOptions('accessory').map((o) => o.id)).toEqual([...FACE_EYEWEAR]);
    for (const p of FACE_PICKER_PARTS) expect(facePickerOptions(p).length).toBeGreaterThan(0);
  });
});

describe('the knight bust', () => {
  const parts: AvatarPart[] = [...AVATAR_PARTS, ...KNIGHT_ONLY_PARTS];
  const helms = ITEMS.filter((i) => i.slot === 'helm');

  it('renders inside its box for every avatar option, bare-headed and under every helm', () => {
    for (const part of parts) {
      for (const o of AVATAR_OPTIONS[part]) {
        const avatar = { ...BASE, [part]: o.id } as AvatarParts;
        for (const helm of [null, ...helms] as Array<Item | null>) {
          const bust = bustWithFace(loadoutFor(helm ? [helm] : []), avatar);
          expect(bust.size).toBe(BUST_BOX.size);
          expect(bust.runs.length).toBeGreaterThan(0);
          for (const r of bust.runs) {
            expect(r.x).toBeGreaterThanOrEqual(0);
            expect(r.x + r.w).toBeLessThanOrEqual(BUST_BOX.size);
            expect(r.y).toBeGreaterThanOrEqual(0);
            expect(r.y).toBeLessThan(BUST_BOX.size);
          }
          const whole = knightWithFace(loadoutFor(helm ? [helm] : []), avatar);
          for (const r of whole) expect(r.x + r.w).toBeLessThanOrEqual(KNIGHT_GRID);
        }
      }
    }
  }, 30_000);

  it('shows hair, eyes and eyewear choices on the bust', () => {
    for (const part of ['hair', 'eyes', 'mouth', 'facialHair', 'cheeks'] as const) {
      const sigs = new Set(AVATAR_OPTIONS[part].map((o) => sig(bustWithFace(bare, { ...BASE, accessory: 'none', [part]: o.id } as AvatarParts).runs)));
      expect(sigs.size).toBe(AVATAR_OPTIONS[part].length);
    }
    const eyewear = new Set(FACE_EYEWEAR.map((id) => sig(bustWithFace(bare, { ...BASE, accessory: id }).runs)));
    expect(eyewear.size).toBe(FACE_EYEWEAR.length);
  });

  it('grounds a Baron in the dark and everyone else in their background colour', () => {
    expect(colors(bustWithFace(bare, BASE, true).runs).has(BARON_GROUND)).toBe(true);
    expect(colors(bustWithFace(bare, BASE).runs).has(faceGround(BASE))).toBe(true);
  });
});

describe('more faces (2026-12-30)', () => {
  it('keeps the original six skins and eight hair colours exactly as they were', () => {
    expect(Object.fromEntries(['s1', 's2', 's3', 's4', 's5', 's6'].map((id) => [id, SKIN_TONES[id]]))).toEqual({
      s1: ['#F8D9C0', '#E2B89A'],
      s2: ['#EEC19E', '#D49C76'],
      s3: ['#D9A27A', '#BC8460'],
      s4: ['#B97D55', '#97603E'],
      s5: ['#8D5A3B', '#6E4329'],
      s6: ['#5E3B27', '#45291A'],
    });
    expect(Object.fromEntries(['black', 'brown', 'auburn', 'blond', 'grey', 'white', 'blue', 'pink'].map((id) => [id, HAIR_TONES[id]]))).toEqual({
      black: ['#2F2724', '#1C1612'],
      brown: ['#5B3A22', '#3E2716'],
      auburn: ['#8E3B1E', '#5E2512'],
      blond: ['#E2B84F', '#A8842E'],
      grey: ['#A9A9A4', '#77776F'],
      white: ['#F2F0EA', '#C9C6BC'],
      blue: ['#3A6FD0', '#24488E'],
      pink: ['#E070A8', '#A84A7A'],
    });
  });

  it('draws every face that existed before pixel for pixel, bare and under the old helms', () => {
    // Hash of the renders captured before the new options landed (468 knights and busts).
    const LEGACY: Record<string, string[]> = {
      skin: ['s1', 's2', 's3', 's4', 's5', 's6'],
      hair: ['short', 'spiky', 'long', 'bob', 'curly', 'mohawk', 'bun', 'none'],
      hairColor: ['black', 'brown', 'auburn', 'blond', 'grey', 'white', 'blue', 'pink'],
      eyes: ['dots', 'wide', 'sleepy', 'wink'],
      mouth: ['smile', 'grin', 'flat', 'open'],
      facialHair: ['none', 'stubble', 'moustache', 'beard', 'goatee'],
      accessory: ['none', 'glasses', 'shades', 'eyepatch'],
    };
    const base = { ...defaultAvatar('face-test'), skin: 's4', hair: 'curly', hairColor: 'auburn', eyes: 'wink', mouth: 'grin', accessory: 'glasses', background: 'mint' };
    const helmIds = ['straw-hood', 'scholars-hood', 'kettle-hat', 'mail-coif', 'great-helm', 'plumed-helm', 'horned-helm', 'champions-helm', 'crown-helm', 'crown', 'dispossessed-crown'];
    const helms = [null, ...ITEMS.filter((i) => helmIds.includes(i.id))];
    const out: Record<string, string> = {};
    for (const [part, ids] of Object.entries(LEGACY))
      for (const id of ids)
        for (const h of helms) {
          const l = loadoutFor(h ? [h] : []);
          const a = { ...base, [part]: id };
          out[`${part}:${id}:${h?.id ?? 'bare'}`] = sig(knightWithFace(l, a)) + '#' + sig(bustWithFace(l, a).runs);
        }
    const keys = Object.keys(out).sort();
    expect(keys).toHaveLength(468);
    expect(fnv(keys.map((k) => `${k}=${out[k]}`).join('\n'))).toBe('4ef5df9b');
  });

  it('generates the same default avatar for every player as before', () => {
    const lines = Array.from({ length: 200 }, (_, i) => `seed-${i}=${JSON.stringify(defaultAvatar(`seed-${i}`))}`);
    expect(fnv(lines.join('\n'))).toBe('878ca3fe');
  });

  it('lists natural colours before fantasy ones, with a colour for each', () => {
    for (const part of ['skin', 'hairColor'] as const) {
      const opts = AVATAR_OPTIONS[part];
      const firstFantasy = opts.findIndex((o) => o.fantasy);
      expect(firstFantasy).toBeGreaterThan(0);
      expect(opts.slice(firstFantasy).every((o) => o.fantasy)).toBe(true);
      for (const o of opts) expect(o.color).toMatch(/^#[0-9A-F]{6}$/i);
    }
    for (const o of AVATAR_OPTIONS.skin) expect(knightFace({ ...BASE, skin: o.id }).skin).toBe(SKIN_TONES[o.id][0]);
    for (const o of AVATAR_OPTIONS.hairColor) expect(HAIR_TONES[o.id], o.id).toBeDefined();
  });

  it('accepts the new options in saved avatars and keeps cheeks optional', () => {
    const princess = { ...BASE, skin: 'orc', hair: 'ringlets', hairColor: 'teal', eyes: 'lashes', mouth: 'lips', cheeks: 'blush' };
    expect(sanitizeAvatar(princess)).toEqual(princess);
    expect(sanitizeAvatar({ ...princess, cheeks: 'none' })).not.toHaveProperty('cheeks');
    expect(sanitizeAvatar({ ...princess, cheeks: 'tattoo' })).toBeNull();
    expect(knightFace(princess)).toMatchObject({ hairStyle: 'ringlets', eyes: 'lashes', mouth: 'lips', cheeks: 'blush' });
    expect(knightFace(BASE).cheeks).toBeUndefined();
  });

  it('lets long hair spill onto the shoulders under a covering helm, and shows all hair under tiaras', () => {
    const helm = loadoutFor([itemById('great-helm')!]);
    const below = (runs: readonly PixelRun[]) => sig(runs.filter((r) => r.y >= 14));
    for (const hair of ['flowing', 'ringlets', 'braid', 'pigtails', 'ponytail']) {
      const long = knightWithFace(helm, { ...BASE, hair, accessory: 'none' });
      const short = knightWithFace(helm, { ...BASE, hair: 'short', accessory: 'none' });
      expect(below(long), hair).not.toBe(below(short));
    }
    for (const id of ['tiara', 'queens-crown']) {
      const l = loadoutFor([itemById(id)!]);
      const a = sig(knightWithFace(l, { ...BASE, hair: 'flowing' }));
      const b = sig(knightWithFace(l, { ...BASE, hair: 'short' }));
      expect(a, id).not.toBe(b);
    }
  });
});
