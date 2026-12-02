// streak_saved copy by locale, each typed StreakSavedCopy (es/pt: feature 15);
// a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { streakSavedEs } from './es';
import { streakSavedPt } from './pt';
import { streakSavedEn, type StreakSavedCopy } from './en';

export type { StreakSavedCopy };

const TABLE: LocaleTable<StreakSavedCopy> = { en: streakSavedEn, es: streakSavedEs, pt: streakSavedPt };

export function streakSavedCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
