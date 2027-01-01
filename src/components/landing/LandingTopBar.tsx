import { SIGNUP_PATH } from '../../lib/nextPath';
import { Link } from 'react-router-dom';
import { LandingBrand } from './LandingBrand';
import { trackCtaClick } from '../../services/funnelService';
import { useT } from '../../i18n/useT';
import { useAuth } from '../../auth/useAuth';
import { MyKnightBust } from '../knight/KnightBust';

/**
 * Top bar of the public pages. Signed in (e.g. back from Stripe on
 * /supporter), it shows your avatar and the way back into the app instead of
 * Log in / Sign up (the prerendered HTML and a still-loading session show the
 * signed-out buttons).
 */
export function LandingTopBar({ wide = false }: { wide?: boolean } = {}) {
  const t = useT();
  const { session } = useAuth();
  return (
    <header className="sticky top-0 z-10 bg-bg/95 backdrop-blur border-b-2 border-text-primary">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-20 focus:px-4 focus:py-2 focus:border-2 focus:border-text-primary focus:bg-surface focus:text-text-primary font-mono uppercase text-xs tracking-tight"
      >
        {t('landing.skip')}
      </a>
      <div className={`${wide ? 'max-w-[1280px] lg:px-10' : 'max-w-6xl'} mx-auto px-4 py-4 sm:px-6 flex items-center justify-between gap-3`}>
        <LandingBrand small />
        {session ? (
          <nav className="flex items-center gap-3">
            <Link
              to="/dashboard"
              data-testid="topbar-back-to-app"
              className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-text-primary text-bg px-3 py-1.5 rounded-none shadow-[3px_3px_0_#8B6914] hover:shadow-[1px_1px_0_#8B6914] hover:translate-x-[2px] hover:translate-y-[2px] transition-all"
            >
              <MyKnightBust className="h-6 w-6" frame="none" />
              {t('landing.backToApp')}
            </Link>
          </nav>
        ) : (
          <nav className="flex shrink-0 items-center gap-2 sm:gap-3">
            <Link
              to="/login"
              onClick={() => trackCtaClick('topbar_login')}
              className="whitespace-nowrap font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-transparent text-text-primary px-3 sm:px-4 py-2 rounded-none hover:bg-text-primary hover:text-bg transition-colors"
            >
              {t('landing.login')}
            </Link>
            <Link
              to={SIGNUP_PATH}
              onClick={() => trackCtaClick('topbar_signup')}
              className="whitespace-nowrap font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-text-primary text-bg px-3 sm:px-4 py-2 rounded-none shadow-[3px_3px_0_#8B6914] hover:shadow-[1px_1px_0_#8B6914] hover:translate-x-[2px] hover:translate-y-[2px] transition-all"
            >
              {t('landing.signup')}
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
