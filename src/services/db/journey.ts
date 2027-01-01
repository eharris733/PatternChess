import { rpc } from '../../lib/api';
import type { GoldReason } from '../../lib/gold';
import type { PerkKind, Slot } from '../../lib/equipment';
import type { Prize } from '../../lib/journey';

export interface JourneyMapState {
  id: 'hamlet' | 'village' | 'city' | 'kingdom';
  open: boolean;
  /** The square the knight stands on. */
  at: string;
  claimed: string[];
}

export interface OwnedItem {
  id: string;
  level: number;
  equipped: boolean;
}

/** The knight's journey as the server sees it (journey.state and every write). */
export interface JourneyState {
  gold: number;
  baron: boolean;
  currentMap: JourneyMapState['id'];
  maps: JourneyMapState[];
  items: OwnedItem[];
  hammers: number;
  introAt: string | null;
  /** Slots whose item the knight's picture leaves off (still worn, perk still counts). */
  hiddenSlots: Slot[];
  /** No square claimed yet: the next jump is free. */
  firstJump: boolean;
  /** Estate rent per training day, with the cloak perk. */
  rentPerDay: number;
  rentThrough: string | null;
  perks: Record<PerkKind, number>;
}

export interface JourneyRead extends JourneyState {
  /** What this read paid (the Baron welcome purse). */
  paid: Array<{ reason: GoldReason; amount: number }>;
}

export interface JumpResult extends JourneyState {
  travel: boolean;
  prize: Prize | null;
  cost: number;
  nextMap?: JourneyMapState['id'] | null;
}

const norm = <T extends JourneyState>(s: T): T => ({
  ...s,
  gold: Number(s.gold ?? 0),
  items: Array.isArray(s.items) ? s.items : [],
  maps: Array.isArray(s.maps) ? s.maps : [],
  hammers: Number(s.hammers ?? 0),
  hiddenSlots: Array.isArray(s.hiddenSlots) ? s.hiddenSlots : [],
  rentPerDay: Number(s.rentPerDay ?? 0),
});

export async function getJourneyState(): Promise<JourneyRead> {
  const s = await rpc<JourneyRead>('journey.state');
  return { ...norm(s), paid: Array.isArray(s?.paid) ? s.paid : [] };
}

export async function journeyJump(map: string, square: string): Promise<JumpResult> {
  return norm(await rpc<JumpResult>('journey.jump', { map, square }));
}

export async function equipItem(itemId: string): Promise<JourneyState> {
  return norm(await rpc<JourneyState>('armory.equip', { itemId }));
}

export async function unequipSlot(slot: Slot): Promise<JourneyState> {
  return norm(await rpc<JourneyState>('armory.unequip', { slot }));
}

/** Shows or hides a slot's item on the knight (armory.setHidden); it stays worn either way. */
export async function setSlotHidden(slot: Slot, hidden: boolean): Promise<JourneyState> {
  return norm(await rpc<JourneyState>('armory.setHidden', { slot, hidden }));
}

export async function upgradeItem(itemId: string, hammer: boolean): Promise<JourneyState> {
  return norm(await rpc<JourneyState>('armory.upgrade', { itemId, hammer }));
}

/** Estate rent for `localDate` (0 unless the player trained that day and rent is owed). */
export async function collectRent(localDate: string): Promise<number> {
  const r = await rpc<{ gold: number }>('journey.collectRent', { localDate });
  return Number(r?.gold ?? 0);
}

export async function markJourneyIntroDone(): Promise<void> {
  await rpc('journey.introDone');
}

/** The worn items the player's knight shows (armory.look): the sidebar and profile busts. */
export async function getArmoryLook(): Promise<string[]> {
  const r = await rpc<{ shown?: unknown }>('armory.look');
  return Array.isArray(r?.shown) ? r.shown.filter((x): x is string => typeof x === 'string') : [];
}
