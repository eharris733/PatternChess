// Audit row 3.7: the knight's journey as facts (facts/journey.ts): rent
// waiting on the estates, then the gold to the next jump. [] without a journey.
import { journeyCopy } from '../../copy/journey';
import type { Block } from '../blocks';
import { esc } from '../format';
import type { EmailData } from '../types';

export function journeyLine(d: EmailData): string | null {
  const j = d.journey;
  if (!j) return null;
  const { copy } = journeyCopy(d.locale);
  const parts: string[] = [];
  if (j.rentWaiting > 0 && j.estates > 0) parts.push(j.estate ? copy.rentOne(esc(j.estate), j.rentWaiting) : copy.rentMany(j.rentWaiting));
  if (j.firstJump) parts.push(copy.firstJump);
  else if (j.goldToNextJump === 0) parts.push(copy.jumpReady);
  else if (j.goldToNextJump != null) parts.push(copy.toJump(j.goldToNextJump));
  return parts.length > 0 ? parts.join(' ') : null;
}

export function journeySection(d: EmailData): Block[] {
  const line = journeyLine(d);
  return line ? [{ kind: 'p', html: line }] : [];
}
