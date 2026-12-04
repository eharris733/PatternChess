import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { saveDemoUser } from '../lib/demoUser';
import { shouldLookUpOtherPlatform, type DemoInput } from '../lib/demoFlow';
import { track } from '../lib/analytics';
import { currentT } from '../i18n/useT';
import {
  checkPlayerExists,
  checkPlayerHasGames,
  DemoError,
  otherPlatform,
  type DemoErrorCode,
} from '../services/landingDemoService';
import { GuestStartError, startGuestSession } from '../services/guestService';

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

export function useGuestStart(): UseGuestStartReturn {
  const navigate = useNavigate();
  const { refreshProfile, refreshSession } = useAuth();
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
          await checkPlayerHasGames(next.platform, next.username, controller.signal);
          setStatus('starting');
          await startGuestSession(next.platform, next.username);
          track('guest_started', { platform: next.platform });
          await refreshSession();
          await refreshProfile();
          navigate('/training', { replace: false });
        } catch (e) {
          busyRef.current = false;
          if (controller.signal.aborted) return;
          const t = currentT();
          let code: DemoErrorCode = 'network';
          let message = t('demo.err.network', { platform: next.platform === 'lichess' ? 'Lichess' : 'Chess.com' });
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
    [navigate, refreshProfile, refreshSession],
  );

  return { status, error, input, alternative, checkingAlternative, run, reset };
}
