import { useRef } from 'react';
import { winPercent } from '../../chess/winningChances';
import { useT } from '../../i18n/useT';

/**
 * "Your chances": the player's winning chances in the position on the board,
 * from the full-strength reference eval (side to move = the player). While a
 * fresh eval runs, the last known value stays up.
 */
export function YourChancesBar({ userCp, resetKey }: { userCp: number | null; resetKey: string }) {
  const t = useT();
  const last = useRef<{ key: string; pct: number | null }>({ key: resetKey, pct: null });
  if (last.current.key !== resetKey) last.current = { key: resetKey, pct: null };
  if (userCp != null) last.current.pct = Math.round(winPercent(userCp));
  const pct = last.current.pct;
  return (
    <div className="flex flex-col gap-1" data-testid="your-chances">
      <div className="flex items-center justify-between">
        <span className="label">{t('eg.yourChances')}</span>
        <span className="font-mono text-xs tabular-nums text-text-primary">{pct == null ? '…' : `${pct}%`}</span>
      </div>
      <div
        className="h-3 w-full border-2 border-text-primary bg-surface"
        role="img"
        aria-label={pct == null ? t('eg.yourChances') : t('eg.yourChancesAria', { pct: String(pct) })}
      >
        <div className="h-full bg-correct transition-[width] duration-300" style={{ width: `${pct ?? 0}%` }} />
      </div>
    </div>
  );
}
