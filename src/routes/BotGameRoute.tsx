import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BOTS, botById, HERO, heroQuote, isBotUnlocked, quote, type Bot, type QuoteKind } from '../bots/roster';
import { chooseBotMove, preloadNet } from '../bots/maiaEngine';
import { useBotProgress } from '../hooks/useBotProgress';
import { useSupporter } from '../hooks/useSupporter';
import { useAuth } from '../auth/useAuth';
import { BoardPanel } from '../components/BoardPanel';
import { BotPortrait, type Expression, type PortraitId } from '../components/bots/BotPortrait';
import { BotGoldPaid } from '../components/bots/BotPurse';
import { Landmark, Rain, Skyline } from '../components/play/CityArt';
import { ColorPicker, useStartAtTop, type ColorPick, type WonState } from '../components/play/Pathway';
import { BackLink } from '../components/BackLink';
import { recordBotGame, type RecordedBotGame } from '../services/db/bots';
import { analyzeGames } from '../services/analysisService';
import { useBotGame } from '../hooks/useBotGame';
import { playSound } from '../lib/sounds';
import { loginUrlWithNext } from '../lib/nextPath';
import { trackCtaClick } from '../services/funnelService';
import { GUEST_STORY_BOTS, isStoryBotUnlocked, storyBotById, storyIndex, type StoryBot } from '../bots/pathways';
import { useStoryState } from '../hooks/useStoryState';
import { StoryGame } from './StoryGame';
import { CoinIcon } from '../components/icons/CoinIcon';
import { GOLD_RATES } from '../lib/gold';
import { useT } from '../i18n/useT';

const CITY_PATH = '/play/checkham-city';


interface Speech {
  text: string;
  expr: Expression;
  key: number;
}

/**
 * /play/:botId — a game against one villain (Maia net + style), on the
 * shared loop in useBotGame. Untimed, free takebacks, offer a draw or resign. The villain reacts in a speech
 * bubble; the finished game is recorded (bots.recordGame), analysed for
 * blunders like any synced game, and can be reviewed. The result is a popup
 * over the board; the bubble, board and controls fit a phone screen.
 *
 * Signed out, a guest plays the first two villains: nothing is recorded and
 * the result popup asks them to sign up instead.
 */
export function BotGameRoute() {
  const { botId = '' } = useParams();
  const { user } = useAuth();
  const guest = !user;
  const bot = botById(botId);
  const progress = useBotProgress();
  const supporter = useSupporter();
  const storyBot = storyBotById(botId);
  if (storyBot) return <StoryGameGate bot={storyBot} guest={guest} />;
  if (!bot) return <Navigate to="/play" replace />;
  if (!guest && (progress.isPending || supporter.isPending)) return <div className="mx-auto max-w-4xl" aria-busy="true" />;
  const beaten = new Set(guest ? [] : progress.data?.beaten ?? []);
  if (!isBotUnlocked(bot.id, beaten, !guest && supporter.isSupporter)) return <Navigate to={CITY_PATH} replace />;
  return <BotGame key={bot.id} bot={bot} beatenBefore={beaten.has(bot.id)} guest={guest} />;
}

/** A story duel opens only in order (Chapter 2 for supporters) and once the player's rating is known. */
function StoryGameGate({ bot, guest }: { bot: StoryBot; guest: boolean }) {
  const story = useStoryState();
  const supporter = useSupporter();
  if (!story.ready || (!guest && supporter.isPending)) return <div className="mx-auto max-w-4xl" aria-busy="true" />;
  const open = guest ? storyIndex(bot.id) < GUEST_STORY_BOTS : isStoryBotUnlocked(bot.id, story.beaten, supporter.isSupporter);
  if (!open || story.rating == null) return <Navigate to="/play/lord-of-the-board" replace />;
  return <StoryGame key={bot.id} bot={bot} rating={story.rating} beatenBefore={story.beaten.has(bot.id)} guest={guest} />;
}

function BotGame({ bot, beatenBefore, guest }: { bot: Bot; beatenBefore: boolean; guest: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const [pick, setPick] = useState<ColorPick>('white');
  const [speech, setSpeech] = useState<Speech>({ text: quote(bot, 'greet'), expr: 'smug', key: 0 });
  const [recorded, setRecorded] = useState<RecordedBotGame | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const movesRef = useRef<HTMLOListElement>(null);

  // Fetch the net while the intro is on screen.
  useEffect(() => {
    void preloadNet(bot.net).catch(() => {});
  }, [bot.net]);

  const say = useCallback((kind: QuoteKind | string, expr: Expression, literal = false) => {
    setSpeech((s) => ({ text: literal ? kind : quote(bot, kind as QuoteKind), expr, key: s.key + 1 }));
  }, [bot]);

  const game = useBotGame({
    botName: bot.name,
    allowTakeBack: true,
    chooseMove: (fens, c) => chooseBotMove(bot.net, bot.style, fens, c),
    onReact: (kind) => say(kind, kind === 'yourCapture' ? 'shocked' : 'smug'),
    onLine: (text, expr) => say(text, expr, true),
    onFinish: (r, { pgn, userColor }) => {
      setShowResult(true);
      if (r === 'win') {
        say('loss', 'shocked');
        playSound('achievement');
      } else if (r === 'loss') {
        say('win', 'smug');
        playSound('incorrect');
      } else {
        say('draw', 'neutral');
      }
      // A guest's game isn't saved: the popup asks them to sign up.
      if (guest) return;
      void recordBotGame({
        botId: bot.id,
        userColor,
        result: r,
        moves: pgn,
        playerName: profile?.lichessUsername || profile?.chesscomUsername || profile?.displayName || 'You',
      })
        .then((rec) => {
          setRecorded(rec);
          void queryClient.invalidateQueries({ queryKey: ['bots'] });
          void queryClient.invalidateQueries({ queryKey: ['games'] });
          // Its blunders join the training queue, like any synced game.
          void analyzeGames([rec.gameId], null)
            .then(() => queryClient.invalidateQueries({ queryKey: ['blunders'] }))
            .catch((err) => console.warn('[bots] analysis failed', err));
        })
        .catch((err) => {
          console.warn('[bots] record failed', err);
          setRecordError("Couldn't save this game. Your result still counts here.");
        });
    },
  });
  const { stage, userColor, fen, sans, lastMove, thinking, userTurn, result, premove, setPremove, drawPending, onMove, takeBack, offerDraw } = game;

  const start = () => {
    const color = pick === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : pick;
    setRecorded(null);
    setRecordError(null);
    setShowResult(false);
    game.start(color);
    say('greet', 'smug');
  };

  // The phone's move list is one line: keep the latest move in view.
  useEffect(() => {
    const el = movesRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [sans.length]);

  // Escape closes the result popup (the final position stays on the board).
  useEffect(() => {
    if (!showResult) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowResult(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showResult]);

  const idx = BOTS.findIndex((b) => b.id === bot.id);
  const unlockedBot = recorded?.unlocked ? botById(recorded.unlocked) : null;

  // After a first win the city shows what it changed.
  const backToCity = () => navigate(CITY_PATH, recorded?.firstWin ? { state: { won: bot.id } satisfies WonState } : undefined);
  useStartAtTop(stage === 'intro');

  // ---- Intro panel ----
  if (stage === 'intro') {
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="bot-intro">
        <BackLink to={CITY_PATH} label="Checkham City" />
        <section className="relative overflow-hidden border-2 border-text-primary shadow-card">
          <Skyline i={idx} lit={beatenBefore} />
          <div className="before-game-landmark absolute left-[74%] top-4 h-[8.5rem] w-[10rem] -translate-x-1/2 sm:left-[77%] sm:top-[12%] sm:h-[23rem] sm:w-[26rem]">
            <Landmark i={idx} />
          </div>
          <Rain />
          <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/25 to-transparent" aria-hidden />
          <div className="before-game relative min-h-[min(36rem,calc(100dvh-9rem))] justify-end p-4 sm:w-[62%] sm:p-7">
            <div>
              <h1 className="before-game-title mr-32 mt-16 text-4xl font-bold leading-none tracking-tight text-white [text-shadow:0_2px_10px_#000] sm:mr-0 sm:mt-0 sm:text-5xl">{bot.name}</h1>
              <p className="before-game-text border-2 border-[#14141A] bg-[#FFF3C4] p-3 text-[#14141A]" data-testid="bot-intro-text">
                {bot.intro}
              </p>
            </div>
            <div>
              <div className="before-game-says flex items-center gap-4">
                <BotPortrait id={bot.id as PortraitId} expr="smug" className="h-20 w-20 shrink-0 sm:h-24 sm:w-24" title={bot.name} />
                <p className="speech speech-in flex-1 p-3 text-text-primary">{speech.text}</p>
              </div>
              <div className="flex flex-col gap-3 border-2 border-text-primary bg-surface p-3 text-text-primary">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Plays like <span className="font-mono font-bold">{bot.elo}</span>
                  </span>
                  <ColorPicker value={pick} onPick={setPick} />
                </div>
                {!beatenBefore && !guest && (
                  <span className="flex items-center gap-2 text-sm font-bold" data-testid="bot-first-win">
                    <CoinIcon className="h-4 w-4 shrink-0" />
                    {t('bots.firstWin', { count: GOLD_RATES.bot_win })}
                  </span>
                )}
                <button type="button" className="btn-primary w-full" onClick={start} data-testid="bot-start">
                  {beatenBefore ? 'Rematch' : 'Start the game'}
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ---- Game ----
  // Phone: bubble, board, controls stacked to fit one screen (the board gives
  // way on short screens). Desktop: the board left, bubble + controls right.
  const over = stage === 'over';
  return (
    <div
      className="grid grid-cols-1 gap-3 lg:[--board-chrome:calc(5rem+var(--shell-chrome,0px))] lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:gap-y-4"
      data-testid="bot-game"
    >
      <div className="card flex items-start gap-3 p-3 lg:col-start-2 lg:row-start-1 lg:self-start lg:p-4" data-testid="bot-speech">
        <BotPortrait id={bot.id as PortraitId} expr={speech.expr} className="h-14 w-14 shrink-0 lg:h-20 lg:w-20" title={bot.name} />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="label">{bot.name}</span>
          <p key={speech.key} className="speech speech-in ml-3 px-3 py-2 text-sm text-text-primary" data-testid="bot-quote">
            {thinking ? 'Thinking…' : speech.text}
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
          <div className="mt-1 flex h-7 items-center justify-between gap-2 text-sm text-text-primary" data-testid="bot-status" aria-live="polite">
            {over ? null : thinking ? (
              <span className="flex items-center gap-2" data-testid="bot-thinking">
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
          </div>
        </div>
      </div>

      <section className="card flex flex-col gap-3 p-3 lg:col-start-2 lg:row-start-2 lg:self-start lg:p-4" data-testid="bot-controls">
        <ol
          ref={movesRef}
          className="flex min-h-5 flex-nowrap gap-x-3 overflow-x-auto whitespace-nowrap font-mono text-sm lg:max-h-48 lg:flex-wrap lg:gap-y-1 lg:overflow-y-auto lg:whitespace-normal"
          data-testid="bot-moves"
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
            <button type="button" className="btn-primary h-9 px-2 text-xs" onClick={() => setShowResult(true)} data-testid="bot-show-result">
              Result
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={start}>
              Rematch
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={backToCity}>
              The city
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={takeBack} disabled={!userTurn || sans.length < 2} data-testid="bot-takeback">
              Take back
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => void offerDraw()} disabled={!userTurn || drawPending} data-testid="bot-draw">
              Draw?
            </button>
            <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={game.resign} data-testid="bot-resign">
              Resign
            </button>
          </div>
        )}
      </section>

      {over && result && showResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-text-primary/40 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Game result"
          onClick={() => setShowResult(false)}
          data-testid="bot-result-popup"
        >
          <section
            className="card relative flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto p-4 sm:p-6"
            onClick={(e) => e.stopPropagation()}
            data-testid="bot-result"
            data-result={result}
          >
            <div className="flex items-center gap-3">
              <BotPortrait id="bishopman" expr={result === 'win' ? 'smug' : result === 'loss' ? 'shocked' : 'neutral'} className="h-16 w-16 shrink-0" title={HERO.name} />
              <div className="flex flex-col">
                <h2 className="heading-lg">{result === 'win' ? 'You win' : result === 'loss' ? `${bot.name} wins` : 'Draw'}</h2>
                <span className="text-sm text-text-primary">{HERO.name}: “{heroQuote(result)}”</span>
              </div>
            </div>
            <BotGoldPaid recorded={recorded} />
            {result !== 'win' && !beatenBefore && !guest && (
              <span className="flex items-center gap-2 text-sm font-bold" data-testid="bot-first-win">
                <CoinIcon className="h-4 w-4 shrink-0" />
                {t('bots.firstWinLater', { name: bot.name, count: GOLD_RATES.bot_win })}
              </span>
            )}
            {recorded?.firstWin && (
              <p className="speech ml-3 p-3 text-sm text-text-primary" data-testid="bot-defeat">
                {bot.defeat}
              </p>
            )}
            {unlockedBot && (
              <div className="flex items-center gap-3 border-2 border-gold-dark bg-surface-3 p-3" data-testid="bot-unlocked">
                <BotPortrait id={unlockedBot.id as PortraitId} expr="smug" className="h-12 w-12 shrink-0" title={unlockedBot.name} />
                <span className="text-sm">
                  <span className="font-semibold">Unlocked:</span> {unlockedBot.name}
                </span>
              </div>
            )}
            {guest && (
              <div className="flex flex-col gap-3 border-2 border-gold-dark bg-surface-3 p-3" data-testid="bot-guest-cta">
                <p className="text-sm text-text-primary">Sign up to save this game, find its blunders and unlock the next villain.</p>
                <Link to={loginUrlWithNext(CITY_PATH)} className="btn-primary" onClick={() => trackCtaClick('bot_result')} data-testid="bot-guest-signup">
                  Sign up
                </Link>
              </div>
            )}
            {recordError && <p className="text-sm text-incorrect">{recordError}</p>}
            {recorded && (
              <Link to={`/review/${recorded.gameId}`} className="btn-primary" data-testid="bot-review">
                Review this game
              </Link>
            )}
            {unlockedBot && (
              <button type="button" className="btn-outline" onClick={() => navigate(`/play/${unlockedBot.id}`)}>
                Face {unlockedBot.name}
              </button>
            )}
            <button type="button" className="btn-outline" onClick={start} data-testid="bot-rematch">
              Rematch
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-outline px-2" onClick={() => setShowResult(false)} data-testid="bot-see-board">
                See the board
              </button>
              <button type="button" className="btn-outline px-2" onClick={backToCity} data-testid="bot-to-city">
                Back to the city
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
