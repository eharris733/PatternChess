// Day-of-week copy by locale (feature 10), each typed DayCopy; a missing
// locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { dayEn, type DayCopy } from './en';
import { dayEs } from './es';
import { dayPt } from './pt';

export type { DayCopy };

const TABLE: LocaleTable<DayCopy> = { en: dayEn, es: dayEs, pt: dayPt };

export function dayCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
