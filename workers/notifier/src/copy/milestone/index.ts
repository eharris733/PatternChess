// milestone copy by locale, each typed MilestoneCopy (es/pt: feature 15);
// a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { milestoneEs } from './es';
import { milestonePt } from './pt';
import { milestoneEn, type MilestoneCopy } from './en';

export type { MilestoneCopy };

const TABLE: LocaleTable<MilestoneCopy> = { en: milestoneEn, es: milestoneEs, pt: milestonePt };

export function milestoneCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
