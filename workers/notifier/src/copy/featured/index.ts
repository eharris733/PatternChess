// The featured-position section's copy by locale (feature 15 adds es/pt,
// typed FeaturedCopy); a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { featuredEn, type FeaturedCopy } from './en';
import { featuredEs } from './es';
import { featuredPt } from './pt';

export type { FeaturedCopy };

const TABLE: LocaleTable<FeaturedCopy> = { en: featuredEn, es: featuredEs, pt: featuredPt };

export function featuredCopy(locale: Locale): FeaturedCopy {
  return byLocale(TABLE, locale).copy;
}
