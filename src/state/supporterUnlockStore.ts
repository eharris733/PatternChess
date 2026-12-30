import { create } from 'zustand';
import type { QuotaKind } from '../lib/dailyLimit';
import type { AvatarParts } from '../lib/avatar';

/**
 * The "Unlock with Supporter" sheet (SupporterUnlockHost, mounted once in
 * AppShell). Anything locked behind Supporter — a theme, piece set, avatar
 * item, flair, a goal past 20 — opens it with `openSupporterUnlock({ item })`
 * instead of a dead disabled button. A free player's daily limit opens the
 * same sheet as "Today's blunders: done" with a countdown (`openDailyLimit`).
 */
export interface SupporterUnlockRequest {
  /** What the player tried to use, e.g. "Walnut theme" or "a 30-blunder plan". */
  item: string;
  /** Set when it's an armory item (src/lib/equipment.ts): the sheet shows the player's knight wearing it. */
  itemId?: string | null;
  /** Set when it's a face option (skin, hair…): the sheet's knight wears it over the player's own face. */
  face?: Partial<AvatarParts> | null;
  /** Set when it's a flair title: the sheet's gold name row carries it. */
  flair?: string | null;
  /** How they could earn it without paying ("Unlocks at 100 positions trained"), if they can. */
  earnHint?: string | null;
  /** Set when a daily limit is what's locked: which one, and when it resets. */
  limit?: DailyLimitInfo | null;
}

export interface DailyLimitInfo {
  kind: QuotaKind;
  /** Today's limit for that kind (the count the copy names). */
  limit: number;
  /** Epoch ms of the reset (next local midnight). */
  resetsAt: number;
}

interface SupporterUnlockState {
  request: SupporterUnlockRequest | null;
  open: (r: SupporterUnlockRequest) => void;
  close: () => void;
}

export const useSupporterUnlockStore = create<SupporterUnlockState>((set) => ({
  request: null,
  open: (request) => set({ request }),
  close: () => set({ request: null }),
}));

export function openSupporterUnlock(r: SupporterUnlockRequest): void {
  useSupporterUnlockStore.getState().open(r);
}

/** "You've trained your 10 positions for today" + the countdown + Supporter. */
export function openDailyLimit(limit: DailyLimitInfo): void {
  useSupporterUnlockStore.getState().open({ item: '', limit });
}
