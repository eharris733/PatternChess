import { useState, type Ref } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { BOTS, CITY, HERO, botById, isBotUnlocked, nextBot, type Bot } from '../bots/roster';
import { CITY_PLACES, captionOf, clueLine, midSentence } from '../bots/worlds';
import { useBotProgress } from '../hooks/useBotProgress';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { loginUrlWithNext } from '../lib/nextPath';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { BotPortrait, type PortraitId } from '../components/bots/BotPortrait';
import { BotPurse } from '../components/bots/BotPurse';
import { Clue, Landmark, Rain, Signal, Skyline } from '../components/play/CityArt';
import { BeatenTick, RouteLine, YouAreHere, useArrival, useJustWon, type StopState } from '../components/play/Pathway';
import { LockIcon } from '../components/icons/LockIcon';
import { Skeleton } from '../components/Skeleton';
import { BackLink } from '../components/BackLink';

const CITY_PATH = '/play/checkham-city';

/**
 * Unlinked since 2027-01-01: /play is The Lord of the Board campaign and
 * /play/checkham-city redirects there (App.tsx). Kept, not routed, with the
 * ladder's data (src/bots/roster.json, bundled by iOS).
 *
 * /play/checkham-city: the bot ladder as a comic-book page. You are Bishopman;
 * each panel is a villain's corner of the city on a real Maia net
 * (src/bots/roster.json). Beating one lights their district, stamps the case
 * closed, adds their clue to the evidence and opens the next (the first two
 * are open to everyone; supporters can face any). Signed out, a guest plays
 * the first two; the rest lead to sign-up.
 */
export function PlayRoute() {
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

  const won = useJustWon();
  const { here, beaten: wonRef, goHere } = useArrival(CITY_PATH, !pending, won);
  const [clueOpen, setClueOpen] = useState(true);
  const wonBot = won && beaten.has(won) ? botById(won) : null;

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
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="play-route">
      <div className="flex items-center justify-between gap-3">
        <BackLink to="/play" label="Play" />
        {!pending && next && (
          <button type="button" className="btn-outline" onClick={goHere} data-testid="play-where">
            Where am I?
          </button>
        )}
      </div>

      <section className="relative min-h-[17rem] overflow-hidden border-2 border-text-primary text-white shadow-card" data-testid="play-hero">
        <Skyline i={0} lit={!next} />
        <Signal className="hidden sm:block" />
        <Signal box="640 20 420 300" className="sm:hidden" />
        <Rain />
        <div className="absolute inset-0 bg-gradient-to-r from-black/75 via-black/30 to-transparent" aria-hidden />
        <div className="relative flex min-h-[17rem] flex-col items-start justify-end gap-2 p-5 sm:pr-48">
          <h1 className="text-4xl font-bold leading-none tracking-tight sm:text-6xl">{CITY}</h1>
          <p className="max-w-sm">
            You are {HERO.name}, {midSentence(HERO.tagline)}
          </p>
          {guest && (
            <Link to={loginUrlWithNext(CITY_PATH)} className="btn-primary" data-testid="play-guest-signup">
              Sign up to save the city
            </Link>
          )}
        </div>
        <div className="absolute bottom-0 right-4 hidden sm:block">
          <BotPortrait id="bishopman" expr="smug" className="h-32 w-32" title={HERO.name} />
        </div>
      </section>

      <section className="border-2 border-text-primary bg-surface p-3 shadow-card" data-testid="play-evidence">
        <h2 className="mb-2 font-semibold">Evidence</h2>
        <ul className="grid grid-cols-4 gap-2 sm:grid-cols-8">
          {BOTS.map((b, i) => {
            const found = beaten.has(b.id);
            return (
              <li key={b.id} className="flex flex-col items-center gap-1 text-center text-xs" data-testid={`clue-${b.id}`} data-found={found}>
                <span className={clsx('flex h-14 w-14 items-center justify-center border-2 p-1.5', found ? 'border-text-primary bg-[#F3E7C6]' : 'border-dashed border-text-primary/40')}>
                  {found ? (
                    <Clue i={i} />
                  ) : (
                    <span className="font-mono text-lg" aria-label="Not found yet">
                      ?
                    </span>
                  )}
                </span>
                {found && CITY_PLACES[b.id].clue}
              </li>
            );
          })}
        </ul>
      </section>

      {pending ? (
        <div className="flex flex-col gap-4">
          {BOTS.slice(0, 3).map((b) => (
            <Skeleton key={b.id} className="h-72 w-full" />
          ))}
        </div>
      ) : (
        <ol className="flex flex-col" data-testid="play-ladder">
          {BOTS.map((bot, i) => {
            const unlocked = isBotUnlocked(bot.id, beaten, supporter.isSupporter);
            const state: StopState = beaten.has(bot.id) ? 'beaten' : next?.id === bot.id ? 'here' : unlocked ? 'open' : 'ahead';
            return (
              <Panel
                key={bot.id}
                bot={bot}
                i={i}
                state={state}
                record={record.get(bot.id)}
                lockText={guest ? 'Sign up to unlock' : i > 0 ? `Beat ${midSentence(BOTS[i - 1].name)} to unlock` : ''}
                purse={!guest}
                justWon={won === bot.id}
                waking={!!wonBot && state === 'here'}
                innerRef={won === bot.id ? wonRef : state === 'here' ? here : undefined}
                onOpen={() => open(bot)}
              />
            );
          })}
        </ol>
      )}
      <p className="text-center text-xs text-text-primary">
        The villains play like real people at their rating: they run on Maia (CSSLab, GPL-3.0), a neural net trained on millions of human games.
      </p>

      {wonBot && clueOpen && (
        <div
          className="fixed inset-x-3 bottom-3 z-20 mx-auto flex max-w-xl items-center gap-4 border-2 border-text-primary bg-surface p-4 shadow-card"
          role="status"
          data-testid="clue-found"
        >
          <span className="h-16 w-16 shrink-0">
            <Clue i={BOTS.indexOf(wonBot)} />
          </span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="block text-base font-semibold">Found: {CITY_PLACES[wonBot.id].clue.toLowerCase()}</span>
            {clueLine(wonBot.defeat)}
          </span>
          <button type="button" className="btn-primary shrink-0" onClick={() => setClueOpen(false)}>
            Got it
          </button>
        </div>
      )}
    </div>
  );
}

/** Comic gutters: each panel's edges slant against its neighbour's. */
function slant(i: number): string {
  const last = i === BOTS.length - 1;
  const [tl, tr] = i === 0 ? [0, 0] : i % 2 === 0 ? [26, 0] : [0, 26];
  const [br, bl] = last ? [0, 0] : i % 2 === 0 ? [0, 26] : [26, 0];
  return `polygon(0 ${tl}px, 100% ${tr}px, 100% calc(100% - ${br}px), 0 calc(100% - ${bl}px))`;
}

/** One comic panel: the villain's place, a caption from their intro, and the card that opens the game. */
function Panel({
  bot,
  i,
  state,
  record: r,
  lockText,
  purse,
  justWon,
  waking,
  innerRef,
  onOpen,
}: {
  bot: Bot;
  i: number;
  state: StopState;
  record: { wins: number; losses: number; draws: number } | undefined;
  lockText: string;
  /** Show what a win pays (signed in only: a guest's games pay nothing). */
  purse: boolean;
  justWon: boolean;
  waking: boolean;
  innerRef: Ref<HTMLLIElement> | undefined;
  onOpen: () => void;
}) {
  const left = i % 2 === 1;
  const ahead = state === 'ahead';
  const beaten = state === 'beaten';
  const clipPath = slant(i);
  return (
    <li ref={innerRef} className={clsx('bg-text-primary p-[3px]', i > 0 && '-mt-[14px]')} style={{ clipPath }}>
      <div className={clsx('relative flex min-h-[29rem] flex-col overflow-hidden sm:min-h-[22rem]', waking && 'world-wake')} style={{ clipPath }}>
        <div className={clsx('absolute inset-0', ahead && 'brightness-[.62] grayscale-[.3]')} aria-hidden>
          <Skyline i={i} lit={beaten} />
          <RouteLine left={left} state={state} />
          <div className={clsx('absolute left-1/2 top-[9%] h-[13rem] w-[14.5rem] -translate-x-1/2 sm:top-[14%] sm:h-[17rem] sm:w-[19rem]', left ? 'sm:left-[26%]' : 'sm:left-[74%]')}>
            <Landmark i={i} />
          </div>
          {state === 'here' && <Rain />}
        </div>
        <div className={clsx('mt-auto flex w-full flex-col items-start gap-2 p-4 pb-9 sm:my-auto sm:w-[52%] sm:p-7', left && 'sm:ml-auto')}>
          <p className="relative border-2 border-[#14141A] bg-[#FFF3C4] px-2.5 py-1 text-sm text-[#14141A]">{captionOf(bot.intro)}</p>
          {/* The whole panel is the tap target (after:inset-0 fills it). */}
          <button
            type="button"
            onClick={onOpen}
            data-testid={`bot-${bot.id}`}
            data-state={beaten ? 'beaten' : ahead ? 'locked' : 'open'}
            className="flex w-full items-center gap-4 text-left after:absolute after:inset-0"
          >
            <span className="relative flex w-full items-center gap-4 border-2 border-text-primary bg-surface p-3 text-text-primary">
              <span className="relative shrink-0">
                <BotPortrait id={bot.id as PortraitId} expr={beaten ? 'shocked' : 'smug'} className={clsx('h-20 w-20', ahead && 'brightness-[.3] grayscale-[.4]')} title={bot.name} />
                {beaten && <BeatenTick />}
              </span>
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                <span className="heading-md">{bot.name}</span>
                <span className="text-sm">
                  {CITY_PLACES[bot.id].place} · <span className="font-mono">{bot.elo}</span>
                </span>
                {r && (r.wins || r.losses || r.draws) ? (
                  <span className="font-mono text-xs">
                    {r.wins}W {r.losses}L {r.draws}D
                  </span>
                ) : null}
                {purse && <BotPurse className="mt-1" testId={`bot-purse-${bot.id}`} />}
                {ahead ? (
                  <span className="flex items-center gap-1.5 text-sm">
                    <LockIcon className="h-3.5 w-3.5 shrink-0" />
                    {lockText}
                  </span>
                ) : (
                  <span className={clsx('mt-1 h-9 px-4 text-xs', state === 'here' ? 'btn-primary' : 'btn-outline')}>{beaten ? 'Rematch' : 'Play'}</span>
                )}
              </span>
            </span>
          </button>
        </div>
        {state === 'here' && (
          <YouAreHere left={left}>
            <BotPortrait id="bishopman" expr="smug" className="h-12 w-12" title="You are here" />
          </YouAreHere>
        )}
        {beaten && (
          <span
            className={clsx(
              'city-stamp pointer-events-none absolute right-4 top-8 border-4 border-[#C42820] bg-[#F4F4F0] px-2 py-1 font-mono text-sm font-bold uppercase text-[#C42820]',
              left && 'sm:left-6 sm:right-auto',
              justWon && 'city-slam',
            )}
          >
            Case closed
          </span>
        )}
      </div>
    </li>
  );
}
