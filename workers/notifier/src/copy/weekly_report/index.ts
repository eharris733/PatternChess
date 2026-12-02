// weekly_report copy by locale, each typed WeeklyReportCopy (es/pt: feature 15); a missing
// locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { weeklyReportEs } from './es';
import { weeklyReportPt } from './pt';
import { weeklyReportEn, type WeeklyReportCopy } from './en';

export type { WeeklyReportCopy };

const TABLE: LocaleTable<WeeklyReportCopy> = { en: weeklyReportEn, es: weeklyReportEs, pt: weeklyReportPt };

export function weeklyReportCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
