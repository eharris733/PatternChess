// streak_at_risk copy by locale, each typed StreakAtRiskCopy (es/pt: feature 15);
// a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { streakAtRiskEs } from './es';
import { streakAtRiskPt } from './pt';
import { streakAtRiskEn, type StreakAtRiskCopy } from './en';

export type { StreakAtRiskCopy };

const TABLE: LocaleTable<StreakAtRiskCopy> = { en: streakAtRiskEn, es: streakAtRiskEs, pt: streakAtRiskPt };

export function streakAtRiskCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
