// confirm copy by locale, each typed ConfirmCopy (es/pt: feature 15); a missing
// locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { confirmEs } from './es';
import { confirmPt } from './pt';
import { confirmEn, type ConfirmCopy } from './en';

export type { ConfirmCopy };

const TABLE: LocaleTable<ConfirmCopy> = { en: confirmEn, es: confirmEs, pt: confirmPt };

export function confirmCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
