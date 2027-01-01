import { supabaseService } from '../../services/supabaseService';
import { useSupporterCheckout } from '../../hooks/useSupporterCheckout';
import { useSupporterPricing } from '../../hooks/useSupporterPricing';
import { defaultPlanForBand } from '../../lib/regionalPricing';
import { CloseIcon } from '../icons/CloseIcon';
import { CoinIcon } from '../icons/CoinIcon';

/** The dashboard's Baron (supporter) ask (src/lib/asks.ts: open 4+, trained on 2 different days). */
export function SupporterAskCard({ onClose }: { onClose: () => void }) {
  const { checkout, pending, error } = useSupporterCheckout();
  const { band } = useSupporterPricing();
  const annual = defaultPlanForBand(band) === 'annual';

  const record = () =>
    void supabaseService.markAskPrompted('supporter').catch((err) => console.warn('[ask] record failed', err));
  const dismiss = () => {
    onClose();
    record();
  };

  return (
    <section className="card flex items-start gap-3 border-gold-dark" data-testid="supporter-ask">
      <CoinIcon className="mt-1 h-5 w-5 shrink-0" />
      <div className="flex flex-1 flex-col gap-3">
        <span className="label">Become a Baron</span>
        <h2 className="heading-md">Train past the daily limit.</h2>
        <p className="text-sm text-text-primary">
          Your daily plan stays free. Barons train as many of their own blunders as they want, earn double
          gold, open every lesson of every course, and wear the Baron coin next to their name.
        </p>
        <p className="text-sm text-text-primary">
          {annual ? 'Billed once a year' : 'Monthly'}, and you can cancel any time from your profile.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            disabled={pending != null}
            onClick={() => {
              record();
              checkout(defaultPlanForBand(band), 'dashboard_ask');
            }}
          >
            {pending === 'checkout' ? 'Opening checkout…' : 'Become a Baron'}
          </button>
          <button type="button" className="btn-ghost" onClick={dismiss}>
            Maybe later
          </button>
        </div>
        {error && <p className="text-incorrect text-sm">{error}</p>}
      </div>
      <button type="button" onClick={dismiss} aria-label="Maybe later" className="shrink-0 text-text-primary">
        <CloseIcon className="h-4 w-4" />
      </button>
    </section>
  );
}
