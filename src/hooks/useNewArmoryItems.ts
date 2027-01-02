import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { useJourney } from './useJourney';

const EVENT = 'pc:armory-seen';
const key = (uid: string) => `pc:armory-seen:${uid}`;

function read(uid: string): string[] | null {
  try {
    const raw = localStorage.getItem(key(uid));
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

function write(uid: string, ids: string[]): void {
  try {
    localStorage.setItem(key(uid), JSON.stringify([...new Set(ids)]));
  } catch {
    /* private mode */
  }
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Gear the player owns, isn't wearing, and hasn't opened the armory since winning (the
 * dashboard's "New in your armory" notice, 2027-01-01). Seen = item ids this
 * browser has shown in the armory (`pc:armory-seen:<uid>`); the first read
 * for a player seeds it with everything owned, so history is never "new".
 * `markSeen` is called by the armory itself.
 */
export function useNewArmoryItems(): { newIds: string[]; markSeen: () => void } {
  const { user } = useAuth();
  const { data: s } = useJourney();
  const uid = user?.id;
  const [seen, setSeen] = useState<string[] | null>(() => (uid ? read(uid) : null));
  const ownedKey = (s?.items ?? []).map((i) => i.id).join(',');
  // Gear already worn is never "new" (walkthrough P7: the dot lasts until it's equipped or seen).
  const wornKey = (s?.items ?? []).filter((i) => i.equipped).map((i) => i.id).join(',');

  useEffect(() => {
    if (!uid) return;
    const sync = () => setSeen(read(uid));
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [uid]);

  // First read for this player: everything owned so far counts as seen.
  useEffect(() => {
    if (!uid || !s || read(uid) !== null) return;
    write(uid, ownedKey ? ownedKey.split(',') : []);
  }, [uid, s, ownedKey]);

  const newIds = useMemo(() => {
    if (!seen || !ownedKey) return [];
    const worn = new Set(wornKey ? wornKey.split(',') : []);
    return ownedKey.split(',').filter((id) => !seen.includes(id) && !worn.has(id));
  }, [seen, ownedKey, wornKey]);

  const markSeen = useCallback(() => {
    if (!uid || !s) return;
    const now = ownedKey ? ownedKey.split(',') : [];
    const stored = read(uid) ?? [];
    if (now.every((id) => stored.includes(id))) return;
    write(uid, [...stored, ...now]);
  }, [uid, s, ownedKey]);

  return { newIds, markSeen };
}
