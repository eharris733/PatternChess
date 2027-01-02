import { useEffect, useRef, type ReactNode } from 'react';
import { RARITY_COLOR } from '../../lib/armoryArt';
import { itemById } from '../../lib/equipment';
import type { Prize } from '../../lib/journey';
import { PixelKnight, PrizeIcon } from './pixels';
import { useMyLook } from '../../hooks/useMyLook';
import { usePricedJourneyWords } from './labels';
import type { MessageKey } from '../../i18n/i18n';

/** The dialog shell the reveal and the crown sheet share: pops in, Escape closes. */
function Shell({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-text-primary/50 p-4" role="dialog" aria-modal="true" aria-label={title} data-testid={testId} onClick={onClose}>
      <div ref={ref} className="card jr-pop flex w-full max-w-sm flex-col items-center gap-2 text-center" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function BigIcon({ prize, glow }: { prize: Prize; glow: boolean }) {
  const r = prize.type === 'item' ? RARITY_COLOR[itemById(prize.id)?.rarity ?? 'common'] : '#1C1612';
  return (
    <div className={glow ? 'jr-glow mb-2 h-32 w-32 border-[3px] bg-white p-3' : 'mb-2 h-32 w-32 border-[3px] bg-white p-3'} style={{ borderColor: r, ['--r' as string]: r }}>
      <PrizeIcon prize={prize} className="h-full w-full" />
    </div>
  );
}

export type RevealAction = 'equip' | 'keep' | 'collect' | 'gate' | 'stay';

/** What a claimed square held, revealed with its rarity glow. */
export function PrizeReveal({
  prize,
  mapId,
  wornInSlot,
  onAction,
}: {
  prize: Prize;
  mapId: string;
  /** The item this one would replace, if any. */
  wornInSlot: string | null;
  onAction: (a: RevealAction, button: HTMLElement | null) => void;
}) {
  const { t, prizeLabel, prizeSub, itemPerk } = usePricedJourneyWords();
  const title = prizeLabel(prize, mapId);
  const item = prize.type === 'item' ? itemById(prize.id) : null;
  const cur = wornInSlot ? itemById(wornInSlot) : null;
  const act = (a: RevealAction) => (e: React.MouseEvent<HTMLButtonElement>) => onAction(a, e.currentTarget);
  return (
    <Shell title={title} onClose={() => onAction(prize.type === 'gate' ? 'stay' : prize.type === 'item' ? 'keep' : 'collect', null)} testId="journey-reveal">
      <BigIcon prize={prize} glow />
      <h3 className="heading-md">{title}</h3>
      {item && (
        <span className="px-1.5 py-1 font-mono text-[11px] font-bold uppercase leading-none text-white" style={{ background: RARITY_COLOR[item.rarity] }}>
          {t(`rarity.${item.rarity}` as MessageKey)}
        </span>
      )}
      <p className="font-semibold text-text-primary">{prizeSub(prize)}</p>
      {item && cur && cur.id !== item.id && <p className="text-sm text-text-primary">{t('reveal.replaces', { name: cur.name, perk: itemPerk(cur) })}</p>}
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        {prize.type === 'item' ? (
          <>
            <button type="button" className="btn-primary" onClick={act('equip')} data-testid="reveal-equip">
              {t('reveal.equip')}
            </button>
            <button type="button" className="btn-outline" onClick={act('keep')} data-testid="reveal-keep">
              {t('reveal.keep')}
            </button>
          </>
        ) : prize.type === 'gate' ? (
          <>
            <button type="button" className="btn-primary" onClick={act('gate')} data-testid="reveal-gate">
              {prizeLabel(prize, mapId)}
            </button>
            <button type="button" className="btn-outline" onClick={act('stay')}>
              {t('reveal.stay')}
            </button>
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={act('collect')} data-testid="reveal-collect">
            {t('reveal.collect')}
          </button>
        )}
      </div>
    </Shell>
  );
}

/** A crown square, for a player who isn't a Baron. */
export function CrownSheet({ prize, mapId, onBecome, onClose }: { prize: Prize; mapId: string; onBecome: () => void; onClose: () => void }) {
  const { t, prizeLabel, prizeSub } = usePricedJourneyWords();
  const item = prize.type === 'item' ? itemById(prize.id) : null;
  const what = item ? `${item.name} (${t(`rarity.${item.rarity}` as MessageKey)}, ${prizeSub(prize)})` : prizeLabel(prize, mapId);
  // Crown gear on your own knight (audit 4.3): what you'd look like, not a bare icon.
  const look = useMyLook().data ?? [];
  const tryOn = item ? [...look.filter((id) => itemById(id)?.slot !== item.slot), item.id] : null;
  return (
    <Shell title={t('crown.title')} onClose={onClose} testId="journey-crown">
      {tryOn ? (
        <div className="flex items-end justify-center gap-3" data-testid="crown-try-on">
          <PixelKnight equipped={tryOn} className="h-36 w-36 border-2 border-gold-dark" title={t('crown.tryOn', { item: item!.name })} />
          <BigIcon prize={prize} glow={false} />
        </div>
      ) : (
        <BigIcon prize={prize} glow={false} />
      )}
      <h3 className="heading-md">{t('crown.title')}</h3>
      <p className="text-text-primary">{t('crown.body', { prize: what })}</p>
      <p className="text-text-primary">{t('crown.double')}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-primary" onClick={onBecome} data-testid="crown-become">
          {t('crown.become')}
        </button>
        <button type="button" className="btn-outline" onClick={onClose}>
          {t('crown.notNow')}
        </button>
      </div>
    </Shell>
  );
}
