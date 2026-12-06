import { useState } from 'react';
import { useLeadOpeningFact, type OutreachLead, type OutreachSegment } from '../../hooks/useOutreach';
import { defaultVariantIndex, outreachVariants } from '../../content/outreachTemplates';

/**
 * The editable win-back message for one lead: its A/B variant (stable per
 * lead, "Other version" cycles), the fact from their games (accounts: from
 * the server; demo leads: their public games, fetched when `lookUp` runs or
 * `autoLookUp` is set), and the admin's own edits. `variant` is what gets
 * stored with the send; an edited message is recorded as `<id>+edited`.
 */
export function useOutreachDraft(lead: OutreachLead, segment: OutreachSegment, autoLookUp = false) {
  // In the Contacted tab the original segment isn't returned; the
  // "never trained" copy is the generic one for anyone with an account.
  const msgSegment: OutreachSegment =
    segment === 'contacted' ? (lead.signedUp ? 'synced_never_trained' : 'demo_only') : segment;
  const canLookUp =
    msgSegment === 'demo_only' && (lead.platform === 'lichess' || lead.platform === 'chesscom') && !!lead.username;
  const [lookUpAsked, setLookUpAsked] = useState(false);
  const factQuery = useLeadOpeningFact(lead, canLookUp && (autoLookUp || lookUpAsked));
  const fact = lead.fact ?? factQuery.data ?? null;

  const variants = outreachVariants(msgSegment, { username: lead.username, blunders: lead.blunders, fact });
  const [offset, setOffset] = useState(0);
  const variant = variants[(defaultVariantIndex(lead.leadKey, variants.length) + offset) % variants.length];
  const [edited, setEdited] = useState<string | null>(null);

  return {
    text: edited ?? variant.text,
    setText: (t: string) => setEdited(t),
    variantId: edited !== null && edited !== variant.text ? `${variant.id}+edited` : variant.id,
    fact,
    /** Switch to the other wording (drops edits). */
    otherVersion: () => {
      setEdited(null);
      setOffset((o) => o + 1);
    },
    canLookUp: canLookUp && !lead.fact,
    lookUp: () => setLookUpAsked(true),
    lookingUp: factQuery.isFetching,
    /** Looked at their games and found nothing worth saying (or the fetch failed). */
    lookedUpNothing: factQuery.isFetched && !factQuery.data,
    lookUpFailed: factQuery.isError,
  };
}
