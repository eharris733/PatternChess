import type { CommitmentLevel } from './dailyGoal';

/**
 * The knight each daily plan shows (walkthrough P2, 2027-01-01): the names
 * stay, and a bigger plan pictures a better-armed knight, from a peasant's
 * cudgel to full plate. Pictures only: choosing a plan gives no gear.
 */
export const PLAN_KNIGHT: Record<CommitmentLevel, readonly string[]> = {
  casual: ['patched-tunic', 'cudgel'],
  regular: ['kettle-hat', 'leather-jerkin', 'buckler', 'hedge-spear', 'worn-boots'],
  serious: ['great-helm', 'hauberk', 'rook-iron-shield', 'arming-sword', 'iron-sabatons', 'hunter-cloak'],
  obsessed: ['champions-helm', 'kingsguard-plate', 'kings-tower', 'flameblade', 'gilded-sabatons', 'royal-cloak', 'radiance'],
  custom: ['mail-coif', 'gambeson', 'sellsword-shield', 'iron-mace', 'riding-boots'],
};
