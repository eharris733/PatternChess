// Writes ios/PatternChessTests/avatar-fixtures.json (AvatarTests): the web's
// own avatar output, so the Swift port in Core/Avatar.swift stays exact.
// node --experimental-strip-types scripts/ios/gen-avatar-fixtures.ts > ios/PatternChessTests/avatar-fixtures.json
import { AVATAR_OPTIONS, defaultAvatar, avatarPixels, sanitizeAvatar, type AvatarParts, type AvatarPart } from '../../src/lib/avatar.ts';
const seeds = ['', 'player', 'a', 'f3c1d9a0-1b2c-4d5e-8f90-123456789abc', '00000000-0000-0000-0000-000000000000', 'élan-ünïcode', 'user_42', 'zzzzzzzz'];
const defaults = seeds.map((s) => ({ seed: s, parts: defaultAvatar(s) }));
const avatars: AvatarParts[] = [];
const base = defaultAvatar('base-seed');
for (const part of Object.keys(AVATAR_OPTIONS) as AvatarPart[]) {
  for (const o of AVATAR_OPTIONS[part]) avatars.push({ ...base, [part]: o.id });
}
// a few combos with skins and wings
avatars.push({ ...base, outfit: 'angelic-robe', back: 'angel-wings', accessory: 'crown' });
avatars.push({ ...base, outfit: 'fallen-robe', back: 'fallen-wings', accessory: 'dispossessed-crown', hair: 'mohawk' });
const rendered = [...defaults.map((d) => d.parts), ...avatars].map((p) => ({ parts: p, runs: avatarPixels(p).map((r) => [r.x, r.y, r.w, r.color]) }));
const sanitize = [
  { in: { ...base, hair: 'not-a-hair' }, out: sanitizeAvatar({ ...base, hair: 'not-a-hair' }) },
  { in: (({ back, ...r }) => r)(base), out: sanitizeAvatar((({ back, ...r }) => r)(base)) },
];
process.stdout.write(JSON.stringify({ defaults, rendered, sanitize }));
