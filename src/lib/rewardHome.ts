import type { RewardItem } from './rewards';

/**
 * Where a reward is kept after "Use it now" (walkthrough P13, 2027-01-02):
 * boards, pieces, themes and avatar parts live in Settings under Look, gear
 * in the armory, a title with your flair. Null for a streak freeze (spent by
 * itself). English like the story screens.
 */
export function rewardHome(item: RewardItem): { text: string; href: string; link: string } | null {
  switch (item.kind) {
    case 'gear':
      return { text: 'Saved in your armory.', href: '/journey?tab=armory', link: 'Open the armory' };
    case 'theme':
    case 'pieceSet':
    case 'board':
    case 'avatar':
      return { text: 'Saved in Settings, under Look. Switch back any time.', href: '/profile#look', link: 'Open Look' };
    case 'flair':
      return { text: 'Saved with your flair on your profile.', href: '/profile', link: 'Open your profile' };
    default:
      return null;
  }
}
