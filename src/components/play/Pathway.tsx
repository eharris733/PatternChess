import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { CheckIcon } from '../icons/CheckIcon';
import './play.css';

/** How one stop on a pathway stands for this player. */
export type StopState = 'beaten' | 'here' | 'open' | 'ahead';

/** A first win carries the beaten opponent's id back to the map. */
export interface WonState {
  won?: string;
}
/** Read once, then dropped from the history entry so a reload doesn't replay it. */
export function useJustWon(): string | null {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const [won] = useState(() => (state as WonState | null)?.won ?? null);
  useEffect(() => {
    if (won) navigate(pathname, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return won;
}

/** The app's scroller keeps its place between pages; these ones open at the top. */
export function useStartAtTop(key?: unknown): void {
  useLayoutEffect(() => {
    document.querySelector('main')?.scrollTo(0, 0);
    window.scrollTo(0, 0);
  }, [key]);
}

/** Pathways already visited since the app loaded: they open right at your place. */
const visited = new Set<string>();

/**
 * Opening a pathway takes you to where you are: the first time it shows the
 * top, then glides down; after that it opens there. Back from a first win it
 * starts at the opponent you just beat, then glides to the next one. Any
 * scroll, tap or key of the player's own stops the glide. `ready` is false
 * while loading and when the top itself needs the player (a new story).
 */
export function useArrival(path: string, ready: boolean, won: string | null): { here: RefObject<HTMLLIElement>; beaten: RefObject<HTMLLIElement>; goHere: () => void } {
  const here = useRef<HTMLLIElement>(null);
  const beaten = useRef<HTMLLIElement>(null);
  // Read once, so StrictMode's second effect still counts as the first visit.
  const [first] = useState(() => !visited.has(path));
  useStartAtTop(path);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const goHere = () => here.current?.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' });

  useEffect(() => {
    if (!ready) return;
    visited.add(path);
    if (won && beaten.current) beaten.current.scrollIntoView({ block: 'center' });
    else if (!first || reduced()) {
      here.current?.scrollIntoView({ block: 'center' });
      return;
    }
    const timer = window.setTimeout(goHere, won ? 1200 : 700);
    const stop = () => window.clearTimeout(timer);
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
    for (const e of events) window.addEventListener(e, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const e of events) window.removeEventListener(e, stop);
    };
    // Once per visit: new data while you read must not move the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ready]);

  return { here, beaten, goHere };
}

/** One box per opponent, filled when beaten. */
export function Pips({ done, of, testId }: { done: number; of: number; testId?: string }) {
  return (
    <span className="flex gap-1" role="img" aria-label={`${done} of ${of} beaten`} data-testid={testId}>
      {Array.from({ length: of }, (_, i) => (
        <span key={i} className={clsx('h-2.5 flex-1 border border-white/80', i < done ? 'bg-[#F2C94C]' : 'bg-black/30')} />
      ))}
    </span>
  );
}

/** Your route through one stop: gold where you've been, dotted ahead. `left` = the place is on the left. */
export function RouteLine({ left, state }: { left: boolean; state: StopState }) {
  const x = left ? 27 : 73;
  const line = (d: string, on: boolean) => (
    <path
      d={d}
      fill="none"
      stroke={on ? '#F2C94C' : '#FFFFFF'}
      strokeOpacity={on ? 1 : 0.55}
      strokeWidth="6"
      strokeDasharray={on ? undefined : '3 13'}
      strokeLinecap="round"
      vectorEffect="non-scaling-stroke"
    />
  );
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
      {line(`M50 -2 L${x} 50`, state === 'beaten' || state === 'here')}
      {line(`M${x} 50 L50 102`, state === 'beaten')}
    </svg>
  );
}

/** Your portrait, standing on the map. */
export function YouAreHere({ left, children }: { left: boolean; children: ReactNode }) {
  return (
    <div
      className={clsx('world-you pointer-events-none absolute left-[18%] top-[9%] flex -translate-x-1/2 flex-col items-center', left ? 'sm:left-[44%]' : 'sm:left-[56%]')}
      data-testid="you-are-here"
    >
      <span className="border-2 border-[#F2C94C]">{children}</span>
      <span className="h-0 w-0 border-x-8 border-t-[10px] border-x-transparent border-t-[#F2C94C]" />
    </div>
  );
}

export function BeatenTick() {
  return (
    <span className="absolute -right-2 -top-2 inline-flex h-7 w-7 items-center justify-center border-2 border-text-primary bg-correct text-white">
      <CheckIcon className="h-4 w-4" />
    </span>
  );
}

/** White, Black or Random, on the screen before a game. */
export type ColorPick = 'white' | 'black' | 'random';
export function ColorPicker({ value, onPick }: { value: ColorPick; onPick: (c: ColorPick) => void }) {
  return (
    <div className="flex flex-1 sm:flex-none" role="radiogroup" aria-label="Play as">
      {(['white', 'black', 'random'] as const).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          onClick={() => onPick(c)}
          className={clsx('-ml-0.5 h-10 flex-1 border-2 border-text-primary px-3 font-mono text-xs uppercase first:ml-0', value === c ? 'bg-text-primary text-bg' : 'bg-surface')}
          data-testid={`pick-${c}`}
        >
          {c}
        </button>
      ))}
    </div>
  );
}
