import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { RARITIES, RARITY_COLOR } from '../../lib/armoryArt';
import { LEVEL_NUMERAL, MAX_LEVEL, SLOTS, itemById, upgradeCost, type Slot } from '../../lib/equipment';
import type { JourneyState } from '../../services/supabaseService';
import { ItemIcon, PixelKnight } from './pixels';
import { useJourneyWords } from './labels';
import type { MessageKey } from '../../i18n/i18n';

interface Props {
  state: JourneyState;
  busy: boolean;
  onEquip: (itemId: string, el: HTMLElement | null) => void;
  onUnequip: (slot: Slot) => void;
  onUpgrade: (itemId: string, hammer: boolean, el: HTMLElement | null) => void;
}

/**
 * The armory: the knight in what it wears, one row per slot, and every item
 * the player owns with its perk, its blacksmith level and the next level's
 * perk. Wearing and upgrading go through the server (armory.* RPCs).
 */
export function ArmoryPanel({ state, busy, onEquip, onUnequip, onUpgrade }: Props) {
  const { t, itemPerk } = useJourneyWords();
  const [slot, setSlot] = useState<Slot | 'all'>('all');
  const worn = state.items.filter((i) => i.equipped);
  const wornBySlot = new Map(worn.map((i) => [itemById(i.id)!.slot, i] as const));
  const owned = useMemo(
    () =>
      state.items
        .map((o) => ({ o, item: itemById(o.id)! }))
        .filter(({ item }) => slot === 'all' || item.slot === slot)
        .sort((a, b) => RARITIES.indexOf(b.item.rarity) - RARITIES.indexOf(a.item.rarity) || SLOTS.indexOf(a.item.slot) - SLOTS.indexOf(b.item.slot)),
    [state.items, slot],
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)]" data-testid="armory">
      <section className="card flex flex-col gap-3 !p-4">
        <div className="mx-auto h-48 w-48 border-2 border-text-primary bg-[#EFE4C8]" data-armory-portrait="">
          <PixelKnight equipped={worn.map((i) => i.id)} className="h-full w-full" title={t('armory.wearing')} />
        </div>
        <h2 className="label">{t('armory.wearing')}</h2>
        <ul className="flex flex-col gap-1.5">
          {SLOTS.map((s) => {
            const w = wornBySlot.get(s);
            const item = w ? itemById(w.id) : null;
            return (
              <li key={s} className="flex items-center gap-2 border-2 border-text-primary/20 bg-surface p-1.5" data-testid={`armory-slot-${s}`}>
                <div className="h-9 w-9 shrink-0 border-2 p-0.5" style={{ borderColor: item ? RARITY_COLOR[item.rarity] : 'rgb(var(--text-primary) / 0.2)' }}>
                  {item && <ItemIcon itemId={item.id} className="h-full w-full" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-text-primary">{t(`slot.${s}` as MessageKey)}</div>
                  <div className="truncate text-xs text-text-primary">{item ? `${item.name} ${LEVEL_NUMERAL[w!.level]}` : t('armory.empty')}</div>
                </div>
                {item && (
                  <button type="button" className="btn-ghost !h-8 !px-2" disabled={busy} onClick={() => onUnequip(s)}>
                    {t('armory.takeOff')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="label">{t('armory.owned')}</h2>
        <div className="flex flex-wrap gap-1.5" role="group">
          {(['all', ...SLOTS] as const).map((s) => (
            <button key={s} type="button" className="pill" aria-pressed={slot === s} onClick={() => setSlot(s)}>
              {s === 'all' ? t('armory.all') : t(`slot.${s}` as MessageKey)}
            </button>
          ))}
        </div>
        {owned.length === 0 ? (
          <p className="card text-text-primary">{t('armory.none')}</p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {owned.map(({ o, item }) => {
              const cost = upgradeCost(item.rarity, o.level);
              const maxed = o.level >= MAX_LEVEL || cost == null;
              return (
                <li
                  key={item.id}
                  className={clsx('relative flex flex-col gap-2 border-2 bg-surface p-2.5', o.equipped && 'shadow-card')}
                  style={{ borderColor: RARITY_COLOR[item.rarity] }}
                  data-testid={`armory-item-${item.id}`}
                >
                  <div className="flex items-start gap-2">
                    <div className="h-12 w-12 shrink-0">
                      <ItemIcon itemId={item.id} className="h-full w-full" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold leading-tight text-text-primary">
                        {item.name} <span className="font-mono">{LEVEL_NUMERAL[o.level]}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-text-primary">
                        <span className="px-1 py-0.5 font-mono text-[10px] font-bold uppercase leading-none text-white" style={{ background: RARITY_COLOR[item.rarity] }}>
                          {t(`rarity.${item.rarity}` as MessageKey)}
                        </span>
                        <span>{t(`slot.${item.slot}` as MessageKey)}</span>
                      </div>
                      <div className="mt-1 text-xs font-semibold text-text-primary">{itemPerk(item, o.level)}</div>
                      {!maxed && <div className="text-xs text-text-primary">{t('armory.nextLevel', { perk: itemPerk(item, o.level + 1) })}</div>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      className={o.equipped ? 'btn-outline !h-9 !px-3 !text-xs' : 'btn-primary !h-9 !px-3 !text-xs'}
                      disabled={busy || o.equipped}
                      onClick={(e) => onEquip(item.id, e.currentTarget)}
                      data-testid={`armory-wear-${item.id}`}
                    >
                      {o.equipped ? t('armory.worn') : t('armory.wear')}
                    </button>
                    {maxed ? (
                      <span className="inline-flex h-9 items-center px-2 font-mono text-xs uppercase">{t('armory.maxLevel')}</span>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn-outline !h-9 !px-3 !text-xs"
                          disabled={busy || state.gold < cost}
                          title={state.gold < cost ? t('armory.short') : undefined}
                          onClick={(e) => onUpgrade(item.id, false, e.currentTarget)}
                          data-testid={`armory-upgrade-${item.id}`}
                        >
                          {t('armory.upgrade', { cost })}
                        </button>
                        {state.hammers > 0 && (
                          <button type="button" className="btn-outline !h-9 !px-3 !text-xs" disabled={busy} onClick={(e) => onUpgrade(item.id, true, e.currentTarget)}>
                            {t('armory.upgradeHammer')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
