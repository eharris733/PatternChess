// Formatting helpers shared by the templates and the copy pools.
// Locale-aware (feature 15): num / plural / countOf / dates take an optional
// locale (default 'en', whose output never changes); hi and planLine read
// d.locale. renderEmail (templates/index.ts) sets d.locale to the language
// the kind's copy is actually written in, so English copy never gets a
// Spanish greeting or plan line.

import { commonCopy } from '../copy/common';
import { planCopy } from '../copy/plan';
import type { EmailData, Locale } from './types';

// Palette: the site's light theme. Email clients ignore most CSS, so every
// block inlines these.
export const INK = '#1A1A1A';
export const MUTED = '#5A5A5A';
export const PAPER = '#F4F4F0';
export const GOLD = '#8B6914';
export const LINE = '#E2E2DC';
export const MONO = "Menlo,Consolas,'Courier New',monospace";
export const SANS = 'Helvetica,Arial,sans-serif';
export const SERIF = "Georgia,'Times New Roman',serif";

export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** HTML → plain text for the text part (tags dropped, entities decoded). */
export function stripHtml(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

/** Intl locale per email language (pt = Brazilian Portuguese). */
export const INTL_LOCALE: Record<Locale, string> = { en: 'en-US', es: 'es', pt: 'pt-BR' };

/** 1,234 / 1234 (es groups from 10 000: 12.345) / 1.234 */
export function num(n: number, locale: Locale = 'en'): string {
  return n.toLocaleString(INTL_LOCALE[locale]);
}

/** "3 positions". es/pt take the same one/other rule as English (0 is plural). */
export function plural(n: number, one: string, many = `${one}s`, locale: Locale = 'en'): string {
  return `${num(n, locale)} ${n === 1 ? one : many}`;
}

/** plural() over a [singular, plural] pair from the copy (commonCopy(locale).nouns.position). */
export function countOf(n: number, [one, many]: readonly [string, string], locale: Locale = 'en'): string {
  return plural(n, one, many, locale);
}

/** "Hi Ada," / "Hola, Ada:" / "Oi, Ada," with the name escaped (HTML). */
export function hi(d: EmailData): string {
  return commonCopy(d.locale).greeting(d.firstName ? esc(d.firstName) : null);
}

/** A YYYY-MM-DD date as "Sunday, November 29" / "domingo, 29 de noviembre" / "domingo, 29 de novembro". */
export function longDate(ymd: string, locale: Locale = 'en'): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** A YYYY-MM-DD date as "Nov 29" / "29 nov" / "29 de nov.". */
export function dayMonth(ymd: string, locale: Locale = 'en'): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

/** ISO day of week (1 = Monday … 7 = Sunday) as "Sunday" / "domingo" / "domingo". */
export function weekdayName(isoDow: number, locale: Locale = 'en'): string {
  // 2026-11-30 is a Monday.
  return new Intl.DateTimeFormat(INTL_LOCALE[locale], { timeZone: 'UTC', weekday: 'long' }).format(
    new Date(Date.UTC(2026, 10, 29 + isoDow)),
  );
}

/**
 * Today's plan as a sentence, sized by the player's commitment level. Same
 * order as the in-app plan (DailyHabitCard): train first, play last.
 * With the full plan (feature 5, d.plan) it names every step that has
 * material, in the app's plan order and short enough for a subject line:
 * "10 positions, 3 opening reviews, 2 endgames and 1 game" (copy/plan). The
 * lesson is left out here (the plan block and lesson_open carry it).
 * Without d.plan the output is unchanged.
 */
export function planLine(d: EmailData): string {
  if (d.plan) {
    const l = planCopy(d.locale).line;
    const p = d.plan;
    const parts = [l.positions(p.positions.goal)];
    if (p.openings.goal > 0) parts.push(l.openings(p.openings.goal));
    if (p.endgames.goal > 0) parts.push(l.endgames(p.endgames.goal));
    if (p.games.goal > 0) parts.push(l.games(p.games.goal));
    return l.join(parts);
  }
  const c = commonCopy(d.locale);
  const parts = [c.plan.train(countOf(d.positionsGoal, c.nouns.position, d.locale))];
  if (d.gamesGoal > 0) parts.push(c.plan.play(countOf(d.gamesGoal, c.nouns.game, d.locale)));
  return parts.join(c.plan.then);
}
