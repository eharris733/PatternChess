import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { MAP_LOOK, sqName, sqXY, type JourneyMap, type JumpOption } from '../../lib/journey';
import { PixelKnight, PrizeIcon } from './pixels';
import { CoinIcon } from '../icons/CoinIcon';
import { useJourneyWords } from './labels';

export interface JourneyBoardHandle {
  /** Plays the knight's L-shaped jump to `to`, then resolves. */
  playJump: (to: string) => Promise<void>;
  /** The board's box, for the tour's spotlight. */
  element: () => HTMLElement | null;
  token: () => HTMLElement | null;
}

interface Props {
  map: JourneyMap;
  at: string;
  claimed: readonly string[];
  options: readonly JumpOption[];
  equipped: readonly string[];
  /** Worn items' levels, so upgrades show on the map knight (walkthrough P10). */
  levels?: Readonly<Record<string, number>>;
  hot: string | null;
  onHot: (sq: string | null) => void;
  onPick: (o: JumpOption) => void;
  /** A crown square out of the knight's reach (no option): shows its Baron gear. */
  onCrown?: (sq: string) => void;
  /** No picking (the tour's first steps). */
  locked?: boolean;
  /** Hide the dotted jump lines (the tour's first step). */
  hidePaths?: boolean;
  /** A square to point a pulsing arrow at: the tour's first free jump (walkthrough F12). */
  pointAt?: string | null;
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The L a knight draws: the long leg first, then the short one. */
function lPath(from: string, to: string, n: number): string {
  const [ax, ay] = sqXY(from);
  const [bx, by] = sqXY(to);
  const Y = (v: number) => n - 1 - v + 0.5;
  const X = (v: number) => v + 0.5;
  const corner = Math.abs(bx - ax) === 2 ? [bx, ay] : [ax, by];
  return `M${X(ax)} ${Y(ay)} L${X(corner[0])} ${Y(corner[1])} L${X(bx)} ${Y(by)}`;
}

/**
 * The journey map: every square with its prize, the squares a knight's move
 * away glowing with their price, dotted L-paths to each, and the knight token
 * that jumps (src/lib/journey.ts `jumpOptions` decides what glows).
 */
export const JourneyBoard = forwardRef<JourneyBoardHandle, Props>(function JourneyBoard(
  { map, at, claimed, options, equipped, levels, hot, onHot, onPick, onCrown, locked = false, hidePaths = false, pointAt },
  ref,
) {
  const { t, prizeLabel } = useJourneyWords();
  const wrapRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(0);
  const [jumping, setJumping] = useState(false);
  const look = MAP_LOOK[map.id];
  const n = map.size;
  const opts = new Map(options.map((o) => [o.sq, o]));
  const claimedSet = new Set(claimed);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setCell(el.clientWidth / n);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [n]);

  const puff = useCallback(() => {
    const wrap = wrapRef.current;
    const tok = tokenRef.current;
    if (!wrap || !tok || reduced()) return;
    const c = wrap.clientWidth / n;
    const cx = tok.offsetLeft + c / 2;
    const cy = tok.offsetTop + c * 0.92;
    for (let i = 0; i < 6; i++) {
      const p = document.createElement('div');
      p.className = 'jr-puff';
      p.style.left = `${cx - 5}px`;
      p.style.top = `${cy - 5}px`;
      wrap.appendChild(p);
      const a = (Math.PI * (i + 0.5)) / 6;
      p.animate(
        [
          { transform: 'translate(0,0) scale(.6)', opacity: 1 },
          { transform: `translate(${Math.cos(a) * c * 0.55 * (i % 2 ? 1 : -1)}px, ${-Math.sin(a) * c * 0.25}px) scale(1.2)`, opacity: 0 },
        ],
        { duration: 520, easing: 'ease-out' },
      ).onfinish = () => p.remove();
    }
  }, [n]);

  useImperativeHandle(
    ref,
    () => ({
      element: () => wrapRef.current,
      token: () => tokenRef.current,
      playJump: (to: string) =>
        new Promise<void>((resolve) => {
          const tok = tokenRef.current;
          const wrap = wrapRef.current;
          if (!tok || !wrap || reduced()) return resolve();
          const c = wrap.clientWidth / n;
          const [ax, ay] = sqXY(at);
          const [bx, by] = sqXY(to);
          const corner = Math.abs(bx - ax) === 2 ? [bx, ay] : [ax, by];
          const px = (x: number, y: number, lift: number) => `translate(${(x - ax) * c}px, ${(ay - y) * c - lift}px)`;
          setJumping(true);
          const anim = tok.animate(
            [{ transform: px(ax, ay, 0) }, { transform: px(corner[0], corner[1], c * 0.55), offset: 0.55 }, { transform: px(bx, by, 0) }],
            { duration: 560, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'forwards' },
          );
          anim.onfinish = () => {
            setJumping(false);
            resolve();
            // The token re-renders at the new square; drop the transform after that paint.
            requestAnimationFrame(() => {
              anim.cancel();
              puff();
            });
          };
        }),
    }),
    [at, n, puff],
  );

  const [tx, ty] = sqXY(at);
  const lit = options.filter((o) => o.kind !== 'travel');

  return (
    <div
      ref={wrapRef}
      className="jr-boardwrap"
      style={{ ['--n' as string]: n, ['--cell' as string]: `${cell || 100}px`, ['--light' as string]: look.light, ['--dark' as string]: look.dark, ['--ground' as string]: look.ground }}
      data-testid="journey-board"
      data-map={map.id}
    >
      <div className="jr-board" onPointerLeave={() => onHot(null)}>
        {Array.from({ length: n * n }, (_, i) => {
          const x = i % n;
          const y = n - 1 - Math.floor(i / n);
          const sq = sqName(x, y);
          const s = map.squares[sq];
          const o = opts.get(sq);
          const isClaimed = claimedSet.has(sq);
          const here = at === sq;
          const prize = sq === map.start ? null : s.prize;
          // Out of reach but a crown square: tappable, so free players see the Baron gear (2026-12-30 audit).
          const crownFar = !o && !here && !isClaimed && !!s.crown && !!onCrown;
          const name = prizeLabel(prize, map.id);
          const label = !prize
            ? t('journey.square.start', { square: sq })
            : !o
              ? t('journey.square.label', { square: sq, prize: name })
              : o.kind === 'travel'
                ? t('journey.square.labelTravel', { square: sq, prize: name })
                : o.cost === 0
                  ? t('journey.square.labelFree', { square: sq, prize: name })
                  : t('journey.square.labelCost', { square: sq, prize: name, cost: o.cost });
          return (
            <button
              key={sq}
              type="button"
              className={clsx(
                'jr-sq',
                (x + y) % 2 === 0 ? 'dark' : 'light',
                isClaimed && 'claimed',
                o ? 'lit' : !here && 'far',
                o?.kind === 'travel' && 'travel',
                s.crown && !isClaimed && 'crown',
                hot === sq && 'hot',
              )}
              data-sq={sq}
              data-kind={o?.kind}
              aria-label={label}
              tabIndex={o || crownFar ? 0 : -1}
              disabled={(!o && !crownFar) || locked || jumping}
              onPointerEnter={() => o && onHot(sq)}
              onFocus={() => o && onHot(sq)}
              onClick={() => (o ? !locked && onPick(o) : crownFar && onCrown?.(sq))}
            >
              {!here && (
                <span className="icon">
                  <PrizeIcon prize={prize} />
                </span>
              )}
              {s.crown && !isClaimed && <CoinIcon className="crowncoin" />}
              {o && o.kind !== 'travel' && (
                <span className={clsx('tag', o.kind === 'locked' || o.kind === 'closed' ? (s.crown ? 'baron' : 'short') : o.cost === 0 ? 'free' : o.kind === 'short' && 'short')}>
                  {o.kind === 'locked' || (s.crown && o.kind === 'closed') ? (
                    t('journey.chip.baron')
                  ) : o.cost === 0 ? (
                    t('journey.chip.free')
                  ) : (
                    <>
                      {cell >= 56 && <CoinIcon />}
                      {o.cost}
                    </>
                  )}
                </span>
              )}
              {isClaimed && !here && <span className="done">{t('journey.square.claimed')}</span>}
              <span className="nm">{sq}</span>
            </button>
          );
        })}
      </div>
      {!hidePaths && !jumping && (
        <svg className="jr-paths" viewBox={`0 0 ${n} ${n}`} preserveAspectRatio="none" aria-hidden="true">
          {lit.map((o) => {
            return (
              <g key={o.sq}>
                <path className={clsx(o.square.crown && 'crown', hot === o.sq && 'hot')} vectorEffect="non-scaling-stroke" d={lPath(at, o.sq, n)} />
              </g>
            );
          })}
        </svg>
      )}
      {pointAt && !jumping && (() => {
        const [px, py] = sqXY(pointAt);
        return (
          <div
            className="jr-point"
            aria-hidden="true"
            data-testid="journey-point"
            data-sq={pointAt}
            style={{ width: cell, left: px * cell, top: (n - 1 - py) * cell - cell * 0.62 }}
          >
            <svg viewBox="0 0 16 16" shapeRendering="crispEdges">
              <path d="M6 1h4v7h3l-5 6-5-6h3z" fill="#E8B43A" stroke="#1A1A1A" strokeWidth="1" />
            </svg>
          </div>
        );
      })()}
      <div
        ref={tokenRef}
        className="jr-token"
        data-testid="journey-token"
        style={{ width: cell, height: cell, left: tx * cell, top: (n - 1 - ty) * cell }}
      >
        <PixelKnight equipped={equipped} levels={levels} banner={false} />
      </div>
    </div>
  );
});
