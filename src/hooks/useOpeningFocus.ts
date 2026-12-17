import { create } from 'zustand';
import { useAuth } from '../auth/useAuth';
import { saveOpeningFocus } from '../services/db/profiles';
import {
  focusStateOf,
  withFocusState,
  type OpeningFocus,
  type OpeningFocusState,
} from '../lib/openingFocus';

/**
 * The /openings focus (`profiles.opening_focus`): which openings the player
 * is working on and which are left out of the daily plan. The only reader
 * and writer of the column. Writes are optimistic through a module-level
 * override, so the cards, the plan and /training flip together; the override
 * clears once the refreshed profile carries the value, or on a failed write.
 */
interface OverrideState {
  focus: OpeningFocus | null;
  /** Bumped per write, so an older write's settle never clears a newer one. */
  seq: number;
}

const useOverride = create<OverrideState>(() => ({ focus: null, seq: 0 }));

export interface OpeningFocusApi {
  /** Null until the player (or the first visit's default) picked something. */
  focus: OpeningFocus | null;
  /** The profile is loaded (a null focus then means "never chosen"). */
  ready: boolean;
  stateOf: (key: string) => OpeningFocusState;
  setState: (key: string, state: OpeningFocusState) => void;
  /** Write a whole focus (the first visit's default pick). */
  save: (focus: OpeningFocus) => void;
}

export function useOpeningFocus(): OpeningFocusApi {
  const { profile, refreshProfile } = useAuth();
  const override = useOverride((s) => s.focus);
  const focus = override ?? profile?.openingFocus ?? null;

  const save = (next: OpeningFocus) => {
    if (!profile) return;
    const seq = useOverride.getState().seq + 1;
    useOverride.setState({ focus: next, seq });
    const settle = () => {
      if (useOverride.getState().seq === seq) useOverride.setState({ focus: null });
    };
    void saveOpeningFocus(next)
      .then(() => refreshProfile())
      .then(settle)
      .catch((err) => {
        console.warn('[opening-focus] persist failed', err);
        settle();
      });
  };

  return {
    focus,
    ready: !!profile,
    stateOf: (key) => focusStateOf(focus, key),
    setState: (key, state) => save(withFocusState(focus, key, state)),
    save,
  };
}
