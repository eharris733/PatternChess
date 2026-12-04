import { useEffect, useState } from 'react';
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
  rememberPathway,
  storyBotById,
  storyIndex,
  storyLock,
  type SceneId,
  type StoryBot,
  type StoryChapter,
} from '../bots/pathways';
import { targetElo } from '../bots/strength';
import { useAuth } from '../auth/useAuth';
import { useSupporter } from '../hooks/useSupporter';
import { useStoryState } from '../hooks/useStoryState';
import { useStoryScene } from '../state/storySceneStore';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { acceptApollyonDeal } from '../services/db/bots';
import { loginUrlWithNext } from '../lib/nextPath';
import { rewardTitle, storyRewardsFor } from '../lib/rewards';
import { captureEvent } from '../lib/analytics';
import { StoryPortrait, type StoryPortraitId } from '../components/story/StoryPortrait';
import { StoryText } from '../components/story/StoryText';
import { SelfRatingPicker } from '../components/story/SelfRatingPicker';
import { RewardPreview } from '../components/rewards/RewardPreview';
import { BackLink } from '../components/BackLink';
import { Skeleton } from '../components/Skeleton';
import { LockIcon } from '../components/icons/LockIcon';
import { CheckIcon } from '../components/icons/CheckIcon';

const PATH = '/play/lord-of-the-board';

/** A name mid-sentence: "The Graegan" reads "the Graegan". */
function midSentence(name: string): string {
  return name.startsWith('The ') ? `the ${name.slice(4)}` : name;
}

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
  useEffect(() => rememberPathway('lord-of-the-board'), []);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const guest = !user;
  const supporter = useSupporter();
  const story = useStoryState();
  const isSupporter = !guest && supporter.isSupporter;
  const pending = !story.ready || (!guest && supporter.isPending);
  const next = nextStoryBot(story.beaten);
  const finished = !next;
  const [showPrologue, setShowPrologue] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [savingRating, setSavingRating] = useState(false);
  const [dealBusy, setDealBusy] = useState(false);
  const [dealError, setDealError] = useState<string | null>(null);
  const record = new Map(story.record.map((r) => [r.bot_id, r]));

  const scene: SceneId = finished ? 'home' : story.beaten.size === 0 ? 'portal' : next.scene;
  useStoryScene(pending ? null : scene, 0.25);

  const needsRating = story.rating == null;
  const prologueOpen = showPrologue || (!pending && story.beaten.size === 0);

  const open = (bot: StoryBot) => {
    const i = storyIndex(bot.id);
    if (guest) {
      if (i < GUEST_STORY_BOTS) navigate(`/play/${bot.id}`);
      else navigate(loginUrlWithNext(PATH));
      return;
    }
    const lock = storyLock(bot.id, story.beaten, isSupporter);
    if (lock === null) {
      navigate(`/play/${bot.id}`);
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
    ? `They play relative to your ${fromGames.rating} (from your recent ${fromGames.platform === 'chesscom' ? 'Chess.com' : 'Lichess'} games${fromGames.platform === 'chesscom' ? ', on the Lichess scale' : ''}).`
    : story.rating != null
      ? `They play relative to your ${story.rating}.`
      : null;

  const offered = dealOffered(story.beaten, isSupporter);
  const accepted = story.deal.dealAcceptedAt != null;
  const dealDone = dealComplete(story.deal);
  const showDeal = !guest && story.beaten.has(STORY.deal.offeredAfter) && (offered || accepted);

  return (
    <div className="relative mx-auto flex max-w-3xl flex-col gap-5" data-testid="story-map">
      <BackLink to="/play" label="Play" className="bg-surface !border-text-primary" />
      <section className="card flex flex-col gap-4 p-5" data-testid="story-hero">
        <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
          <StoryPortrait id="james" expr={finished ? 'smug' : 'neutral'} className="h-28 w-28 shrink-0" title={STORY.hero.name} />
          <div className="flex flex-col gap-2 text-center sm:text-left">
            <h1 className="heading-xl">{STORY.title}</h1>
            <span className="text-sm text-text-primary">{STORY.byline}</span>
            <p className="text-text-primary">
              You are {STORY.hero.name}. {STORY.hero.tagline}
            </p>
            <span className="font-mono text-sm" data-testid="story-progress">
              {pending ? '…' : `${story.beaten.size} of ${STORY_BOTS.length} challengers beaten`}
            </span>
          </div>
        </div>
        {!pending && (
          <div className="flex flex-col gap-2 border-t-2 border-text-primary/15 pt-3" data-testid="story-rating">
            {needsRating || ratingOpen ? (
              <>
                <span className="label">How strong are you?</span>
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
        {guest && (
          <Link to={loginUrlWithNext(PATH)} className="btn-primary self-center sm:self-start" data-testid="story-guest-signup">
            Sign up to follow the story
          </Link>
        )}
      </section>

      <section className="card flex flex-col gap-3 p-5" data-testid="story-prologue">
        <button type="button" className="flex items-center justify-between gap-2 text-left" onClick={() => setShowPrologue((v) => !v)} aria-expanded={prologueOpen}>
          <span className="heading-md">{STORY.prologue.title}</span>
          <span className="font-mono text-xs">{prologueOpen ? 'Hide' : 'Read'}</span>
        </button>
        {prologueOpen && <StoryText text={STORY.prologue.text} className="text-text-primary" />}
      </section>

      {pending ? (
        <div className="flex flex-col gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full" />
          ))}
        </div>
      ) : (
        STORY.chapters.map((chapter) => (
          <ChapterBlock
            key={chapter.id}
            chapter={chapter}
            guest={guest}
            isSupporter={isSupporter}
            beaten={story.beaten}
            rating={story.rating}
            nextId={next?.id ?? null}
            record={record}
            needsRating={needsRating}
            onOpen={open}
            after={
              chapter.id === STORY.interlude.afterChapter ? (
                <section className="card flex items-center justify-between gap-3 p-4 opacity-90" data-testid="story-interlude">
                  <span className="heading-md">{STORY.interlude.title}</span>
                  <span className="font-mono text-xs uppercase">{STORY.interlude.status}</span>
                </section>
              ) : null
            }
          />
        ))
      )}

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

      {finished && (
        <section className="card flex flex-col gap-3 p-5" data-testid="story-epilogue">
          <h2 className="heading-lg">Epilogue</h2>
          <StoryText text={STORY.epilogue.home} className="text-text-primary" />
        </section>
      )}

      <p className="self-center border border-text-primary/30 bg-surface px-3 py-2 text-center text-xs text-text-primary">
        Every challenger adapts to your rating: Maia, a neural net trained on human games (CSSLab, GPL-3.0), with Stockfish checking its moves at the top end.
      </p>
    </div>
  );
}

function ChapterBlock({
  chapter,
  guest,
  isSupporter,
  beaten,
  rating,
  nextId,
  record,
  needsRating,
  onOpen,
  after,
}: {
  chapter: StoryChapter;
  guest: boolean;
  isSupporter: boolean;
  beaten: ReadonlySet<string>;
  rating: number | null;
  nextId: string | null;
  record: Map<string, { wins: number; losses: number; draws: number }>;
  needsRating: boolean;
  onOpen: (bot: StoryBot) => void;
  after: React.ReactNode;
}) {
  const locked = chapter.requiresSupporter && !isSupporter;
  return (
    <>
      <section className="flex flex-col gap-3" data-testid={`story-chapter-${chapter.id}`}>
        <header className="card flex flex-wrap items-baseline justify-between gap-2 p-4">
          <div className="flex flex-col">
            <span className="font-mono text-xs uppercase text-gold-dark">Chapter {chapter.number}</span>
            <h2 className="heading-lg">{chapter.title}</h2>
            <span className="text-sm">{chapter.place}</span>
          </div>
          {chapter.requiresSupporter && (
            <span className={clsx('inline-flex items-center gap-1 border-2 border-text-primary px-2 py-0.5 font-mono text-xs', locked ? 'bg-surface' : 'bg-gold-light')}>
              {locked && <LockIcon className="h-3 w-3" />}
              Supporter chapter
            </span>
          )}
        </header>
        <ol className="flex flex-col gap-3">
          {chapter.botIds.map((id) => {
            const bot = storyBotById(id)!;
            const i = storyIndex(id);
            const lock = guest ? (i < GUEST_STORY_BOTS ? null : 'guest') : storyLock(id, beaten, isSupporter);
            const isBeaten = beaten.has(id);
            const isNext = nextId === id;
            const r = record.get(id);
            const prev = i > 0 ? STORY_BOTS[i - 1] : null;
            const rewards = storyRewardsFor(id);
            const plays = rating != null ? targetElo(rating, bot.offset) : null;
            const canPlay = lock === null && !needsRating;
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => (needsRating && lock === null ? undefined : onOpen(bot))}
                  aria-disabled={needsRating && lock === null}
                  data-testid={`story-bot-${id}`}
                  data-state={isBeaten ? 'beaten' : lock === null ? 'open' : 'locked'}
                  className={clsx(
                    'card flex w-full flex-col gap-3 p-3 text-left transition-transform sm:flex-row sm:items-center',
                    canPlay && 'hover:-translate-y-0.5',
                    lock !== null && 'opacity-80',
                    isNext && lock === null && 'ring-4 ring-gold-light',
                  )}
                >
                  <div className="relative h-20 w-20 shrink-0 self-center sm:self-auto">
                    <StoryPortrait
                      id={id as StoryPortraitId}
                      expr={isBeaten ? 'shocked' : isNext ? 'smug' : 'neutral'}
                      className={clsx('h-20 w-20', lock !== null && 'grayscale')}
                      title={bot.name}
                    />
                    {isBeaten && (
                      <span className="absolute -right-2 -top-2 inline-flex h-7 w-7 items-center justify-center border-2 border-text-primary bg-correct text-white">
                        <CheckIcon className="h-4 w-4" />
                      </span>
                    )}
                    {lock !== null && (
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
                      {id === STORY.deal.botId && <span className="font-mono text-xs uppercase text-incorrect">Final duel</span>}
                    </span>
                    <span className="text-sm">{bot.epithet}</span>
                    <span className="flex flex-wrap gap-x-3 font-mono text-xs">
                      <span data-testid={`story-bot-${id}-elo`}>
                        {plays != null ? `Plays like ${plays} (${offsetLabel(bot.offset)})` : offsetLabel(bot.offset)}
                      </span>
                      {r && (r.wins || r.losses || r.draws) ? (
                        <span>
                          {r.wins}W {r.losses}L {r.draws}D
                        </span>
                      ) : null}
                    </span>
                    {lock === 'previous' && prev && <span className="text-xs">Beat {midSentence(prev.name)} to continue</span>}
                    {lock === 'supporter' && <span className="text-xs">Chapter 2 is for supporters</span>}
                    {lock === 'guest' && <span className="text-xs">Sign up to continue the story</span>}
                    {rewards.length > 0 && (
                      <span className="mt-1 flex flex-wrap items-center gap-2" data-testid={`story-bot-${id}-rewards`}>
                        {rewards.map((rw) => (
                          <span key={rw.id} className={clsx('flex items-center gap-1.5 border border-text-primary/30 bg-surface px-1.5 py-1', !isBeaten && 'opacity-80')}>
                            <RewardPreview item={rw.item} size="sm" />
                            <span className="text-[11px] leading-tight">{rewardTitle(rw.item)}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                  {canPlay && (
                    <span className={clsx('h-9 shrink-0 self-start px-4 text-xs sm:self-center', isNext ? 'btn-primary' : 'btn-outline')}>
                      {isBeaten ? 'Rematch' : 'Duel'}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      {after}
    </>
  );
}
