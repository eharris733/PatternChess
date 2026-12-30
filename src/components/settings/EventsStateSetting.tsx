import { useEventsRegion } from '../../hooks/useEventsRegion';
import { regionName } from '../../lib/eventRegions';
import { RegionPicker } from '../insights/UpcomingEventsCard';
import { useT } from '../../i18n/useT';
import { SettingRow } from './SettingsUi';

/**
 * "Events near you" on /profile: the country (and US state) OTB tournaments
 * are listed for (dashboard card + the weekly email). Reads and writes only
 * through `useEventsRegion`; "Clear" drops the saved place, and the dashboard
 * falls back to the approximate-location guess.
 */
export function EventsStateSetting() {
  const t = useT();
  const { region, saved, error, setRegion } = useEventsRegion();

  return (
    <SettingRow
      label={t('events.title')}
      value={!saved && region ? t('events.notSetShowing', { state: regionName(region) }) : null}
      stackOnPhone
      testId="profile-events-state"
      control={
        <>
          <RegionPicker value={region} onPick={setRegion} />
          {saved && (
            <button type="button" className="btn-ghost h-8 px-2 underline" onClick={() => setRegion(null)}>
              {t('events.clear')}
            </button>
          )}
        </>
      }
    >
      {error && <p className="text-incorrect text-sm">{error}</p>}
    </SettingRow>
  );
}
