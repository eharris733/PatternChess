// daily_plan copy by locale (each typed DailyPlanCopy); a missing locale
// renders English. es/pt also need daily_plan in copy/translated.ts.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { dailyPlanEn, type DailyPlanCopy } from './en';
import { dailyPlanEs } from './es';
import { dailyPlanPt } from './pt';

export type { DailyPlanCopy };

const TABLE: LocaleTable<DailyPlanCopy> = { en: dailyPlanEn, es: dailyPlanEs, pt: dailyPlanPt };

export function dailyPlanCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
