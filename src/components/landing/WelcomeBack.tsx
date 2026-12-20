import { Link } from 'react-router-dom';
import { trackCtaClick } from '../../services/funnelService';
import { useT } from '../../i18n/useT';

/** The landing hero on a device that has signed in before: Sign in first, the username form one tap away. */
export function WelcomeBack({ onNew }: { onNew: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-start gap-4" data-testid="welcome-back">
      <h2 className="font-mono uppercase tracking-tight text-2xl text-text-primary">{t('landing.back.title')}</h2>
      <Link
        to="/login"
        onClick={() => trackCtaClick('hero_welcome_back')}
        className="font-mono uppercase tracking-tight text-sm border-2 border-text-primary bg-gold-dark text-bg px-8 py-3 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all"
        data-testid="welcome-back-sign-in"
      >
        {t('landing.back.signIn')}
      </Link>
      <button
        type="button"
        className="min-h-11 text-base text-text-primary underline underline-offset-2"
        onClick={onNew}
        data-testid="welcome-back-new"
      >
        {t('landing.back.new')}
      </button>
    </div>
  );
}
