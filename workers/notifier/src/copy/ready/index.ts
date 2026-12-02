// ready copy by locale, each typed ReadyCopy (es/pt: feature 15); a missing
// locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { readyEs } from './es';
import { readyPt } from './pt';
import { readyEn, type ReadyCopy } from './en';

export type { ReadyCopy };

const TABLE: LocaleTable<ReadyCopy> = { en: readyEn, es: readyEs, pt: readyPt };

export function readyCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
