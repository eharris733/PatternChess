import { useCallback, useEffect, useRef, useState } from 'react';
import { saveDemoUser } from '../lib/demoUser';
import { sameDemoInput, shouldLookUpOtherPlatform, type DemoInput } from '../lib/demoFlow';
import {
  runDemoAnalysis,
  checkPlayerExists,
  otherPlatform,
  DemoError,
  SAMPLE_DEMO_PLAYER,
  type DemoPlatform,
  type DemoResult,
} from '../services/landingDemoService';
import { currentT } from '../i18n/useT';
import { track } from '../lib/analytics';

export type DemoStatus = 'idle' | 'loading' | 'success' | 'no-blunders' | 'error';

export interface DemoErrorState {
  code: DemoError['code'];
  message: string;
}

export interface UseDemoAnalysisReturn {
  status: DemoStatus;
  progressLabel: string;
  result: DemoResult | null;
  error: DemoErrorState | null;
  /** What the current (or last) run was for. */
  input: DemoInput | null;
  /** The current run is the labelled sample plan, not the visitor's own games. */
  isSample: boolean;
  /** After a miss, the same name found on the other site (null while unknown or absent). */
  alternative: DemoInput | null;
  /** The other-site lookup is still running. */
  checkingAlternative: boolean;
  /**
   * Runs the demo. A repeat of the input that is loading or already has a
   * result does nothing and returns false, so the analysis never re-runs for
   * the same player.
   */
  run: (input: { platform: DemoPlatform; username: string }) => boolean;
  /** Runs the demo on SAMPLE_DEMO_PLAYER, labelled as a sample. */
  runSample: () => void;
  reset: () => void;
}

export function useDemoAnalysis(): UseDemoAnalysisReturn {
  const [status, setStatus] = useState<DemoStatus>('idle');
  const [progressLabel, setProgressLabel] = useState('');
  const [result, setResult] = useState<DemoResult | null>(null);
  const [error, setError] = useState<DemoErrorState | null>(null);
  const [input, setInput] = useState<DemoInput | null>(null);
  const [isSample, setIsSample] = useState(false);
  const [alternative, setAlternative] = useState<DemoInput | null>(null);
  const [checkingAlternative, setCheckingAlternative] = useState(false);

  const runIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);
  // Mirrors for the repeat check inside the stable `run` callback.
  const statusRef = useRef<DemoStatus>('idle');
  const inputRef = useRef<DemoInput | null>(null);
  const sampleRef = useRef(false);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  const setStatusBoth = useCallback((s: DemoStatus) => {
    statusRef.current = s;
    setStatus(s);
  }, []);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    runIdRef.current += 1;
    setStatusBoth('idle');
    setProgressLabel('');
    setResult(null);
    setError(null);
    setInput(null);
    inputRef.current = null;
    setIsSample(false);
    sampleRef.current = false;
    setAlternative(null);
    setCheckingAlternative(false);
  }, [setStatusBoth]);

  const start = useCallback(
    (next: DemoInput, sample: boolean) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      const myId = ++runIdRef.current;
      // The sample never prefills onboarding's connect step.
      if (!sample) saveDemoUser({ platform: next.platform, username: next.username });

      inputRef.current = next;
      sampleRef.current = sample;
      setInput(next);
      setIsSample(sample);
      setStatusBoth('loading');
      setProgressLabel(currentT()('demo.starting'));
      setResult(null);
      setError(null);
      setAlternative(null);
      setCheckingAlternative(false);

      // Outcome events (2026-12-01): the replays showed demo runs going quiet
      // with nothing to say whether they failed, stalled or just took long.
      const startedAt = Date.now();
      const base = { platform: next.platform, sample };
      track('demo_started', base);

      void runDemoAnalysis({
        platform: next.platform,
        username: next.username,
        signal: controller.signal,
        onProgress: (label) => {
          if (runIdRef.current !== myId) return;
          setProgressLabel(label);
        },
      })
        .then((r) => {
          if (runIdRef.current !== myId) return;
          track('demo_result', {
            ...base,
            ms: Date.now() - startedAt,
            games: r.gamesAnalyzed,
            positions: r.positionsAnalyzed,
            blunders: r.blundersFound,
            partial: r.partial,
          });
          setResult(r);
          setStatusBoth(r.blunder ? 'success' : 'no-blunders');
        })
        .catch((e) => {
          if (runIdRef.current !== myId) return;
          let code: DemoError['code'] = 'network';
          if (e instanceof DemoError) {
            if (e.code === 'aborted') return;
            code = e.code;
            track('demo_failed', { ...base, code, ms: Date.now() - startedAt });
            setError({ code, message: e.message });
          } else {
            track('demo_failed', { ...base, code: 'unexpected', ms: Date.now() - startedAt });
            setError({ code, message: e instanceof Error ? e.message : String(e) });
          }
          setStatusBoth('error');

          if (shouldLookUpOtherPlatform(code, sample)) {
            const other = otherPlatform(next.platform);
            setCheckingAlternative(true);
            void checkPlayerExists(other, next.username, controller.signal).then((exists) => {
              if (runIdRef.current !== myId) return;
              setCheckingAlternative(false);
              if (exists) setAlternative({ platform: other, username: next.username });
            });
          }
        });
    },
    [setStatusBoth],
  );

  const run = useCallback(
    (next: { platform: DemoPlatform; username: string }) => {
      const s = statusRef.current;
      const busyOrDone = s === 'loading' || s === 'success' || s === 'no-blunders';
      if (busyOrDone && !sampleRef.current && sameDemoInput(inputRef.current, next)) return false;
      start(next, false);
      return true;
    },
    [start],
  );

  const runSample = useCallback(() => {
    start({ ...SAMPLE_DEMO_PLAYER }, true);
  }, [start]);

  return {
    status,
    progressLabel,
    result,
    error,
    input,
    isSample,
    alternative,
    checkingAlternative,
    run,
    runSample,
    reset,
  };
}
