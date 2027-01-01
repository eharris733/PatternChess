import { SIGNUP_PATH } from '../../lib/nextPath';
import { Link } from 'react-router-dom';
import type { UseDemoAnalysisReturn } from '../../hooks/useDemoAnalysis';
import { BlunderPreview } from './BlunderPreview';
import { DemoProgressPanel } from './DemoProgressPanel';
import { DemoStatsCard } from './DemoStatsCard';
import { DemoPlanPreview } from './DemoPlanPreview';
import { trackCtaClick } from '../../services/funnelService';
import { platformLabel } from '../../services/landingDemoService';
import { canOfferSample, canRetry, demoErrorTitleKey, type DemoInput } from '../../lib/demoFlow';
import { useT } from '../../i18n/useT';

interface Props {
  demo: UseDemoAnalysisReturn;
  /** "Found on Chess.com": switch the form to that site and run it. */
  onUseAlternative: (input: DemoInput) => void;
}

const SECONDARY_BUTTON =
  'font-mono uppercase tracking-tight text-xs border-2 border-text-primary bg-transparent text-text-primary px-4 py-2 rounded-none hover:bg-text-primary hover:text-bg transition-colors';
const PRIMARY_BUTTON =
  'font-mono uppercase tracking-tight text-xs border-2 border-text-primary bg-gold-dark text-bg px-4 py-2 rounded-none shadow-card hover:shadow-card-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all';

export function DemoResult({ demo, onUseAlternative }: Props) {
  const t = useT();
  if (demo.status === 'idle') return null;

  if (demo.status === 'loading') {
    return (
      <div className="flex flex-col gap-3">
        <DemoProgressPanel label={demo.progressLabel || t('demo.starting')} />
        <p className="font-mono uppercase text-[10px] tracking-tight text-text-secondary">
          {t('demo.inBrowser')}
        </p>
      </div>
    );
  }

  if (demo.status === 'error' && demo.error) {
    const { code, message } = demo.error;
    const alt = demo.alternative;
    const input = demo.input;
    return (
      <div className="border-2 border-text-primary bg-surface p-6 flex flex-col gap-4" data-testid="demo-error" data-code={code}>
        <div>
          <h2 className="font-mono uppercase text-xs tracking-tight text-gold-dark mb-2">{t(demoErrorTitleKey(code))}</h2>
          <p className="text-text-primary">{message}</p>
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
        {demo.checkingAlternative && input && (
          <p className="text-sm text-text-primary" data-testid="demo-alternative-checking">
            {t('demo.alt.checking', { platform: platformLabel(input.platform === 'lichess' ? 'chesscom' : 'lichess') })}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {canRetry(code) && input && (
            <button
              type="button"
              className={SECONDARY_BUTTON}
              onClick={() => (demo.isSample ? demo.runSample() : demo.run(input))}
            >
              {t('common.tryAgain')}
            </button>
          )}
          {canOfferSample(code, demo.isSample) && (
            <button type="button" className={SECONDARY_BUTTON} onClick={demo.runSample} data-testid="demo-sample">
              {t('demo.sample.see')}
            </button>
          )}
          {!canRetry(code) && (
            <button type="button" className={SECONDARY_BUTTON} onClick={demo.reset}>
              {t('demo.tryDifferent')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const r = demo.result;
  if (!r) return null;

  const clean = demo.status === 'no-blunders';

  return (
    <div className="flex flex-col gap-6" data-testid="demo-result">
      {demo.isSample ? (
        <div className="border-2 border-text-primary bg-surface p-4" data-testid="demo-sample-note">
          <p className="font-sans font-semibold text-text-primary">
            {t('demo.sample.title', { username: r.username, platform: platformLabel(r.platform) })}
          </p>
          <p className="text-sm text-text-primary mt-1">{t('demo.sample.body')}</p>
        </div>
      ) : (
        <div
          className="flex flex-col sm:flex-row sm:items-center gap-3 sm:justify-between border-2 border-text-primary bg-surface p-4"
          data-testid="demo-ready"
        >
          <p className="font-sans font-semibold text-text-primary">
            {t('demo.ready', { username: r.username })}
          </p>
          <Link
            to={SIGNUP_PATH}
            onClick={() => trackCtaClick('demo_result_top')}
            className={`${PRIMARY_BUTTON} text-center whitespace-nowrap`}
          >
            {t('demo.savePlan')} <span aria-hidden="true">→</span>
          </Link>
        </div>
      )}
      {/* The plan names the opening from the board; the stats card skips the header guess. */}
      <DemoStatsCard
        gamesAnalyzed={r.gamesAnalyzed}
        blundersFound={clean ? 0 : r.blundersFound}
        biggestSwing={clean ? null : r.biggestSwing}
        eco={null}
        openingName={null}
      />
      <DemoPlanPreview result={r} />
      {!clean && r.blunder && (
        <BlunderPreview
          blunder={r.blunder}
          moveLabel={
            r.blunder.sideToMove === 'white'
              ? t('demo.moveLabelWhite', { move: r.blunder.moveNumber })
              : t('demo.moveLabelBlack', { move: r.blunder.moveNumber })
          }
        />
      )}
      <div
        className="flex flex-col sm:flex-row sm:items-center gap-4 sm:justify-between border-2 border-text-primary bg-text-primary text-bg p-6"
        data-testid="demo-plan-cta"
      >
        <div>
          <div className="font-mono uppercase tracking-tight text-sm sm:text-base">
            {clean ? t('demo.clean') : t('demo.blundersCost')}
          </div>
          <div className="font-sans text-bg text-sm mt-1">
            {clean ? t('demo.cleanBody') : t('demo.blundersBody')}
          </div>
        </div>
        <SignUpCta source={clean ? 'demo_clean' : 'demo_result'}>
          {t('landing.getPlan')} <span aria-hidden="true">→</span>
        </SignUpCta>
      </div>
    </div>
  );
}

function SignUpCta({ children, source }: { children: React.ReactNode; source: string }) {
  return (
    <Link
      to={SIGNUP_PATH}
      onClick={() => trackCtaClick(source)}
      className="self-start font-mono uppercase tracking-tight text-sm border-2 border-bg bg-gold-dark text-bg px-6 py-3 rounded-none shadow-[3px_3px_0_#F4F4F0] hover:shadow-[1px_1px_0_#F4F4F0] hover:translate-x-[2px] hover:translate-y-[2px] transition-all whitespace-nowrap"
    >
      {children}
    </Link>
  );
}
