import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useAuth } from '../auth/useAuth';
import { useAchievements } from '../hooks/useAchievements';
import { useSupporter } from '../hooks/useSupporter';
import { useNavigate } from 'react-router-dom';
import { evaluateFlairs, FLAIR_TRACK_LABEL, FLAIR_TRACK_ORDER, STORY_UNLOCK_PREFIX } from '../lib/flair';
import { STORY_PATH, unlockHint } from '../lib/rewards';
import { useStoryState } from '../hooks/useStoryState';
import { achievementProgressLabel } from '../lib/achievements';
import { authService } from '../services/authService';
import { FlairBadge } from './FlairBadge';
import { Skeleton } from './Skeleton';
import { CloseIcon } from './icons/CloseIcon';
import { LockIcon } from './icons/LockIcon';
import { useT } from '../i18n/useT';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { useCosmeticShop } from '../hooks/useCosmeticShop';
import { CosmeticBuyBar, ShopPrice } from './shop/ShopPrice';

/**
 * Pick the flair shown next to your name (profile header and leaderboards),
 * in a modal opened from the profile header's badge. Sold titles show their
 * gold price and open a buy bar (src/lib/cosmeticShop.ts); story and Baron
 * titles say where they come from.
 */
export function FlairPickerModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/40 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Choose your flair"
      onClick={onClose}
    >
      <div
        className="card relative max-w-xl w-full max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label="Close"
          className="btn-ghost absolute top-3 right-3 p-1 text-text-primary hover:text-text-primary"
          onClick={onClose}
        >
          <CloseIcon className="h-5 w-5" />
        </button>
        <FlairPickerGrid onClose={onClose} />
      </div>
    </div>
  );
}

function FlairPickerGrid({ onClose }: { onClose?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const story = useStoryState();
  const shop = useCosmeticShop();
  const { profile, refreshProfile } = useAuth();
  const { achievements, isPending } = useAchievements();
  const [selected, setSelected] = useState<string | null>(profile?.flair ?? null);
  const [picked, setPicked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setSelected(profile?.flair ?? null), [profile?.flair]);

  const { status: supporter } = useSupporter();
  const flairs = evaluateFlairs(
    achievements,
    {
      active: !!supporter?.active,
      early: !!supporter?.early,
    },
    story.earned,
    shop.owned,
  );
  const unlockedCount = flairs.filter((f) => f.unlocked).length;
  const pickedFlair = picked ? flairs.find((f) => f.id === picked) ?? null : null;
  const pickedStatus = picked ? shop.status('flair', picked) : null;

  const choose = (id: string | null) => {
    if (!profile || id === selected) return;
    const prev = selected;
    setSelected(id);
    setError(null);
    void authService
      .setFlair(profile.id, id)
      .then(() => refreshProfile())
      .catch((err) => {
        console.warn('[profile] set flair failed', err);
        setSelected(prev);
        setError(t('flair.saveError'));
      });
  };

  return (
    <section className="flex flex-col gap-4" data-testid="flair-picker">
      <header className="flex items-baseline gap-3 pr-10">
        <h2 className="heading-md">{t('flair.title')}</h2>
        <span className="font-mono text-text-primary text-xs tabular-nums">
          {t('flair.unlockedCount', { n: String(unlockedCount), total: String(flairs.length) })}
        </span>
      </header>
      <p className="text-text-primary text-sm">{t('flair.help')}</p>
      {isPending || !shop.ready ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <>
          {FLAIR_TRACK_ORDER.map((track) => (
            <div key={track} className="flex flex-col gap-2">
              <span className="label">{FLAIR_TRACK_LABEL[track]}</span>
              <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {flairs
                  .filter((f) => f.track === track)
                  .map((f) => {
                    const active = selected === f.id;
                    const req = f.requirement;
                    const fromStory = f.unlockedBy.startsWith(STORY_UNLOCK_PREFIX);
                    const storyHint = fromStory ? unlockHint({ kind: 'flair', id: f.id }, () => null) : null;
                    const forSale = f.price != null && !f.unlocked;
                    return (
                      <li key={f.id}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            shop.clearError();
                            if (f.unlocked) {
                              setPicked(null);
                              choose(f.id);
                            } else if (forSale) setPicked(f.id);
                            else if (fromStory) {
                              onClose?.();
                              navigate(STORY_PATH);
                            } else
                              openSupporterUnlock({
                                item: t('supporterUnlock.flair', { name: f.title }),
                                earnHint: null,
                                flair: f.id,
                              });
                          }}
                          data-testid={`flair-option-${f.id}`}
                          data-locked={(!f.unlocked && !forSale) || undefined}
                          data-for-sale={forSale || undefined}
                          className={clsx(
                            'w-full h-full flex flex-col items-start gap-1.5 border-2 p-2 text-left transition-colors',
                            active ? 'border-accent bg-accent/10' : picked === f.id ? 'border-accent' : 'border-text-primary/20',
                            f.unlocked || forSale ? 'hover:border-accent' : 'hover:border-text-primary/60',
                          )}
                        >
                          <span className={clsx('flex items-center gap-1', !f.unlocked && !forSale && 'opacity-60')}>
                            {!f.unlocked && !forSale && <LockIcon className="h-3.5 w-3.5" />}
                            <FlairBadge flair={f.id} size="md" />
                          </span>
                          {forSale ? (
                            <ShopPrice price={f.price!} className="text-text-primary" testId={`flair-price-${f.id}`} />
                          ) : (
                            <span className="text-text-primary text-[11px] leading-snug">
                              {f.unlocked
                                ? active
                                  ? t('flair.showing')
                                  : t('flair.owned')
                                : storyHint
                                  ? storyHint
                                  : req
                                    ? `${req.description} (${achievementProgressLabel(req)})`
                                    : f.track === 'supporter'
                                      ? t('supporterUnlock.forSupporters')
                                      : t('flair.locked')}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
              </ul>
            </div>
          ))}
          <button
            type="button"
            className="btn-ghost self-start text-xs"
            onClick={() => choose(null)}
            disabled={selected == null}
            data-testid="flair-none"
          >
            {t('flair.none')}
          </button>
          {pickedFlair && pickedStatus && (pickedStatus.state === 'buy' || pickedStatus.state === 'short') && (
            <div className="sticky bottom-0 -mx-1 bg-surface px-1 pb-1 pt-2">
              <CosmeticBuyBar
                name={pickedFlair.title}
                status={pickedStatus}
                busy={shop.pending === `flair:${pickedFlair.id}`}
                error={shop.error}
                onCancel={() => setPicked(null)}
                onBuy={() =>
                  void shop.buy('flair', pickedFlair.id).then((ok) => {
                    if (!ok) return;
                    setPicked(null);
                    choose(pickedFlair.id);
                  })
                }
              />
            </div>
          )}
        </>
      )}
      {error && <p className="text-incorrect text-sm">{error}</p>}
    </section>
  );
}
