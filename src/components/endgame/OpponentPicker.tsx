import { lazy, Suspense, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { rivals, type EndgameOpponent, type Rival } from '../../services/endgameBot';
import { CITY } from '../../bots/roster';
import { STORY } from '../../bots/pathways';
import { useT, type Translator } from '../../i18n/useT';
import type { PortraitId } from '../bots/BotPortrait';
import type { StoryPortraitId } from '../story/StoryPortrait';
import { CheckIcon } from '../icons/CheckIcon';
import { CloseIcon } from '../icons/CloseIcon';

const BotPortrait = lazy(() => import('../bots/BotPortrait').then((m) => ({ default: m.BotPortrait })));
const StoryPortrait = lazy(() => import('../story/StoryPortrait').then((m) => ({ default: m.StoryPortrait })));

/** "1200", or "full strength" for Stockfish. */
export function opponentStrength(elo: number | null, t: Translator): string {
  return elo == null ? t('eg.opp.full') : String(elo);
}

function Portrait({ rival, className }: { rival: Rival; className: string }) {
  if (rival.from === 'stockfish') {
    return (
      <svg viewBox="0 0 48 48" className={clsx(className, 'bg-text-primary text-bg')} aria-hidden="true">
        {/* A dried fish: what the engine is named after. */}
        <path d="M6 24C13 13 27 12 35 24C27 36 13 35 6 24Z" fill="currentColor" />
        <path d="M33 24L43 15V33Z" fill="currentColor" />
        <circle cx="14" cy="22" r="2" className="fill-text-primary" />
        <path d="M20 18V30M25 18V30" stroke="rgb(var(--text-primary))" strokeWidth="2" />
      </svg>
    );
  }
  return (
    <Suspense fallback={<span className={clsx(className, 'bg-surface-3')} />}>
      {rival.from === 'city' ? (
        <BotPortrait id={rival.id as PortraitId} className={className} title={rival.name} />
      ) : (
        <StoryPortrait id={rival.id as StoryPortraitId} className={className} title={rival.name} />
      )}
    </Suspense>
  );
}

/**
 * Who you play the ending against (2026-12-20 feedback): their picture and
 * name on a button, and a window with everyone to pick from. The pick applies
 * from the opponent's next reply.
 */
export function OpponentPicker({
  opponent,
  defaultOpponent,
  rating,
  onChange,
  className,
}: {
  opponent: EndgameOpponent;
  defaultOpponent: EndgameOpponent;
  rating: number;
  onChange: (id: string) => void;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={clsx('flex min-w-0 items-center gap-3 border-2 border-text-primary/30 bg-surface p-2 text-left hover:border-text-primary', className)}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-testid="endgame-opponent"
        data-opponent={opponent.bot.id}
      >
        <Portrait rival={opponent.bot} className="h-10 w-10 shrink-0" />
        <span className="flex min-w-0 flex-1 flex-col text-sm leading-tight text-text-primary">
          <span className="truncate font-semibold">{opponent.bot.name}</span>
          {/* The default is "you + 200" (audit 3.14): say so beside the number. */}
          <span data-testid="endgame-opponent-strength">
            {opponentStrength(opponent.elo, t)}
            {opponent.isDefault && opponent.elo != null && ` · ${t('eg.opp.aboveYou')}`}
          </span>
        </span>
        <span className="shrink-0 text-sm text-text-primary underline underline-offset-2">{t('eg.opp.change')}</span>
      </button>
      {open && (
        <OpponentDialog
          opponent={opponent}
          defaultOpponent={defaultOpponent}
          rating={rating}
          onClose={() => setOpen(false)}
          onPick={(id) => {
            onChange(id);
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function OpponentDialog({
  opponent,
  defaultOpponent,
  rating,
  onPick,
  onClose,
}: {
  opponent: EndgameOpponent;
  defaultOpponent: EndgameOpponent;
  rating: number;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The play-out behind it listens for Space.
      if (e.key === 'Escape') onClose();
      if (e.key === 'Escape' || e.code === 'Space') e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const all = rivals(rating);
  const groups: { title: string | null; list: typeof all }[] = [
    { title: null, list: all.filter((r) => r.rival.from === 'stockfish') },
    { title: CITY, list: all.filter((r) => r.rival.from === 'city') },
    { title: STORY.title, list: all.filter((r) => r.rival.from === 'story') },
  ];
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-text-primary/40 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t('eg.opp.title')}
      data-testid="opponent-dialog"
      onClick={onClose}
    >
      <div className="card !p-0 flex max-h-[88dvh] w-full max-w-2xl flex-col" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 border-b-2 border-text-primary/20 px-4 py-3">
          <h2 className="heading-md">{t('eg.opp.title')}</h2>
          <button type="button" className="btn-ghost p-2" onClick={onClose} aria-label={t('common.close')}>
            <CloseIcon className="h-5 w-5" />
          </button>
        </header>
        <div className="flex flex-col gap-4 overflow-y-auto overscroll-contain p-4">
          {groups.map((g) => (
            <section key={g.title ?? 'stockfish'} className="flex flex-col gap-2">
              {g.title && <h3 className="label">{g.title}</h3>}
              <ul className="grid gap-2 sm:grid-cols-2">
                {g.list.map(({ rival, elo }) => {
                  const picked = rival.id === opponent.bot.id;
                  const suggested = rival.id === defaultOpponent.bot.id;
                  const about = rival.from === 'stockfish' ? t('eg.opp.stockfish') : rival.about;
                  return (
                    <li key={rival.id} className={clsx('flex', rival.from === 'stockfish' && 'sm:col-span-2')}>
                      <button
                        type="button"
                        aria-pressed={picked}
                        onClick={() => onPick(rival.id)}
                        className={clsx(
                          'flex w-full items-center gap-3 border-2 bg-surface p-2 text-left hover:bg-accent/10',
                          picked ? 'border-gold-dark shadow-[inset_0_0_0_1px_rgb(var(--accent))]' : 'border-text-primary/20',
                        )}
                        data-testid={`opponent-${rival.id}`}
                      >
                        <Portrait rival={rival} className="h-14 w-14 shrink-0" />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm leading-snug text-text-primary">
                          <span className="font-semibold">
                            {rival.name} <span className="font-mono font-normal tabular-nums">{opponentStrength(suggested ? defaultOpponent.elo : elo, t)}</span>
                          </span>
                          <span>{about}</span>
                          {suggested && <span className="font-semibold text-gold-dark">{t('eg.opp.suggested')}</span>}
                        </span>
                        {picked && <CheckIcon className="h-5 w-5 shrink-0 text-correct" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
