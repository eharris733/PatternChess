import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AVATAR_GRID,
  AVATAR_OPTIONS,
  AVATAR_PARTS,
  avatarPixels,
  defaultAvatar,
  resolveAvatar,
  sanitizeAvatar,
} from './avatar';
import { BOARD_SKINS, BOARD_SKIN_LABEL, boardSkinUrl } from './boardSkins';
import { PIECE_KEYS, PIECE_SETS, PIECE_SET_INFO } from './pieceSets';
import { BOARD_THEMES, LEGACY_BOARD_THEMES } from './themeIds';
import {
  FREEZE_RUNGS,
  REWARDS,
  itemAvailable,
  rewardTitle,
  rewardUnlocked,
  rewardsForRung,
  unlockHint,
  type RewardState,
} from './rewards';
import { PATH_RUNGS } from './progression';
import { ACHIEVEMENTS } from './achievements';
import { FLAIRS, evaluateFlairs } from './flair';
import { STORY_BOTS } from '../bots/pathways';
import { THEME_SWATCHES } from '../components/ThemePicker';

const ROOT = join(__dirname, '..', '..');

describe('avatar', () => {
  it('generates a stable, valid default per seed', () => {
    const a = defaultAvatar('user-1');
    expect(defaultAvatar('user-1')).toEqual(a);
    expect(sanitizeAvatar(a)).toEqual(a);
    const seeds = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(defaultAvatar(`u${i}`))));
    expect(seeds.size).toBeGreaterThan(30);
  });

  it('never hands out reward items in a default avatar', () => {
    const gated = new Set(REWARDS.flatMap((r) => (r.item.kind === 'avatar' ? [`${r.item.part}:${r.item.id}`] : [])));
    for (let i = 0; i < 300; i++) {
      const a = defaultAvatar(`seed-${i}`);
      for (const part of AVATAR_PARTS) expect(gated.has(`${part}:${a[part]}`), `${part}:${a[part]}`).toBe(false);
    }
  });

  it('rejects unknown ids, missing parts and extra keys', () => {
    const a = defaultAvatar('x');
    expect(sanitizeAvatar({ ...a, hair: 'galaxy' })).toBeNull();
    expect(sanitizeAvatar({ ...a, extra: 1 })).toBeNull();
    const { hair: _hair, ...missing } = a;
    expect(sanitizeAvatar(missing)).toBeNull();
    expect(sanitizeAvatar(null)).toBeNull();
    expect(sanitizeAvatar('x')).toBeNull();
    expect(resolveAvatar({ nope: 1 }, 'x')).toEqual(a);
  });

  it('paints every option inside the 16x16 grid with no gaps', () => {
    for (const part of AVATAR_PARTS) {
      for (const o of AVATAR_OPTIONS[part]) {
        const runs = avatarPixels({ ...defaultAvatar('p'), [part]: o.id });
        const covered = runs.reduce((n, r) => n + r.w, 0);
        expect(covered).toBe(AVATAR_GRID * AVATAR_GRID); // background fills every cell
        for (const r of runs) {
          expect(r.x + r.w).toBeLessThanOrEqual(AVATAR_GRID);
          expect(r.color).toMatch(/^#[0-9a-f]{6}$/i);
        }
      }
    }
  });
});

describe('piece sets', () => {
  it('bundles all 12 pieces of every non-default set, with a licence entry', () => {
    const licences = readFileSync(join(ROOT, 'public/pieces/LICENSES.md'), 'utf8');
    for (const set of PIECE_SETS) {
      expect(licences, set).toContain(`\`${set}\``);
      expect(PIECE_SET_INFO[set].licence).not.toMatch(/AGPL|NC|unknown/i);
      if (set === 'cburnett') continue;
      for (const k of PIECE_KEYS) expect(existsSync(join(ROOT, 'public/pieces', set, `${k}.svg`)), `${set}/${k}`).toBe(true);
    }
  });

  it('has a CSS rule for every bundled piece', () => {
    const css = readFileSync(join(ROOT, 'src/styles/pieceSets.css'), 'utf8');
    for (const set of PIECE_SETS.filter((s) => s !== 'cburnett')) {
      expect(css.match(new RegExp(`data-piece-set='${set}'`, 'g'))?.length).toBe(12);
    }
  });
});

describe('themes', () => {
  it('has a palette in themes.css and a swatch for every theme', () => {
    const css = readFileSync(join(ROOT, 'src/styles/themes.css'), 'utf8');
    for (const t of BOARD_THEMES) {
      expect(css, t).toContain(`[data-theme='${t}']`);
      expect(THEME_SWATCHES[t], t).toBeDefined();
    }
    expect(LEGACY_BOARD_THEMES).toEqual(['default', 'inverse', 'frozen', 'green', 'purple']);
  });
});

describe('board skins', () => {
  it('each has its art, its CSS and a piece set of the same name', () => {
    const css = readFileSync(join(ROOT, 'src/styles/boardSkins.css'), 'utf8');
    for (const id of BOARD_SKINS) {
      expect(existsSync(join(ROOT, 'public', boardSkinUrl(id))), id).toBe(true);
      expect(css, id).toContain(`html[data-board-skin='${id}']`);
      expect(css, id).toContain(boardSkinUrl(id));
      expect(BOARD_SKIN_LABEL[id]).toBe(PIECE_SET_INFO[id].label);
    }
  });

  it('every story piece set unlocks with its board, from the same challenger', () => {
    const sets = REWARDS.filter((r) => 'story' in r.unlock && r.item.kind === 'pieceSet');
    expect(sets).toHaveLength(BOARD_SKINS.length);
    for (const r of sets) {
      const board = REWARDS.find((b) => b.item.kind === 'board' && b.item.id === (r.item as { id: string }).id);
      expect(board?.unlock, r.id).toEqual(r.unlock);
    }
  });
});

describe('rewards', () => {
  const state = (over: Partial<RewardState> = {}): RewardState => ({
    trained: 0,
    achievements: new Set(),
    isSupporter: false,
    ...over,
  });

  it('only references real rungs, achievements and items, with unique ids', () => {
    const ids = new Set<string>();
    for (const r of REWARDS) {
      expect(ids.has(r.id), r.id).toBe(false);
      ids.add(r.id);
      if ('rung' in r.unlock) expect(PATH_RUNGS).toContain(r.unlock.rung);
      else if ('story' in r.unlock) expect(STORY_BOTS.map((b) => b.id)).toContain(r.unlock.story);
      else expect(ACHIEVEMENTS.map((a) => a.id)).toContain(r.unlock.achievement);
      if (r.item.kind === 'flair') expect(FLAIRS.map((f) => f.id)).toContain(r.item.id);
      if (r.item.kind === 'theme') expect(BOARD_THEMES).toContain(r.item.id);
      if (r.item.kind === 'pieceSet') expect(PIECE_SETS).toContain(r.item.id);
      if (r.item.kind === 'board') expect(BOARD_SKINS).toContain(r.item.id);
      if (r.item.kind === 'avatar') expect(AVATAR_OPTIONS[r.item.part].map((o) => o.id)).toContain(r.item.id);
    }
  });

  it('keeps the original five themes and the classic pieces free', () => {
    for (const t of LEGACY_BOARD_THEMES) expect(itemAvailable({ kind: 'theme', id: t }, state())).toBe(true);
    expect(itemAvailable({ kind: 'pieceSet', id: 'cburnett' }, state())).toBe(true);
    expect(itemAvailable({ kind: 'avatar', part: 'hair', id: 'short' }, state())).toBe(true);
  });

  it('unlocks avatar items by rung or achievement, and for supporters; sold items are never rewards', () => {
    const beanie = { kind: 'avatar', part: 'accessory', id: 'beanie' } as const;
    expect(itemAvailable(beanie, state({ trained: 49 }))).toBe(false);
    expect(itemAvailable(beanie, state({ trained: 50 }))).toBe(true);
    const eyepatch = { kind: 'avatar', part: 'accessory', id: 'eyepatch' } as const;
    expect(itemAvailable(eyepatch, state({ trained: 5000 }))).toBe(false);
    expect(itemAvailable(eyepatch, state({ achievements: new Set(['streak-7']) }))).toBe(true);
    // Themes and piece sets are bought with gold since 2026-12-30 (src/lib/cosmeticShop.ts).
    expect(REWARDS.some((r) => r.item.kind === 'theme')).toBe(false);
    for (const r of REWARDS) {
      // Armory gear carries a perk, so it is earned only (granted by the server).
      expect(rewardUnlocked(r, state({ isSupporter: true }))).toBe(r.item.kind !== 'streakFreeze' && r.item.kind !== 'gear' && !('story' in r.unlock));
    }
  });

  it('explains what unlocks a locked item', () => {
    expect(unlockHint({ kind: 'avatar', part: 'accessory', id: 'beanie' }, () => null)).toBe('Unlocks at 50 positions trained');
    expect(unlockHint({ kind: 'avatar', part: 'accessory', id: 'eyepatch' }, (id) => (id === 'streak-7' ? 'Weekly Habit' : null))).toBe(
      'Unlocks with the Weekly Habit achievement',
    );
    expect(unlockHint({ kind: 'theme', id: 'walnut' }, () => null)).toBeNull();
    expect(unlockHint({ kind: 'theme', id: 'default' }, () => null)).toBeNull();
  });

  it('banks freezes at 50, 200 and 500, and rewards sit on path rungs', () => {
    expect(FREEZE_RUNGS).toEqual([50, 200, 500]);
    for (const at of [50, 200, 350, 500, 1000]) expect(rewardsForRung(at).length, `rung ${at}`).toBeGreaterThan(0);
    expect(rewardTitle({ kind: 'theme', id: 'walnut' })).toBe('Walnut theme');
    expect(rewardTitle({ kind: 'pieceSet', id: 'chessnut' })).toBe('Chessnut pieces');
    expect(rewardTitle({ kind: 'avatar', part: 'accessory', id: 'shades' })).toBe('Shades for your avatar');
    // The Crown became armory gear (2026-12-29): earned at the rung, never handed to Supporters.
    expect(rewardTitle({ kind: 'gear', id: 'crown' })).toBe('Crown for your knight');
    const crown = REWARDS.find((r) => r.id === 'rung-1000-crown')!;
    expect(rewardUnlocked(crown, { trained: 10, achievements: new Set(), isSupporter: true })).toBe(false);
    expect(rewardUnlocked(crown, { trained: 1000, achievements: new Set(), isSupporter: false })).toBe(true);
  });
});

describe('story rewards (The Lord of the Board)', () => {
  const base: RewardState = { trained: 99_999, achievements: new Set(ACHIEVEMENTS.map((a) => a.id)), isSupporter: true };

  it('are earned only in the story, never by Supporter, rungs or achievements', () => {
    const story = REWARDS.filter((r) => 'story' in r.unlock);
    expect(story.length).toBeGreaterThan(10);
    for (const r of story) expect(rewardUnlocked(r, base), r.id).toBe(false);
    const loche = REWARDS.find((r) => r.id === 'story-loche-adept')!;
    expect(rewardUnlocked(loche, { ...base, isSupporter: false, story: new Set(['loche']) })).toBe(true);
    expect(itemAvailable({ kind: 'pieceSet', id: 'chaos' }, base)).toBe(false);
    expect(itemAvailable({ kind: 'pieceSet', id: 'chaos' }, { ...base, story: new Set(['lady-imatra']) })).toBe(true);
  });

  it('gives every challenger in Kaleth’s list its rewards', () => {
    const by = (id: string) => REWARDS.filter((r) => 'story' in r.unlock && r.unlock.story === id).map((r) => r.item);
    expect(by('radomir')).toEqual([{ kind: 'pieceSet', id: 'rough-wooden' }, { kind: 'board', id: 'rough-wooden' }]);
    expect(by('imogen')).toEqual([{ kind: 'pieceSet', id: 'ascendant' }, { kind: 'board', id: 'ascendant' }]);
    // The old avatar's story skins became armory gear (2026-12-29).
    expect(by('apollyon').map((i) => i.kind).sort()).toEqual(['flair', 'gear', 'gear', 'gear']);
    expect(by('malluk')).toEqual(expect.arrayContaining([{ kind: 'gear', id: 'angelic-robe' }, { kind: 'gear', id: 'angel-wings' }]));
  });

  it('keeps story titles locked for supporters until earned', () => {
    const flairs = evaluateFlairs([], { active: true, early: true });
    expect(flairs.filter((f) => f.track === 'story').every((f) => !f.unlocked)).toBe(true);
    const earned = evaluateFlairs([], { active: false, early: false }, new Set(['apollyon']));
    expect(earned.find((f) => f.id === 'lord-of-the-board')?.unlocked).toBe(true);
    expect(FLAIRS.filter((f) => f.track === 'story')).toHaveLength(8);
  });

  it('says where to earn a story item', () => {
    expect(unlockHint({ kind: 'pieceSet', id: 'rough-wooden' }, () => null)).toBe('Beat Radomir in The Lord of the Board');
    expect(unlockHint({ kind: 'gear', id: 'fallen-wings' }, () => null)).toMatch(/deal/);
  });
});

describe('avatar skins and wings', () => {
  it('draws every new part on the grid', () => {
    const base = defaultAvatar('x');
    for (const outfit of ['hunter-cloak', 'angelic-robe', 'oathkeeper-armor', 'fallen-robe']) {
      expect(avatarPixels({ ...base, outfit }).length).toBeGreaterThan(10);
    }
    const plain = avatarPixels({ ...base, back: 'none' });
    expect(avatarPixels({ ...base, back: 'angel-wings' })).not.toEqual(plain);
    expect(avatarPixels({ ...base, accessory: 'dispossessed-crown' })).not.toEqual(plain);
  });

  it('still reads avatars saved before wings existed', () => {
    const { back: _omit, ...old } = defaultAvatar('y');
    expect(sanitizeAvatar(old)).toEqual({ ...old, back: 'none' });
    expect(sanitizeAvatar({ ...old, back: 'jetpack' })).toBeNull();
  });
});
