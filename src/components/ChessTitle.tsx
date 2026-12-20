import clsx from 'clsx';

/**
 * A chess title beside a name ("NM"): small gold letters, no box. The server reads it from Lichess or
 * Chess.com (functions/_shared/chessTitle.ts); nothing lets a player type one.
 */
export function ChessTitle({ title, className }: { title: string | null | undefined; className?: string }) {
  if (!title) return null;
  return (
    <span
      className={clsx('shrink-0 text-[0.85em] font-bold text-gold-dark', className)}
      data-testid="chess-title"
    >
      {title}
    </span>
  );
}
