import { useState } from 'react';
import clsx from 'clsx';
import { Link } from 'react-router-dom';
import { MiniBoard } from '../MiniBoard';
import { MasteryDots } from '../MasteryDots';
import { BackLink } from '../BackLink';
import { CheckIcon } from '../icons/CheckIcon';
import { LockIcon } from '../icons/LockIcon';
import { classifyEndgameType, ENDGAME_TYPE_LABEL } from '../../chess/endgameType';
import type { EndgameScenario } from '../../models/endgameScenario';
import { isNamedTheme, THEME_TYPE, type EndgameTheme, type ThemeEntry } from '../../lib/endgameThemes';
import { useEndgameFacts } from '../../hooks/useEndgameFacts';
import { useLearnedEndgames } from '../../hooks/useLearnedEndgames';
import { courseForEndgame } from '../../lib/courses';
import { useT, type Translator } from '../../i18n/useT';
import type { MessageKey } from '../../i18n/i18n';

/** Cards rendered before "Show more": each one mounts a board. */
const PAGE = 12;
/** More positions of the same kind, offered after the named one. */
const MORE_PAGE = 4;

export function themeName(theme: EndgameTheme, t: Translator): string {
  return isNamedTheme(theme) ? t(`eg.practice.${theme}` as MessageKey) : t.label('endgameType', theme, ENDGAME_TYPE_LABEL[theme]);
}

/** A practice ending's own name ("Lucena position"), else its type ("Rook endgame"). */
export function endgameName(s: EndgameScenario, t: Translator): string {
  return t((s.practice?.name ? `eg.practice.${s.practice.name}` : `eg.typeOne.${classifyEndgameType(s.startFen)}`) as MessageKey);
}

/** "You lose 53% of level rook endgames (8 of 15)": why this kind is worth training. */
export function EndgameFactLine({ theme, className }: { theme: EndgameTheme; className?: string }) {
  const t = useT();
  const type = THEME_TYPE[theme];
  const fact = useEndgameFacts().get(type);
  if (!fact) return null;
  return (
    <span className={clsx('text-text-primary', className)} data-testid="endgame-fact">
      {t(fact.kind === 'levelLost' ? 'eg.fact.levelLost' : 'eg.fact.aheadMissed', {
        pct: String(fact.pct),
        n: String(fact.n),
        of: String(fact.of),
        type: t(`eg.typeIn.${type}` as MessageKey),
      })}
    </span>
  );
}

/** "Win it" or "Hold the draw"; `goal` adds "Goal: ". */
export function GoalPill({ target, goal = false }: { target: 'win' | 'draw'; goal?: boolean }) {
  const t = useT();
  const text =
    target === 'win' ? (goal ? t('eg.goal.win') : t('eg.pill.win')) : goal ? t('eg.goal.draw') : t('eg.pill.draw');
  return (
    <span
      className={clsx(
        'inline-flex self-start whitespace-nowrap border-2 px-2 py-0.5 font-mono text-xs font-semibold uppercase tracking-tight',
        target === 'win' ? 'border-correct text-correct' : 'border-gold-dark text-gold-dark',
      )}
      data-testid="endgame-goal-pill"
    >
      {text}
    </span>
  );
}

/** The position a theme is pictured by: the named one, else the player's own. */
function picture(e: ThemeEntry<EndgameScenario>): EndgameScenario {
  return e.practice[0] ?? e.own[0];
}

/**
 * The /endgames list (2026-12-19): one card per ending to know. The endings
 * the player's own games got away in come first.
 */
export function EndgameThemeList({ entries }: { entries: readonly ThemeEntry<EndgameScenario>[] }) {
  const t = useT();
  const yours = entries.filter((e) => e.own.length > 0);
  const rest = entries.filter((e) => e.own.length === 0);
  const grid = (list: typeof yours) => (
    <ul className="grid gap-3 sm:grid-cols-2">
      {list.map((e) => (
        <ThemeCard key={e.theme} entry={e} />
      ))}
    </ul>
  );
  return (
    <>
      {yours.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="endgames-own">
          <h2 className="heading-md">{t('eg.section.own')}</h2>
          {grid(yours)}
        </section>
      )}
      {rest.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="endgames-practice">
          <h2 className="heading-md">{yours.length > 0 ? t('eg.section.more') : t('eg.section.know')}</h2>
          {grid(rest)}
        </section>
      )}
    </>
  );
}

function ThemeCard({ entry }: { entry: ThemeEntry<EndgameScenario> }) {
  const t = useT();
  const { learned } = useLearnedEndgames();
  const pic = picture(entry);
  return (
    <li className="flex">
      <Link
        to={`/endgames?theme=${entry.theme}`}
        className="card !p-3 flex w-full items-center gap-3 text-left transition-colors hover:bg-accent/10"
        data-testid="endgame-theme"
        data-theme-id={entry.theme}
      >
        <MiniBoard fen={pic.startFen} orientation={pic.userColor} className="w-20 shrink-0 border-2 border-text-primary sm:w-24" />
        <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5 text-sm text-text-primary">
          <span className="text-base font-bold leading-tight">{themeName(entry.theme, t)}</span>
          {isNamedTheme(entry.theme) && <GoalPill target={pic.deservedResult} />}
          {entry.own.length > 0 && <span className="font-semibold">{t('eg.theme.own', { count: entry.own.length })}</span>}
          {!isNamedTheme(entry.theme) && entry.own.length > 0 && <EndgameFactLine theme={entry.theme} />}
          {learned.has(entry.theme) && (
            <span className="inline-flex items-center gap-1">
              <CheckIcon className="h-4 w-4 text-correct" /> {t('eg.theme.lessonDone')}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

/**
 * One ending: learn it, practice it, then the player's own games where the
 * same kind of ending got away. One main button, always the next thing to do.
 */
export function EndgameThemeDetail({
  entry,
  entries,
  locked,
  opponentOf,
  onPlay,
}: {
  entry: ThemeEntry<EndgameScenario>;
  /** The whole list, for the named endings of the same kind. */
  entries: readonly ThemeEntry<EndgameScenario>[];
  locked: boolean;
  opponentOf: (s: EndgameScenario) => string | null;
  onPlay: (s: EndgameScenario) => void;
}) {
  const t = useT();
  const [shown, setShown] = useState(PAGE);
  const [moreOpen, setMoreOpen] = useState(false);
  const { theme } = entry;
  const named = isNamedTheme(theme) ? entry.practice.find((s) => s.practice?.name === theme) ?? null : null;
  const more = entry.practice.filter((s) => s !== named);
  const pic = picture(entry);
  const learned = useLearnedEndgames().learned.has(theme);
  const type = THEME_TYPE[theme];
  const course = courseForEndgame(type);
  // "Rook endgames" leads on to the rook endings worth knowing by name.
  const related = isNamedTheme(theme) ? [] : entries.filter((e) => isNamedTheme(e.theme) && THEME_TYPE[e.theme] === type);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5" data-testid="endgame-theme-detail">
      <BackLink to="/endgames" label={t('nav.endgames')} />
      <section className="card flex flex-col gap-4 sm:flex-row">
        <MiniBoard
          fen={pic.startFen}
          orientation={pic.userColor}
          className="w-44 shrink-0 self-center border-2 border-text-primary sm:w-56 sm:self-start"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="heading-lg">{themeName(theme, t)}</h1>
          {named && <GoalPill target={named.deservedResult} goal />}
          <EndgameFactLine theme={theme} />
          {!named && (
            <button type="button" className="btn-primary mt-auto gap-2" onClick={() => onPlay(entry.own[0] ?? entry.practice[0])} data-testid="theme-start">
              {locked && <LockIcon className="h-4 w-4" />}
              {t('eg.theme.practice')}
            </button>
          )}
          {named && (
            <div className="mt-auto flex flex-col gap-2">
              <Link
                to={`/endgames/lesson/${theme}`}
                className={clsx(learned ? 'btn-outline' : 'btn-primary', 'gap-2')}
                data-testid="theme-lesson"
              >
                {learned && <CheckIcon className="h-4 w-4" />}
                {t('eg.theme.learn')}
              </Link>
              <button
                type="button"
                className={clsx(learned ? 'btn-primary' : 'btn-outline', 'gap-2')}
                onClick={() => onPlay(named)}
                data-testid="theme-practice"
              >
                {locked && <LockIcon className="h-4 w-4" />}
                {t('eg.theme.practice')}
              </button>
            </div>
          )}
          {course && (
            <Link
              to={`/courses/${course.slug}`}
              className="self-start text-sm font-semibold text-text-primary underline underline-offset-2"
              data-testid="theme-course"
            >
              {t('eg.theme.course', { course: course.title })}
            </Link>
          )}
        </div>
      </section>

      {entry.own.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="theme-own">
          <h2 className="heading-md">
            {t('eg.theme.games', { type: t.label('endgameType', type, ENDGAME_TYPE_LABEL[type]) })}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {entry.own.slice(0, shown).map((s) => {
              const opponent = opponentOf(s);
              return (
                <EndgameCard
                  key={s.id}
                  scenario={s}
                  title={opponent ? t('eg.theme.vs', { opponent }) : t('eg.unknownGame')}
                  locked={locked}
                  onPlay={() => onPlay(s)}
                />
              );
            })}
          </ul>
          {entry.own.length > shown && (
            <button type="button" className="btn-outline self-center" onClick={() => setShown((n) => n + PAGE)}>
              {t('vault.showMoreLeft', { count: entry.own.length - shown })}
            </button>
          )}
        </section>
      )}

      {related.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="theme-related">
          <h2 className="heading-md">{t('eg.section.know')}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {related.map((e) => (
              <ThemeCard key={e.theme} entry={e} />
            ))}
          </ul>
        </section>
      )}

      {more.length > 0 && (
        <section className="flex flex-col gap-3" data-testid="theme-more">
          <h2 className="heading-md">{t('eg.theme.more')}</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {(moreOpen ? more : more.slice(0, MORE_PAGE)).map((s) => (
              <EndgameCard key={s.id} scenario={s} title={endgameName(s, t)} locked={locked} onPlay={() => onPlay(s)} />
            ))}
          </ul>
          {!moreOpen && more.length > MORE_PAGE && (
            <button type="button" className="btn-outline self-center" onClick={() => setMoreOpen(true)}>
              {t('vault.showMoreLeft', { count: more.length - MORE_PAGE })}
            </button>
          )}
        </section>
      )}
    </div>
  );
}

/** One endgame; the whole card starts it. */
function EndgameCard({
  scenario: s,
  title,
  locked,
  onPlay,
}: {
  scenario: EndgameScenario;
  title: string;
  locked: boolean;
  onPlay: () => void;
}) {
  return (
    <li className="flex">
      <button
        type="button"
        className="card !p-3 flex w-full gap-3 text-left hover:bg-accent/10"
        onClick={onPlay}
        data-testid="endgame-card"
      >
        <MiniBoard
          fen={s.startFen}
          orientation={s.userColor}
          className="w-24 shrink-0 self-start border-2 border-text-primary"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 self-stretch">
          <GoalPill target={s.deservedResult} />
          <span className="min-w-0 break-words font-semibold text-text-primary">{title}</span>
          <span className="mt-auto flex items-center justify-between gap-2">
            <MasteryDots cycleNumber={s.cycleNumber} size="sm" />
            {locked && <LockIcon className="h-4 w-4" />}
          </span>
        </span>
      </button>
    </li>
  );
}
