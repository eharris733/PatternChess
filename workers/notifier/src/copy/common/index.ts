import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { commonEn, type CommonCopy } from './en';
import { commonEs } from './es';
import { commonPt } from './pt';

export type { CommonCopy };

export const COMMON_COPY: LocaleTable<CommonCopy> = { en: commonEn, es: commonEs, pt: commonPt };

export function commonCopy(locale: Locale): CommonCopy {
  return byLocale(COMMON_COPY, locale).copy;
}
