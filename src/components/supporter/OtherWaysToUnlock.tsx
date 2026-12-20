import { useState } from 'react';
import { useAuth } from '../../auth/useAuth';
import { useInvite } from '../../hooks/useInvite';
import { useT } from '../../i18n/useT';
import { track } from '../../lib/analytics';
import { ShareIcon } from '../icons/ShareIcon';

/**
 * The free way to Supporter, on the paywall (2026-12-20 feedback: players
 * didn't know an invite earns it). Folded behind one small button. The reward
 * is functions/_shared/supporterGrants.ts: 3 months per friend who trains 20
 * positions, a month for the friend.
 */
export function OtherWaysToUnlock() {
  const t = useT();
  const { profile, user } = useAuth();
  const [open, setOpen] = useState(false);
  const { canShare, copied, copy, share } = useInvite('PatternChess', t('otherWays.message'));
  if (!profile?.referralCode || user?.isGuest) return null;

  if (!open) {
    return (
      <button
        type="button"
        className="self-center text-sm text-text-primary underline underline-offset-2 min-h-9"
        onClick={() => {
          track('other_ways_opened', {});
          setOpen(true);
        }}
        data-testid="other-ways"
      >
        {t('otherWays.open')}
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-2 border-2 border-text-primary/20 p-3" data-testid="other-ways-invite">
      <p className="text-sm text-text-primary">{t('otherWays.invite')}</p>
      <button type="button" className="btn-outline inline-flex items-center justify-center gap-2" onClick={() => void (canShare ? share() : copy())} data-testid="other-ways-share">
        <ShareIcon className="h-4 w-4" />
        {copied ? t('otherWays.copied') : t(canShare ? 'otherWays.share' : 'otherWays.copy')}
      </button>
    </div>
  );
}
