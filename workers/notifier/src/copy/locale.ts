// Locale lookup for copy tables: every table has `en`; es/pt are added by the
// i18n work (feature 15) one file at a time, and anything missing falls back
// to English.

import type { Locale } from '../templates/types';

export type LocaleTable<T> = { en: T } & Partial<Record<Exclude<Locale, 'en'>, T>>;

/** The copy for `locale`, else English. Also returns which locale was used (for the variant id). */
export function byLocale<T>(table: LocaleTable<T>, locale: Locale): { copy: T; locale: Locale } {
  const hit = locale === 'en' ? undefined : table[locale];
  return hit ? { copy: hit, locale } : { copy: table.en, locale: 'en' };
}
