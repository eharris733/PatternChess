import { useEffect, useMemo, useState } from 'react';
import { useNewArmoryItems } from '../../hooks/useNewArmoryItems';
import clsx from 'clsx';
import { RARITIES, RARITY_COLOR } from '../../lib/armoryArt';
import { ITEMS, LEVEL_NUMERAL, MAX_LEVEL, SLOTS, itemById, levelsOf, nextLookLevel, perkValue, shownItemIds, upgradeCost, type PerkKind, type Slot } from '../../lib/equipment';
import type { JourneyState, OwnedItem } from '../../services/supabaseService';
import { CoinIcon } from '../icons/CoinIcon';
import { ItemIcon, PixelKnight, PrizeIcon } from './pixels';
import { useJourneyWords } from './labels';
import { CustomizeLookDialog } from '../knight/CustomizeLookDialog';
import type { MessageKey } from '../../i18n/i18n';

interface Props {
  state: JourneyState;
  busy: boolean;
  onEquip: (itemId: string, el: HTMLElement | null) => void;
  onUnequip: (slot: Slot) => void;
  onUpgrade: (itemId: string, hammer: boolean, el: HTMLElement | null) => void;
  onHide: (slot: Slot, hidden: boolean) => void;
}

/** The knight's sides in the mockup: helm, armour, cloak, boots left; weapon, shield, aura, banner right. */
const LEFT: readonly Slot[] = ['helm', 'armour', 'cloak', 'boots'];
const RIGHT: readonly Slot[] = ['weapon', 'shield', 'aura', 'banner'];
/** The picture on each slot filter button. */
const SLOT_FILTER_ICON: Record<Slot, string> = {
  helm: 'kettle-hat',
  armour: 'hauberk',
  weapon: 'arming-sword',
  shield: 'rook-iron-shield',
  cloak: 'royal-cloak',
  boots: 'riding-boots',
  aura: 'embers',
  banner: 'board-banner',
};
const PERK_ORDER: readonly PerkKind[] = ['positions', 'openings', 'endgames', 'mastery', 'all', 'rent', 'jumps'];

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
      {open ? (
        <>
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </>
      ) : (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 5.1A10.8 10.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
        </>
      )}
    </svg>
  );
}

/**
 * The armory (mockup Armory): "Your knight" with its eight slots around it,
 * each showing what's worn, its level and an eye that hides it on the picture
 * (the perk still counts), the totals the gear adds; beside it every item the
 * player owns by slot, a detail card for the picked one (its perk, what it
 * replaces, Equip and the blacksmith) and the collection count.
 */
export function ArmoryPanel({ state, busy, onEquip, onUnequip, onUpgrade, onHide }: Props) {
  const { t, itemPerk } = useJourneyWords();
  // Opening the armory is seeing what's in it: the dashboard's "New in your armory" notice clears.
  const { markSeen } = useNewArmoryItems();
  useEffect(() => markSeen(), [markSeen]);
  const [slot, setSlot] = useState<Slot | 'all'>('all');
  const [picked, setPicked] = useState<string | null>(null);
  const [lookOpen, setLookOpen] = useState(false);
  const hidden = state.hiddenSlots ?? [];
  const ownedBy = useMemo(() => new Map(state.items.map((o) => [o.id, o] as const)), [state.items]);
  const wornBySlot = useMemo(() => {
    const m = new Map<Slot, OwnedItem>();
    for (const o of state.items) if (o.equipped) m.set(itemById(o.id)!.slot, o);
    return m;
  }, [state.items]);
  const owned = useMemo(
    () =>
      state.items
        .map((o) => ({ o, item: itemById(o.id)! }))
        .filter(({ item }) => slot === 'all' || item.slot === slot)
        .sort((a, b) => SLOTS.indexOf(a.item.slot) - SLOTS.indexOf(b.item.slot) || RARITIES.indexOf(a.item.rarity) - RARITIES.indexOf(b.item.rarity)),
    [state.items, slot],
  );
  const selId = picked && ownedBy.has(picked) ? picked : (owned[0]?.item.id ?? null);
  const sel = selId ? { o: ownedBy.get(selId)!, item: itemById(selId)! } : null;
  const shown = shownItemIds(state.items, hidden);
  const levels = useMemo(() => levelsOf(state.items), [state.items]);
  const chips = PERK_ORDER.filter((k) => (state.perks?.[k] ?? 0) > 0);
  // The best owned item in a slot nothing is worn in: what "Equip your Cudgel" offers.
  const unworn = useMemo(() => {
    const free = state.items
      .filter((o) => !o.equipped && !wornBySlot.has(itemById(o.id)!.slot))
      .map((o) => itemById(o.id)!)
      .sort((x, y) => RARITIES.indexOf(y.rarity) - RARITIES.indexOf(x.rarity));
    return free[0] ?? null;
  }, [state.items, wornBySlot]);

  const slotBox = (s: Slot) => {
    const w = wornBySlot.get(s);
    const item = w ? itemById(w.id) : null;
    const off = hidden.includes(s);
    const label = t(`slot.${s}` as MessageKey);
    return (
      <div key={s} className="flex w-[4.5rem] flex-col items-center gap-1" data-testid={`armory-slot-${s}`} data-item={item?.id ?? ''} data-hidden={off ? 'true' : 'false'}>
        <div className="relative h-[4.5rem] w-[4.5rem]">
          <button
            type="button"
            onClick={() => item && setPicked(item.id)}
            disabled={!item}
            aria-label={item ? `${label}: ${item.name}` : `${label}: ${t('armory.empty')}`}
            className={clsx('flex h-full w-full items-center justify-center border-[3px] bg-white', !item && 'border-dashed', item && selId === item.id && 'outline outline-2 outline-offset-2 outline-text-primary')}
            style={{ borderColor: item ? RARITY_COLOR[item.rarity] : 'rgb(var(--text-primary) / 0.4)' }}
          >
            {item ? (
              <ItemIcon itemId={item.id} level={w!.level} className={clsx('h-12 w-12', off && 'opacity-40')} />
            ) : (
              <span className="font-mono text-[10px] font-bold uppercase text-[#1C1612]">{t('armory.empty')}</span>
            )}
          </button>
          {item && (
            <span className="pointer-events-none absolute bottom-0.5 right-1 font-mono text-[11px] font-bold leading-none text-[#1C1612]">{LEVEL_NUMERAL[w!.level]}</span>
          )}
          {item && (
            <button
              type="button"
              onClick={() => onHide(s, !off)}
              disabled={busy}
              aria-label={off ? t('armory.show', { slot: label }) : t('armory.hide', { slot: label })}
              aria-pressed={!off}
              className={clsx('absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center border-2 border-text-primary text-[#1C1612]', off ? 'bg-[#EEEEE8]' : 'bg-white')}
              data-testid={`armory-eye-${s}`}
            >
              <EyeIcon open={!off} />
            </button>
          )}
        </div>
        <span className="max-w-full truncate font-mono text-[10px] font-bold uppercase text-text-primary">{label}</span>
      </div>
    );
  };

  const selWorn = sel ? wornBySlot.get(sel.item.slot) : undefined;
  const replaced = sel && selWorn && selWorn.id !== sel.item.id ? { item: itemById(selWorn.id)!, level: selWorn.level } : null;
  const cost = sel ? upgradeCost(sel.item.rarity, sel.o.level) : null;
  const maxed = !sel || sel.o.level >= MAX_LEVEL || cost == null;

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-6" data-testid="armory">
      <section className="card flex min-w-0 flex-col gap-4 !p-4 sm:!p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className="heading-md whitespace-nowrap">{t('armory.yourKnight')}</h2>
            <span className="truncate font-mono text-xs text-text-primary">{t('armory.hiddenKeeps')}</span>
          </div>
          {/* The face lives here with the gear (2026-12-30): the profile links to it. */}
          <button type="button" className="btn-outline h-9 shrink-0 whitespace-nowrap px-3 text-xs" onClick={() => setLookOpen(true)} data-testid="armory-customize-look">
            {t('armory.customizeLook')}
          </button>
        </div>
        {lookOpen && <CustomizeLookDialog onClose={() => setLookOpen(false)} />}
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)_4.5rem] items-center gap-2 sm:gap-4">
          <div className="flex flex-col gap-2">{LEFT.map(slotBox)}</div>
          <div className="mx-auto aspect-square w-full max-w-[22rem] border-2 border-text-primary bg-[#EEF2DA]" data-armory-portrait="">
            <PixelKnight equipped={shown} levels={levels} className="h-full w-full" title={t('armory.wearing')} />
          </div>
          <div className="flex flex-col gap-2">{RIGHT.map(slotBox)}</div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="label">{t('armory.adds')}</span>
          {chips.length === 0 ? (
            unworn ? (
              // Gear owned but not worn (audit 4.4): say so, and equip it in one press.
              <div className="flex flex-wrap items-center gap-2" data-testid="armory-equip-nudge">
                <span className="text-sm text-text-primary">{t('armory.equipNudge', { item: unworn.name, perk: itemPerk(unworn) })}</span>
                <button type="button" className="btn-primary !h-9 !px-3 !text-xs" disabled={busy} onClick={(e) => onEquip(unworn.id, e.currentTarget)} data-testid="armory-equip-nudge-btn">
                  {t('armory.equipItem', { item: unworn.name })}
                </button>
              </div>
            ) : (
              <span className="text-sm text-text-primary">{t('journey.perks.none')}</span>
            )
          ) : (
            <div className="flex flex-wrap gap-2" data-testid="armory-adds">
              {chips.map((k) => (
                <span key={k} className="whitespace-nowrap border-2 border-text-primary bg-surface px-2 py-1 font-mono text-xs font-bold tabular-nums text-text-primary">
                  {t(`armory.chip.${k}` as MessageKey, { value: state.perks[k] })}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="flex min-w-0 flex-col gap-3.5 lg:max-h-[calc(100dvh-10rem)]">
        <div className="grid shrink-0 grid-cols-9 gap-1.5" role="group" aria-label={t('armory.owned')}>
          {(['all', ...SLOTS] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={slot === s}
              aria-label={s === 'all' ? t('armory.allGear') : t(`slot.${s}` as MessageKey)}
              onClick={() => setSlot(s)}
              className={clsx('flex aspect-square max-h-11 items-center justify-center border-2 border-text-primary', slot === s ? 'bg-text-primary text-bg' : 'bg-white text-[#1C1612] hover:bg-accent/10')}
              data-testid={`armory-filter-${s}`}
            >
              {s === 'all' ? <span className="font-mono text-[11px] font-bold uppercase">{t('armory.all')}</span> : <ItemIcon itemId={SLOT_FILTER_ICON[s]} className="h-[62%] w-[62%]" />}
            </button>
          ))}
        </div>

        {owned.length === 0 ? (
          <p className="card text-text-primary">{t('armory.none')}</p>
        ) : (
          <ul className="grid min-h-0 shrink grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-2 overflow-y-auto p-1" data-testid="armory-grid">
            {owned.map(({ o, item }) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setPicked(item.id)}
                  aria-label={item.name}
                  aria-pressed={selId === item.id}
                  className={clsx(
                    'relative flex aspect-square w-full items-center justify-center border-[3px]',
                    selId === item.id ? 'bg-gold-light/30 outline outline-[3px] outline-offset-2 outline-text-primary' : 'bg-white',
                  )}
                  style={{ borderColor: RARITY_COLOR[item.rarity] }}
                  data-testid={`armory-item-${item.id}`}
                  data-worn={o.equipped ? 'true' : 'false'}
                >
                  <ItemIcon itemId={item.id} level={o.level} className="h-[72%] w-[72%]" />
                  {o.equipped && <span className="absolute left-0.5 top-0 font-mono text-[10px] font-bold uppercase leading-tight text-[#1C1612]">{t('armory.on')}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}

        {sel && (
          <div className="card flex shrink-0 flex-col gap-3 !p-4" data-testid="armory-detail" data-item={sel.item.id}>
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-[4.5rem] w-[4.5rem] shrink-0 items-center justify-center border-[3px] bg-white" style={{ borderColor: RARITY_COLOR[sel.item.rarity] }}>
                <ItemIcon itemId={sel.item.id} level={sel.o.level} className="h-14 w-14" />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-lg font-bold text-text-primary">
                  {sel.item.name} <span className="font-mono text-base">{LEVEL_NUMERAL[sel.o.level]}</span>
                </span>
                <span className="truncate font-mono text-xs font-bold uppercase" style={{ color: RARITY_COLOR[sel.item.rarity] }}>
                  {t('armory.raritySlot', { rarity: t(`rarity.${sel.item.rarity}` as MessageKey), slot: t(`slot.${sel.item.slot}` as MessageKey) })}
                </span>
                <span className="truncate text-sm text-text-primary">{itemPerk(sel.item, sel.o.level)}</span>
                {replaced ? (
                  <span className="truncate text-[13px] text-text-primary" data-testid="armory-replaces">
                    <span className="hidden sm:inline">{t('armory.replaces', { name: replaced.item.name, perk: itemPerk(replaced.item, replaced.level) })}</span>
                    <span className="sm:hidden">
                      {t('armory.replaces', { name: replaced.item.name, perk: t(`armory.chip.${replaced.item.perk}` as MessageKey, { value: perkValue(replaced.item.perk, replaced.item.rarity, replaced.level) }) })}
                    </span>
                  </span>
                ) : (
                  !maxed && <span className="truncate text-[13px] text-text-primary">{t('armory.nextLevel', { perk: itemPerk(sel.item, sel.o.level + 1) })}</span>
                )}
                {nextLookLevel(sel.item, sel.o.level) != null && (
                  // Upgrades change the look every third level (walkthrough P10).
                  <span className="truncate text-[13px] text-text-primary" data-testid="armory-next-look">
                    {t('armory.nextLook', { level: LEVEL_NUMERAL[nextLookLevel(sel.item, sel.o.level)!] })}
                  </span>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              {sel.o.equipped ? (
                <button type="button" className="btn-outline !h-10 shrink-0 !px-4 !text-xs sm:flex-1" disabled={busy} onClick={() => onUnequip(sel.item.slot)} data-testid={`armory-wear-${sel.item.id}`}>
                  {t('armory.takeOff')}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary !h-10 shrink-0 !bg-text-primary !px-4 !text-xs sm:flex-1"
                  disabled={busy}
                  onClick={(e) => onEquip(sel.item.id, e.currentTarget)}
                  data-testid={`armory-wear-${sel.item.id}`}
                >
                  {t('armory.equip')}
                </button>
              )}
              {maxed ? (
                <span className="inline-flex h-10 min-w-0 flex-1 items-center justify-center font-mono text-xs uppercase text-text-primary">{t('armory.maxLevel')}</span>
              ) : (
                <>
                  <button
                    type="button"
                    className="btn-outline !h-10 min-w-0 flex-1 gap-1.5 !px-2 !text-xs"
                    disabled={busy || state.gold < cost!}
                    onClick={(e) => onUpgrade(sel.item.id, false, e.currentTarget)}
                    aria-label={t('armory.upgrade', { cost: cost! })}
                    data-testid={`armory-upgrade-${sel.item.id}`}
                  >
                    <span className="truncate">{t('armory.upgradeShort')}</span>
                    <CoinIcon className="h-3.5 w-3.5 shrink-0" />
                    <span className="tabular-nums">{cost}</span>
                  </button>
                  {state.hammers > 0 && (
                    <button
                      type="button"
                      className="btn-outline !h-10 shrink-0 gap-1.5 !px-3 !text-xs sm:flex-1"
                      disabled={busy}
                      onClick={(e) => onUpgrade(sel.item.id, true, e.currentTarget)}
                      aria-label={t('armory.upgradeHammer')}
                      data-testid={`armory-hammer-${sel.item.id}`}
                    >
                      <PrizeIcon prize={{ type: 'hammer' }} className="h-4 w-4 shrink-0" />
                      <span className="truncate">{t('armory.hammerBtn')}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-3" data-testid="armory-collection">
          <span className="whitespace-nowrap text-sm font-semibold text-text-primary">{t('armory.collection')}</span>
          <div className="h-3 flex-1 border-2 border-text-primary bg-surface" aria-hidden="true">
            <div className="h-full bg-gold-dark" style={{ width: `${Math.round((state.items.length / ITEMS.length) * 100)}%` }} />
          </div>
          <span className="whitespace-nowrap font-mono text-[13px] font-bold tabular-nums text-text-primary">
            {t('armory.collectionOf', { n: state.items.length, total: ITEMS.length })}
          </span>
        </div>
      </section>
    </div>
  );
}
