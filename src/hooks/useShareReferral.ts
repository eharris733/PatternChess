import { useAuth } from '../auth/useAuth';
import { useSupporter } from './useSupporter';

/** Positions a referred friend trains before the referrer is rewarded (server: REFERRAL_REWARD_POSITIONS). */
export const REFERRAL_REWARD_POSITIONS = 20;

/**
 * The invite code a share link should carry, and whether to tell the sharer
 * what it earns them. Guests carry no code (their account is temporary), and
 * a paying subscriber already has the perks, so the reward line is hidden.
 */
export function useShareReferral(): { code: string | null; showReward: boolean } {
  const { user, profile } = useAuth();
  const { status } = useSupporter();
  const code = user && !user.isGuest ? (profile?.referralCode ?? null) : null;
  return { code, showReward: !!code && !status?.subscribed };
}
