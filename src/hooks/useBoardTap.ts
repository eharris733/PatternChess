import { useEffect, useRef, type PointerEvent } from 'react';

/** Ignore a tap this soon after the board becomes tappable: it belongs to the move that just ended the position. */
const SETTLE_MS = 400;
const MAX_TRAVEL_PX = 10;

/**
 * A plain tap or left click anywhere on the board once a position is over
 * moves on, like Next and Space. Pointer events, because chessground cancels
 * the click a touch would send; drags and right-button arrows are left alone.
 * Spread the result on the element around the board.
 */
export function useBoardTap(enabled: boolean, onTap: () => void) {
  const since = useRef(0);
  const down = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    since.current = enabled ? Date.now() : 0;
    down.current = null;
  }, [enabled]);
  return {
    onPointerDownCapture: (e: PointerEvent) => {
      const ready = enabled && since.current > 0 && Date.now() - since.current >= SETTLE_MS;
      down.current = ready && e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
    },
    onPointerUpCapture: (e: PointerEvent) => {
      const from = down.current;
      down.current = null;
      if (!enabled || !from || Math.hypot(e.clientX - from.x, e.clientY - from.y) > MAX_TRAVEL_PX) return;
      onTap();
    },
  };
}
