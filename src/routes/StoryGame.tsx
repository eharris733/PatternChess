import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { STORY, STORY_BOTS, chapterOf, jamesQuote, storyBotById, storyIndex, storyQuote, type StoryBot } from '../bots/pathways';
import type { QuoteKind } from '../bots/roster';
import { targetElo } from '../bots/strength';
import { chooseStoryMove, preloadStoryEngine } from '../bots/storyEngine';
import { useBotGame } from '../hooks/useBotGame';
import { useAuth } from '../auth/useAuth';
import { BoardPanel } from '../components/BoardPanel';
import { ColorPicker, useStartAtTop, type ColorPick, type WonState } from '../components/play/Pathway';
import { BackLink } from '../components/BackLink';
import { StoryPortrait, type StoryExpression, type StoryPortraitId } from '../components/story/StoryPortrait';
import { BotGoldPaid } from '../components/bots/BotPurse';
import { MusicToggle } from '../components/story/MusicToggle';
import { StoryText } from '../components/story/StoryText';
import { SCENE_TIMBRE } from '../components/story/sceneTimbre';
import { RewardPreview } from '../components/rewards/RewardPreview';
import { markRewardsSeen } from '../components/rewards/RewardRevealHost';
import { useCosmeticsApply } from '../components/rewards/useCosmeticsApply';
import { useStoryScene } from '../state/storySceneStore';
import { openSupporterUnlock } from '../state/supporterUnlockStore';
import { recordBotGame, type RecordedBotGame } from '../services/db/bots';
import { analyzeGames } from '../services/analysisService';
import { playSound, setSoundTimbre } from '../lib/sounds';
import { playSceneMusic, stopSceneMusic } from '../lib/sceneMusic';
import { rewardTitle, storyRewardsFor } from '../lib/rewards';
import { loginUrlWithNext } from '../lib/nextPath';
import { captureEvent } from '../lib/analytics';
import { trackCtaClick } from '../services/funnelService';
import '../components/story/story.css';

const MAP = '/play/lord-of-the-board';

interface Speech {
  text: string;
  expr: StoryExpression;
  key: number;
}

/**
 * A duel in The Lord of the Board (rendered by BotGameRoute for story ids):
 * the challenger's scene behind the page, its piece sounds and music, Kaleth's
 * intro, then the shared game loop (useBotGame) at the player's rating plus
 * the challenger's offset, fixed for the game and stored with it. No take-
 * backs in a duel. A first win shows the story beat and reveals the rewards
 * on the spot; the next challenger opens (Chapter 2 needs Supporter).
 */
export function StoryGame({ bot, rating, beatenBefore, guest }: { bot: StoryBot; rating: number; beatenBefore: boolean; guest: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile, user } = useAuth();
  const apply = useCosmeticsApply();
  const [pick, setPick] = useState<ColorPick>('white');
  const [elo, setElo] = useState(() => targetElo(rating, bot.offset));
  const [speech, setSpeech] = useState<Speech>({ text: storyQuote(bot, 'greet'), expr: 'smug', key: 0 });
  const [recorded, setRecorded] = useState<RecordedBotGame | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const movesRef = useRef<HTMLOListElement>(null);
  const idx = storyIndex(bot.id);
  const chapter = chapterOf(bot.id);

  useStoryScene(bot.scene, 0.3);
  useEffect(() => {
    setSoundTimbre(SCENE_TIMBRE[bot.scene]);
    playSceneMusic(bot.scene);
    return () => {
      setSoundTimbre('default');
      stopSceneMusic();
    };
  }, [bot.scene]);

  // Load the net (and warm the engine) while the intro is on screen.
  useEffect(() => {
    preloadStoryEngine(elo);
  }, [elo]);

  const say = useCallback(
    (text: string, expr: StoryExpression) => {
      setSpeech((s) => ({ text, expr, key: s.key + 1 }));
      if (bot.silent) playSound('whisper');
    },
    [bot.silent],
  );
  const sayKind = useCallback((kind: QuoteKind, expr: StoryExpression) => say(storyQuote(bot, kind), expr), [bot, say]);

  const game = useBotGame({
    botName: bot.name,
    allowTakeBack: false,
    chooseMove: (fens, c) => chooseStoryMove(bot, elo, fens, c),
    onReact: (kind) => sayKind(kind, kind === 'yourCapture' ? 'shocked' : 'smug'),
    onLine: (text, expr) => say(bot.silent ? '…kkh…' : text, expr),
    onFinish: (r, { pgn, userColor }) => {
      setShowResult(true);
      if (r === 'win') {
        sayKind('loss', 'shocked');
        playSound('achievement');
      } else if (r === 'loss') {
        sayKind('win', 'smug');
        playSound('incorrect');
      } else {
        sayKind('draw', 'neutral');
      }
      captureEvent('story_game_end', { bot: bot.id, result: r, elo, guest });
      if (guest) return;
      void recordBotGame({
        botId: bot.id,
        userColor,
        result: r,
        moves: pgn,
        botElo: elo,
        playerName: profile?.lichessUsername || profile?.chesscomUsername || profile?.displayName || 'You',
      })
        .then((rec) => {
          setRecorded(rec);
          if (rec.firstWin) {
            captureEvent('story_beaten', { bot: bot.id, elo });
            // The popup reveals these now; the reveal modal never repeats them.
            if (user) markRewardsSeen(user.id, storyRewardsFor(bot.id).map((rw) => rw.id));
          }
          void queryClient.invalidateQueries({ queryKey: ['bots'] });
          void queryClient.invalidateQueries({ queryKey: ['games'] });
          void analyzeGames([rec.gameId], null)
            .then(() => queryClient.invalidateQueries({ queryKey: ['blunders'] }))
            .catch((err) => console.warn('[story] analysis failed', err));
        })
        .catch((err) => {
          console.warn('[story] record failed', err);
          setRecordError("Couldn't save this game. Your result still counts here.");
        });
    },
  });
  const { stage, userColor, fen, sans, lastMove, thinking, userTurn, result, premove, setPremove, drawPending, onMove, offerDraw } = game;

  const start = () => {
    const color = pick === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : pick;
    // A rematch picks up a rating that changed since (new rated games).
    setElo(targetElo(rating, bot.offset));
    setRecorded(null);
    setRecordError(null);
    setShowResult(false);
    game.start(color);
    sayKind('greet', 'smug');
    captureEvent('story_game_start', { bot: bot.id, elo: targetElo(rating, bot.offset), guest });
  };

  useEffect(() => {
    const el = movesRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [sans.length]);

  useEffect(() => {
    if (!showResult) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowResult(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showResult]);

  const nextBot = recorded?.next ? storyBotById(recorded.next) : null;
  const nextOpen = !!recorded?.unlocked;
  const earned = recorded?.firstWin ? storyRewardsFor(bot.id) : [];

  // After a first win the map shows the road ahead opening.
  const backToMap = () => navigate(MAP, recorded?.firstWin ? { state: { won: bot.id } satisfies WonState } : undefined);
  useStartAtTop(stage === 'intro');

  // ---- Intro ----
  if (stage === 'intro') {
    return (
      <div className="relative mx-auto flex max-w-5xl flex-col gap-4" data-testid="story-intro">
        <div className="flex items-center justify-between gap-3">
          <BackLink to={MAP} label={STORY.title} className="bg-surface !border-text-primary" />
          <MusicToggle scene={bot.scene} className="h-10 w-10 border-2 border-text-primary bg-surface" />
        </div>
        {/* The scene fills the page behind this; keep its right side open. */}
        <section className="before-game max-w-2xl">
          <div>
            <div className="flex flex-col gap-1 text-white [text-shadow:0_2px_8px_#000]">
              <h1 className="font-serif text-4xl leading-none sm:text-5xl">{bot.name}</h1>
              <span>{bot.epithet}</span>
            </div>
            <div className="before-game-text flex flex-col gap-2 border-2 border-[#1B1620] bg-[#F6ECD2] p-3 text-[#14141A]" data-testid="story-intro-text">
              <StoryText text={bot.intro} />
            </div>
          </div>
          <div>
            <div className="before-game-says flex items-center gap-4">
              <StoryPortrait id={bot.id as StoryPortraitId} expr="smug" className="story-fade-in h-24 w-24 shrink-0" title={bot.name} />
              <p className={clsx('speech speech-in flex-1 p-3 text-text-primary', bot.silent && 'italic')}>{speech.text}</p>
            </div>
            <div className="flex flex-col gap-3 border-2 border-text-primary bg-surface p-3 text-text-primary shadow-card">
              <span className="flex flex-wrap gap-2" data-testid="story-intro-rewards">
                {storyRewardsFor(bot.id).map((rw) => (
                  <span key={rw.id} className="flex items-center gap-2 border border-text-primary/30 p-1.5">
                    <RewardPreview item={rw.item} size="sm" />
                    {/* Phones: the badge already says the title, and a long list would push Start away. */}
                    <span className={clsx('text-xs', (rw.item.kind === 'flair' || storyRewardsFor(bot.id).length > 2) && 'hidden sm:inline')}>{rewardTitle(rw.item)}</span>
                  </span>
                ))}
              </span>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm" data-testid="story-intro-elo">
                  Plays like {elo} ({bot.offset === 0 ? 'your level' : `you ${bot.offset > 0 ? '+' : '−'}${Math.abs(bot.offset)}`})
                </span>
                <ColorPicker value={pick} onPick={setPick} />
              </div>
              <button type="button" className="btn-primary w-full" onClick={start} data-testid="story-start">
                {beatenBefore ? 'Rematch' : 'Start the duel'}
              </button>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ---- Duel ----
  const over = stage === 'over';
  return (
    <div className="relative grid grid-cols-1 gap-3 lg:[--board-chrome:calc(5rem+var(--shell-chrome,0px))] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:gap-y-4" data-testid="story-game">
      <div className="card flex items-start gap-3 p-3 lg:col-start-2 lg:row-start-1 lg:self-start lg:p-4" data-testid="story-speech">
        <StoryPortrait id={bot.id as StoryPortraitId} expr={speech.expr} className="h-14 w-14 shrink-0 lg:h-20 lg:w-20" title={bot.name} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="label">
            {bot.name} <span className="font-mono text-xs font-normal">· {elo}</span>
          </span>
          <p key={speech.key} className={clsx('speech speech-in ml-3 px-3 py-2 text-sm text-text-primary', bot.silent && 'italic')} data-testid="story-quote">
            {thinking ? (bot.silent ? '…' : 'Thinking…') : speech.text}
          </p>
        </div>
      </div>

      <div className="lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="mx-auto w-full max-w-[calc(100dvh-22rem)] lg:max-w-none">
          <BoardPanel
            fen={fen}
            orientation={userColor}
            movableFor={stage === 'playing' ? userColor : null}
            lastMove={lastMove}
            onMove={onMove}
            premovable
            premove={premove}
            onPremove={setPremove}
          />
          <div className="card mt-1 flex h-8 items-center justify-between gap-2 px-2 py-0 text-sm text-text-primary" data-testid="story-status" aria-live="polite">
            {over ? (
              <span>Duel over</span>
            ) : thinking ? (
              <span className="flex items-center gap-2">
                <span className="flex gap-1" aria-hidden>
                  {[0, 1, 2].map((i) => (
                    <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold-dark" style={{ animationDelay: `${i * 200}ms` }} />
                  ))}
                </span>
                {bot.name} is thinking…
              </span>
            ) : userTurn ? (
              <span>Your move</span>
            ) : (
              <span />
            )}
            <MusicToggle scene={bot.scene} className="-mr-2 h-8 w-10" />
          </div>
        </div>
      </div>

      <section className="card flex flex-col gap-3 p-3 lg:col-start-2 lg:row-start-2 lg:self-start lg:p-4" data-testid="story-controls">
        <ol
          ref={movesRef}
          className="flex min-h-5 flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap font-mono text-sm lg:max-h-48 lg:flex-wrap lg:gap-y-1 lg:overflow-y-auto lg:whitespace-normal"
          data-testid="story-moves"
        >
          {sans.map((san, i) =>
            i % 2 === 0 ? (
              <li key={i} className="shrink-0">
                <span className="text-gold-dark">{i / 2 + 1}.</span> {san} {sans[i + 1] ?? ''}
              </li>
            ) : null,
          )}
        </ol>
        {over ? (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className="btn-primary h-9 px-2 text-xs" onClick={() => setShowResult(true)} data-testid="story-show-result">
              Result
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={start}>
              Rematch
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={backToMap}>
              The map
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => void offerDraw()} disabled={!userTurn || drawPending} data-testid="story-draw">
              Draw?
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={game.resign} data-testid="story-resign">
              Resign
            </button>
          </div>
        )}
      </section>

      {over && result && showResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/50 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Duel result"
          onClick={() => setShowResult(false)}
          data-testid="story-result-popup"
        >
          <section
            className="card relative flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
            data-testid="story-result"
            data-result={result}
          >
            <div className="flex items-center gap-3">
              <StoryPortrait id="james" expr={result === 'win' ? 'smug' : result === 'loss' ? 'shocked' : 'neutral'} className="h-16 w-16 shrink-0" title={STORY.hero.name} />
              <div className="flex flex-col">
                <h2 className="heading-lg">{result === 'win' ? 'You win' : result === 'loss' ? `${bot.name} wins` : 'Draw'}</h2>
                <span className="text-sm text-text-primary">James: “{jamesQuote(result)}”</span>
              </div>
            </div>
            <BotGoldPaid recorded={recorded} />
            {recorded?.firstWin && (
              <div className="speech ml-3 flex flex-col gap-2 p-3 text-sm text-text-primary" data-testid="story-defeat">
                <StoryText text={bot.defeat} />
              </div>
            )}
            {earned.length > 0 && (
              <div className="flex flex-col gap-2 border-2 border-gold-dark bg-surface-3 p-3" data-testid="story-rewards-earned">
                <span className="label">{bot.rewardText}</span>
                {earned.map((rw) => (
                  <div key={rw.id} className="flex items-center gap-3">
                    <RewardPreview item={rw.item} size="sm" />
                    <span className="flex-1 text-sm">{rewardTitle(rw.item)}</span>
                    <button
                      type="button"
                      className="btn-outline h-8 px-2 text-xs"
                      disabled={applied.has(rw.id)}
                      onClick={() => {
                        apply(rw.item);
                        setApplied((s) => new Set(s).add(rw.id));
                        captureEvent('story_reward_used', { reward: rw.id });
                      }}
                      data-testid={`story-use-${rw.id}`}
                    >
                      {applied.has(rw.id) ? 'On' : 'Use it now'}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {nextBot && (
              <div className="flex items-center gap-3 border-2 border-text-primary bg-surface p-3" data-testid="story-next">
                <StoryPortrait id={nextBot.id as StoryPortraitId} expr="smug" className="h-12 w-12 shrink-0" title={nextBot.name} />
                <span className="flex-1 text-sm">
                  <span className="font-semibold">Next:</span> {nextBot.name}
                </span>
                {nextOpen ? (
                  <button type="button" className="btn-primary h-9 px-3 text-xs" onClick={() => navigate(`/play/${nextBot.id}`)} data-testid="story-face-next">
                    Duel {nextBot.name}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary h-9 px-3 text-xs"
                    onClick={() => openSupporterUnlock({ item: `Chapter 2 of ${STORY.title}`, earnHint: null })}
                    data-testid="story-next-supporter"
                  >
                    Continue the story
                  </button>
                )}
              </div>
            )}
            {guest && (
              <div className="flex flex-col gap-3 border-2 border-gold-dark bg-surface-3 p-3" data-testid="story-guest-cta">
                <p className="text-sm text-text-primary">Sign up to save this duel, keep your rewards and meet the next challenger.</p>
                <Link to={loginUrlWithNext(MAP)} className="btn-primary" onClick={() => trackCtaClick('story_result')} data-testid="story-guest-signup">
                  Sign up
                </Link>
              </div>
            )}
            {recordError && <p className="text-sm text-incorrect">{recordError}</p>}
            {recorded && (
              <Link to={`/review/${recorded.gameId}`} className="btn-outline" data-testid="story-review">
                Review this game
              </Link>
            )}
            <button type="button" className="btn-outline" onClick={start} data-testid="story-rematch">
              Rematch
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-outline px-2" onClick={() => setShowResult(false)} data-testid="story-see-board">
                See the board
              </button>
              <button type="button" className="btn-outline px-2" onClick={backToMap}>
                The map
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
