import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { saveDemoUser } from '../lib/demoUser';
import { shouldLookUpOtherPlatform, type DemoInput } from '../lib/demoFlow';
import { track } from '../lib/analytics';
import { currentT } from '../i18n/useT';
import {
  checkPlayerExists,
  DemoError,
  otherPlatform,
  type DemoErrorCode,
} from '../services/landingDemoService';
import { checkPlayer } from '../services/playerLookup';
import { GuestStartError, startAccountImport, startGuestSession } from '../services/guestService';
import { useGuestOnboardingStore } from '../state/guestOnboardingStore';
import { importTimeControls } from '../services/playerRatings';
import { preloadStockfish } from './useStockfish';
import type { TimeControlCategory } from '../services/chessApiService';

/**
 * The onboarding's time-control step: become a guest with those time
 * controls (or save them on the signed-in account), which starts the import (AuthProvider syncs once the profile
 * loads). The engine is warmed here so the first analysis doesn't wait.
 */
export function useStartGuestImport(): (picked: TimeControlCategory[]) => Promise<void> {
  const { refreshProfile, refreshSession } = useAuth();
  return useCallback(
    async (picked) => {
      const { platform, username, userId } = useGuestOnboardingStore.getState();
      if (!platform || !username) throw new GuestStartError('network');
      preloadStockfish();
      if (userId) {
        await startAccountImport(platform, username, importTimeControls(platform, picked));
        track('onboarding_connection_completed', {
          connected_lichess: platform === 'lichess',
          connected_chesscom: platform === 'chesscom',
          rated_only: true,
          time_control_count: picked.length,
        });
        await refreshProfile();
        return;
      }
      await startGuestSession(platform, username, importTimeControls(platform, picked));
      track('guest_started', { platform, time_controls: picked });
      await refreshSession();
      await refreshProfile();
    },
    [refreshProfile, refreshSession],
  );
}

/**
 * The landing form's one action (2026-12-03): check the username has games,
 * become a guest, go train. Replaces the 5-game in-browser demo — the import
 * and analysis now run as the guest account, and /training shows them as they
 * land. Errors keep the demo's copy and its "Found on Chess.com" lookup.
 */

export type GuestStartStatus = 'idle' | 'checking' | 'starting' | 'error';

export interface GuestStartErrorState {
  code: DemoErrorCode;
  message: string;
}

export interface UseGuestStartReturn {
  status: GuestStartStatus;
  error: GuestStartErrorState | null;
  input: DemoInput | null;
  /** After a miss, the same name found on the other site. */
  alternative: DemoInput | null;
  checkingAlternative: boolean;
  /** Returns false when a run for the same input is already going. */
  run: (input: DemoInput) => boolean;
  reset: () => void;
}

/**
 * `onReady`: what to do with a username that has games. The landing page
 * starts a guest's questions; the sign-up username screen moves to the next one.
 */
export function useGuestStart(onReady?: (input: DemoInput) => void): UseGuestStartReturn {
  const ready = useRef(onReady);
  ready.current = onReady;
  const navigate = useNavigate();
  const [status, setStatus] = useState<GuestStartStatus>('idle');
  const [error, setError] = useState<GuestStartErrorState | null>(null);
  const [input, setInput] = useState<DemoInput | null>(null);
  const [alternative, setAlternative] = useState<DemoInput | null>(null);
  const [checkingAlternative, setCheckingAlternative] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    busyRef.current = false;
    setStatus('idle');
    setError(null);
    setInput(null);
    setAlternative(null);
    setCheckingAlternative(false);
  }, []);

  const run = useCallback(
    (next: DemoInput) => {
      if (busyRef.current) return false;
      busyRef.current = true;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setInput(next);
      setError(null);
      setAlternative(null);
      setCheckingAlternative(false);
      setStatus('checking');
      saveDemoUser(next);

      void (async () => {
        try {
          await checkPlayer(next);
          if (controller.signal.aborted) return;
          // The questions come next (/start); the guest account and its
          // import start once the time controls are picked (2026-12-16).
          busyRef.current = false;
          if (ready.current) return ready.current(next);
          useGuestOnboardingStore.getState().begin(next.platform, next.username);
          setStatus('idle');
          navigate('/start');
        } catch (e) {
          busyRef.current = false;
          if (controller.signal.aborted) return;
          const t = currentT();
          let code: DemoErrorCode = 'network';
          let message = t('demo.err.network', {
            platform: next.platform === 'lichess' ? 'Lichess' : 'Chess.com',
            other: next.platform === 'lichess' ? 'Chess.com' : 'Lichess',
          });
          if (e instanceof DemoError) {
            if (e.code === 'aborted') return;
            code = e.code;
            message = e.message;
          } else if (e instanceof GuestStartError) {
            code = e.code;
            message = e.code === 'rate-limited' ? t('guest.err.rateLimited') : t('guest.err.start');
          }
          setError({ code, message });
          setStatus('error');
          if (shouldLookUpOtherPlatform(code, false)) {
            const other = otherPlatform(next.platform);
            setCheckingAlternative(true);
            void checkPlayerExists(other, next.username, controller.signal).then((exists) => {
              if (controller.signal.aborted) return;
              setCheckingAlternative(false);
              if (exists) setAlternative({ platform: other, username: next.username });
            });
          }
        }
      })();
      return true;
    },
    [navigate],
  );

  return { status, error, input, alternative, checkingAlternative, run, reset };
}
