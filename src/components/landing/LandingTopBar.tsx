import { Link } from 'react-router-dom';
import { LandingBrand } from './LandingBrand';
import { trackCtaClick } from '../../services/funnelService';
import { useT } from '../../i18n/useT';
import { useAuth } from '../../auth/useAuth';
import { MyAvatar } from '../avatar/PixelAvatar';

/**
 * Top bar of the public pages. Signed in (e.g. back from Stripe on
 * /supporter), it shows your avatar and the way back into the app instead of
 * Log in / Sign up (the prerendered HTML and a still-loading session show the
 * signed-out buttons).
 */
export function LandingTopBar() {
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
      <div className="max-w-6xl mx-auto px-3 min-[360px]:px-4 sm:px-6 py-3 sm:py-4 flex items-center justify-between gap-2">
        <LandingBrand small />
        {session ? (
          <nav className="flex items-center gap-3">
            <Link
              to="/dashboard"
              data-testid="topbar-back-to-app"
              className="inline-flex items-center gap-2 font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-text-primary text-bg px-3 py-1.5 rounded-none shadow-[3px_3px_0_#8B6914] hover:shadow-[1px_1px_0_#8B6914] hover:translate-x-[2px] hover:translate-y-[2px] transition-all"
            >
              <MyAvatar className="h-6 w-6" />
              {t('landing.backToApp')}
            </Link>
          </nav>
        ) : (
          // Phones get the short labels and tighter padding so neither button
          // wraps onto two lines next to the wordmark (2026-12-01).
          <nav className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <Link
              to="/login"
              onClick={() => trackCtaClick('topbar_login')}
              className="whitespace-nowrap font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-transparent text-text-primary px-2 sm:px-4 py-1.5 sm:py-2 rounded-none hover:bg-text-primary hover:text-bg transition-colors"
            >
              <span className="sm:hidden">{t('landing.loginShort')}</span>
              <span className="hidden sm:inline">{t('landing.login')}</span>
            </Link>
            <Link
              to="/login"
              onClick={() => trackCtaClick('topbar_signup')}
              className="whitespace-nowrap font-mono uppercase text-xs tracking-tight border-2 border-text-primary bg-text-primary text-bg px-2 sm:px-4 py-1.5 sm:py-2 rounded-none shadow-[3px_3px_0_#8B6914] hover:shadow-[1px_1px_0_#8B6914] hover:translate-x-[2px] hover:translate-y-[2px] transition-all"
            >
              <span className="sm:hidden">{t('landing.signupShort')}</span>
              <span className="hidden sm:inline">{t('landing.signup')}</span>
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}
