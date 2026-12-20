import { useState } from 'react';
import { useAuth } from '../auth/useAuth';
import { inviteUrl } from '../lib/referral';
import { recordShare } from '../share/recordShare';
import { copyText, shareLink } from '../share/shareFile';

/** Sharing the player's invite link: the system share sheet where there is one, else a copy. */
export function useInvite(title: string, text: string) {
  const { profile, refreshProfile } = useAuth();
  const [copied, setCopied] = useState(false);
  const url = inviteUrl(profile?.referralCode);
  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

  const copy = async () => {
    if (!(await copyText(`${text} ${url}`))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 3000);
    recordShare(!!profile, refreshProfile);
  };
  const share = async () => {
    const outcome = await shareLink({ title, text, url });
    if (outcome === 'shared') recordShare(!!profile, refreshProfile);
    else if (outcome === null) await copy();
  };
  return { url, canShare, copied, copy, share };
}
