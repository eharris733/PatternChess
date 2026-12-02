// Which kinds have Spanish / Portuguese copy (feature 15). renderEmail
// (templates/index.ts) renders a kind in the player's language only when it
// is listed here; every other kind renders entirely in English (greeting,
// blocks and footer included), so nobody gets a half-translated email.
//
// To add a language to a kind: write copy/<kind>/<locale>.ts (typed as the
// en copy), register it in copy/<kind>/index.ts, translate the copy of every
// section the kind includes or accept their English fallback, then list the
// kind here. copy/translated.test.ts checks each listed kind renders in that
// language and that its keys match the English copy.
//
// Since 2026-12-02 every kind has es and pt copy. Data that comes from
// elsewhere stays as it is: course, lesson and creator names and the
// lesson takeaway (the courses are in English), achievement titles (the
// app's achievements are English-only), event listings, and the Claude
// weekly note (written for English players only, scripts/email).

import type { EmailKind, Locale } from '../templates/types';

const ALL_KINDS: readonly EmailKind[] = [
  'welcome',
  'ready',
  'streak_at_risk',
  'daily_plan',
  'weekly_report',
  'confirm',
  'winback',
  'milestone',
  'streak_saved',
  'lesson_open',
];

export const TRANSLATED_KINDS: Record<Exclude<Locale, 'en'>, readonly EmailKind[]> = {
  es: ALL_KINDS,
  pt: ALL_KINDS,
};

/** The language `kind` is rendered in for a player whose locale is `locale`. */
export function renderLocale(kind: EmailKind, locale: Locale): Locale {
  return locale !== 'en' && TRANSLATED_KINDS[locale].includes(kind) ? locale : 'en';
}
