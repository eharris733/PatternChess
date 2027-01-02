import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { STORY, STORY_BOTS, nextStoryBot, storyBotById, storyLock } from '../bots/pathways';
import { CAMPAIGN_PATH, STOP_POSITIONS } from '../bots/campaign';
import { useStoryState } from '../hooks/useStoryState';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { StoryPortrait, type StoryPortraitId } from '../components/story/StoryPortrait';
import { Pips, useStartAtTop } from '../components/play/Pathway';
import { CheckIcon } from '../components/icons/CheckIcon';
import { LockIcon } from '../components/icons/LockIcon';
import { TrainIcon } from '../components/icons/TrainIcon';
import { useT } from '../i18n/useT';

const SceneArt = lazy(() => import('../components/story/StoryScene').then((m) => ({ default: m.SceneArt })));

/**
 * /play: the campaign (2027-01-01, feedback B3). Play is The Lord of the
 * Board, Kaleth's story, as one road: a cover with "Enter campaign" (or
 * "Continue campaign" once it's under way) and the chapters' duels in order.
 * Before each duel there's a short tactics stop of the player's own
 * positions (src/bots/campaign.ts), run from the map. Checkham City left the
 * menus then; its old links land here.
 */
export function PlayHubRoute() {
  const t = useT();
  useStartAtTop();
  const { user } = useAuth();
  const story = useStoryState();
  const supporter = useSupporter();
  const isSupporter = !!user && supporter.isSupporter;
  const pending = !story.ready;
  const beatenCount = STORY_BOTS.filter((b) => story.beaten.has(b.id)).length;
  const next = nextStoryBot(story.beaten);
  const done = !next;
  // With everyone beaten, the last challenger still stands at the door.
  const challenger = next ?? STORY_BOTS[STORY_BOTS.length - 1];
  const cta = done ? t('campaign.replay') : beatenCount > 0 ? t('campaign.continue') : t('campaign.enter');

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="play-hub">
      <h1 className="heading-xl">{t('playHub.title')}</h1>
      <Link
        to={CAMPAIGN_PATH}
        className="world-door relative flex min-h-[26rem] flex-col justify-between overflow-hidden border-2 border-text-primary text-white shadow-card md:min-h-[30rem]"
        data-testid="campaign-door"
      >
        <span className="world-zoom absolute inset-0">
          <Suspense fallback={<span className="absolute inset-0 bg-[#2A1A40]" />}>
            <SceneArt id={done ? 'home' : beatenCount === 0 ? 'portal' : challenger.scene} className="absolute inset-0" />
          </Suspense>
        </span>
        <span className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/10 to-black/85" aria-hidden />
        <span className="relative flex flex-col gap-1 p-5 [text-shadow:0_1px_6px_#000] sm:p-8">
          <span className="text-sm">{t('playHub.storyKicker')}</span>
          <span className="font-serif text-4xl leading-[1.02] sm:text-6xl">{STORY.title}</span>
          <span className="mt-1">{t('playHub.storyYou', { name: STORY.hero.name })}</span>
        </span>
        <span className="relative flex flex-col gap-4 p-5 sm:p-8">
          <span className={clsx('flex items-center gap-4', pending && 'invisible')} data-testid="campaign-next">
            <StoryPortrait id={challenger.id as StoryPortraitId} expr="smug" className="h-20 w-20 shrink-0 sm:h-24 sm:w-24" title={challenger.name} />
            <span className="flex min-w-0 flex-col gap-0.5 [text-shadow:0_1px_6px_#000]">
              <span className="text-sm">{done ? t('campaign.finished') : t('campaign.upNext')}</span>
              <span className="text-2xl font-semibold leading-tight">{challenger.name}</span>
              <span className="text-sm">{challenger.epithet}</span>
            </span>
          </span>
          <Pips done={beatenCount} of={STORY_BOTS.length} testId="campaign-progress" />
          <span className="btn-primary w-full sm:w-auto sm:self-start sm:px-10" data-testid="campaign-enter">
            {cta}
          </span>
        </span>
      </Link>

      <section className="card flex flex-col gap-4 p-4 sm:p-5" data-testid="campaign-chapters">
        <p className="flex items-center gap-2 text-sm text-text-primary">
          <TrainIcon className="h-4 w-4 shrink-0" />
          {t('campaign.howItWorks', { count: STOP_POSITIONS })}
        </p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {STORY.chapters.map((chapter) => (
            <div key={chapter.id} className="flex flex-col gap-2" data-testid={`campaign-chapter-${chapter.id}`}>
              <h2 className="heading-md flex flex-wrap items-baseline gap-x-2">
                <span>{t('campaign.chapter', { n: String(chapter.number) })}</span>
                <span className="font-serif font-normal">{chapter.title}</span>
              </h2>
              {chapter.requiresSupporter && (
                <span className="flex items-center gap-1.5 text-xs font-semibold">
                  {!isSupporter && <LockIcon className="h-3.5 w-3.5" />}
                  {t('campaign.baronChapter')}
                </span>
              )}
              <ol className="flex flex-col border-2 border-text-primary">
                {chapter.botIds.map((id, i) => {
                  const bot = storyBotById(id)!;
                  const beaten = story.beaten.has(id);
                  const isNext = next?.id === id;
                  const locked = !beaten && (!user ? !isNext : storyLock(id, story.beaten, isSupporter) !== null);
                  return (
                    <li key={id} className={clsx('flex items-center gap-3 px-3 py-2', i > 0 && 'border-t border-text-primary/20', isNext && 'bg-accent/15')}>
                      <StoryPortrait
                        id={id as StoryPortraitId}
                        expr={beaten ? 'shocked' : 'smug'}
                        className={clsx('h-10 w-10 shrink-0', locked && 'brightness-[.35] grayscale-[.4]')}
                        title={bot.name}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{bot.name}</span>
                        <span className="truncate text-xs">{bot.epithet}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 font-mono text-xs" data-testid={`campaign-duel-${id}`}>
                        {pending ? null : beaten ? (
                          <>
                            <CheckIcon className="h-3.5 w-3.5 text-correct" />
                            {t('campaign.beaten')}
                          </>
                        ) : isNext ? (
                          t('campaign.next')
                        ) : locked ? (
                          <LockIcon className="h-3.5 w-3.5" title={t('campaign.locked')} />
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
