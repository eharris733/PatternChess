// Features 3 + 6 copy by locale (sections/report.ts). es/pt register here
// (each typed ReportExtrasCopy); a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { reportExtrasEs } from './es';
import { reportExtrasPt } from './pt';
import { reportExtrasEn, type ReportExtrasCopy } from './en';

export type { ReportExtrasCopy };

const TABLE: LocaleTable<ReportExtrasCopy> = { en: reportExtrasEn, es: reportExtrasEs, pt: reportExtrasPt };

export function reportExtrasCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
