/**
 * The knight's newer faces (2027-01-01, for the iOS app): more skin tones,
 * hair, eyes and mouths, facial hair and cheeks. `profiles.avatar` keeps the
 * whole face; the website can't draw these yet, so it is handed the nearest
 * face it knows (`websiteAvatar`) and never sees an id it would reject.
 * Drop the stand-ins when the website's own AVATAR_OPTIONS has these ids.
 */
import { sanitizeAvatar, type AvatarPart, type AvatarParts } from '../../src/lib/avatar';

/** New option ids, each with the option the website shows instead. */
export const NEW_FACE_OPTIONS: Partial<Record<AvatarPart, Readonly<Record<string, string>>>> = {
  skin: { s7: 's1', s8: 's3', s9: 's4', s10: 's5', s11: 's6', orc: 's3', frost: 's2', lilac: 's2', stone: 's3', ghost: 's1' },
  hair: {
    flowing: 'long',
    ringlets: 'long',
    braid: 'long',
    ponytail: 'short',
    pigtails: 'bob',
    updo: 'bun',
    buzz: 'short',
    afro: 'curly',
    sidepart: 'short',
  },
  hairColor: { ginger: 'auburn', strawberry: 'blond', platinum: 'white', red: 'auburn', purple: 'blue', teal: 'blue', green: 'blue' },
  eyes: { lashes: 'dots' },
  mouth: { lips: 'smile', pout: 'flat' },
};

/** Parts only the knight has; absent means none. */
export const KNIGHT_PARTS = {
  facialHair: ['none', 'stubble', 'moustache', 'beard', 'goatee'],
  cheeks: ['none', 'blush', 'freckles', 'mark'],
} as const;
type KnightPart = keyof typeof KNIGHT_PARTS;

/** A whole face: the website's parts (any of them may hold a new id) plus the knight's own. */
export type KnightFace = AvatarParts & { facialHair?: string; cheeks?: string };

/** The stored face as the website can draw it, or null when it isn't a valid one. */
export function websiteAvatar(v: unknown): AvatarParts | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, unknown> = { ...(v as Record<string, unknown>) };
  for (const part of Object.keys(KNIGHT_PARTS)) delete out[part];
  for (const [part, standIns] of Object.entries(NEW_FACE_OPTIONS)) {
    const id = out[part];
    if (typeof id === 'string' && Object.hasOwn(standIns, id)) out[part] = standIns[id];
  }
  return sanitizeAvatar(out);
}

/** Validates a face with the new options: the whole face, or null. Plain avatars come back exactly as before. */
export function sanitizeFace(v: unknown): KnightFace | null {
  const plain = websiteAvatar(v);
  if (!plain) return null;
  const raw = v as Record<string, unknown>;
  const face: KnightFace = { ...plain };
  for (const part of Object.keys(NEW_FACE_OPTIONS) as AvatarPart[]) face[part] = raw[part] as string;
  for (const part of Object.keys(KNIGHT_PARTS) as KnightPart[]) {
    const id = raw[part];
    if (id === undefined) continue;
    if (!(KNIGHT_PARTS[part] as readonly unknown[]).includes(id)) return null;
    if (id !== 'none') face[part] = id as string;
  }
  return face;
}
