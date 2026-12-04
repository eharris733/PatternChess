import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { BOTS, CITY, HERO, nextBot } from '../bots/roster';
import { STORY, STORY_BOTS, nextStoryBot } from '../bots/pathways';
import { useBotProgress } from '../hooks/useBotProgress';
import { useAuth } from '../auth/useAuth';
import { BotPortrait, type PortraitId } from '../components/bots/BotPortrait';
import { StoryPortrait, type StoryPortraitId } from '../components/story/StoryPortrait';
import { PortalIcon } from '../components/icons/PortalIcon';

const SceneArt = lazy(() => import('../components/story/StoryScene').then((m) => ({ default: m.SceneArt })));

/**
 * /play: the two pathways. Checkham City, the comic-book ladder of fixed-
 * strength villains, and The Lord of the Board, Kaleth's story whose
 * challengers adapt to your rating. Each card shows progress and who's next.
 */
export function PlayHubRoute() {
  const { user } = useAuth();
  const progress = useBotProgress();
  const beaten = new Set(progress.data?.beaten ?? []);
  const pending = !!user && progress.isPending;
  const cityBeaten = BOTS.filter((b) => beaten.has(b.id)).length;
  const storyBeaten = STORY_BOTS.filter((b) => beaten.has(b.id)).length;
  const nextVillain = nextBot(beaten);
  const nextChallenger = nextStoryBot(beaten);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6" data-testid="play-hub">
      <header className="flex flex-col gap-1">
        <h1 className="heading-xl">Play</h1>
        <p className="text-text-primary">Two pathways of bots that play like people. Every game you finish joins your training.</p>
      </header>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Link
          to="/play/lord-of-the-board"
          className="group relative flex min-h-[22rem] flex-col justify-end overflow-hidden border-2 border-text-primary shadow-card transition-transform hover:-translate-y-0.5"
          data-testid="pathway-lord-of-the-board"
        >
          <Suspense fallback={<div className="absolute inset-0 bg-[#2A1A40]" />}>
            <SceneArt id={nextChallenger?.scene ?? 'home'} className="absolute inset-0" />
          </Suspense>
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" aria-hidden />
          <div className="relative flex items-end gap-3 p-4">
            <StoryPortrait id={(nextChallenger?.id ?? 'james') as StoryPortraitId} expr="smug" className="h-20 w-20 shrink-0" title={nextChallenger?.name ?? STORY.hero.name} />
            <div className="flex min-w-0 flex-col gap-1 text-white">
              <span className="flex items-center gap-1 font-mono text-xs uppercase">
                <PortalIcon className="h-3.5 w-3.5" /> A story by Kaleth
              </span>
              <span className="text-2xl font-semibold leading-tight">{STORY.title}</span>
              <span className="text-sm">You are {STORY.hero.name}, far from home. Ten challengers who play relative to your rating.</span>
              <span className="font-mono text-xs" data-testid="pathway-story-progress">
                {pending ? '…' : nextChallenger ? `${storyBeaten} of ${STORY_BOTS.length} beaten · Next: ${nextChallenger.name}` : 'Story complete'}
              </span>
            </div>
          </div>
        </Link>
        <Link
          to="/play/checkham-city"
          className="group relative flex min-h-[22rem] flex-col justify-end overflow-hidden border-2 border-text-primary bg-surface shadow-card transition-transform hover:-translate-y-0.5"
          data-testid="pathway-checkham-city"
        >
          <div className="halftone absolute inset-0 opacity-50" aria-hidden />
          <div className="relative flex flex-1 items-center justify-center p-4">
            <BotPortrait id="bishopman" expr="smug" className="h-36 w-36" title={HERO.name} />
          </div>
          <div className="relative flex items-end gap-3 border-t-2 border-text-primary bg-surface p-4">
            {nextVillain && <BotPortrait id={nextVillain.id as PortraitId} expr="smug" className="h-16 w-16 shrink-0" title={nextVillain.name} />}
            <div className="flex min-w-0 flex-col gap-1">
              <span className="font-mono text-xs uppercase text-gold-dark">{CITY}</span>
              <span className="text-2xl font-semibold leading-tight">You are {HERO.name}</span>
              <span className="text-sm">{BOTS.length} villains at fixed ratings, from {BOTS[0].elo} to {BOTS[BOTS.length - 1].elo}.</span>
              <span className="font-mono text-xs" data-testid="pathway-city-progress">
                {pending ? '…' : nextVillain ? `${cityBeaten} of ${BOTS.length} beaten · Next: ${nextVillain.name}` : 'City cleaned up'}
              </span>
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
