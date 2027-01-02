import { useState } from 'react';
import { RARE_PCT, rarityLabel, useAchievementRarity } from '../../hooks/useAchievementRarity';
import { ShopPrice } from '../shop/ShopPrice';
import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth';
import { useAchievements } from '../../hooks/useAchievements';
import { authService } from '../../services/authService';
import {
  ACHIEVEMENT_CATEGORY_LABEL,
  ACHIEVEMENT_CATEGORY_ORDER,
  achievementGold,
  achievementProgressLabel,
  FOLLOW_ACHIEVEMENT_COLUMN,
  type EvaluatedAchievement,
} from '../../lib/achievements';
import { flairById } from '../../lib/flair';
import { inviteUrl } from '../../lib/referral';
import { recordShare } from '../../share/recordShare';
import { TrophyIcon } from '../icons/TrophyIcon';
import { CheckIcon } from '../icons/CheckIcon';
import { InstagramIcon } from '../icons/InstagramIcon';
import { TikTokIcon } from '../icons/TikTokIcon';
import { YouTubeIcon } from '../icons/YouTubeIcon';
import { ShareIcon } from '../icons/ShareIcon';
import { Skeleton } from '../Skeleton';
import { ShareImageModal } from '../share/ShareImageModal';
import { resolveAvatar } from '../../lib/avatar';
import { useMyLook } from '../../hooks/useMyLook';
import { useSupporter } from '../../hooks/useSupporter';
import { useAchievementCollect } from '../../hooks/useAchievementCollect';
import { CoinIcon } from '../icons/CoinIcon';
import { ACHIEVEMENT_TILE_ICON } from './achievementIcon';
import { useT } from '../../i18n/useT';

const TILE_ICON = ACHIEVEMENT_TILE_ICON;

function AchievementTile({
  a,
  pct,
  onAction,
  onShare,
  ready,
  busy,
  onCollect,
}: {
  a: EvaluatedAchievement;
  /** Share of players who have it (achievements.rarity); undefined = unknown. */
  pct?: number;
  onAction?: (a: EvaluatedAchievement) => void;
  onShare: (a: EvaluatedAchievement) => void;
  /** Its gold waits for Collect (achievements.ready): the purse. */
  ready?: number | null;
  busy?: boolean;
  onCollect?: (id: string) => void;
}) {
  const t = useT();
  const rarity = rarityLabel(pct);
  const rare = a.earned && pct != null && pct < RARE_PCT;
  const Icon = TILE_ICON[a.icon ?? 'trophy'];
  const external = a.action ? /^https?:/.test(a.action.href) : false;
  return (
    <div
      data-testid={`achievement-${a.id}`}
      data-ready={ready ? 'true' : undefined}
      className={clsx(
        'flex flex-col gap-2 rounded-none border-2 p-4',
        ready ? 'border-gold-dark bg-gold-light/20 shadow-[3px_3px_0_rgb(var(--text-primary))]' : 'border-text-primary',
        !ready && (a.earned ? 'bg-surface-3' : 'bg-surface opacity-80'),
      )}
    >
      <div className="flex items-center gap-3">
        <span className={clsx('shrink-0', a.earned ? 'text-gold-dark' : 'text-text-primary/50')}>
          <Icon className="h-6 w-6" />
        </span>
        {/* The gold it pays once (src/lib/achievements.ts ACHIEVEMENT_TIER; the server verifies before paying). */}
        <ShopPrice price={achievementGold(a.id)} className="ml-auto text-text-primary" testId={`achievement-gold-${a.id}`} />
        {ready ? (
          <span className="font-mono text-[10px] font-bold uppercase tracking-tight text-text-primary" data-testid={`achievement-ready-${a.id}`}>
            {t('ach.readyLabel')}
          </span>
        ) : a.earned ? (
          <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-tight text-correct">
            <CheckIcon className="h-3.5 w-3.5" />
            Unlocked
          </span>
        ) : (
          <span className="text-text-primary text-xs tabular-nums">
            {achievementProgressLabel(a)}
          </span>
        )}
      </div>
      <div>
        <p className="text-sm font-semibold text-text-primary">{a.title}</p>
        <p className="text-text-primary text-xs mt-0.5">{a.description}</p>
        {rarity && (
          <p
            className={clsx('mt-1 font-mono text-[10px] uppercase tracking-tight', rare ? 'text-gold-dark' : 'text-text-primary')}
            data-testid={`achievement-rarity-${a.id}`}
          >
            {rare ? `Rare · ${rarity}` : rarity}
          </p>
        )}
      </div>
      {ready && (
        <button
          type="button"
          className="btn-primary mt-auto inline-flex items-center gap-2 self-start text-xs"
          disabled={busy}
          onClick={() => onCollect?.(a.id)}
          data-testid={`achievement-collect-${a.id}`}
        >
          <CoinIcon className="h-4 w-4" />
          {t('ach.collectGold', { gold: String(ready) })}
        </button>
      )}
      {a.earned && !ready && (
        <button
          type="button"
          className="btn-outline mt-auto inline-flex items-center gap-2 self-start text-xs"
          data-testid={`share-achievement-${a.id}`}
          onClick={() => onShare(a)}
        >
          <ShareIcon className="h-4 w-4" />
          Share
        </button>
      )}
      {!a.earned && a.action && !external && (
        <Link to={a.action.href} className="btn-outline inline-flex items-center gap-2 self-start text-xs">
          {a.action.label}
        </Link>
      )}
      {!a.earned && a.action && external && (
        <a
          href={a.action.href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onAction?.(a)}
          className="btn-outline inline-flex items-center gap-2 self-start text-xs"
        >
          {/* Each site's own glyph (audit 4.14: TikTok wore Instagram's). */}
          {a.action.href.includes('tiktok.com') ? (
            <TikTokIcon className="h-4 w-4" />
          ) : a.action.href.includes('youtube.com') ? (
            <YouTubeIcon className="h-4 w-4" />
          ) : (
            <InstagramIcon className="h-4 w-4" />
          )}
          {a.action.label}
        </a>
      )}
      {!a.earned && (
        <div className="mt-auto h-1.5 overflow-hidden rounded-none border border-text-primary/20 bg-text-primary/10">
          <div
            className="h-full bg-gold-dark transition-[width] duration-300"
            style={{ width: `${Math.round(a.fraction * 100)}%` }}
          />
        </div>
      )}
    </div>
  );
}

/** "Only 4% of players have this" for the share card (rare ones only say "Only"). */
function shareRarity(pct: number | undefined): string | null {
  const label = rarityLabel(pct);
  if (!label || pct == null) return null;
  return `${pct < RARE_PCT ? 'Only ' : ''}${label} have this`;
}

/** Every achievement by category, with an unlocked meter; earned tiles are shareable. */
export function AchievementsSection({ id }: { id?: string }) {
  const { profile, refreshProfile } = useAuth();
  const { achievements, earned, total, isPending } = useAchievements();
  const rarity = useAchievementRarity();
  const look = useMyLook();
  const { isSupporter } = useSupporter();
  const t = useT();
  const purses = useAchievementCollect();
  const purse = new Map(purses.ready.map((r) => [r.id, r.amount]));
  const [sharing, setSharing] = useState<EvaluatedAchievement | null>(null);
  const fraction = total > 0 ? earned / total : 0;
  const playerLabel =
    profile?.lichessUsername ?? profile?.chesscomUsername ?? profile?.displayName?.split(/\s+/)[0] ?? null;

  // The follow tiles (Instagram, TikTok, YouTube): the click opens the
  // link (new tab) and flags the profile so the achievement unlocks.
  const onTileAction = (a: EvaluatedAchievement) => {
    const column = FOLLOW_ACHIEVEMENT_COLUMN[a.id];
    if (!profile || !column) return;
    void authService
      .markFollowed(column)
      .then(() => refreshProfile())
      .catch((err) => console.warn(`[achievements] persist ${column} failed`, err));
  };

  return (
    <section id={id} className="flex flex-col gap-4" data-testid="achievements-section">
      <div className="card flex flex-col gap-3">
        <header className="flex items-baseline justify-between">
          <span className="label">Achievements unlocked</span>
          {isPending ? (
            <Skeleton className="h-4 w-16" />
          ) : (
            <span className="text-text-primary text-sm tabular-nums">
              <span className="font-mono text-text-primary">{earned}</span> / {total}
            </span>
          )}
        </header>
        <div className="h-2 overflow-hidden rounded-none border border-text-primary/20 bg-text-primary/10">
          <div
            className="h-full bg-gold-dark transition-[width] duration-300"
            style={{ width: `${Math.round(fraction * 100)}%` }}
          />
        </div>
        {purses.count > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-2 border-gold-dark bg-gold-light/20 px-3 py-2" data-testid="achievements-ready-bar">
            <span className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <TrophyIcon className="h-5 w-5 shrink-0 text-gold-dark" />
              {t('ach.ready.title', { count: purses.count })}
            </span>
            <button
              type="button"
              className="btn-primary !h-9 gap-1.5 text-xs"
              disabled={purses.collecting.size > 0}
              onClick={() => void purses.collectAll()}
              data-testid="achievements-collect-all"
            >
              <CoinIcon className="h-4 w-4" />
              {purses.count === 1 ? t('ach.collectGold', { gold: String(purses.readyGold) }) : t('ach.collectAll', { gold: String(purses.readyGold) })}
            </button>
          </div>
        )}
      </div>

      {isPending ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </div>
      ) : (
        ACHIEVEMENT_CATEGORY_ORDER.map((category) => {
          const items = achievements.filter((a) => a.category === category);
          if (items.length === 0) return null;
          const earnedInCat = items.filter((a) => a.earned).length;
          return (
            <div key={category} className="flex flex-col gap-3">
              <header className="flex items-baseline justify-between">
                <h3 className="heading-md">{ACHIEVEMENT_CATEGORY_LABEL[category]}</h3>
                <span className="text-text-primary text-xs tabular-nums">
                  {earnedInCat}/{items.length}
                </span>
              </header>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* Ready ones first: they wait for Collect. */}
                {[...items.filter((a) => purse.has(a.id)), ...items.filter((a) => !purse.has(a.id))].map((a) => (
                  <AchievementTile
                    key={a.id}
                    a={a}
                    pct={rarity.data?.pct[a.id]}
                    onAction={onTileAction}
                    onShare={setSharing}
                    ready={purse.get(a.id) ?? null}
                    busy={purses.collecting.has(a.id)}
                    onCollect={(id) => void purses.collect([id])}
                  />
                ))}
              </div>
            </div>
          );
        })
      )}

      {sharing && (
        <ShareImageModal
          title="Share this achievement"
          filename={`patternchess-${sharing.id}.png`}
          shareText={`I unlocked "${sharing.title}" on PatternChess.`}
          shareUrl={inviteUrl(profile?.referralCode)}
          render={async () => {
            const { renderAchievementCard } = await import('../../share/achievementCard');
            return renderAchievementCard({
              title: sharing.title,
              description: sharing.description,
              categoryLabel: ACHIEVEMENT_CATEGORY_LABEL[sharing.category],
              playerLabel,
              flairTitle: flairById(profile?.flair)?.title ?? null,
              avatar: profile ? resolveAvatar(profile.avatar, profile.id) : null,
              loadout: look.data ?? [],
              baron: isSupporter,
              rarityLine: shareRarity(rarity.data?.pct[sharing.id]),
            });
          }}
          onShared={() => recordShare(!!profile, refreshProfile)}
          onClose={() => setSharing(null)}
        />
      )}
    </section>
  );
}
