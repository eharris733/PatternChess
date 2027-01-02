// Journey copy by locale (audit row 3.7); a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { journeyEn, type JourneyCopy } from './en';
import { journeyEs } from './es';
import { journeyPt } from './pt';

export type { JourneyCopy };

const TABLE: LocaleTable<JourneyCopy> = { en: journeyEn, es: journeyEs, pt: journeyPt };

export function journeyCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
