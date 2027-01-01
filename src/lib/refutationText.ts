import type { RefutationFact } from '../learn/describeRefutation';
import { mateInPhrase } from '../chess/formatEval';
import type { Translator } from '../i18n/useT';

/**
 * A training miss or answer in one translated sentence (2026-12-31 audit: a
 * miss used to say only "That's a blunder"). `refute.*` says what the reply
 * does to the move just played; `answer.*` what the right move wins.
 */
export function refutationText(fact: RefutationFact | null, t: Translator): string | null {
  if (!fact) return null;
  const who = (s: 'white' | 'black') => t(s === 'white' ? 'refute.white' : 'refute.black');
  switch (fact.kind) {
    case 'mates':
      return t('refute.mates', { side: who(fact.by) });
    case 'stalemate':
      return t('refute.stalemate');
    case 'mateIn':
      return t('refute.mateIn', { side: who(fact.by), mate: mateInPhrase(fact.n, t) });
    case 'hadMate':
      return t('refute.hadMate', { mate: mateInPhrase(fact.n, t) });
    case 'promotes':
      return t('refute.promotes', { side: who(fact.by) });
    case 'wins':
      return t(`refute.wins.${fact.what}`, { side: who(fact.by) });
    case 'chances':
      return t('refute.chances', { pct: String(fact.pct) });
  }
}

/** The revealed answer's line of why: "It wins the queen." / "It mates." */
export function answerText(fact: RefutationFact | null, t: Translator): string | null {
  if (!fact) return null;
  if (fact.kind === 'mates') return t('answer.mates');
  if (fact.kind === 'promotes') return t('answer.promotes');
  if (fact.kind === 'wins') return t(`answer.wins.${fact.what}`);
  return null;
}
