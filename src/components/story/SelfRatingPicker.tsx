import { useState } from 'react';
import clsx from 'clsx';
import { SELF_RATINGS, SELF_RATING_MAX, SELF_RATING_MIN } from '../../bots/playerStrength';

/**
 * "How strong are you?" for players with no rated games: four presets or an
 * exact number (Lichess scale). The challengers play relative to it.
 */
export function SelfRatingPicker({ value, onPick, busy }: { value: number | null; onPick: (rating: number) => void; busy?: boolean }) {
  const [custom, setCustom] = useState(value != null && !SELF_RATINGS.some((r) => r.rating === value) ? String(value) : '');
  const n = Number(custom);
  const customOk = custom !== '' && Number.isFinite(n) && n >= SELF_RATING_MIN && n <= SELF_RATING_MAX;
  return (
    <div className="flex flex-col gap-3" data-testid="story-rating-picker">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {SELF_RATINGS.map((r) => (
          <button
            key={r.rating}
            type="button"
            disabled={busy}
            onClick={() => onPick(r.rating)}
            aria-pressed={value === r.rating}
            className={clsx('flex flex-col items-start gap-0.5 border-2 border-text-primary p-2 text-left', value === r.rating ? 'bg-text-primary text-bg' : 'bg-surface hover:bg-surface-2')}
            data-testid={`story-rating-${r.rating}`}
          >
            <span className="text-sm font-semibold">{r.label}</span>
            <span className="font-mono text-xs">about {r.rating}</span>
          </button>
        ))}
      </div>
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (customOk) onPick(n);
        }}
      >
        <label className="text-sm" htmlFor="story-rating-custom">
          Or your Lichess rating
        </label>
        <input
          id="story-rating-custom"
          inputMode="numeric"
          className="input h-9 w-24 font-mono"
          value={custom}
          onChange={(e) => setCustom(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
          placeholder="1500"
        />
        <button type="submit" className="btn-outline h-9 px-3 text-xs" disabled={!customOk || busy}>
          Set
        </button>
      </form>
    </div>
  );
}
