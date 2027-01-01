import type { UseGuestStartReturn } from '../../hooks/useGuestStart';
import { DemoProgressPanel } from './DemoProgressPanel';
import { platformLabel } from '../../services/landingDemoService';
import { canRetry, demoErrorTitleKey, type DemoInput } from '../../lib/demoFlow';
import { useT } from '../../i18n/useT';
import { Link } from 'react-router-dom';
import { SIGNUP_THEN_UPLOAD } from '../../lib/nextPath';

interface Props {
  guest: UseGuestStartReturn;
  /** "Found on Chess.com": switch the form to that site and run it. */
  onUseAlternative: (input: DemoInput) => void;
}

const SECONDARY_BUTTON =
  'font-mono uppercase tracking-tight text-xs border-2 border-text-primary bg-transparent text-text-primary px-4 py-2 rounded-none hover:bg-text-primary hover:text-bg transition-colors';
const PRIMARY_BUTTON =
  'font-mono uppercase tracking-tight text-xs border-2 border-text-primary bg-gold-dark text-bg px-4 py-2 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all';

/**
 * Under the landing form while a guest starts (2026-12-03): "Looking up …",
 * then "Getting your games ready", or the demo's error panel (wrong name, no
 * games, busy site) with the other-site hint. Success navigates to /training,
 * so there is no result state here.
 */
export function GuestStartStatus({ guest, onUseAlternative }: Props) {
  const t = useT();
  if (guest.status === 'idle') return null;

  if (guest.status === 'checking' || guest.status === 'starting') {
    const name = guest.input?.username ?? '';
    return (
      <div data-testid="guest-start-progress">
        <DemoProgressPanel
          label={guest.status === 'checking' ? t('guest.checking', { username: name }) : t('guest.starting')}
        />
      </div>
    );
  }

  const err = guest.error;
  if (!err) return null;
  const alt = guest.alternative;
  const input = guest.input;
  return (
    <div className="border-2 border-text-primary bg-surface p-6 flex flex-col gap-4" data-testid="demo-error" data-code={err.code}>
      <div>
        <h2 className="font-mono uppercase text-xs tracking-tight text-gold-dark mb-2">{t(demoErrorTitleKey(err.code))}</h2>
        <p className="text-text-primary">{err.message}</p>
      </div>
      {alt && (
        <div
          className="flex flex-col sm:flex-row sm:items-center gap-3 border-2 border-text-primary bg-bg p-4"
          data-testid="demo-alternative"
        >
          <p className="flex-1 text-text-primary">
            {t('demo.alt.found', { username: alt.username, platform: platformLabel(alt.platform) })}
          </p>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => onUseAlternative(alt)}>
            {t('demo.alt.use', { platform: platformLabel(alt.platform) })}
          </button>
        </div>
      )}
      {guest.checkingAlternative && input && (
        <p className="text-sm text-text-primary" data-testid="demo-alternative-checking">
          {t('demo.alt.checking', { platform: platformLabel(input.platform === 'lichess' ? 'chesscom' : 'lichess') })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {canRetry(err.code) && input ? (
          <>
            <button type="button" className={SECONDARY_BUTTON} onClick={() => guest.run(input)}>
              {t('common.tryAgain')}
            </button>
            {/* The site didn't answer: the other one, or a PGN, still gets them started (2026-12-31 audit). */}
            {!alt && (
              <button
                type="button"
                className={SECONDARY_BUTTON}
                data-testid="demo-use-other"
                onClick={() => onUseAlternative({ ...input, platform: input.platform === 'lichess' ? 'chesscom' : 'lichess' })}
              >
                {t('demo.alt.other', { platform: platformLabel(input.platform === 'lichess' ? 'chesscom' : 'lichess') })}
              </button>
            )}
            <Link to={SIGNUP_THEN_UPLOAD} className="text-sm underline" data-testid="demo-upload-pgn">
              {t('demo.alt.upload')}
            </Link>
          </>
        ) : (
          <button type="button" className={SECONDARY_BUTTON} onClick={guest.reset}>
            {t('demo.tryDifferent')}
          </button>
        )}
      </div>
    </div>
  );
}
