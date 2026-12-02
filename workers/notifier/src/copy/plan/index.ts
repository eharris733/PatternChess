// The plan section's copy by locale (feature 15 adds es/pt, typed PlanCopy);
// a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { planEn, type PlanCopy } from './en';
import { planEs } from './es';
import { planPt } from './pt';

export type { PlanCopy };

const TABLE: LocaleTable<PlanCopy> = { en: planEn, es: planEs, pt: planPt };

export function planCopy(locale: Locale): PlanCopy {
  return byLocale(TABLE, locale).copy;
}
