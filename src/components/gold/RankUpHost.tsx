import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/useAuth';
import { useTrainingTotals } from '../../hooks/useTrainingTotals';
import { useTrainingStore } from '../../state/trainingStore';
import { useAutoModalTurn } from '../../state/autoModalStore';
import { RANKS, rankFor, rankId, type RankProgress } from '../../lib/ranks';
import { rankPurse } from '../../lib/gold';
import { playSound } from '../../lib/sounds';
import { track } from '../../lib/analytics';
import { GOLD_KEY } from '../../hooks/useGold';
import { awardGold } from '../../state/goldStore';
import { CoinIcon } from '../icons/CoinIcon';
import { CloseIcon } from '../icons/CloseIcon';
import { useT } from '../../i18n/useT';
import { rankNeeds } from '../insights/RankBadge';

const SEEN_KEY = (uid: string) => `pc:rank-seen:${uid}`;

function readSeen(uid: string): number | null {
  try {
    const v = Number(localStorage.getItem(SEEN_KEY(uid)));
    return Number.isInteger(v) && v >= 1 ? v : null;
  } catch {
    return null;
  }
}

function writeSeen(uid: string, n: number) {
  try {
    localStorage.setItem(SEEN_KEY(uid), String(n));
  } catch {
    /* private mode */
  }
}

/**
 * The rank-up banner (src/lib/ranks.ts): shown once per new rank, never
 * mid-drill (held while a /training position or an /endgames play-out is
 * open, like RewardRevealHost). The first evaluation per player only seeds
 * the high-water mark (`pc:rank-seen:<uid>`), so ranks held before this
 * shipped don't pop up; their purses are paid by gold.state all the same.
 * Showing it re-reads gold.state, which pays the new rank's purse.
 */
export function RankUpHost() {
  const { user } = useAuth();
  const t = useT();
  const totals = useTrainingTotals();
  const { pathname } = useLocation();
  const trainingPhase = useTrainingStore((s) => s.phase);
  const qc = useQueryClient();
  const [shown, setShown] = useState<RankProgress | null>(null);
  const [pending, setPending] = useState<RankProgress | null>(null);

  const midDrill =
    (pathname.startsWith('/training') && trainingPhase !== 'complete' && trainingPhase !== 'empty') ||
    pathname.startsWith('/endgames') ||
    pathname.startsWith('/play/');

  useEffect(() => {
    const uid = user?.id;
    if (!uid || !totals.data) return;
    const rank = rankFor(totals.data);
    const seen = readSeen(uid);
    if (seen == null) {
      writeSeen(uid, rank.number);
      return;
    }
    if (rank.number > seen) setPending(rank);
  }, [user?.id, totals.data]);

  const turn = useAutoModalTurn('rank', pending != null && !midDrill);
  useEffect(() => {
    if (!pending || midDrill || !turn || !user?.id) return;
    writeSeen(user.id, pending.number);
    setShown(pending);
    setPending(null);
    playSound('fanfare');
    track('rank_up', { rank: pending.number, name: pending.current.name });
    awardGold('rank', rankPurse(pending.number));
    void qc.invalidateQueries({ queryKey: GOLD_KEY });
  }, [pending, midDrill, turn, user?.id, qc]);

  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setShown(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);

  if (!shown) return null;
  const name = t.label('rank', rankId(shown.current), shown.current.name);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-text-primary/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={t('rankUp.title', { name })}
      data-testid="rank-up"
      onClick={() => setShown(null)}
    >
      <div className="card relative flex w-full max-w-sm flex-col items-center gap-3 border-gold-dark text-center rank-up-pop" onClick={(e) => e.stopPropagation()}>
        <button type="button" aria-label={t('common.close')} className="absolute right-2 top-2 p-2" onClick={() => setShown(null)}>
          <CloseIcon className="h-4 w-4" />
        </button>
        <span className="label">{t('rank.of', { n: shown.number, total: RANKS.length })}</span>
        <h2 className="heading-xl text-gold-dark" data-testid="rank-up-name">
          {name}
        </h2>
        <p className="flex items-center gap-2 font-mono text-lg font-semibold text-text-primary">
          <CoinIcon className="h-6 w-6" />+{rankPurse(shown.number).toLocaleString()}
        </p>
        {shown.next && (
          <p className="text-sm text-text-primary">
            {t('rank.next', { name: t.label('rank', rankId(shown.next), shown.next.name) })} · {rankNeeds(t, shown)}
          </p>
        )}
        <button type="button" className="btn-primary w-full" onClick={() => setShown(null)}>
          {t('rankUp.continue')}
        </button>
      </div>
    </div>
  );
}
