// winback copy by locale, each typed WinbackCopy (es/pt: feature 15); a
// missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { winbackEs } from './es';
import { winbackPt } from './pt';
import { winbackEn, type WinbackCopy } from './en';

export type { WinbackCopy };

const TABLE: LocaleTable<WinbackCopy> = { en: winbackEn, es: winbackEs, pt: winbackPt };

export function winbackCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
