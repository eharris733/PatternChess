import { useState, type Ref } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  GUEST_STORY_BOTS,
  STORY,
  STORY_BOTS,
  dealComplete,
  dealOffered,
  nextStoryBot,
  storyBotById,
  storyIndex,
  storyLock,
  type StoryBot,
  type StoryChapter,
} from '../bots/pathways';
import { targetElo } from '../bots/strength';
import { useAuth } from '../auth/useAuth';
import { useSupporter } from '../hooks/useSupporter';
import { useStoryState } from '../hooks/useStoryState';
import { STORY_PLACES, midSentence } from '../bots/worlds';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { acceptApollyonDeal } from '../services/db/bots';
import { loginUrlWithNext } from '../lib/nextPath';
import { rewardTitle, storyRewardsFor } from '../lib/rewards';
import { captureEvent } from '../lib/analytics';
import { StoryPortrait, type StoryPortraitId } from '../components/story/StoryPortrait';
import { BotPurse } from '../components/bots/BotPurse';
import { StoryText } from '../components/story/StoryText';
import { SelfRatingPicker } from '../components/story/SelfRatingPicker';
import { RewardPreview } from '../components/rewards/RewardPreview';
import { BackLink } from '../components/BackLink';
import { Skeleton } from '../components/Skeleton';
import { LockIcon } from '../components/icons/LockIcon';
import { SceneArt, SceneSvg } from '../components/story/StoryScene';
import { BeatenTick, RouteLine, YouAreHere, useArrival, useJustWon, type StopState } from '../components/play/Pathway';
import { CheckIcon } from '../components/icons/CheckIcon';
import { TrainIcon } from '../components/icons/TrainIcon';
import { useCampaignStops } from '../hooks/useCampaignStops';
import { CAMPAIGN_PATH, STOP_POSITIONS } from '../bots/campaign';
import { useT } from '../i18n/useT';

const PATH = CAMPAIGN_PATH;

function offsetLabel(offset: number): string {
  if (offset === 0) return 'your level';
  return `you ${offset > 0 ? '+' : '−'}${Math.abs(offset)}`;
}

/**
 * /play/lord-of-the-board: Kaleth's story pathway. James the Outsider duels
 * ten challengers across two chapters; each plays relative to the player's
 * own rating (src/bots/strength.ts) and gives story-only rewards. Strictly in
 * order for everyone; Chapter 2 is for supporters; Apollyon's rewards can
 * also come from his deal (lifetime positions solved). A guest may play the
 * first duel.
 */
export function StoryMapRoute() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const guest = !user;
  const supporter = useSupporter();
  const story = useStoryState();
  const stops = useCampaignStops();
  const t = useT();
  const isSupporter = !guest && supporter.isSupporter;
  const pending = !story.ready || (!guest && supporter.isPending);
  const next = nextStoryBot(story.beaten);
  const finished = !next;
  const [showPrologue, setShowPrologue] = useState<boolean | null>(null);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const [dealBusy, setDealBusy] = useState(false);
  const [dealError, setDealError] = useState<string | null>(null);
  const record = new Map(story.record.map((r) => [r.bot_id, r]));

  const needsRating = story.rating == null;
  const unstarted = story.beaten.size === 0;
  const prologueOpen = showPrologue ?? (!pending && unstarted);
  const won = useJustWon();
  // A new story opens on its prologue (and the rating question), never past it.
  const { here, beaten: wonRef, goHere } = useArrival(PATH, !pending && !unstarted && !needsRating, won);

  const open = (bot: StoryBot) => {
    const i = storyIndex(bot.id);
    if (guest) {
      if (i < GUEST_STORY_BOTS) navigate(`/play/${bot.id}`);
      else navigate(loginUrlWithNext(PATH));
      return;
    }
    const lock = storyLock(bot.id, story.beaten, isSupporter);
    if (lock === null) {
      // The tactics stop comes first; a duel already played (or with nothing to train) opens straight away.
      if (stops.ready && stops.statusOf(bot.id) === 'todo') stops.start(bot.id);
      else navigate(`/play/${bot.id}`);
      return;
    }
    if (lock === 'supporter') {
      openSupporterUnlock({ item: `Chapter 2 of ${STORY.title}`, earnHint: null });
    }
  };

  const pickRating = async (r: number) => {
    setSavingRating(true);
    try {
      await story.setSelfRating(r);
      captureEvent('story_rating_set', { rating: r });
      setRatingOpen(false);
    } catch (err) {
      console.warn('[story] rating failed', err);
    } finally {
      setSavingRating(false);
    }
  };

  const acceptDeal = async () => {
    setDealBusy(true);
    setDealError(null);
    try {
      await acceptApollyonDeal();
      captureEvent('story_deal_accepted', {});
      await queryClient.invalidateQueries({ queryKey: ['bots'] });
    } catch (err) {
      console.warn('[story] deal failed', err);
      setDealError("Couldn't make the deal. Try again.");
    } finally {
      setDealBusy(false);
    }
  };

  const fromGames = story.ratingFromGames;
  const ratingLine = fromGames
    ? `They play relative to your ${fromGames.rating} (from your recent ${fromGames.platform === 'chess.com' ? 'Chess.com' : 'Lichess'} games${fromGames.platform === 'chess.com' ? ', on the Lichess scale' : ''}).`
    : story.rating != null
      ? `They play relative to your ${story.rating}.`
      : null;

  const offered = dealOffered(story.beaten, isSupporter);
  const accepted = story.deal.dealAcceptedAt != null;
  const dealDone = dealComplete(story.deal);
  const showDeal = !guest && story.beaten.has(STORY.deal.offeredAfter) && (offered || accepted);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="story-map">
      <div className="flex items-center justify-between gap-3">
        <BackLink to="/play" label="Play" />
        {!pending && !finished && !needsRating && (
          <button type="button" className="btn-outline" onClick={goHere} data-testid="story-where">
            Where am I?
          </button>
        )}
      </div>

      {/* One painting from the portal to home: no gaps between the scenes. */}
      <div className="border-2 border-text-primary shadow-card">
        <section className="relative overflow-hidden text-white" data-testid="story-hero">
          <SceneArt id="portal" className="absolute inset-0" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/10" aria-hidden />
          <div className="relative flex min-h-[21rem] flex-col items-start justify-end gap-3 p-5 sm:p-8">
            <StoryPortrait id="james" expr={finished ? 'smug' : 'neutral'} className="h-24 w-24" title={STORY.hero.name} />
            <h1 className="font-serif text-4xl leading-none sm:text-6xl">{STORY.title}</h1>
            <p>{STORY.byline}</p>
            <div className="flex max-w-2xl flex-col items-start gap-3" data-testid="story-prologue">
              {prologueOpen && <StoryText text={STORY.prologue.text} className="leading-relaxed" />}
              <button type="button" className="min-h-[2.5rem] underline underline-offset-4" onClick={() => setShowPrologue(!prologueOpen)} aria-expanded={prologueOpen}>
                {prologueOpen ? 'Close the prologue' : 'Read the prologue'}
              </button>
            </div>
            {guest && (
              <Link to={loginUrlWithNext(PATH)} className="btn-primary" data-testid="story-guest-signup">
                Sign up to follow the story
              </Link>
            )}
          </div>
        </section>

        {!pending && (
          <div className="flex flex-col gap-2 border-t-2 border-text-primary bg-surface px-5 py-3 sm:px-8" data-testid="story-rating">
            {needsRating || ratingOpen ? (
              <>
                <span className="heading-md">How strong are you?</span>
                <span className="text-sm">Every challenger plays relative to you, from far below your level to far above it.</span>
                <SelfRatingPicker value={story.selfRating} onPick={(r) => void pickRating(r)} busy={savingRating} />
              </>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm">{ratingLine}</span>
                {!fromGames && (
                  <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => setRatingOpen(true)} data-testid="story-rating-change">
                    Change
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {pending ? (
          <Skeleton className="h-96 w-full" />
        ) : (
          <ol className="flex flex-col">
            {STORY.chapters.flatMap((chapter) => [
              <ChapterCard key={chapter.id} chapter={chapter} isSupporter={isSupporter} />,
              ...chapter.botIds.flatMap((id) => {
                const bot = storyBotById(id)!;
                const i = storyIndex(id);
                const lock = guest ? (i < GUEST_STORY_BOTS ? null : 'guest') : storyLock(id, story.beaten, isSupporter);
                const state: StopState = story.beaten.has(id) ? 'beaten' : lock !== null ? 'ahead' : next?.id === id ? 'here' : 'open';
                const stop = !guest && stops.ready && state !== 'beaten' ? stops.statusOf(id) : 'skip';
                const stopOpen = stop === 'todo' && lock === null && !needsRating;
                return [
                  stop !== 'skip' ? (
                    <TacticsStop
                      key={`stop-${id}`}
                      botId={id}
                      botName={bot.name}
                      done={stop === 'done'}
                      count={stopOpen ? stops.count : STOP_POSITIONS}
                      onStart={stopOpen ? () => stops.start(id) : null}
                      t={t}
                    />
                  ) : null,
                  <Stop
                    key={id}
                    bot={bot}
                    i={i}
                    state={state}
                    // The next place when Chapter 2 is locked is still where you stand.
                    youAreHere={next?.id === id}
                    lockText={
                      lock === 'guest'
                        ? 'Sign up to continue the story'
                        : lock === 'supporter'
                          ? 'Chapter 2 is for Barons'
                          : lock === 'previous'
                            ? `Beat ${midSentence(STORY_BOTS[i - 1].name)} to continue`
                            : null
                    }
                    rating={story.rating}
                    record={record.get(id)}
                    canPlay={lock === null && !needsRating}
                    purse={!guest}
                    waking={!!won && next?.id === id && lock === null}
                    innerRef={won === id ? wonRef : next?.id === id ? here : undefined}
                    stopFirst={stopOpen ? t('campaign.stop.first') : null}
                    onOpen={() => open(bot)}
                  />,
                ];
              }),
              chapter.id === STORY.interlude.afterChapter ? (
                <li key="interlude" className="relative min-h-[12rem] overflow-hidden text-white" data-testid="story-interlude">
                  <div className={clsx('absolute inset-0', !story.beaten.has(chapter.botIds[chapter.botIds.length - 1]) && 'brightness-[.7] grayscale-[.2]')}>
                    <SceneSvg id="sanctuary" className="absolute inset-0 h-full w-full" />
                  </div>
                  <div className="relative flex min-h-[12rem] flex-col items-center justify-center gap-1 bg-black/35 p-4 text-center">
                    <h3 className="font-serif text-2xl">{STORY.interlude.title}</h3>
                    <span>{STORY.interlude.status}</span>
                  </div>
                </li>
              ) : null,
            ])}
            <li className="relative min-h-[16rem] overflow-hidden text-white" data-testid={finished ? 'story-epilogue' : 'story-home'}>
              <div className={clsx('absolute inset-0', !finished && 'brightness-[.8] grayscale-[.2]')}>
                <SceneSvg id="home" className="absolute inset-0 h-full w-full" />
              </div>
              <div className={clsx('relative flex min-h-[16rem] flex-col items-center justify-center gap-2 p-5 text-center', finished ? 'bg-black/60' : 'bg-black/35')}>
                <h2 className="font-serif text-4xl">Home</h2>
                {finished && <StoryText text={STORY.epilogue.home} className="max-w-lg" />}
              </div>
            </li>
          </ol>
        )}
      </div>

      {showDeal && !story.beaten.has(STORY.deal.botId) && (
        <section className="card flex flex-col gap-3 border-incorrect p-5" data-testid="story-deal">
          <div className="flex items-center gap-3">
            <StoryPortrait id="apollyon" expr="smug" className="h-16 w-16 shrink-0" title="Apollyon" />
            <h2 className="heading-lg">The deal</h2>
          </div>
          <StoryText text={dealDone ? STORY.epilogue.dealDone : STORY.epilogue.deal} className="text-text-primary" />
          {accepted ? (
            <div className="flex flex-col gap-1" data-testid="story-deal-progress">
              <div className="h-3 w-full border-2 border-text-primary bg-surface">
                <div className="h-full bg-incorrect" style={{ width: `${Math.min(100, (story.deal.solved / STORY.deal.positions) * 100)}%` }} />
              </div>
              <span className="font-mono text-sm">
                Positions solved {Math.min(story.deal.solved, STORY.deal.positions).toLocaleString()} / {STORY.deal.positions.toLocaleString()}
              </span>
              {!dealDone && <span className="text-sm">You can still face him on the board. Beat him and the deal is off.</span>}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <span className="text-sm">
                Solve {STORY.deal.positions.toLocaleString()} positions in training and Apollyon’s rewards are yours, without beating him. Positions you’ve already solved count.
              </span>
              <button type="button" className="btn-outline self-start" onClick={() => void acceptDeal()} disabled={dealBusy} data-testid="story-deal-accept">
                Accept the deal
              </button>
            </div>
          )}
          {dealError && <p className="text-sm text-incorrect">{dealError}</p>}
        </section>
      )}

      <p className="text-center text-xs text-text-primary">
        Every challenger adapts to your rating: Maia, a neural net trained on human games (CSSLab, GPL-3.0), with Stockfish checking its moves at the top end.
      </p>
    </div>
  );
}

function ChapterCard({ chapter, isSupporter }: { chapter: StoryChapter; isSupporter: boolean }) {
  return (
    <li
      className="flex flex-col items-center gap-1 border-y-2 border-[#C49B2A] bg-[#1B1620] px-4 py-6 text-center text-[#F6ECD2]"
      data-testid={`story-chapter-${chapter.id}`}
    >
      <span className="text-sm">Chapter {chapter.number}</span>
      <h2 className="font-serif text-3xl sm:text-4xl">{chapter.title}</h2>
      <span>{chapter.place}</span>
      {chapter.requiresSupporter && (
        <span className="mt-1 flex items-center gap-1.5 text-sm text-[#F2C94C]">
          {!isSupporter && <LockIcon className="h-3.5 w-3.5" />}
          Baron chapter
        </span>
      )}
    </li>
  );
}

/** One place on the road: its scene, and the challenger's card. */
function Stop({
  bot,
  i,
  state,
  youAreHere,
  lockText,
  rating,
  record: r,
  canPlay,
  purse,
  waking,
  innerRef,
  stopFirst,
  onOpen,
}: {
  bot: StoryBot;
  i: number;
  state: StopState;
  youAreHere: boolean;
  lockText: string | null;
  rating: number | null;
  record: { wins: number; losses: number; draws: number } | undefined;
  canPlay: boolean;
  /** Show what a win pays (signed in only). */
  purse: boolean;
  waking: boolean;
  innerRef: Ref<HTMLLIElement> | undefined;
  /** The tactics stop is still to do: the card says so, and a tap starts the stop. */
  stopFirst: string | null;
  onOpen: () => void;
}) {
  const left = i % 2 === 1;
  const ahead = state === 'ahead';
  const beaten = state === 'beaten';
  const rewards = storyRewardsFor(bot.id);
  const blocked = !canPlay && !ahead;
  const t = useT();
  const startStopLabel = t('campaign.stop.start');
  return (
    <li ref={innerRef} className={clsx('relative flex min-h-[28rem] flex-col overflow-hidden sm:min-h-[25rem]', waking && 'world-wake')}>
      <div className={clsx('absolute inset-0', ahead && 'brightness-[.66] grayscale-[.25]')} aria-hidden>
        {/* Moving particles only where you are: ten scenes of them is a lot of motion. */}
        {youAreHere ? <SceneArt id={bot.scene} className="absolute inset-0" /> : <SceneSvg id={bot.scene} className="absolute inset-0 h-full w-full" />}
      </div>
      <RouteLine left={left} state={state} />
      {ahead && <div className="world-fog absolute inset-0" aria-hidden />}
      <div className="absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-[#1B1620] to-transparent" aria-hidden />
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#1B1620] to-transparent" aria-hidden />
      <div className={clsx('mt-auto flex w-full flex-col gap-3 p-4 pb-8 sm:my-auto sm:w-[54%] sm:p-7', left && 'sm:ml-auto')}>
        <h3 className="relative self-start bg-[#1B1620] px-3 py-1 font-serif text-2xl text-[#F6ECD2] sm:text-3xl">{STORY_PLACES[bot.id]}</h3>
        {/* The whole scene is the tap target (after:inset-0 fills it). */}
        <button
          type="button"
          onClick={blocked ? undefined : onOpen}
          aria-disabled={blocked}
          data-testid={`story-bot-${bot.id}`}
          data-state={beaten ? 'beaten' : ahead ? 'locked' : 'open'}
          className="text-left after:absolute after:inset-0"
        >
          <span className="relative flex items-start gap-4 border-2 border-text-primary bg-surface p-3 text-text-primary">
            <span className="relative shrink-0">
              <StoryPortrait id={bot.id as StoryPortraitId} expr={beaten ? 'shocked' : 'smug'} className={clsx('h-20 w-20', ahead && 'brightness-[.3] grayscale-[.4]')} title={bot.name} />
              {beaten && <BeatenTick />}
            </span>
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
              <span className="heading-md">{bot.name}</span>
              <span className="text-sm">{bot.epithet}</span>
              <span className="flex flex-wrap gap-x-3 font-mono text-xs">
                <span data-testid={`story-bot-${bot.id}-elo`}>
                  {rating != null ? `Plays like ${targetElo(rating, bot.offset)} (${offsetLabel(bot.offset)})` : offsetLabel(bot.offset)}
                </span>
                {r && (r.wins || r.losses || r.draws) ? (
                  <span>
                    {r.wins}W {r.losses}L {r.draws}D
                  </span>
                ) : null}
              </span>
              {rewards.length > 0 && (
                <span className="mt-1 flex flex-wrap items-center gap-2" data-testid={`story-bot-${bot.id}-rewards`}>
                  {rewards.map((rw) => (
                    <span key={rw.id} className="flex items-center gap-1.5 border border-text-primary/30 px-1.5 py-1">
                      <RewardPreview item={rw.item} size="sm" />
                      <span className={clsx('text-xs leading-tight', rw.item.kind === 'flair' && 'hidden sm:inline')}>{rewardTitle(rw.item)}</span>
                    </span>
                  ))}
                </span>
              )}
              {purse && <BotPurse className="mt-1" testId={`story-purse-${bot.id}`} />}
              {lockText ? (
                <span className="mt-1 flex items-center gap-1.5 text-sm">
                  <LockIcon className="h-3.5 w-3.5 shrink-0" />
                  {lockText}
                </span>
              ) : stopFirst ? (
                <span className="mt-1 flex flex-col items-start gap-2">
                  <span className="flex items-center gap-1.5 text-sm" data-testid={`story-bot-${bot.id}-stop-first`}>
                    <TrainIcon className="h-3.5 w-3.5 shrink-0" />
                    {stopFirst}
                  </span>
                  <span className="btn-primary h-9 px-4 text-xs">{startStopLabel}</span>
                </span>
              ) : (
                canPlay && <span className={clsx('mt-1 h-9 px-4 text-xs', state === 'here' ? 'btn-primary' : 'btn-outline')}>{beaten ? 'Rematch' : 'Duel'}</span>
              )}
            </span>
          </span>
        </button>
      </div>
      {youAreHere && (
        <YouAreHere left={left}>
          <StoryPortrait id="james" expr="neutral" className="h-12 w-12" title="You are here" />
        </YouAreHere>
      )}
    </li>
  );
}

/**
 * A tactics stop on the road (src/bots/campaign.ts): positions from the
 * player's own games before the duel below it. Its button starts /training on
 * them; once trained it stays cleared.
 */
function TacticsStop({
  botId,
  botName,
  done,
  count,
  onStart,
  t,
}: {
  botId: string;
  botName: string;
  done: boolean;
  count: number;
  /** Set when this stop can start now (its duel is next and open). */
  onStart: (() => void) | null;
  t: ReturnType<typeof useT>;
}) {
  return (
    <li
      className="flex flex-wrap items-center gap-x-4 gap-y-2 border-y-2 border-[#C49B2A] bg-[#1B1620] px-4 py-3 text-[#F6ECD2] sm:px-8"
      data-testid={`campaign-stop-${botId}`}
      data-state={done ? 'done' : onStart ? 'open' : 'ahead'}
    >
      <span className={clsx('inline-flex h-9 w-9 shrink-0 items-center justify-center border-2', done ? 'border-correct bg-correct text-white' : 'border-[#C49B2A] text-[#F2C94C]')}>
        {done ? <CheckIcon className="h-4 w-4" /> : <TrainIcon className="h-5 w-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold">{t('campaign.stop.title')}</span>
        <span className="text-sm">{done ? t('campaign.stop.cleared', { name: botName }) : t('campaign.stop.body', { count, name: botName })}</span>
      </span>
      {onStart && !done && (
        <button type="button" className="btn-primary h-9 px-4 text-xs" onClick={onStart} data-testid={`campaign-stop-${botId}-start`}>
          {t('campaign.stop.start')}
        </button>
      )}
    </li>
  );
}
