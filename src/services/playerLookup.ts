import { useEffect } from 'react';
import type { DemoInput } from '../lib/demoFlow';
import { checkPlayerHasGames, DemoError, type DemoPlatform } from './landingDemoService';
import { fetchPlayerRatings, type TimeControlRating } from './playerRatings';

/**
 * Looks a player up while the username is still being typed (2026-12-20), so
 * "Continue" and the rating tiles are there at once. One answer is kept per
 * name; a failure that a retry could fix (network, rate limit) is forgotten.
 */
const checks = new Map<string, Promise<void>>();
const ratings = new Map<string, Promise<TimeControlRating[]>>();
/** Long enough that a name typed at normal speed is one request. */
const TYPING_PAUSE_MS = 250;
/** Both sites' shortest usernames. */
const MIN_LENGTH = 2;

const keyOf = (platform: DemoPlatform, username: string) => `${platform}:${username.trim().toLowerCase()}`;

/** Whether the player exists and has games (`checkPlayerHasGames`), from the lookup made while typing when there is one. */
export function checkPlayer({ platform, username }: DemoInput): Promise<void> {
  const key = keyOf(platform, username);
  const known = checks.get(key);
  if (known) return known;
  const check = checkPlayerHasGames(platform, username, new AbortController().signal);
  checks.set(key, check);
  check.catch((e) => {
    const final = e instanceof DemoError && (e.code === 'not-found' || e.code === 'no-games');
    if (!final) checks.delete(key);
  });
  return check;
}

export function playerRatings({ platform, username }: DemoInput): Promise<TimeControlRating[]> {
  const key = keyOf(platform, username);
  const known = ratings.get(key);
  if (known) return known;
  const lookup = fetchPlayerRatings(platform, username);
  ratings.set(key, lookup);
  lookup.catch(() => ratings.delete(key));
  return lookup;
}

/** Looks the typed name up as soon as the typing pauses. */
export function usePlayerLookup(platform: DemoPlatform, username: string): void {
  const name = username.trim();
  useEffect(() => {
    if (name.length < MIN_LENGTH || !/^[\w-]+$/.test(name)) return;
    const id = window.setTimeout(() => {
      const player = { platform, username: name };
      checkPlayer(player)
        .then(() => playerRatings(player))
        .catch(() => undefined); // said on submit
    }, TYPING_PAUSE_MS);
    return () => window.clearTimeout(id);
  }, [platform, name]);
}
