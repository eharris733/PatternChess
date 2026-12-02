// Feature 10: day-of-week flavour from d.localDow (1 = Monday … 7 = Sunday).
//
//   dayLine(d)              one sentence for today, or null on days with
//                           nothing worth saying (Tuesday, Thursday). Days
//                           with several lines rotate by player and date.
//   daySection(d)           that sentence as a paragraph, or [].
//   daySubject(d, n)        a day-flavoured subject ("New week: 10 positions
//                           to start it"), null on other days. For copy pools.
//
// Words live in copy/day/<locale>.ts.
import { dayCopy } from '../../copy/day';
import { hash32 } from '../../hash';
import type { Block } from '../blocks';
import type { EmailData } from '../types';

/** A sentence for today, or null. */
export function dayLine(d: EmailData): string | null {
  const lines = dayCopy(d.locale).copy.lines[d.localDow] ?? [];
  if (lines.length === 0) return null;
  return lines[hash32(`${d.variantSeed}|day`) % lines.length];
}

export function daySection(d: EmailData): Block[] {
  const line = dayLine(d);
  return line ? [{ kind: 'p', html: line }] : [];
}

/** A subject for today built around `positions`, or null on days without one. */
export function daySubject(d: EmailData, positions: number): string | null {
  const make = dayCopy(d.locale).copy.subject[d.localDow];
  return make && positions > 0 ? make(positions) : null;
}
