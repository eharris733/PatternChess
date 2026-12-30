import { describe, expect, it } from 'vitest';
import { AVATAR_OPTIONS, AVATAR_PARTS, defaultAvatar, type AvatarPart, type AvatarParts } from './avatar';
import { BUST_BOX, DEFAULT_FACE, KNIGHT_GRID, knightPixels, type PixelRun } from './armoryArt';
import { ITEMS, loadoutFor, type Item } from './equipment';
import { BARON_GROUND, FACE_EYEWEAR, FACE_PICKER_PARTS, bustWithFace, faceFor, faceGround, facePickerOptions, knightFace, knightWithFace } from './knightFace';

const BASE: AvatarParts = { ...defaultAvatar('face-test'), skin: 's4', hair: 'curly', hairColor: 'auburn', eyes: 'wink', mouth: 'grin', accessory: 'glasses', background: 'mint' };
const colors = (runs: readonly PixelRun[]) => new Set(runs.map((r) => r.color));
const sig = (runs: readonly PixelRun[]) => runs.map((r) => `${r.x},${r.y},${r.w},${r.color}`).join('|');
const bare = loadoutFor([]);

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
  const parts: AvatarPart[] = [...AVATAR_PARTS, 'facialHair'];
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
  });

  it('shows hair, eyes and eyewear choices on the bust', () => {
    for (const part of ['hair', 'eyes', 'mouth', 'facialHair'] as const) {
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
