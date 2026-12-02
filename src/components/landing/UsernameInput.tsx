import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { getStockfish } from '../../hooks/useStockfish';
import { PlatformPill } from './PlatformPill';
import { useT } from '../../i18n/useT';
import { sameDemoInput, type DemoInput } from '../../lib/demoFlow';
import { trackCtaClick } from '../../services/funnelService';

// Engine warm-up is deferred to submit (below). Eagerly fetching the ~7 MB
// Stockfish WASM on field focus made every landing visitor who merely clicked
// the input pay for it; now only visitors who actually run a demo do.

export type DemoPlatform = 'lichess' | 'chesscom';

interface Props {
  onSubmit: (platform: DemoPlatform, username: string) => void;
  /** The selected site (owned by the page, so a "use Chess.com" hint can switch it). */
  platform: DemoPlatform;
  onPlatformChange: (platform: DemoPlatform) => void;
  loading?: boolean;
  /** Prefill from a win-back link (`?u=`); read once on mount. */
  initialUsername?: string;
  /**
   * The player whose plan is already on the page. While the form still names
   * them, the button signs up ("Save my plan") and Enter only shows the plan
   * again (`onRepeat`) instead of re-running the analysis.
   */
  planFor?: DemoInput | null;
  onRepeat?: () => void;
}

export function UsernameInput({
  onSubmit,
  platform,
  onPlatformChange,
  loading = false,
  initialUsername = '',
  planFor = null,
  onRepeat,
}: Props) {
  const t = useT();
  const [username, setUsername] = useState(initialUsername);
  const inputRef = useRef<HTMLInputElement>(null);

  // The landing page's one job is to get a username typed in, so the field takes
  // focus on arrival. preventScroll keeps a restored scroll position (back-nav)
  // from being yanked up to the hero.
  useEffect(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  const planReady = !loading && sameDemoInput(planFor, { platform, username });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = username.trim();
    if (!trimmed) return;
    if (planReady) {
      onRepeat?.();
      return;
    }
    // Warm the engine in parallel with the analysis kickoff, not on focus.
    void getStockfish().catch(() => {});
    onSubmit(platform, trimmed);
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap items-center gap-2 border-0 p-0 m-0 min-w-0">
        <legend className="float-left font-mono uppercase text-[10px] tracking-tight text-text-secondary mr-1">
          {t('landing.platform')}
        </legend>
        <PlatformPill
          platform="lichess"
          active={platform === 'lichess'}
          onClick={() => onPlatformChange('lichess')}
        />
        <PlatformPill
          platform="chesscom"
          active={platform === 'chesscom'}
          onClick={() => onPlatformChange('chesscom')}
        />
      </fieldset>
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1 flex items-stretch border-2 border-text-primary bg-surface">
          <span className="hidden sm:flex items-center px-3 font-mono uppercase text-xs text-text-secondary border-r-2 border-text-primary bg-bg">
            {platform === 'lichess' ? 'lichess.org/@' : 'chess.com/member/'}
          </span>
          <label htmlFor="demo-username" className="sr-only">
            {platform === 'lichess' ? t('profile.lichessUsername') : t('profile.chesscomUsername')}
          </label>
          <input
            id="demo-username"
            ref={inputRef}
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder={t('landing.enterUsername')}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={loading}
            className="flex-1 px-4 py-3 font-mono uppercase tracking-tight text-base bg-transparent text-text-primary placeholder:text-text-primary/40 outline-none rounded-none disabled:opacity-60"
          />
        </div>
        {planReady ? (
          <Link
            to="/login"
            onClick={() => trackCtaClick('demo_hero_save')}
            data-testid="demo-hero-save"
            className="text-center font-mono uppercase tracking-tight text-sm border-2 border-text-primary bg-gold-dark text-bg px-6 py-3 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all whitespace-nowrap"
          >
            {t('demo.savePlan')} <span aria-hidden="true">→</span>
          </Link>
        ) : (
          <button
            type="submit"
            disabled={loading || !username.trim()}
            className="font-mono uppercase tracking-tight text-sm border-2 border-text-primary bg-gold-dark text-bg px-6 py-3 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:shadow-card disabled:hover:translate-x-0 disabled:hover:translate-y-0 transition-all whitespace-nowrap"
          >
            {loading ? (
              t('landing.digging')
            ) : (
              <>
                {t('landing.getPlan')} <span aria-hidden="true">→</span>
              </>
            )}
          </button>
        )}
      </div>
      <p className="font-mono uppercase text-[10px] tracking-tight text-text-secondary">
        {t('landing.publicOnly')}
      </p>
    </form>
  );
}
