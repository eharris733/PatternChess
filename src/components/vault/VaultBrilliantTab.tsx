import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useAuth } from '../../auth/useAuth';
import { useBrilliancies, useUnscannedBrillianceCount } from '../../hooks/useBrilliancies';
import { parseUciMove } from '../../chess/moveUtils';
import { formatEval } from '../../review/reviewLogic';
import { brillianceMoveText, brillianceSide, type Brilliance } from '../../models/brilliance';
import { BRILLIANT_BADGE, BRILLIANT_HEX, GREAT_BADGE, GREAT_HEX } from '../../review/moveClassStyle';
import { inviteUrl } from '../../lib/referral';
import { recordShare } from '../../share/recordShare';
import { MiniBoard } from '../MiniBoard';
import { Skeleton } from '../Skeleton';
import { CloseIcon } from '../icons/CloseIcon';
import { ShareIcon } from '../icons/ShareIcon';
import { ImageShareActions } from '../share/ImageShareActions';
import { ShareImagePreview } from '../share/ShareImagePreview';
import { useRenderedImage } from '../share/useRenderedImage';
import { useT } from '../../i18n/useT';

/** Board + caption bar + footer bar (boardCanvas layout: 8 + 0.8 + 0.85 squares tall). */
const SHARE_IMAGE_ASPECT = 8 / 9.65;

type Filter = 'all' | 'brilliant' | 'great';

/** "12. Nxe5": the move with its number. */
const moveText = brillianceMoveText;

function evalText(b: Brilliance, checkmate: string): string {
  const side = brillianceSide(b);
  return `${formatEval(b.evalBefore, side, checkmate)} → ${formatEval(b.evalAfter, side === 'white' ? 'black' : 'white', checkmate)}`;
}

/** Brilliant and Great moves from your games: the other side of the Vault. Never drilled. */
export function VaultBrilliantTab() {
  const t = useT();
  const query = useBrilliancies();
  // Games analyzed before brilliant-move detection: the dashboard's maintenance pass scans them.
  const checking = (useUnscannedBrillianceCount().data ?? 0) > 0;
  const [filter, setFilter] = useState<Filter>('all');
  const [sharing, setSharing] = useState<Brilliance | null>(null);
  const all = useMemo(() => query.data ?? [], [query.data]);
  const counts = useMemo(
    () => ({ all: all.length, brilliant: all.filter((b) => b.cls === 'brilliant').length, great: all.filter((b) => b.cls === 'great').length }),
    [all],
  );
  const shown = filter === 'all' ? all : all.filter((b) => b.cls === filter);

  if (query.isPending) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-72 w-full" />
        ))}
      </div>
    );
  }
  if (query.isError) return <p className="text-text-primary text-sm">{t('vault.brilliant.loadError')}</p>;
  if (all.length === 0) {
    return (
      <div className="card flex flex-col gap-2" data-testid="vault-brilliant-empty">
        <h2 className="heading-md">{t('vault.brilliant.empty')}</h2>
        <p className="text-text-primary text-sm" data-testid={checking ? 'vault-brilliant-checking' : undefined}>
          {checking ? t('vault.brilliant.checking') : t('vault.brilliant.emptyHelp')}
        </p>
        <Link to="/vault?tab=games" className="pill self-start">
          {t('vault.brilliant.goGames')}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="vault-brilliant">
      {checking && (
        <p className="text-text-primary text-sm" data-testid="vault-brilliant-checking">
          {t('vault.brilliant.checking')}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('vault.brilliant.filter')}>
        {(['all', 'brilliant', 'great'] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            data-testid={`brilliant-filter-${f}`}
            onClick={() => setFilter(f)}
            className={clsx('pill', filter === f && 'bg-text-primary text-bg')}
          >
            {t(`vault.brilliant.filter.${f}`, { count: counts[f] })}
          </button>
        ))}
      </div>
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {shown.map((b) => {
          const mv = parseUciMove(b.playedUci);
          return (
            <li key={b.id} className="card p-3 flex flex-col gap-2" data-testid="vault-brilliance">
              <MiniBoard
                fen={b.fen}
                orientation={brillianceSide(b)}
                arrow={mv ? { from: mv.from, to: mv.to, brush: b.cls === 'brilliant' ? 'brilliant' : 'great' } : null}
                className="w-full"
              />
              <div className="flex items-center gap-2">
                <span
                  className={clsx(
                    'px-2 py-0.5 font-mono text-xs border-2 border-text-primary',
                    b.cls === 'brilliant' ? BRILLIANT_BADGE : GREAT_BADGE,
                  )}
                  data-testid="brilliance-class"
                >
                  {b.cls === 'brilliant' ? t('vault.brilliant.brilliant') : t('vault.brilliant.great')}
                </span>
                <span className="font-mono text-sm font-semibold">{moveText(b)}</span>
              </div>
              <p className="font-mono text-xs">{t('vault.brilliant.eval', { change: evalText(b, t('vault.brilliant.checkmate')) })}</p>
              {b.sacrificePawns >= 1 && (
                <p className="text-xs">{t('vault.brilliant.sacrifice', { count: b.sacrificePawns })}</p>
              )}
              <div className="flex gap-2">
                <Link
                  to={`/review/${b.gameId}?ply=${b.ply}`}
                  className="btn-outline flex-1 inline-flex items-center justify-center"
                  data-testid="brilliance-review"
                >
                  {t('vault.brilliant.review')}
                </Link>
                <button
                  type="button"
                  className="btn-ghost inline-flex items-center gap-1.5"
                  aria-label={t('vault.share')}
                  onClick={() => setSharing(b)}
                >
                  <ShareIcon className="h-4 w-4" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {sharing && <BrillianceShareModal move={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}

function BrillianceShareModal({ move, onClose }: { move: Brilliance; onClose: () => void }) {
  const t = useT();
  const { profile, refreshProfile } = useAuth();
  const label = move.cls === 'brilliant' ? 'Brilliant' : 'Great';
  const caption = `${label} move: ${moveText(move)}`;
  const parsed = parseUciMove(move.playedUci);
  const image = useRenderedImage(`brilliance-${move.id}`, async () => {
    const { renderBoardPng } = await import('../../share/boardCanvas');
    return renderBoardPng(
      { fen: move.fen, arrow: parsed ? { from: parsed.from, to: parsed.to, color: move.cls === 'brilliant' ? BRILLIANT_HEX : GREAT_HEX } : null },
      { size: 640, orientation: brillianceSide(move), caption },
    );
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/40 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('vault.brilliant.shareTitle')}
      onClick={onClose}
    >
      <div className="card relative max-w-md w-full flex flex-col gap-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label={t('common.close')} className="btn-ghost absolute top-3 right-3 p-1 text-text-primary" onClick={onClose}>
          <CloseIcon className="h-5 w-5" />
        </button>
        <h2 className="heading-lg text-center">{t('vault.brilliant.shareTitle')}</h2>
        <div className="max-w-[300px] w-full mx-auto">
          <ShareImagePreview image={image} aspect={SHARE_IMAGE_ASPECT} />
        </div>
        <ImageShareActions
          blob={image.blob}
          filename="patternchess-brilliant-move.png"
          title={caption}
          shareText={`${caption}.`}
          shareUrl={inviteUrl(profile?.referralCode, '/')}
          onShared={() => recordShare(true, refreshProfile)}
        />
      </div>
    </div>
  );
}
