// lesson_open copy by locale, each typed LessonOpenCopy (es/pt: feature 15);
// a missing locale renders English.
import { byLocale, type LocaleTable } from '../locale';
import type { Locale } from '../../templates/types';
import { lessonOpenEs } from './es';
import { lessonOpenPt } from './pt';
import { lessonOpenEn, type LessonOpenCopy } from './en';

export type { LessonOpenCopy };

const TABLE: LocaleTable<LessonOpenCopy> = { en: lessonOpenEn, es: lessonOpenEs, pt: lessonOpenPt };

export function lessonOpenCopy(locale: Locale) {
  return byLocale(TABLE, locale);
}
