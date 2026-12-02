// welcome copy by locale, each typed WelcomeCopy (es/pt: feature 15); a missing
// locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { welcomeEs } from './es';
import { welcomePt } from './pt';
import { welcomeEn, type WelcomeCopy } from './en';

export type { WelcomeCopy };

const TABLE: LocaleTable<WelcomeCopy> = { en: welcomeEn, es: welcomeEs, pt: welcomePt };

export function welcomeCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
