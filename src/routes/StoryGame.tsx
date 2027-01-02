import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { STORY, jamesQuote, storyBotById, type StoryBot } from '../bots/pathways';
import { createLineDeck, type LineDeck } from '../bots/dialogue';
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
import { rewardHome } from '../lib/rewardHome';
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
import { buyDuelAssist } from '../services/db/bots';
import { getStockfish } from '../hooks/useStockfish';
import { GOLD_KEY, useGold } from '../hooks/useGold';
import { useGoldStore } from '../state/goldStore';
import { DUEL_ASSIST_PRICES, type DuelAssist } from '../lib/gold';
import { ApiError } from '../lib/api';
import { CoinIcon } from '../components/icons/CoinIcon';
import { HintIcon } from '../components/icons/HintIcon';
import { UndoIcon } from '../components/icons/UndoIcon';
import { useT } from '../i18n/useT';
import { CAMPAIGN_PATH } from '../bots/campaign';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import '../components/story/story.css';

const MAP = CAMPAIGN_PATH;

interface Speech {
  /** Empty: he says nothing (his lines for the moment are used up). */
  text: string;
  expr: StoryExpression;
  key: number;
  /** The ply it was said at: a line fades once the game has moved on. */
  ply: number;
}

/** A line stays in the bubble this many plies, then the bubble clears. */
const SPEECH_PLIES = 4;
/** A system note (a second draw refusal) shows in the status bar this long. */
const NOTE_MS = 3000;

function newGameKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `g-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/**
 * A duel in The Lord of the Board (rendered by BotGameRoute for story ids):
 * the challenger's scene behind the page, its piece sounds and music, Kaleth's
 * intro, then the shared game loop (useBotGame) at the player's rating plus
 * the challenger's offset, fixed for the game and stored with it. A first win
 * shows the story beat and reveals the rewards on the spot; the next
 * challenger opens (Chapter 2 needs Supporter).
 *
 * Campaign help costs gold (2027-01-01, feedback B4): a hint (the engine's
 * move as an arrow) and a take-back each charge DUEL_ASSIST_PRICES through
 * bots.buyAssist before they happen. The challenger never repeats a line in
 * a game (src/bots/dialogue.ts): when a moment's lines run out he says
 * nothing.
 */
export function StoryGame({ bot, rating, beatenBefore, guest }: { bot: StoryBot; rating: number; beatenBefore: boolean; guest: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { profile, user } = useAuth();
  const apply = useCosmeticsApply();
  const t = useT();
  const [pick, setPick] = useState<ColorPick>('white');
  const [elo, setElo] = useState(() => targetElo(rating, bot.offset));
  const deckRef = useRef<LineDeck | null>(null);
  if (!deckRef.current) deckRef.current = createLineDeck(bot.quotes);
  const deck = deckRef.current;
  const [speech, setSpeech] = useState<Speech>(() => ({ text: deck.next('greet') ?? '', expr: 'smug', key: 0, ply: 0 }));
  const plyRef = useRef(0);
  const gamesStarted = useRef(0);
  const [note, setNote] = useState<string | null>(null);
  // Paid help: this game's key (bots.buyAssist's ref), moves made so far
  // (never lowered by a take-back, so each take-back is its own charge), the
  // hint on the board, and what's in flight.
  const gameKey = useRef(newGameKey());
  const movesEver = useRef(0);
  const [hint, setHint] = useState<{ fen: string; uci: string } | null>(null);
  const [assistBusy, setAssistBusy] = useState<DuelAssist | null>(null);
  const [assistError, setAssistError] = useState<string | null>(null);
  const gold = useGold();
  const spendGold = useGoldStore((s) => s.spend);
  const [recorded, setRecorded] = useState<RecordedBotGame | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const movesRef = useRef<HTMLOListElement>(null);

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

  // An empty line changes his face and clears the bubble: nothing new to say.
  const say = useCallback(
    (text: string, expr: StoryExpression) => {
      setSpeech((s) => ({ text, expr, key: s.key + 1, ply: plyRef.current }));
      if (bot.silent && text) playSound('whisper');
    },
    [bot.silent],
  );
  const sayKind = useCallback((kind: QuoteKind, expr: StoryExpression) => say(deck.next(kind) ?? '', expr), [deck, say]);
  useEffect(() => {
    if (!note) return;
    const id = window.setTimeout(() => setNote(null), NOTE_MS);
    return () => window.clearTimeout(id);
  }, [note]);

  const game = useBotGame({
    botName: bot.name,
    // Allowed in the loop; the button charges gold first (takeBackPaid).
    allowTakeBack: true,
    chooseMove: (fens, c) => chooseStoryMove(bot, elo, fens, c),
    onReact: (kind) => sayKind(kind, kind === 'yourCapture' ? 'shocked' : 'smug'),
    // A draw refusal he already gave this game goes to the status bar, never his mouth twice.
    onLine: (text, expr) => (deck.once(text) ? say(bot.silent ? '…kkh…' : text, expr) : setNote(text)),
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
  plyRef.current = sans.length;
  const lastLen = useRef(0);
  useEffect(() => {
    if (sans.length > lastLen.current) movesEver.current += sans.length - lastLen.current;
    lastLen.current = sans.length;
  }, [sans.length]);

  const start = () => {
    const color = pick === 'random' ? (Math.random() < 0.5 ? 'white' : 'black') : pick;
    // A rematch picks up a rating that changed since (new rated games).
    setElo(targetElo(rating, bot.offset));
    setRecorded(null);
    setRecordError(null);
    setShowResult(false);
    setHint(null);
    setAssistError(null);
    setNote(null);
    gameKey.current = newGameKey();
    movesEver.current = 0;
    lastLen.current = 0;
    plyRef.current = 0;
    deck.newGame();
    game.start(color);
    // The first game keeps the greeting from the intro; a rematch opens on one not heard yet.
    if (gamesStarted.current === 0 && speech.text) {
      deck.mark('greet', speech.text);
      setSpeech((s) => ({ ...s, ply: 0 }));
    } else sayKind('greet', 'smug');
    gamesStarted.current++;
    captureEvent('story_game_start', { bot: bot.id, elo: targetElo(rating, bot.offset), guest });
  };

  // ---- Paid help (campaign only) ----
  const balance = gold.data?.balance ?? null;
  const canSpend = !!user;
  const hintShown = !!hint && hint.fen === fen;
  const afford = (kind: DuelAssist) => balance != null && balance >= DUEL_ASSIST_PRICES[kind];
  const pay = async (kind: DuelAssist): Promise<boolean> => {
    try {
      const r = await buyDuelAssist({ botId: bot.id, kind, gameKey: gameKey.current, ply: movesEver.current });
      if (r.charged > 0) spendGold(r.charged);
      void queryClient.invalidateQueries({ queryKey: GOLD_KEY });
      captureEvent('story_assist', { bot: bot.id, kind, charged: r.charged });
      return true;
    } catch (err) {
      console.warn('[story] assist failed', err);
      setAssistError(err instanceof ApiError && err.code === 'short' ? t('duel.assist.shortError') : t('duel.assist.error'));
      void queryClient.invalidateQueries({ queryKey: GOLD_KEY });
      return false;
    }
  };
  const buyHint = async () => {
    if (!userTurn || assistBusy || hintShown) return;
    const at = fen;
    setAssistBusy('hint');
    setAssistError(null);
    try {
      // Find the move before paying: an engine that can't answer never costs gold.
      const sf = await getStockfish();
      const ev = await sf.evaluatePositionFull(at, 14);
      if (!ev.bestMove || ev.bestMove.length < 4) throw new Error('no move');
      if (await pay('hint')) setHint({ fen: at, uci: ev.bestMove });
    } catch (err) {
      console.warn('[story] hint failed', err);
      setAssistError(t('duel.assist.error'));
    } finally {
      setAssistBusy(null);
    }
  };
  const buyTakeBack = async () => {
    if (!userTurn || assistBusy || sans.length < 2) return;
    setAssistBusy('takeBack');
    setAssistError(null);
    try {
      if (await pay('takeBack')) {
        setHint(null);
        game.takeBack();
      }
    } finally {
      setAssistBusy(null);
    }
  };
  const hintShapes = useMemo<DrawShape[]>(
    () => (hint && hint.fen === fen ? [{ orig: hint.uci.slice(0, 2) as Key, dest: hint.uci.slice(2, 4) as Key, brush: 'green' }] : []),
    [hint, fen],
  );
  // Why a help button is off: signed out, or short of gold (not-your-turn needs no words).
  const assistReason = !canSpend
    ? t('duel.assist.signIn')
    : balance != null && !afford('hint') && !afford('takeBack')
      ? t('duel.assist.short', { count: balance })
      : balance != null && !afford('takeBack')
        ? t('duel.assist.shortTakeBack', { price: DUEL_ASSIST_PRICES.takeBack, count: balance })
        : null;
  const speechLive = speech.text && (stage !== 'playing' || sans.length - speech.ply <= SPEECH_PLIES);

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
              {speech.text && <p className={clsx('speech speech-in flex-1 p-3 text-text-primary', bot.silent && 'italic')}>{speech.text}</p>}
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
          {/* His last line stays while he thinks (the status bar says he's thinking); it fades once play moves on. */}
          {speechLive ? (
            <p key={speech.key} className={clsx('speech speech-in ml-3 px-3 py-2 text-sm text-text-primary', bot.silent && 'italic')} data-testid="story-quote">
              {speech.text}
            </p>
          ) : (
            <span className="ml-3 min-h-[2.25rem]" data-testid="story-quiet" />
          )}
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
            shapes={hintShapes}
          />
          {/* Whose turn it is, as a chip of that side's colour: your side when you're to move, his while he thinks. */}
          <div
            className={clsx(
              'card mt-1 flex h-9 items-center justify-between gap-2 border-l-4 py-0 pl-2 pr-0 text-sm text-text-primary',
              userTurn && !over ? 'border-l-gold-dark' : 'border-l-transparent',
            )}
            data-testid="story-status"
            data-turn={over ? 'over' : userTurn ? 'you' : thinking ? 'bot' : 'none'}
            aria-live="polite"
          >
            <span className="flex min-w-0 items-center gap-2" data-testid="story-turn">
              {!over && (userTurn || thinking) && (
                <span
                  className={clsx(
                    'h-3.5 w-3.5 shrink-0 border-2 border-text-primary',
                    (userTurn ? userColor : userColor === 'white' ? 'black' : 'white') === 'white' ? 'bg-white' : 'bg-[#1B1620]',
                  )}
                  aria-hidden
                />
              )}
              {note ? (
                <span className="truncate">{note}</span>
              ) : over ? (
                <span>{t('duel.over')}</span>
              ) : thinking ? (
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate">{t('duel.thinking', { name: bot.name })}</span>
                  <span className="flex gap-1" aria-hidden>
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold-dark" style={{ animationDelay: `${i * 200}ms` }} />
                    ))}
                  </span>
                </span>
              ) : userTurn ? (
                <span className="font-semibold">{t(userColor === 'white' ? 'duel.yourTurnWhite' : 'duel.yourTurnBlack')}</span>
              ) : null}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {sans.length > 0 && <span className="font-mono text-xs">{t('duel.moveN', { n: String(Math.floor((sans.length - 1) / 2) + 1) })}</span>}
              <MusicToggle scene={bot.scene} className="h-8 w-10" />
            </span>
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
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="btn-outline h-9 gap-1.5 px-2 text-xs"
                onClick={() => void buyHint()}
                disabled={!canSpend || !userTurn || assistBusy != null || hintShown || !afford('hint')}
                data-testid="story-hint"
              >
                <HintIcon className="h-3.5 w-3.5 shrink-0" />
                {hintShown ? t('duel.hintShown') : assistBusy === 'hint' ? t('duel.thinkingShort') : t('duel.hint')}
                {!hintShown && <Price amount={DUEL_ASSIST_PRICES.hint} />}
              </button>
              <button
                type="button"
                className="btn-outline h-9 gap-1.5 px-2 text-xs"
                onClick={() => void buyTakeBack()}
                disabled={!canSpend || !userTurn || assistBusy != null || sans.length < 2 || !afford('takeBack')}
                data-testid="story-takeback"
              >
                <UndoIcon className="h-3.5 w-3.5 shrink-0" />
                {t('duel.takeBack')}
                <Price amount={DUEL_ASSIST_PRICES.takeBack} />
              </button>
              <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={() => void offerDraw()} disabled={!userTurn || drawPending} data-testid="story-draw">
                Draw?
              </button>
              <button type="button" className="btn-outline h-9 px-2 text-xs" onClick={game.resign} data-testid="story-resign">
                Resign
              </button>
            </div>
            {(assistError || assistReason) && (
              <p className="text-xs text-text-primary" data-testid="story-assist-reason">
                {assistError ?? assistReason}
              </p>
            )}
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
                  <div key={rw.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-3">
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
                  {applied.has(rw.id) && rewardHome(rw.item) && (
                    // Where it's kept (walkthrough P13).
                    <p className="text-xs text-text-primary" data-testid={`story-home-${rw.id}`}>
                      {rewardHome(rw.item)!.text}{' '}
                      <Link to={rewardHome(rw.item)!.href} className="underline">
                        {rewardHome(rw.item)!.link}
                      </Link>
                    </p>
                  )}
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

/** A help button's price: a coin and the gold it costs. */
function Price({ amount }: { amount: number }) {
  return (
    <span className="flex items-center gap-0.5 font-mono" data-testid="assist-price">
      <CoinIcon className="h-3.5 w-3.5" />
      {amount}
    </span>
  );
}
