import { isAdminEmail } from '../auth/admin';

/**
 * Built-but-unreleased features. Off = admins only (so they can be previewed
 * in production); flip to true to ship. Gate every entry point (route, nav,
 * links, chimes, achievements) through `featureVisible` / `useFeature`.
 */
export const RELEASED = {
  /** /path progression ladder: cosmetic rewards per rung + supporter articles. Shipped 2026-11-22. */
  path: true,
  /**
   * Lichess studies as courses (/courses "Studies" + /courses/study/:slug, "Suggested studies"
   * on /openings). Replaced the /learn library on 2026-12-16; no study has its author's
   * permission yet, so the catalog is empty and this stays admin-only until the first one lands.
   */
  studies: false,
} as const;

export type Feature = keyof typeof RELEASED;

export function featureVisible(feature: Feature, email?: string | null): boolean {
  return RELEASED[feature] || isAdminEmail(email);
}
