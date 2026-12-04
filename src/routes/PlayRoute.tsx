import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { BOTS, CITY, HERO, isBotUnlocked, nextBot, type Bot } from '../bots/roster';
import { useBotProgress } from '../hooks/useBotProgress';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { loginUrlWithNext } from '../lib/nextPath';
import { BotPortrait, type PortraitId } from '../components/bots/BotPortrait';
import { LockIcon } from '../components/icons/LockIcon';
import { CheckIcon } from '../components/icons/CheckIcon';
import { Skeleton } from '../components/Skeleton';
import { BackLink } from '../components/BackLink';
import { rememberPathway } from '../bots/pathways';
import { useEffect } from 'react';
import { openSupporterUnlock } from '../state/supporterUnlockStore';

const CITY_PATH = '/play/checkham-city';

/**
 * /play/checkham-city: the bot ladder as a comic-book city map. You are Bishopman; each
 * stop is a villain on a real Maia net (src/bots/roster.json). Beat one to
 * open the next (the first two are open to everyone; supporters can face any).
 * Signed out, a guest plays the first two; the rest lead to sign-up.
 */
export function PlayRoute() {
  useEffect(() => rememberPathway('checkham-city'), []);
  const navigate = useNavigate();
  const { user } = useAuth();
  const guest = !user;
  const progress = useBotProgress();
  const supporter = useSupporter();
  // A guest has no ladder to load (the query never runs signed out).
  const pending = !guest && progress.isPending;
  const beaten = new Set(progress.data?.beaten ?? []);
  const next = nextBot(beaten);
  const record = new Map((progress.data?.progress ?? []).map((r) => [r.bot_id, r]));

  const open = (bot: Bot) => {
    if (isBotUnlocked(bot.id, beaten, supporter.isSupporter)) {
      navigate(`/play/${bot.id}`);
      return;
    }
    if (guest) {
      navigate(loginUrlWithNext(CITY_PATH));
      return;
    }
    const i = BOTS.findIndex((b) => b.id === bot.id);
    openSupporterUnlock({ item: `${bot.name}, early`, earnHint: `Beat ${BOTS[i - 1].name} to face ${bot.name}.` });
  };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6" data-testid="play-route">
      <BackLink to="/play" label="Play" />
      <section className="relative overflow-hidden border-2 border-text-primary bg-surface shadow-card" data-testid="play-hero">
        <div className="halftone absolute inset-0 opacity-40" aria-hidden />
        <div className="relative flex flex-col items-center gap-4 p-5 sm:flex-row sm:items-center">
          <BotPortrait id="bishopman" expr={beaten.size > 0 ? 'smug' : 'neutral'} className="h-28 w-28 shrink-0" title={HERO.name} />
          <div className="flex flex-col gap-2 text-center sm:text-left">
            <span className="font-mono text-xs uppercase tracking-tight text-gold-dark">{CITY}</span>
            <h1 className="heading-xl">You are {HERO.name}</h1>
            <p className="text-text-primary">{HERO.tagline} Clean up the city, one villain at a time. Every game you play joins your training.</p>
            <span className="font-mono text-sm" data-testid="play-progress">
              {pending ? '…' : `${beaten.size} of ${BOTS.length} villains beaten`}
            </span>
            {guest && (
              <Link to={loginUrlWithNext(CITY_PATH)} className="btn-primary self-center sm:self-start" data-testid="play-guest-signup">
                Sign up to climb the ladder
              </Link>
            )}
          </div>
        </div>
      </section>

      {pending ? (
        <div className="flex flex-col gap-4">
          {BOTS.slice(0, 3).map((b) => (
            <Skeleton key={b.id} className="h-32 w-full" />
          ))}
        </div>
      ) : (
        <ol className="relative flex flex-col gap-5" data-testid="play-ladder">
          {/* the road through the city */}
          <div className="absolute bottom-6 left-1/2 top-6 w-1 -translate-x-1/2 border-l-4 border-dashed border-text-primary/25" aria-hidden />
          {BOTS.map((bot, i) => {
            const unlocked = isBotUnlocked(bot.id, beaten, supporter.isSupporter);
            const isBeaten = beaten.has(bot.id);
            const isNext = next?.id === bot.id;
            const r = record.get(bot.id);
            const boss = i === BOTS.length - 1;
            return (
              <li key={bot.id} className={clsx('relative flex', i % 2 === 0 ? 'sm:justify-start' : 'sm:justify-end')}>
                <button
                  type="button"
                  onClick={() => open(bot)}
                  data-testid={`bot-${bot.id}`}
                  data-state={isBeaten ? 'beaten' : unlocked ? 'open' : 'locked'}
                  className={clsx(
                    'group relative flex w-full items-center gap-4 border-2 border-text-primary bg-surface p-3 text-left transition-transform sm:w-[85%]',
                    unlocked ? 'shadow-card hover:-translate-y-0.5' : 'opacity-70',
                    isNext && 'ring-4 ring-gold-light',
                  )}
                >
                  <div className="relative h-20 w-20 shrink-0">
                    <BotPortrait
                      id={bot.id as PortraitId}
                      expr={isBeaten ? 'shocked' : isNext ? 'smug' : 'neutral'}
                      className={clsx('h-20 w-20', !unlocked && 'grayscale')}
                      title={bot.name}
                    />
                    {isBeaten && (
                      <span className="absolute -right-2 -top-2 inline-flex h-7 w-7 items-center justify-center border-2 border-text-primary bg-correct text-white">
                        <CheckIcon className="h-4 w-4" />
                      </span>
                    )}
                    {!unlocked && (
                      <span className="absolute inset-0 flex items-center justify-center">
                        <span className="inline-flex h-9 w-9 items-center justify-center border-2 border-text-primary bg-surface">
                          <LockIcon className="h-4 w-4" />
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-baseline gap-x-2">
                      <span className="heading-md">{bot.name}</span>
                      {boss && <span className="font-mono text-xs uppercase text-incorrect">Final boss</span>}
                    </span>
                    <span className="text-sm text-text-primary">{bot.tagline}</span>
                    <span className="flex flex-wrap gap-x-3 font-mono text-xs">
                      <span>Plays like {bot.elo}</span>
                      {r && (r.wins || r.losses || r.draws) ? (
                        <span>
                          {r.wins}W {r.losses}L {r.draws}D
                        </span>
                      ) : null}
                      {!unlocked && i > 0 && (guest ? <span>Sign up to unlock</span> : <span>Beat {BOTS[i - 1].name} to unlock</span>)}
                    </span>
                  </div>
                  {unlocked && (
                    <span className={clsx('h-9 shrink-0 px-4 text-xs', isNext ? 'btn-primary' : 'btn-outline')}>
                      {isBeaten ? 'Rematch' : 'Play'}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-center text-xs text-text-primary">
        The villains play like real people at their rating: they run on Maia (CSSLab, GPL-3.0), a neural net trained on millions of human games.
      </p>
    </div>
  );
}
