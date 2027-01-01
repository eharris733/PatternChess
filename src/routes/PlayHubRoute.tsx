import { lazy, Suspense, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { BOTS, CITY, HERO, nextBot } from '../bots/roster';
import { STORY, STORY_BOTS, nextStoryBot } from '../bots/pathways';
import { useBotProgress } from '../hooks/useBotProgress';
import { useAuth } from '../auth/useAuth';
import { BotPortrait, type PortraitId } from '../components/bots/BotPortrait';
import { StoryPortrait, type StoryPortraitId } from '../components/story/StoryPortrait';
import { Pips, useStartAtTop } from '../components/play/Pathway';
import { Rain, Signal, Skyline } from '../components/play/CityArt';
import { useT } from '../i18n/useT';

const SceneArt = lazy(() => import('../components/story/StoryScene').then((m) => ({ default: m.SceneArt })));

/**
 * /play: two doors. Checkham City, the comic-book ladder of fixed-strength
 * villains, and The Lord of the Board, Kaleth's story whose challengers adapt
 * to your rating. Each door shows the world where you left it and who is
 * waiting there.
 */
export function PlayHubRoute() {
  const t = useT();
  useStartAtTop();
  const { user } = useAuth();
  const progress = useBotProgress();
  const beaten = new Set(progress.data?.beaten ?? []);
  const pending = !!user && progress.isPending;
  const cityBeaten = BOTS.filter((b) => beaten.has(b.id)).length;
  const storyBeaten = STORY_BOTS.filter((b) => beaten.has(b.id)).length;
  // With everyone beaten, the last opponent still stands at the door.
  const villain = nextBot(beaten) ?? BOTS[BOTS.length - 1];
  const challenger = nextStoryBot(beaten) ?? STORY_BOTS[STORY_BOTS.length - 1];
  const cityDone = cityBeaten === BOTS.length;
  const storyDone = storyBeaten === STORY_BOTS.length;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="play-hub">
      <h1 className="heading-xl">{t('playHub.title')}</h1>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Door
          to="/play/lord-of-the-board"
          testId="lord-of-the-board"
          kicker={t('playHub.storyKicker')}
          title={<span className="font-serif font-normal">{STORY.title}</span>}
          you={t('playHub.storyYou', { name: STORY.hero.name })}
          name={challenger.name}
          says={storyDone ? challenger.quotes.loss[0] : challenger.quotes.greet[0]}
          done={storyBeaten}
          of={STORY_BOTS.length}
          pending={pending}
          enter={t('playHub.enter')}
          face={<StoryPortrait id={challenger.id as StoryPortraitId} expr="smug" className="h-24 w-24 shrink-0" title={challenger.name} />}
          art={
            <Suspense fallback={<span className="absolute inset-0 bg-[#2A1A40]" />}>
              <SceneArt id={storyDone ? 'home' : storyBeaten === 0 ? 'portal' : challenger.scene} className="absolute inset-0" />
            </Suspense>
          }
        />
        <Door
          to="/play/checkham-city"
          testId="checkham-city"
          kicker={t('playHub.cityKicker')}
          title={CITY}
          you={cityDone ? t('playHub.cityYouDone', { name: HERO.name }) : t('playHub.cityYou', { name: HERO.name })}
          name={villain.name}
          says={cityDone ? villain.quotes.loss[1] : villain.quotes.greet[0]}
          done={cityBeaten}
          of={BOTS.length}
          pending={pending}
          enter={t('playHub.enter')}
          face={<BotPortrait id={villain.id as PortraitId} expr="smug" className="h-24 w-24 shrink-0" title={villain.name} />}
          art={
            <>
              <Skyline i={BOTS.indexOf(villain)} lit={cityDone} />
              <Signal box="715 -150 420 600" />
              <Rain />
            </>
          }
        />
      </div>
    </div>
  );
}

function Door(p: {
  to: string;
  testId: string;
  kicker: string;
  title: ReactNode;
  you: string;
  name: string;
  says: string;
  done: number;
  of: number;
  pending: boolean;
  enter: string;
  face: ReactNode;
  art: ReactNode;
}) {
  return (
    <Link
      to={p.to}
      className="world-door relative flex min-h-[29rem] flex-col justify-between overflow-hidden border-2 border-text-primary text-white shadow-card md:min-h-[max(21rem,min(35rem,calc(100dvh-8.5rem)))]"
      data-testid={`pathway-${p.testId}`}
    >
      <span className="world-zoom absolute inset-0">{p.art}</span>
      <span className="absolute inset-0 bg-gradient-to-b from-black/80 via-black/10 to-black/85" aria-hidden />
      <span className="relative flex flex-col gap-1 p-5 [text-shadow:0_1px_6px_#000]">
        <span className="text-sm">{p.kicker}</span>
        <span className="text-4xl font-bold leading-[1.02] tracking-tight sm:text-5xl">{p.title}</span>
        <span className="mt-1">{p.you}</span>
      </span>
      <span className="relative flex flex-col gap-4 p-5">
        <span className={clsx('flex items-center gap-4', p.pending && 'invisible')}>
          {p.face}
          <span className="speech min-w-0 flex-1 p-3 text-sm text-text-primary" data-testid={`pathway-${p.testId}-says`}>
            <span className="block font-semibold">{p.name}</span>
            {p.says}
          </span>
        </span>
        <Pips done={p.done} of={p.of} testId={`pathway-${p.testId}-progress`} />
        <span className="btn-primary w-full">{p.enter}</span>
      </span>
    </Link>
  );
}
