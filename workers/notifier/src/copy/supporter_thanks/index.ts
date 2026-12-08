// supporter_thanks copy by locale; a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { supporterThanksEn, type SupporterThanksCopy } from './en';
import { supporterThanksEs } from './es';
import { supporterThanksPt } from './pt';

export type { SupporterThanksCopy };

const TABLE: LocaleTable<SupporterThanksCopy> = { en: supporterThanksEn, es: supporterThanksEs, pt: supporterThanksPt };

export function supporterThanksCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
