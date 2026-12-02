// Feature 9 copy by locale (sections/recent.ts). es/pt register here
// (each typed RecentCopy); a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { recentEn, type RecentCopy } from './en';
import { recentEs } from './es';
import { recentPt } from './pt';

export type { RecentCopy };

const TABLE: LocaleTable<RecentCopy> = { en: recentEn, es: recentEs, pt: recentPt };

export function recentCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
